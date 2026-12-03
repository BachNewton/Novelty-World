//! What net-v1 sees (`bots/net-v1/observe.ts`, exactly the trainer's `obs.py`, whose docstring
//! explains it): per territory, per seat slot (slot 0 the seat deciding, slot k the seat k places
//! after it in turn order) and the globals. Every value is the float32 the TypeScript computes:
//! a float64 operation rounded to float32 where it rounds, so the observation is the trainer's bit
//! for bit.
//!
//! A `Position` is everything the observation reads. A real decision builds it from the bot's input
//! (`from_input`: the view, the options and what the history says beyond the view); a rollout
//! builds it from a world and the log of its turn so far (`from_world`), which a test holds to the
//! first at every decision of whole games.

use crate::blitz::capture_chance;
use crate::bot::BotInput;
use crate::cards::{symbol_of, territory_of, Card};
use crate::engine::{
    reinforcements, Event, EventKind, EventSink, Game, Options, Phase, Seat, Territory, MAX_SEATS,
};
use crate::jsmath::log;
use crate::map::{Symbol, ADJACENCY, CONTINENTS, TERRITORIES, TERRITORY_COUNT};
use crate::sim::PublicRecord;
use std::sync::LazyLock;

pub const NODE: usize = 13;
pub const SLOT: usize = 7;
pub const GLOBAL: usize = 28;
pub const CLOCK: usize = 1;
pub const GRAPH_NODE: usize = 4;
pub const GRAPH_SLOT: usize = 8;
pub const GRAPH_GLOBAL: usize = 2;
pub const SEATS: usize = 6;
const COUNT: usize = TERRITORY_COUNT;
/// The Balanced Blitz table's bound the trainer reads a blitz's capture chance from.
const BLITZ_BOUND: usize = 32;

#[derive(Clone, Debug, PartialEq)]
pub struct Observation {
    /// `[42 × node width]`, territories in map order.
    pub node: Vec<f32>,
    /// `[6 × slot width]`.
    pub slot: Vec<f32>,
    pub glob: Vec<f32>,
}

impl Observation {
    pub fn flat(&self) -> Vec<f32> {
        [&self.node[..], &self.slot[..], &self.glob[..]].concat()
    }
}

/// The active seat's turn so far, as the observation reads it: kept by applying moves into it as
/// an event sink, or read from a history (`bots/history.rs`'s `turn_so_far`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TurnLog {
    /// Territories armies were placed on this turn.
    pub placed_on: u64,
    /// Battles and blitzes made.
    pub attacks: u32,
    /// Territories captured.
    pub captured: u32,
}

impl TurnLog {
    pub fn read(history: &[Event]) -> TurnLog {
        let turn = crate::bots::history::turn_so_far(history);
        TurnLog {
            placed_on: turn.placed_on.iter().fold(0, |m, &t| m | 1 << t),
            attacks: turn.attacks as u32,
            captured: turn.captured.len() as u32,
        }
    }
}

impl EventSink for TurnLog {
    fn push(&mut self, _rule: &'static str, kind: EventKind) {
        match kind {
            EventKind::TurnStarted { .. } => *self = TurnLog::default(),
            EventKind::Battle { .. } | EventKind::Blitzed { .. } => self.attacks += 1,
            EventKind::Captured { .. } => self.captured += 1,
            EventKind::Placed { territory, .. } => self.placed_on |= 1 << territory,
            _ => {}
        }
    }
}

/// Everything the observation reads, for the active seat.
#[derive(Clone, Debug)]
pub struct Position<'a> {
    pub me: Seat,
    pub turn_order: &'a [Seat],
    pub owner: [Seat; COUNT],
    pub armies: [i32; COUNT],
    /// By seat, for the seats at the table.
    pub eliminated: [bool; MAX_SEATS],
    pub hand_size: [u8; MAX_SEATS],
    pub hand: &'a [Card],
    pub occupying: Option<(Territory, Territory)>,
    pub deck: u8,
    pub traded: usize,
    pub turn: u32,
    pub card_earned: bool,
    /// Rounds of the turn order completed.
    pub round: u32,
    /// The reinforce phase in progress: (placed any, after an elimination).
    pub reinforce: Option<(bool, bool)>,
    pub options: &'a Options,
    pub log: TurnLog,
}

impl<'a> Position<'a> {
    /// A real decision's position: from the bot's input and its history's public record.
    pub fn from_input(input: &BotInput<'a>, record: &PublicRecord, log: TurnLog) -> Position<'a> {
        let view = input.view;
        assert_eq!(
            view.viewer,
            Some(view.active),
            "net-v1 decides for the active seat"
        );
        let mut owner = [0; COUNT];
        let mut armies = [0; COUNT];
        for (t, tv) in view.territories.iter().enumerate() {
            owner[t] = tv.owner;
            armies[t] = tv.armies;
        }
        let mut eliminated = [false; MAX_SEATS];
        let mut hand_size = [0; MAX_SEATS];
        for s in view.seats.iter() {
            eliminated[s.seat as usize] = s.eliminated;
            hand_size[s.seat as usize] = s.hand_size;
        }
        Position {
            me: view.active,
            turn_order: view.turn_order.as_slice(),
            owner,
            armies,
            eliminated,
            hand_size,
            hand: view.hand.as_ref().map_or(&[], |h| h.as_slice()),
            occupying: view.occupying.map(|o| (o.from, o.to)),
            deck: view.deck,
            traded: view.traded.len(),
            turn: view.turn,
            card_earned: view.card_earned,
            round: record.round,
            reinforce: record.reinforce,
            options: input.options,
            log,
        }
    }

    /// A world's position for its active seat, its options `options`.
    pub fn from_world(game: &'a Game, options: &'a Options, log: TurnLog) -> Position<'a> {
        let players = game.players as usize;
        let mut hand_size = [0; MAX_SEATS];
        for (s, h) in hand_size.iter_mut().zip(&game.hands).take(players) {
            *s = h.len() as u8;
        }
        Position {
            me: game.active,
            turn_order: game.turn_order(),
            owner: game.owner,
            armies: game.armies,
            eliminated: game.eliminated,
            hand_size,
            hand: game.hands[game.active as usize].as_slice(),
            occupying: game.occupying.map(|o| (o.from, o.to)),
            deck: game.deck.len() as u8,
            traded: game.trades as usize,
            turn: game.turn,
            card_earned: game.captured_this_turn,
            round: game.round,
            reinforce: (game.phase == Phase::Reinforce)
                .then(|| game.reinforce.map(|r| (r.placed_any, r.after_elimination)))
                .flatten(),
            options,
            log,
        }
    }
}

fn f(x: f64) -> f32 {
    x as f32
}

/// `log1p(x)` of a count, rounded to float32: `log(1 + x)` rounds to the same float32 for every
/// count (`net` tests check it against V8's `Math.log1p` over the counts a board can hold).
fn log1p_f32(x: i32) -> f32 {
    f(log(1.0 + x as f64))
}

/// `log1p(x) / 4` in float32, the trainer's scale for a count of armies.
fn armies_scale(x: i32) -> f32 {
    log1p_f32(x) / 4.0
}

static CONTINENT_MEMBERS: LazyLock<Vec<(u32, Vec<usize>)>> = LazyLock::new(|| {
    CONTINENTS
        .iter()
        .enumerate()
        .map(|(c, cont)| {
            let members = (0..COUNT)
                .filter(|&t| TERRITORIES[t].continent == c)
                .collect();
            (cont.bonus, members)
        })
        .collect()
});

static CAPTURE_TABLE: LazyLock<Vec<f32>> = LazyLock::new(|| {
    let b = BLITZ_BOUND;
    let mut t = vec![0.0f32; (b + 1) * (b + 1)];
    for x in 1..=b {
        for y in 1..=b {
            t[x * (b + 1) + y] = capture_chance(x, y) as f32;
        }
    }
    t
});

/// The capture chance of a blitz of `a` armies (at least 1) against `d`, as float32, a fight past
/// the bound read scaled into it as the trainer does.
fn blitz_chance(a: i32, d: i32) -> f32 {
    let b = BLITZ_BOUND as i64;
    let most = a.max(d) as i64;
    let scaled = |n: i32| -> usize {
        if most <= b {
            n as usize
        } else {
            ((n as i64 * b + most / 2) / most).clamp(1, b) as usize
        }
    };
    CAPTURE_TABLE[scaled(a) * (BLITZ_BOUND + 1) + scaled(d)]
}

fn reinforcements_of(owner: &[Seat; COUNT], seat: Seat) -> u32 {
    let own = (0..COUNT)
        .filter(|&t| owner[t] == seat)
        .fold(0u64, |m, t| m | 1 << t);
    reinforcements(own).total as u32
}

/// The graph inputs (`obs.py`'s docstring), written after each group's others.
fn graph_inputs(p: &Position, seat_of_slot: &[Seat], o: &mut Observation, glob_at: usize) {
    let node_w = NODE + GRAPH_NODE;
    let slot_w = SLOT + GRAPH_SLOT;
    let (owner, armies, me) = (&p.owner, &p.armies, p.me);
    let mut exposure = 0i32;
    let mut thin = 0;
    for t in 0..COUNT {
        let mut most = 0;
        let mut best = 0.0f32;
        let mut foes = 0;
        let mut exposed = 0;
        for &n in ADJACENCY[t] {
            if owner[n] == owner[t] {
                continue;
            }
            foes += 1;
            exposed += armies[n];
            most = most.max(armies[n]);
            if armies[t] > 1 {
                best = best.max(blitz_chance(armies[t] - 1, armies[n]));
            }
        }
        let members = &CONTINENT_MEMBERS[TERRITORIES[t].continent].1;
        let lacking = members.iter().filter(|&&u| owner[u] != owner[t]).count();
        let at = t * node_w + NODE;
        o.node[at] = armies_scale(exposed);
        o.node[at + 1] = armies_scale(most);
        o.node[at + 2] = f(lacking as f64 / members.len() as f64);
        o.node[at + 3] = best;
        if owner[t] == me {
            exposure += exposed;
            if armies[t] == 1 && foes > 0 {
                thin += 1;
            }
        }
    }
    let mut bordering = 0u64;
    for t in 0..COUNT {
        if owner[t] == me {
            for &n in ADJACENCY[t] {
                bordering |= 1 << n;
            }
        }
    }
    for (k, &seat) in seat_of_slot.iter().enumerate() {
        let at = k * slot_w + SLOT;
        for (c, (_, members)) in CONTINENT_MEMBERS.iter().enumerate() {
            let held = members.iter().filter(|&&u| owner[u] == seat).count();
            o.slot[at + c] = f(held as f64 / members.len() as f64);
        }
        let (mut near, mut near_armies) = (0, 0);
        if seat != me {
            for n in 0..COUNT {
                if bordering >> n & 1 == 1 && owner[n] == seat {
                    near += 1;
                    near_armies += armies[n];
                }
            }
        }
        o.slot[at + 6] = armies_scale(near_armies);
        o.slot[at + 7] = f(near as f64 / 42.0);
    }
    o.glob[glob_at] = armies_scale(exposure);
    o.glob[glob_at + 1] = f(thin as f64 / 42.0);
}

/// The observation of `p` for a net that reads the clock (counting down to `cap`) when `clock`,
/// and the graph inputs when `graph`.
pub fn observe(p: &Position, clock: bool, graph: bool, cap: u32) -> Observation {
    let node_w = if graph { NODE + GRAPH_NODE } else { NODE };
    let slot_w = if graph { SLOT + GRAPH_SLOT } else { SLOT };
    let glob_w = GLOBAL + if clock { CLOCK } else { 0 } + if graph { GRAPH_GLOBAL } else { 0 };
    let mut o = Observation {
        node: vec![0.0; COUNT * node_w],
        slot: vec![0.0; SEATS * slot_w],
        glob: vec![0.0; glob_w],
    };
    let players = p.turn_order.len();
    let me = p.me;
    let at = p
        .turn_order
        .iter()
        .position(|&s| s == me)
        .expect("the active seat is in the turn order");
    let seat_of_slot: Vec<Seat> = (0..players)
        .map(|k| p.turn_order[(at + k) % players])
        .collect();
    let mut slot_of_seat = [usize::MAX; MAX_SEATS];
    for (k, &s) in seat_of_slot.iter().enumerate() {
        slot_of_seat[s as usize] = k;
    }
    let (owner, armies) = (&p.owner, &p.armies);
    let total = armies.iter().sum::<i32>().max(1);
    let pictured = p
        .hand
        .iter()
        .filter_map(|&c| territory_of(c))
        .fold(0u64, |m, t| m | 1 << t);
    let (occ_from, occ_to) = p
        .occupying
        .map_or((usize::MAX, usize::MAX), |(a, b)| (a as usize, b as usize));

    for t in 0..COUNT {
        let o_at = t * node_w;
        let slot_of = slot_of_seat[owner[t] as usize];
        assert!(
            slot_of != usize::MAX,
            "territory {t}'s owner isn't at the table"
        );
        o.node[o_at + slot_of] = 1.0;
        let a = armies[t];
        o.node[o_at + 6] = log1p_f32(a) / 4.0;
        o.node[o_at + 7] = f(a.min(60) as f64 / 20.0);
        o.node[o_at + 8] = f(f(a as f64 / total as f64) as f64 * 10.0);
        o.node[o_at + 9] = if p.log.placed_on >> t & 1 == 1 {
            1.0
        } else {
            0.0
        };
        o.node[o_at + 10] = if t == occ_from { 1.0 } else { 0.0 };
        o.node[o_at + 11] = if t == occ_to { 1.0 } else { 0.0 };
        o.node[o_at + 12] = if pictured >> t & 1 == 1 { 1.0 } else { 0.0 };
    }

    for (k, &seat) in seat_of_slot.iter().enumerate() {
        let o_at = k * slot_w;
        let (mut territories, mut held) = (0, 0);
        for t in 0..COUNT {
            if owner[t] == seat {
                territories += 1;
                held += armies[t];
            }
        }
        let out = p.eliminated[seat as usize];
        o.slot[o_at] = 1.0;
        o.slot[o_at + 1] = if out { 0.0 } else { 1.0 };
        o.slot[o_at + 2] = f(territories as f64 / 42.0);
        o.slot[o_at + 3] = f(held as f64 / total as f64);
        o.slot[o_at + 4] = f(p.hand_size[seat as usize] as f64 / 5.0);
        o.slot[o_at + 5] = if out {
            0.0
        } else {
            f(reinforcements_of(owner, seat) as f64 / 20.0)
        };
        o.slot[o_at + 6] = f(held.min(300) as f64 / 100.0);
    }

    let (kind, reinforce, occupy) = match p.options {
        Options::Reinforce(r) => (0, Some(r), None),
        Options::Attack(_) => (1, None, None),
        &Options::Occupy { min, max, .. } => (2, None, Some((min, max))),
        Options::Fortify(_) => (3, None, None),
    };
    let must_trade = reinforce.is_some_and(|r| r.must_trade);
    let may_trade = reinforce.is_some()
        && p.reinforce.is_some_and(|(placed_any, after_elimination)| {
            if after_elimination {
                must_trade
            } else {
                !placed_any
            }
        });
    let mut counts = [0u32; 4];
    for &c in p.hand {
        counts[match symbol_of(c) {
            Some(Symbol::Infantry) => 0,
            Some(Symbol::Cavalry) => 1,
            Some(Symbol::Artillery) => 2,
            None => 3,
        }] += 1;
    }
    let bit = |b: bool| if b { 1.0 } else { 0.0 };
    o.glob[kind] = 1.0;
    let values = [
        f(reinforce.map_or(0, |r| r.armies_to_place) as f64 / 20.0),
        bit(reinforce.is_some_and(|r| r.may_place)),
        bit(may_trade),
        bit(must_trade),
        bit(reinforce.is_some_and(|r| !r.sets.is_empty())),
        f(p.deck as f64 / 44.0),
        f(p.turn as f64 / 300.0),
        f(p.round as f64 / 60.0),
        bit(p.card_earned),
        f(p.log.attacks as f64 / 10.0),
        f(p.log.captured as f64 / 10.0),
        f(occupy.map_or(0, |(min, _)| min) as f64 / 20.0),
        f(occupy.map_or(0, |(_, max)| max) as f64 / 40.0),
        f(p.traded as f64 / 20.0),
        bit(p.reinforce.is_some_and(|(_, after)| after)),
        f(p.hand.len() as f64 / 5.0),
        f(counts[0] as f64 / 3.0),
        f(counts[1] as f64 / 3.0),
        f(counts[2] as f64 / 3.0),
        f(counts[3] as f64 / 3.0),
    ];
    o.glob[4..4 + values.len()].copy_from_slice(&values);
    o.glob[4 + values.len() + (players.max(3) - 3).min(3)] = 1.0;
    if clock {
        // The player-turns left before the cap, after this one.
        o.glob[GLOBAL] = f(cap.saturating_sub(p.turn) as f64 / 100.0);
    }
    if graph {
        let glob_at = if clock { GLOBAL + CLOCK } else { GLOBAL };
        graph_inputs(p, &seat_of_slot, &mut o, glob_at);
    }
    o
}
