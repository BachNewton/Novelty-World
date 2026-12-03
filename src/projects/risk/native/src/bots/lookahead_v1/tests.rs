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
fn knobs_read_every_setting_and_refuse_unknown_ones() {
    let k = Knobs::parse(r#"{"weights":"d4-500","pick":"weigh-ends","k":4,"r":8,"margin":0.05,"leaf":"turns:2","kinds":"attack,fortify","skipMass":0.9,"cap":350}"#).unwrap();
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
        }
    );
    assert!(Knobs::parse(r#"{"rollouts":8}"#).is_err());
    assert!(Knobs::parse(r#"{"leaf":"turns:0"}"#).is_err());
}
