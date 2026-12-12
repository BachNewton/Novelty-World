//! The two-level search (`"tree":2`): the searcher's own next decision in the same turn is a second
//! choice point. After a first candidate whose move has no dice in it, if the searcher decides again
//! before the leaf and that position (board and options) is the same in every world, the search
//! branches over that position's own candidates, built as the first level's are, each continued as
//! a straight-line rollout in each world. A branch's mean is taken over the worlds first and the
//! best branch second, so no choice sees a world's dice; the first candidate's value is a best over
//! its branches too, so it is compared as its rivals are. Every other candidate is rolled out flat,
//! as the one-level search does. Copy r of every branch is world r: its hidden cards, dice and
//! sampling stream.

use super::*;
use crate::sim::PublicRecord;

/// One copy: the first candidate, its branch (0 for a flat rollout) and its world.
struct Twig {
    copy: Copy,
    branch: usize,
}

/// The second level's candidates at `g`, the searcher to move: the first choice and the most likely
/// of the grid, as `decide` builds the first level's; and the row it cost.
fn candidates_at(bot: &LookaheadV1, g: &Game, options: &Options, log: TurnLog) -> Vec<Move> {
    let k = &bot.knobs;
    let net = &*bot.net;
    let obs = observe(
        &Position::from_world(g, options, log),
        net.clock,
        net.graph,
        k.cap,
    );
    let legal = legal_main(options);
    let y = net.trunk(&[&obs]);
    let z = net.main_logits(&y, &legal);
    let main0 = match k.pick {
        Pick::WeighEnds => weigh_ends(&z, &legal),
        _ => argmax(&z, Some(&legal)),
    };
    let lp_main = log_softmax(&z, Some(&legal));
    let mut mains = vec![main0];
    mains.extend(top(&z, |i| legal[i] && i != main0, k.k - 1));
    let mut cells: Vec<(f64, usize, usize)> = Vec::new();
    for (mi, &m) in mains.iter().enumerate() {
        let za = net.amount_logits(&y, m);
        let la = log_softmax(&za, None);
        let a_first = argmax(&za, None);
        let mut amounts = vec![a_first];
        amounts.extend(top(&za, |i| i != a_first, k.k - 1));
        for (ai, &a) in amounts.iter().enumerate() {
            let joint = if mi == 0 && ai == 0 {
                f64::INFINITY
            } else {
                lp_main[m] + la[a]
            };
            cells.push((joint, m, a));
        }
    }
    cells.sort_by(|x, y| y.0.total_cmp(&x.0));
    cells.truncate(k.k);
    let (owner, armies) = boards(g);
    let mut moves: Vec<Move> = Vec::new();
    for &(_, m, a) in &cells {
        let mv = decode(m, a, options, g.active, owner, armies);
        if !moves.contains(&mv) {
            moves.push(mv);
        }
    }
    moves
}

/// Whether a move's result can differ by world: a battle or a blitz rolls dice.
fn has_dice(mv: &Move) -> bool {
    matches!(mv, Move::Attack { .. } | Move::Blitz { .. })
}

#[allow(clippy::too_many_arguments)]
pub(super) fn search(
    bot: &LookaheadV1,
    input: &BotInput,
    record: &PublicRecord,
    log: TurnLog,
    candidates: &[Move],
    kind: usize,
    tally: &mut Tally,
) -> Move {
    let k = &bot.knobs;
    let net = &*bot.net;
    let first = candidates[0];
    let seat = input.seat;
    let view = input.view;
    let turn0 = view.turn;
    let worlds: Vec<Game> = (0..k.r)
        .map(|r| {
            let hidden = sample_hidden(
                view,
                record,
                &mut Rng::from_seed(&format!("{}|hidden|{r}", input.seed)),
            );
            build_world(view, record, &hidden, &format!("{}|dice|{r}", input.seed))
        })
        .collect();
    let play = |r: usize| Rng::from_seed(&format!("{}|play|{r}", input.seed));
    let mut spent = 0u64;
    let mut twigs: Vec<Twig> = Vec::new();
    let mut branches = vec![1usize; candidates.len()];
    for (c, &mv) in candidates.iter().enumerate() {
        let after: Vec<(Game, TurnLog)> = worlds
            .iter()
            .map(|w| {
                let mut game = *w;
                let mut log = log;
                game.apply_with(seat, mv, &mut log)
                    .unwrap_or_else(|e| panic!("lookahead-v1's candidate {mv:?} is illegal: {e}"));
                (game, log)
            })
            .collect();
        // The second choice point: the searcher to move again in this turn, the game going on and
        // the leaf not reached (the leaf is a later turn or its end), identical in every world.
        let (g0, log0) = after[0];
        let second = (!has_dice(&mv)
            && real_score(&g0, seat, k.cap).is_none()
            && g0.active == seat
            && g0.turn == turn0)
            .then(|| g0.options(seat))
            .flatten()
            .filter(|options| {
                after.iter().all(|(g, l)| {
                    boards(g) == boards(&g0)
                        && *l == log0
                        && g.options(seat).as_ref() == Some(options)
                })
            });
        let level2 = second.map(|options| {
            spent += 1;
            tally.rows_decision += 1;
            candidates_at(bot, &g0, &options, log0)
        });
        match level2 {
            Some(moves) if moves.len() > 1 => {
                tally.tree_branched += 1;
                branches[c] = moves.len();
                for (r, (g, l)) in after.iter().enumerate() {
                    for (b, &mv2) in moves.iter().enumerate() {
                        let mut game = *g;
                        let mut log = *l;
                        game.apply_with(seat, mv2, &mut log).unwrap_or_else(|e| {
                            panic!("lookahead-v1's second candidate {mv2:?} is illegal: {e}")
                        });
                        twigs.push(Twig {
                            copy: Copy {
                                game,
                                log,
                                rng: play(r),
                                candidate: c,
                                score: None,
                                won: false,
                                own_turns: 0,
                                own_turn: turn0,
                            },
                            branch: b,
                        });
                    }
                }
            }
            _ => {
                if has_dice(&mv) {
                    tally.tree_flat_dice += 1;
                } else {
                    tally.tree_flat += 1;
                }
                for (r, &(game, log)) in after.iter().enumerate() {
                    twigs.push(Twig {
                        copy: Copy {
                            game,
                            log,
                            rng: play(r),
                            candidate: c,
                            score: None,
                            won: false,
                            own_turns: 0,
                            own_turn: turn0,
                        },
                        branch: 0,
                    });
                }
            }
        }
    }

    let size = TOKENS * net.width;
    loop {
        let mut acting: Vec<(usize, Options)> = Vec::new();
        let mut leaves: Vec<usize> = Vec::new();
        for (i, t) in twigs.iter_mut().enumerate() {
            let c = &mut t.copy;
            if c.score.is_some() {
                continue;
            }
            if let Some(s) = real_score(&c.game, seat, k.cap) {
                c.score = Some(s);
                continue;
            }
            let g = &c.game;
            if g.active == seat && g.turn > c.own_turn {
                c.own_turn = g.turn;
                c.own_turns += 1;
            }
            let leaf = match k.leaf {
                Leaf::Own(n) => c.own_turns >= n,
                Leaf::Turns(n) => g.turn - turn0 >= n,
                Leaf::End => false,
            };
            if leaf {
                leaves.push(i);
            } else {
                acting.push((
                    i,
                    g.options(g.active)
                        .expect("a game in play has a seat to move"),
                ));
            }
        }
        if acting.is_empty() && leaves.is_empty() {
            break;
        }
        if k.search_rows > 0 && spent >= k.search_rows {
            tally.given_up[kind] += 1;
            return first;
        }
        spent += (leaves.len() + acting.len()) as u64;
        let leaf_options: Vec<Options> = leaves
            .iter()
            .map(|&i| {
                let g = &twigs[i].copy.game;
                g.options(g.active).expect("a leaf has a seat to move")
            })
            .collect();
        let mut observations: Vec<Observation> = Vec::with_capacity(leaves.len() + acting.len());
        for (j, &i) in leaves.iter().enumerate() {
            let c = &twigs[i].copy;
            observations.push(observe(
                &Position::from_world(&c.game, &leaf_options[j], c.log),
                net.clock,
                net.graph,
                k.cap,
            ));
        }
        for (i, options) in &acting {
            let c = &twigs[*i].copy;
            observations.push(observe(
                &Position::from_world(&c.game, options, c.log),
                net.clock,
                net.graph,
                k.cap,
            ));
        }
        let refs: Vec<&Observation> = observations.iter().collect();
        let ys = net.trunk(&refs);
        tally.rows_leaf += leaves.len() as u64;
        tally.rows_rollout += acting.len() as u64;
        for (j, &i) in leaves.iter().enumerate() {
            let g = &twigs[i].copy.game;
            let order = g.turn_order();
            let at = |s: Seat| order.iter().position(|&x| x == s).unwrap();
            let slot = (at(seat) + order.len() - at(g.active)) % order.len();
            twigs[i].copy.score = Some(net.values(&ys[j * size..(j + 1) * size])[slot]);
        }
        for (n, (i, options)) in acting.iter().enumerate() {
            let y = &ys[(leaves.len() + n) * size..(leaves.len() + n + 1) * size];
            let c = &mut twigs[*i].copy;
            let legal = legal_main(options);
            let z = net.main_logits(y, &legal);
            let main = sample_index(&z, c.rng.next(), Some(&legal));
            let za = net.amount_logits(y, main);
            let amount = sample_index(&za, c.rng.next(), None);
            let active = c.game.active;
            let (owner, armies) = boards(&c.game);
            let mv = decode(main, amount, options, active, owner, armies);
            c.game
                .apply_with(active, mv, &mut c.log)
                .unwrap_or_else(|e| panic!("net-v1's sampled move {mv:?} is illegal: {e}"));
        }
    }

    // A branch's mean over the worlds first, then the best branch: never a best inside a world.
    let mut sums: Vec<Vec<f32>> = branches.iter().map(|&n| vec![0.0; n]).collect();
    for t in &twigs {
        sums[t.copy.candidate][t.branch] += t.copy.score.expect("every copy is scored");
    }
    let means: Vec<f32> = sums
        .iter()
        .map(|s| {
            s.iter()
                .map(|&x| x / k.r as f32)
                .fold(f32::NEG_INFINITY, f32::max)
        })
        .collect();
    let best = (0..means.len()).fold(0, |b, i| if means[i] > means[b] { i } else { b });
    tally.searched[kind] += 1;
    if means[best] > means[0] + k.margin && candidates[best] != first {
        tally.overruled[kind] += 1;
        return candidates[best];
    }
    first
}
