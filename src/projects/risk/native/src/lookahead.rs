//! `risk-native lookahead-stats`: what lookahead-v1's search does in play (`ideas/lookahead-v1.md`):
//! the searcher alone among copies of a field bot, rotated through every seat on each seed, its
//! wins, and its search's tally: decisions searched, overruled and skipped by kind, and its work in
//! rows of the net a searched decision, a turn and a game.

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
                let record = drive(
                    &format!("{prefix}-{}", k / players + 1),
                    players,
                    turns,
                    |_, input| {
                        if input.seat as usize == lone {
                            if input.view.turn != last {
                                last = input.view.turn;
                                own_turns += 1;
                            }
                            Ok(searcher.decide(input))
                        } else {
                            Ok(rest[input.seat as usize].decide(input))
                        }
                    },
                    |_| {},
                )
                .expect("a game plays");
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
    Ok(())
}
