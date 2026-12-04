//! net-v1's action space (`bots/net-v1/actions.ts`, the trainer's `actions.py`): a decision is a
//! main choice from one flat list masked by the options, then, for the moves that carry an amount,
//! an amount bucket.

use crate::cards::{set_value, symbol_of, territory_of, Card};
use crate::engine::{Move, Options, Seat, Territory};
use crate::map::{ADJACENCY, TERRITORY_COUNT};

const COUNT: usize = TERRITORY_COUNT;

/// The canonical directed borders: each territory in map order, each neighbour in its `ADJACENCY`
/// order (the GPU board's `edges`).
pub static EDGES: std::sync::LazyLock<Vec<(usize, usize)>> = std::sync::LazyLock::new(|| {
    (0..COUNT)
        .flat_map(|from| ADJACENCY[from].iter().map(move |&to| (from, to)))
        .collect()
});

pub const PLACE: usize = 0;
pub const TRADE: usize = PLACE + COUNT;
pub const ATTACK: usize = TRADE + 1;
pub const END_ATTACK: usize = ATTACK + crate::engine::EDGE_COUNT;
pub const OCCUPY: usize = END_ATTACK + 1;
pub const FORTIFY: usize = OCCUPY + 3;
pub const END_TURN: usize = FORTIFY + COUNT * COUNT;
pub const MAIN: usize = END_TURN + 1;
const _: () = assert!(
    MAIN == 1978,
    "net-v1's main choices are the trainer's 1,978"
);

fn edge_index(from: usize, to: usize) -> usize {
    EDGES
        .iter()
        .position(|&e| e == (from, to))
        .unwrap_or_else(|| panic!("territories {from} and {to} don't border"))
}

/// How many amount buckets a main choice has: one (no amount) for most, three for a place or an
/// attack, two for a fortify.
pub fn amount_buckets(main: usize) -> usize {
    if main < TRADE || (ATTACK..END_ATTACK).contains(&main) {
        3
    } else if (FORTIFY..END_TURN).contains(&main) {
        2
    } else {
        1
    }
}

/// The main choices the options allow (`legal_main`).
pub fn legal_main(options: &Options) -> Vec<bool> {
    let mut legal = vec![false; MAIN];
    match options {
        Options::Reinforce(r) => {
            if r.may_place && r.armies_to_place > 0 {
                for t in r.own_territories() {
                    legal[PLACE + t as usize] = true;
                }
            }
            if !r.sets.is_empty() {
                legal[TRADE] = true;
            }
        }
        Options::Attack(a) => {
            for at in a.attacks.iter() {
                legal[ATTACK + edge_index(at.from as usize, at.to as usize)] = true;
            }
            legal[END_ATTACK] = true;
        }
        Options::Occupy { .. } => {
            legal[OCCUPY] = true;
            legal[OCCUPY + 1] = true;
            legal[OCCUPY + 2] = true;
        }
        Options::Fortify(f) => {
            for m in f.moves() {
                if m.max_armies > 0 {
                    legal[FORTIFY + m.from as usize * COUNT + m.to as usize] = true;
                }
            }
            legal[END_TURN] = true;
        }
    }
    legal
}

/// The trade the `TRADE` choice plays (`trade_rule`): the most valuable set, then the one spending
/// fewest wilds, then the first; its bonus territory the first of its cards' territories the seat
/// owns when more than one qualifies (the engine's own choice when only one does).
fn trade_rule(sets: &[[Card; 3]], owns: impl Fn(usize) -> bool) -> Move {
    let mut best = 0;
    let mut best_score = i64::MIN;
    for (i, set) in sets.iter().enumerate() {
        let wilds = set.iter().filter(|&&c| symbol_of(c).is_none()).count() as i64;
        let score = set_value(set) as i64 * 8 - wilds;
        if score > best_score {
            best = i;
            best_score = score;
        }
    }
    let cards = sets[best];
    let choices: Vec<usize> = cards
        .iter()
        .filter_map(|&c| territory_of(c))
        .filter(|&t| owns(t))
        .collect();
    Move::Trade {
        cards,
        bonus: (choices.len() > 1).then(|| choices[0] as Territory),
    }
}

/// The engine move for a choice (`decode`), for the active seat `me`, whose board is `owner` and
/// `armies`.
pub fn decode(
    main: usize,
    amount: usize,
    options: &Options,
    me: Seat,
    owner: &[Seat; COUNT],
    armies: &[i32; COUNT],
) -> Move {
    let half = |n: i32| (n + 1).div_euclid(2);
    match options {
        Options::Reinforce(r) => {
            if main == TRADE {
                return trade_rule(&r.sets, |t| owner[t] == me);
            }
            if main < TRADE {
                let n = r.armies_to_place;
                let armies = match amount {
                    0 => n,
                    1 => half(n),
                    _ => 1,
                };
                return Move::Place {
                    territory: main as Territory,
                    armies: armies.max(1),
                };
            }
        }
        Options::Attack(a) => {
            if main == END_ATTACK {
                return Move::EndAttack;
            }
            if (ATTACK..END_ATTACK).contains(&main) {
                let (from, to) = EDGES[main - ATTACK];
                let (from, to) = (from as Territory, to as Territory);
                if amount == 2 {
                    if let Some(option) = a.attacks.iter().find(|x| x.from == from && x.to == to) {
                        return Move::Attack {
                            from,
                            to,
                            dice: option.max_dice,
                        };
                    }
                } else {
                    let keep = if amount == 0 {
                        1
                    } else {
                        (armies[from as usize] / 2).max(1)
                    };
                    return Move::Blitz {
                        from,
                        to,
                        keep_at_least: keep,
                    };
                }
            }
        }
        &Options::Occupy { min, max, .. } => {
            if (OCCUPY..OCCUPY + 3).contains(&main) {
                let armies = match main - OCCUPY {
                    0 => min,
                    1 => min.max((min + max + 1).div_euclid(2)),
                    _ => max,
                };
                return Move::Occupy { armies };
            }
        }
        Options::Fortify(f) => {
            if main == END_TURN {
                return Move::EndTurn;
            }
            if main >= FORTIFY {
                let pair = main - FORTIFY;
                let (from, to) = ((pair / COUNT) as Territory, (pair % COUNT) as Territory);
                if let Some(option) = f.moves().find(|m| m.from == from && m.to == to) {
                    let armies = if amount == 1 {
                        half(option.max_armies)
                    } else {
                        option.max_armies
                    };
                    return Move::Fortify {
                        from,
                        to,
                        armies: armies.max(1),
                    };
                }
            }
        }
    }
    panic!("net-v1's choice {main} is no move in this decision ({options:?})");
}
