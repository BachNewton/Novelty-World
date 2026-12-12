use super::*;
use crate::runner::drive;

const RAW: &str = r#"{"skipMass":0}"#;

/// A short game among copies at `labels`, every decision's move and the searcher's tally.
fn play(seed: &str, bots: &[&LookaheadV1], turns: u32) -> Vec<Move> {
    let mut moves = Vec::new();
    drive(
        seed,
        bots.len(),
        turns,
        |_, input| {
            let mv = bots[input.seat as usize].decide(input);
            moves.push(mv);
            Ok(mv)
        },
        |_| {},
    )
    .unwrap();
    moves
}

#[test]
fn searching_nothing_is_the_raw_net() {
    let raw = LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap();
    let net = net("t4c-ema100-200").unwrap();
    drive(
        "lookahead-raw",
        4,
        40,
        |_, input| {
            let mv = raw.decide(input);
            assert_eq!(mv, crate::net::decide(&net, input, Pick::Argmax, 600).mv);
            Ok(mv)
        },
        |_| {},
    )
    .unwrap();
    assert_eq!(raw.tally().searched, [0; 4]);
}

#[test]
fn a_searcher_plays_whole_games_and_the_same_seed_gives_the_same_moves() {
    let knobs = Knobs::parse(r#"{"k":2,"r":2}"#).unwrap();
    let searcher = LookaheadV1::new(knobs.clone()).unwrap();
    let again = LookaheadV1::new(knobs).unwrap();
    let raw = LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap();
    let first = play("lookahead-a", &[&searcher, &raw, &raw], 24);
    let second = play("lookahead-a", &[&again, &raw, &raw], 24);
    assert_eq!(first, second);
    let t = searcher.tally();
    assert!(t.searched[0] + t.searched[1] > 5, "{t:?}");
    assert_eq!(
        t.searched[2] + t.searched[3],
        0,
        "occupy and fortify aren't searched by default"
    );
    // Two candidates' two rollouts: each searched decision plays four copies, a row at least each.
    assert!(
        t.rows_rollout + t.rows_leaf >= 4 * (t.searched[0] + t.searched[1]),
        "{t:?}"
    );
}

#[test]
fn a_two_level_search_branches_only_where_every_world_agrees() {
    let knobs = Knobs::parse(r#"{"k":2,"r":2,"tree":2}"#).unwrap();
    let searcher = LookaheadV1::new(knobs.clone()).unwrap();
    let again = LookaheadV1::new(knobs).unwrap();
    let raw = LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap();
    let first = play("lookahead-tree", &[&searcher, &raw, &raw], 16);
    let second = play("lookahead-tree", &[&again, &raw, &raw], 16);
    assert_eq!(first, second);
    let t = searcher.tally();
    assert!(t.tree_branched > 0, "{t:?}");
    // Attacks were searched, and every candidate with dice in it was rolled out flat.
    assert!(t.tree_flat_dice > 0, "{t:?}");
    assert!(t.searched[0] + t.searched[1] > 0, "{t:?}");
}

#[test]
fn knobs_read_every_setting_and_refuse_unknown_ones() {
    let k = Knobs::parse(r#"{"weights":"d4-500","pick":"weigh-ends","k":4,"r":8,"margin":0.05,"leaf":"turns:2","kinds":"attack,fortify","skipMass":0.9,"cap":350,"turnSearches":8,"searchRows":2000,"candidates":"ideas","amounts":true,"placement":"plan","tree":2,"finish":"top"}"#).unwrap();
    assert_eq!(
        k,
        Knobs {
            weights: "d4-500".into(),
            pick: Pick::WeighEnds,
            k: 4,
            r: 8,
            margin: 0.05,
            leaf: Leaf::Turns(2),
            kinds: [false, true, false, true],
            skip_mass: 0.9,
            cap: 350,
            turn_searches: 8,
            search_rows: 2000,
            candidates: Candidates::Ideas,
            amounts: true,
            placement: Placement::Plan,
            tree: 2,
            finish: Finish::Top,
        }
    );
    assert!(Knobs::parse(r#"{"tree":3}"#).is_err());
    assert_eq!(
        Knobs::parse(r#"{"leaf":"own:2"}"#).unwrap().leaf,
        Leaf::Own(2)
    );
    assert!(Knobs::parse(r#"{"rollouts":8}"#).is_err());
    assert!(Knobs::parse(r#"{"placement":"whole"}"#).is_err());
    assert!(Knobs::parse(r#"{"leaf":"turns:0"}"#).is_err());
    assert!(Knobs::parse(r#"{"candidates":"cells"}"#).is_err());
    assert!(Knobs::parse(r#"{"finish":true}"#).is_err());
}

#[test]
fn a_turn_and_a_search_are_bounded_by_work() {
    // Two candidates' two rollouts step four copies at a time, so a search bounded at 12 rows
    // costs under 16, given up or not.
    let knobs = Knobs::parse(r#"{"k":2,"r":2,"turnSearches":2,"searchRows":12}"#).unwrap();
    let bounded = LookaheadV1::new(knobs).unwrap();
    let raw = LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap();
    let search_rows = |t: Tally| t.rows_rollout + t.rows_leaf;
    drive(
        "lookahead-a",
        3,
        24,
        |_, input| {
            if input.seat != 0 {
                return Ok(raw.decide(input));
            }
            let before = search_rows(bounded.tally());
            let mv = bounded.decide(input);
            let rows = search_rows(bounded.tally()) - before;
            assert!(rows < 16, "a search cost {rows} rows");
            if acts_this_turn(input.history) >= 2 {
                assert_eq!(rows, 0, "a decision past the turn's bound was searched");
            }
            Ok(mv)
        },
        |_| {},
    )
    .unwrap();
    let t = bounded.tally();
    assert!(t.late.iter().sum::<u64>() > 0, "{t:?}");
    assert!(t.given_up.iter().sum::<u64>() > 0, "{t:?}");
}

#[test]
fn distinct_ideas_are_different_main_choices_and_play_legal_games() {
    let knobs = Knobs::parse(r#"{"k":3,"r":2,"candidates":"ideas","amounts":true}"#).unwrap();
    let searcher = LookaheadV1::new(knobs.clone()).unwrap();
    let again = LookaheadV1::new(knobs).unwrap();
    let raw = LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap();
    let mut searches = 0;
    let mut moves = Vec::new();
    drive(
        "lookahead-ideas",
        3,
        20,
        |_, input| {
            if input.seat != 0 {
                return Ok(raw.decide(input));
            }
            candidates::LAST_MAINS.with(|l| l.borrow_mut().clear());
            let mv = searcher.decide(input);
            let mains = candidates::LAST_MAINS.with(|l| l.borrow().clone());
            if !mains.is_empty() {
                searches += 1;
                let mut distinct = mains.clone();
                distinct.sort();
                distinct.dedup();
                assert_eq!(distinct.len(), mains.len(), "{mains:?}");
            }
            moves.push(mv);
            Ok(mv)
        },
        |_| {},
    )
    .unwrap();
    assert!(searches > 5, "{searches} searches");
    // The runner refuses an illegal move, so a finished drive is a legal game.
    let mut replayed = Vec::new();
    drive(
        "lookahead-ideas",
        3,
        20,
        |_, input| {
            if input.seat != 0 {
                return Ok(raw.decide(input));
            }
            let mv = again.decide(input);
            replayed.push(mv);
            Ok(mv)
        },
        |_| {},
    )
    .unwrap();
    assert_eq!(moves, replayed, "the same seed gives the same moves");
}

#[test]
fn a_planner_places_legally_and_in_no_more_moves_than_the_raw_net() {
    let knobs = Knobs::parse(r#"{"k":3,"r":2,"placement":"plan"}"#).unwrap();
    let planner = LookaheadV1::new(knobs.clone()).unwrap();
    let again = LookaheadV1::new(knobs).unwrap();
    let raw = LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap();
    let first = play("lookahead-plan", &[&planner, &raw, &raw], 24);
    let second = play("lookahead-plan", &[&again, &raw, &raw], 24);
    assert_eq!(first, second);
    assert!(planner.tally().searched[0] > 0, "{:?}", planner.tally());
    // Seat 0's placements, counted by the seat's own decisions: the planner's and, on the same
    // seed, the raw net's.
    let placements = |bot: &LookaheadV1| {
        let mut n = 0;
        drive(
            "lookahead-plan",
            3,
            24,
            |_, input| {
                let who = if input.seat == 0 { bot } else { &raw };
                let mv = who.decide(input);
                if input.seat == 0 && matches!(mv, Move::Place { .. }) {
                    n += 1;
                }
                Ok(mv)
            },
            |_| {},
        )
        .unwrap();
        n
    };
    let planned = placements(
        &LookaheadV1::new(Knobs::parse(r#"{"k":3,"r":2,"placement":"plan"}"#).unwrap()).unwrap(),
    );
    let raw_placements = placements(&LookaheadV1::new(Knobs::parse(RAW).unwrap()).unwrap());
    assert!(
        planned <= raw_placements,
        "{planned} placements against the raw net's {raw_placements}"
    );
}
