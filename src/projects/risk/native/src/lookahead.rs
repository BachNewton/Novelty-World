//! `risk-native lookahead-stats`: what lookahead-v1's search does in play (`ideas/lookahead-v1.md`):
//! the searcher alone among copies of a field bot, rotated through every seat on each seed, its
//! wins, and its search's tally: decisions searched, overruled and skipped by kind, and its work in
//! rows of the net a searched decision, a turn and a game, with how that work is spread: over the
//! searcher's turns, over its searches, and by a search's place in its turn.

use risk_native::bot::Bot;
use risk_native::bots::{self, lookahead_v1};
use risk_native::runner::drive;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

pub fn stats(args: &[String]) -> Result<(), String> {
    let flag = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let bot = flag("--bot").ok_or("lookahead-stats needs --bot <a lookahead-v1 label>")?;
    let field = flag("--field").ok_or("lookahead-stats needs --field <label>")?;
    let players: usize = flag("--players")
        .map_or(Ok(5), |p| p.parse())
        .map_err(|e| format!("--players: {e}"))?;
    let prefix = flag("--seeds").ok_or("lookahead-stats needs --seeds")?;
    let count: usize = flag("--count")
        .ok_or("lookahead-stats needs --count")?
        .parse()
        .map_err(|e| format!("--count: {e}"))?;
    let turns: u32 = flag("--turns")
        .map_or(Ok(600), |t| t.parse())
        .map_err(|e| format!("--turns: {e}"))?;
    let workers: usize = flag("--workers")
        .map_or(Ok(1), |w| w.parse())
        .map_err(|e| format!("--workers: {e}"))?;
    let knobs = match bot.as_str() {
        "lookahead-v1" => lookahead_v1::Knobs::plain(),
        _ => lookahead_v1::Knobs::parse(
            bot.strip_prefix("lookahead-v1~")
                .ok_or("--bot is a lookahead-v1 label")?,
        )?,
    };
    bots::bot(&field).ok_or_else(|| format!("no native bot \"{field}\""))?;

    let next = AtomicUsize::new(0);
    let total = Mutex::new((lookahead_v1::Tally::default(), 0u32, 0u32, 0u32, 0u64, 0u64));
    // Each of the searcher's turns (its searches' rows, its searches), and each search (its rows,
    // the placements and attacks made before it in its turn).
    let spread = Mutex::new((Vec::<(u64, u32)>::new(), Vec::<(u64, u32)>::new()));
    std::thread::scope(|scope| {
        for _ in 0..workers.min(count) {
            scope.spawn(|| loop {
                let k = next.fetch_add(1, Ordering::Relaxed);
                if k >= count {
                    break;
                }
                let lone = k % players;
                let searcher =
                    lookahead_v1::LookaheadV1::new(knobs.clone()).expect("the searcher's knobs");
                let rest: Vec<Box<dyn Bot>> = (0..players)
                    .map(|_| bots::bot(&field).expect("checked"))
                    .collect();
                let mut own_turns = 0u64;
                let mut last = 0;
                let mut turn = (0u64, 0u32);
                let mut turns_spread = Vec::new();
                let mut searches = Vec::new();
                let search_rows = |t: lookahead_v1::Tally| t.rows_rollout + t.rows_leaf;
                let record = drive(
                    &format!("{prefix}-{}", k / players + 1),
                    players,
                    turns,
                    |_, input| {
                        if input.seat as usize == lone {
                            if input.view.turn != last {
                                if own_turns > 0 {
                                    turns_spread.push(turn);
                                }
                                turn = (0, 0);
                                last = input.view.turn;
                                own_turns += 1;
                            }
                            let before = search_rows(searcher.tally());
                            let mv = searcher.decide(input);
                            let rows = search_rows(searcher.tally()) - before;
                            if rows > 0 {
                                searches.push((rows, lookahead_v1::acts_this_turn(input.history)));
                                turn = (turn.0 + rows, turn.1 + 1);
                            }
                            Ok(mv)
                        } else {
                            Ok(rest[input.seat as usize].decide(input))
                        }
                    },
                    |_| {},
                )
                .expect("a game plays");
                if own_turns > 0 {
                    turns_spread.push(turn);
                }
                {
                    let mut s = spread.lock().unwrap();
                    s.0.extend(turns_spread);
                    s.1.extend(searches);
                }
                let mut t = total.lock().unwrap();
                t.0.add(&searcher.tally());
                match record.winner {
                    Some(w) => {
                        t.2 += 1;
                        if w as usize == lone {
                            t.1 += 1;
                        }
                    }
                    None => t.3 += 1,
                }
                t.4 += own_turns;
                t.5 += record.decisions as u64;
            });
        }
    });
    let (tally, wins, decisive, capped, own_turns, decisions) = total.into_inner().unwrap();
    let searched: u64 = tally.searched.iter().sum();
    let overruled: u64 = tally.overruled.iter().sum();
    let rows = tally.rows_decision + tally.rows_rollout + tally.rows_leaf;
    let kinds = ["reinforce", "attack", "occupy", "fortify"];
    println!("{bot} alone among {field}, {players} players, {count} games, cap {turns}");
    println!(
        "  won {wins} of {decisive} decisive ({:.1}%), {capped} capped",
        100.0 * wins as f64 / decisive.max(1) as f64
    );
    for (i, kind) in kinds.iter().enumerate() {
        if tally.searched[i] + tally.skipped[i] > 0 {
            println!(
                "  {kind}: searched {}, overruled {} ({:.1}%), skipped {}",
                tally.searched[i],
                tally.overruled[i],
                100.0 * tally.overruled[i] as f64 / tally.searched[i].max(1) as f64,
                tally.skipped[i]
            );
        }
    }
    println!(
        "  overruled {:.1}% of {searched} searched decisions; rows a searched decision {:.1} (rollouts {:.1}, leaves {:.1})",
        100.0 * overruled as f64 / searched.max(1) as f64,
        (tally.rows_rollout + tally.rows_leaf) as f64 / searched.max(1) as f64,
        tally.rows_rollout as f64 / searched.max(1) as f64,
        tally.rows_leaf as f64 / searched.max(1) as f64,
    );
    println!(
        "  rows: {:.0} a game, {:.0} a searcher's turn; {:.1} searched decisions a game; {:.0} decisions a game",
        rows as f64 / count as f64,
        rows as f64 / own_turns.max(1) as f64,
        searched as f64 / count as f64,
        decisions as f64 / count as f64,
    );
    let first_candidates = tally.tree_branched + tally.tree_flat_dice + tally.tree_flat;
    if first_candidates > 0 {
        println!(
            "  tree: of {first_candidates} first candidates, {} branched at the second level, {} flat after dice, {} flat otherwise",
            tally.tree_branched, tally.tree_flat_dice, tally.tree_flat
        );
    }
    if tally.late.iter().sum::<u64>() + tally.given_up.iter().sum::<u64>() > 0 {
        println!(
            "  bounds: {} decisions past the turn's bound, {} searches given up at their rows",
            tally.late.iter().sum::<u64>(),
            tally.given_up.iter().sum::<u64>()
        );
    }

    let (mut turns_spread, searches) = spread.into_inner().unwrap();
    // The value a share `q` of the sorted list sits at or under.
    let at = |sorted: &[u64], q: f64| -> u64 {
        if sorted.is_empty() {
            return 0;
        }
        sorted[((sorted.len() as f64 * q).ceil() as usize).clamp(1, sorted.len()) - 1]
    };
    let quantiles = |mut v: Vec<u64>| -> String {
        v.sort_unstable();
        format!(
            "median {}, 9 in 10 at or under {}, 99 in 100 {}, 999 in 1,000 {}, most {}",
            at(&v, 0.5),
            at(&v, 0.9),
            at(&v, 0.99),
            at(&v, 0.999),
            at(&v, 1.0)
        )
    };
    let search_rows: u64 = searches.iter().map(|s| s.0).sum();
    println!(
        "  a turn's search rows ({} turns): {}",
        turns_spread.len(),
        quantiles(turns_spread.iter().map(|t| t.0).collect())
    );
    turns_spread.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    for share in [0.001, 0.01, 0.1] {
        let n = ((turns_spread.len() as f64 * share).ceil() as usize).min(turns_spread.len());
        let rows: u64 = turns_spread[..n].iter().map(|t| t.0).sum();
        println!(
            "    the dearest {}% of turns hold {:.1}% of the search's rows",
            100.0 * share,
            100.0 * rows as f64 / search_rows.max(1) as f64
        );
    }
    println!(
        "  a turn's searches: {}",
        quantiles(turns_spread.iter().map(|t| t.1 as u64).collect())
    );
    println!(
        "  a search's rows ({} searches): {}",
        searches.len(),
        quantiles(searches.iter().map(|s| s.0).collect())
    );
    println!("  by the placements and attacks made before a search in its turn:");
    for (from, to) in [(0, 4), (4, 8), (8, 16), (16, 32), (32, 64), (64, u32::MAX)] {
        let within: Vec<u64> = searches
            .iter()
            .filter(|s| s.1 >= from && s.1 < to)
            .map(|s| s.0)
            .collect();
        let rows: u64 = within.iter().sum();
        let range = if to == u32::MAX {
            format!("{from} or more")
        } else {
            format!("{from} to {}", to - 1)
        };
        println!(
            "    {range}: {:.1}% of searches, {:.1}% of the rows",
            100.0 * within.len() as f64 / searches.len().max(1) as f64,
            100.0 * rows as f64 / search_rows.max(1) as f64
        );
    }
    Ok(())
}

/// The searcher's decisions in some of its turns, as requests (`serve::once_request`): seat 0 is
/// the searcher, the rest the field, and every decision of seat 0's turns from A to B is kept.
pub fn requests(args: &[String]) -> Result<(), String> {
    let flag = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let bot = flag("--bot").ok_or("lookahead-requests needs --bot")?;
    let field = flag("--field").ok_or("lookahead-requests needs --field")?;
    let seed = flag("--seed").ok_or("lookahead-requests needs --seed")?;
    let out = flag("--out").ok_or("lookahead-requests needs --out")?;
    let players: usize = flag("--players")
        .map_or(Ok(5), |p| p.parse())
        .map_err(|e| format!("--players: {e}"))?;
    let turns = flag("--turns").ok_or("lookahead-requests needs --turns A-B")?;
    let (a, b) = turns.split_once('-').ok_or("--turns is A-B")?;
    let (a, b): (u32, u32) = (
        a.parse().map_err(|_| "--turns A")?,
        b.parse().map_err(|_| "--turns B")?,
    );
    let searcher = bots::bot(&bot).ok_or_else(|| format!("no native bot \"{bot}\""))?;
    let rest = bots::bot(&field).ok_or_else(|| format!("no native bot \"{field}\""))?;
    let mut kept = Vec::new();
    drive(
        &seed,
        players,
        b,
        |_, input| {
            if input.seat == 0 {
                if (a..=b).contains(&input.view.turn) {
                    kept.push(risk_native::serve::once_request(&bot, input));
                }
                Ok(searcher.decide(input))
            } else {
                Ok(rest.decide(input))
            }
        },
        |_| {},
    )?;
    std::fs::write(
        &out,
        serde_json::to_string(&kept).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("{out}: {e}"))?;
    println!(
        "{} decisions of seat 0 in turns {a} to {b} -> {out}",
        kept.len()
    );
    Ok(())
}

/// Answers every request of a file in order, timing the answers alone (the file read and parsed
/// first): `{"answers": [...], "seconds": s}`.
pub fn decide_file(path: &str) -> Result<(), String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
    let requests: Vec<serde_json::Value> =
        serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let texts: Vec<String> = requests.iter().map(|r| r.to_string()).collect();
    let mut seated = std::collections::HashMap::new();
    // The net is read before the clock starts, as a host loads its module first.
    if let Some(first) = requests.first() {
        let label = first["label"].as_str().ok_or("a request has no label")?;
        seated.insert(label.to_string(), bots::bot(label).ok_or("no such bot")?);
    }
    let started = std::time::Instant::now();
    let answers = texts
        .iter()
        .map(|t| risk_native::serve::decide_once(t, &mut seated))
        .collect::<Result<Vec<_>, _>>()?;
    let seconds = started.elapsed().as_secs_f64();
    println!(
        "{}",
        serde_json::json!({ "answers": answers, "seconds": seconds })
    );
    Ok(())
}
