//! lookahead-v1 (`ideas/lookahead-v1.md`): net-v1 playing through a rollout search over its own
//! most likely moves, the GPU tool's search (`gpu/riskgpu/selfplay/search.py`, whose docstring is
//! the specification) as a bot.
//!
//! At a decision of a searched kind, unless one move is forced or the first choice holds
//! `skip_mass` of the probability, the candidates are the first choice (the pick's main choice and
//! its most likely amount: the raw net's move), then the most likely of the rest of the grid of the
//! K most likely main choices by their K most likely amounts. Each is played in R worlds built from
//! the seat's view (`sim.rs`), the cards it can't see dealt afresh in each; copy r of every
//! candidate is the same world, its dice and its sampling the same stream (common random numbers).
//! After the candidate's move every seat plays the net's sampled move until the leaf, which is
//! scored by the net's value for the searcher, or by the real score where the game ended, the
//! searcher fell or the cap passed. The best mean is played if it beats the first choice's by more
//! than the margin. Every stream is seeded from the bot's own seed for the decision, so the same
//! seed and position give the same move; the work is counted in rows of the net.

mod candidates;
mod placement;
#[cfg(test)]
mod tests;
mod tree;

pub use candidates::Candidates;
pub use placement::Placement;

use crate::bot::{Bot, BotInput};
use crate::engine::{Event, EventKind, Game, Move, Options, Phase, Seat};
use crate::net::actions::{amount_buckets, decode, legal_main};
use crate::net::network::{Net, TOKENS};
use crate::net::observe::{observe, Observation, Position, TurnLog};
use crate::net::{argmax, sample_index, weigh_ends, Pick};
use crate::rng::Rng;
use crate::sim::{build_world, read_history, sample_hidden, PublicRecord};
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

/// Where a rollout ends and is scored by the net's value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Leaf {
    /// The searcher deciding again in its Nth later turn of its own (its own view, slot 0): 1 is
    /// its next turn, 2 the one after, its copies sampling the turn between as every seat does.
    Own(u32),
    /// N player-turns ended, counting the one under way (`turn` is 1).
    Turns(u32),
    /// The game's end or cap.
    End,
}

/// How a won game is finished. A rollout the searcher wins scores exactly 1 and a leaf scores the
/// net's value, which reads over 1 where the searcher is well ahead, so a move that keeps the
/// game going can outscore the move that wins it. Either form mends that, and plays a candidate
/// that won the game in every rollout, the first choice first.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Finish {
    Off,
    /// A won rollout scores at the top of the search's own scale: the larger of a win's score
    /// and the highest value any of its leaves read. Every leaf keeps the value the net gave it.
    Top,
    /// Every leaf's value is held to the range a real score has, which also levels every
    /// candidate whose leaves read over 1.
    Clamp,
}

impl Finish {
    fn parse(name: &str) -> Option<Finish> {
        match name {
            "off" => Some(Finish::Off),
            "top" => Some(Finish::Top),
            "clamp" => Some(Finish::Clamp),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Knobs {
    pub weights: String,
    pub pick: Pick,
    /// Candidates.
    pub k: usize,
    /// Rollouts a candidate.
    pub r: usize,
    pub margin: f32,
    pub leaf: Leaf,
    /// Searched decision kinds: reinforce, attack, occupy, fortify.
    pub kinds: [bool; 4],
    /// A first choice this likely is played unsearched; 0 searches nothing (the raw net).
    pub skip_mass: f64,
    /// Player-turns before the game is cut: what a clock net counts down to, where a rollout stops.
    pub cap: u32,
    /// A turn's bound: only its first this many placements and attacks are searched (0: all).
    pub turn_searches: u32,
    /// A search's bound: once its rollouts have cost this many rows of the net with a copy still
    /// unscored, it is given up and the first choice played (0: none).
    pub search_rows: u64,
    /// What the candidates are: the grid's likeliest cells, or K different main choices.
    pub candidates: Candidates,
    /// After the first round, the winning main choice's other amounts are searched in a second.
    pub amounts: bool,
    /// Placements searched a step at a time, or as whole plans (`placement.rs`).
    pub placement: Placement,
    /// Choice points a candidate's line: 2 branches again at the searcher's next decision in the
    /// turn (`tree.rs`); 1 is the flat search.
    pub tree: u32,
    /// How a won game is finished, if the search sees to it.
    pub finish: Finish,
}

impl Knobs {
    /// The plain label's: t4c's average, three candidates, six rollouts, as the GPU's readings.
    pub fn plain() -> Knobs {
        Knobs {
            weights: "t4c-ema100-200".into(),
            pick: Pick::Argmax,
            k: 3,
            r: 6,
            margin: 0.02,
            leaf: Leaf::Own(1),
            kinds: [true, true, false, false],
            skip_mass: 0.95,
            cap: 600,
            turn_searches: 0,
            search_rows: 0,
            candidates: Candidates::Grid,
            amounts: false,
            placement: Placement::Step,
            tree: 1,
            finish: Finish::Off,
        }
    }

    /// learned-v4's: the settings the search is seated with (`ideas/lookahead-v1.md`, "The seat"),
    /// two rollouts a candidate and a turn's work bounded.
    pub fn learned_v4() -> Knobs {
        Knobs {
            r: 2,
            turn_searches: 16,
            search_rows: 600,
            ..Knobs::plain()
        }
    }

    /// The plain label's knobs with a tuned label's JSON over them:
    /// `{"weights":"d4-500","pick":"weigh-ends","k":3,"r":6,"margin":0.02,"leaf":"own" (or "own:2"),
    /// "kinds":"reinforce,attack","skipMass":0.95,"cap":600,"turnSearches":0,"searchRows":0,
    /// "candidates":"grid" (or "ideas"),"amounts":false,"placement":"step" (or "plan"),"tree":1,
    /// "finish":"off" (or "top", "clamp")}`.
    pub fn parse(json: &str) -> Result<Knobs, String> {
        let v: serde_json::Value =
            serde_json::from_str(json).map_err(|e| format!("lookahead-v1~{json}: {e}"))?;
        let o = v
            .as_object()
            .ok_or_else(|| format!("lookahead-v1~{json}: not an object"))?;
        let mut k = Knobs::plain();
        for (key, value) in o {
            let bad = || format!("lookahead-v1~{json}: {key} can't be {value}");
            let int = || value.as_u64().filter(|&n| n >= 1).ok_or_else(bad);
            match key.as_str() {
                "weights" => k.weights = value.as_str().ok_or_else(bad)?.into(),
                "pick" => k.pick = Pick::parse(value.as_str().ok_or_else(bad)?)?,
                "k" => k.k = int()? as usize,
                "r" => k.r = int()? as usize,
                "margin" => k.margin = value.as_f64().ok_or_else(bad)? as f32,
                "skipMass" => k.skip_mass = value.as_f64().ok_or_else(bad)?,
                "cap" => k.cap = int()? as u32,
                "turnSearches" => k.turn_searches = value.as_u64().ok_or_else(bad)? as u32,
                "searchRows" => k.search_rows = value.as_u64().ok_or_else(bad)?,
                "candidates" => k.candidates = Candidates::parse(value.as_str().ok_or_else(bad)?)?,
                "amounts" => k.amounts = value.as_bool().ok_or_else(bad)?,
                "placement" => {
                    k.placement =
                        Placement::parse(value.as_str().ok_or_else(bad)?).ok_or_else(bad)?
                }
                "tree" => k.tree = int().ok().filter(|&n| n <= 2).ok_or_else(bad)? as u32,
                "finish" => {
                    k.finish = Finish::parse(value.as_str().ok_or_else(bad)?).ok_or_else(bad)?
                }
                "leaf" => {
                    let s = value.as_str().ok_or_else(bad)?;
                    k.leaf = match s {
                        "own" => Leaf::Own(1),
                        "end" => Leaf::End,
                        "turn" => Leaf::Turns(1),
                        _ => {
                            let count = |prefix: &str| {
                                s.strip_prefix(prefix)
                                    .and_then(|n| n.parse().ok())
                                    .filter(|&n: &u32| n >= 1)
                            };
                            match (count("own:"), count("turns:")) {
                                (Some(n), _) => Leaf::Own(n),
                                (_, Some(n)) => Leaf::Turns(n),
                                _ => return Err(bad()),
                            }
                        }
                    }
                }
                "kinds" => {
                    k.kinds = [false; 4];
                    for kind in value.as_str().ok_or_else(bad)?.split(',') {
                        let at = ["reinforce", "attack", "occupy", "fortify"]
                            .iter()
                            .position(|&n| n == kind)
                            .ok_or_else(bad)?;
                        k.kinds[at] = true;
                    }
                }
                _ => return Err(format!("lookahead-v1~{json}: no knob \"{key}\"")),
            }
        }
        Ok(k)
    }
}

/// What a bot's searches have cost and done, summed over its decisions.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Tally {
    /// Decisions searched, by kind (reinforce, attack, occupy, fortify).
    pub searched: [u64; 4],
    /// Searched decisions whose move the search changed.
    pub overruled: [u64; 4],
    /// Decisions of a searched kind played unsearched (forced, or a first choice past `skip_mass`).
    pub skipped: [u64; 4],
    /// Decisions of a searched kind played unsearched for coming after the turn's bound.
    pub late: [u64; 4],
    /// Searches given up at their bound of rows.
    pub given_up: [u64; 4],
    /// Rows of the net: the decisions' own, the rollouts' and the leaves'.
    pub rows_decision: u64,
    pub rows_rollout: u64,
    pub rows_leaf: u64,
    /// Under `"tree":2`, first candidates branched at the second level, rolled out flat after a
    /// move with dice, and rolled out flat for another reason (no second decision, worlds apart).
    pub tree_branched: u64,
    pub tree_flat_dice: u64,
    pub tree_flat: u64,
}

impl Tally {
    pub fn add(&mut self, o: &Tally) {
        for i in 0..4 {
            self.searched[i] += o.searched[i];
            self.overruled[i] += o.overruled[i];
            self.skipped[i] += o.skipped[i];
            self.late[i] += o.late[i];
            self.given_up[i] += o.given_up[i];
        }
        self.rows_decision += o.rows_decision;
        self.rows_rollout += o.rows_rollout;
        self.rows_leaf += o.rows_leaf;
        self.tree_branched += o.tree_branched;
        self.tree_flat_dice += o.tree_flat_dice;
        self.tree_flat += o.tree_flat;
    }
}

/// Every net a process has loaded, by weight set: a game seats its bots afresh, and the net is
/// read once.
static NETS: LazyLock<Mutex<HashMap<String, Arc<Net>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn net(weights: &str) -> Result<Arc<Net>, String> {
    let mut nets = NETS.lock().unwrap();
    if let Some(n) = nets.get(weights) {
        return Ok(n.clone());
    }
    let n = Arc::new(Net::load(&crate::net::weights::named(weights)?)?);
    nets.insert(weights.to_string(), n.clone());
    Ok(n)
}

pub struct LookaheadV1 {
    pub knobs: Knobs,
    net: Arc<Net>,
    tally: RefCell<Tally>,
}

impl LookaheadV1 {
    pub fn new(knobs: Knobs) -> Result<LookaheadV1, String> {
        if knobs.k > 64 || knobs.r > 4096 {
            return Err(format!(
                "lookahead-v1: {} candidates and {} rollouts is past any budget",
                knobs.k, knobs.r
            ));
        }
        if knobs.tree > 1
            && (knobs.placement == Placement::Plan || knobs.amounts || knobs.finish != Finish::Off)
        {
            return Err(
                "lookahead-v1: the two-level search isn't built with whole placements, the second round over amounts or the finishing switch"
                    .into(),
            );
        }
        let net = net(&knobs.weights)?;
        Ok(LookaheadV1 {
            knobs,
            net,
            tally: RefCell::new(Tally::default()),
        })
    }

    pub fn tally(&self) -> Tally {
        *self.tally.borrow()
    }
}

/// The placements and attacks the seat to move has made so far this turn, read from its history: a
/// decision's place in its turn, which the turn's bound counts.
pub fn acts_this_turn(history: &[Event]) -> u32 {
    history
        .iter()
        .rev()
        .take_while(|e| !matches!(e.kind, EventKind::TurnStarted { .. }))
        .filter(|e| {
            matches!(
                e.kind,
                EventKind::Placed { .. } | EventKind::Battle { .. } | EventKind::Blitzed { .. }
            )
        })
        .count() as u32
}

fn kind_of(options: &Options) -> usize {
    match options {
        Options::Reinforce(_) => 0,
        Options::Attack(_) => 1,
        Options::Occupy { .. } => 2,
        Options::Fortify(_) => 3,
    }
}

/// `log softmax` over the allowed entries, `-inf` elsewhere, in float64.
fn log_softmax(z: &[f32], allowed: Option<&[bool]>) -> Vec<f64> {
    let ok = |i: usize| allowed.is_none_or(|a| a[i]);
    let max = z
        .iter()
        .enumerate()
        .filter(|&(i, _)| ok(i))
        .map(|(_, &v)| v as f64)
        .fold(f64::NEG_INFINITY, f64::max);
    let sum: f64 = z
        .iter()
        .enumerate()
        .filter(|&(i, _)| ok(i))
        .map(|(_, &v)| crate::jsmath::exp(v as f64 - max))
        .sum();
    let lse = max + crate::jsmath::log(sum);
    z.iter()
        .enumerate()
        .map(|(i, &v)| {
            if ok(i) {
                v as f64 - lse
            } else {
                f64::NEG_INFINITY
            }
        })
        .collect()
}

/// The indices of the `n` largest allowed entries, largest first, the lower index first among equals.
fn top(z: &[f32], allowed: impl Fn(usize) -> bool, n: usize) -> Vec<usize> {
    let mut idx: Vec<usize> = (0..z.len()).filter(|&i| allowed(i)).collect();
    idx.sort_by(|&a, &b| z[b].total_cmp(&z[a]).then(a.cmp(&b)));
    idx.truncate(n);
    idx
}

/// A world's board as `decode` reads it.
fn boards(g: &Game) -> (&[Seat; 42], &[i32; 42]) {
    (&g.owner, &g.armies)
}

/// `env.scores`' win reward for `seat` in a game that just ended for it: +1 for the win, the other
/// places linear from 0 (second) to −1 (last); a capped game's survivors by their number left, less
/// a half.
fn real_score(g: &Game, seat: Seat, cap: u32) -> Option<f32> {
    let n = g.players as f32;
    let alive = (0..g.players as usize)
        .filter(|&s| !g.eliminated[s])
        .count() as f32;
    let score = |p: f32| {
        if p <= 1.0 {
            1.0
        } else {
            -(p - 2.0) / (n - 2.0)
        }
    };
    if g.phase == Phase::GameOver {
        // The searcher won, or fell to the move that ended the game, second.
        return Some(if g.winner == Some(seat) {
            1.0
        } else {
            score(2.0)
        });
    }
    if g.eliminated[seat as usize] {
        // Checked after every move, so the searcher fell to the last one: its place is the
        // number left and itself.
        return Some(score(alive + 1.0));
    }
    (g.turn > cap).then(|| (score(alive) - 0.5).max(-1.0))
}

/// What a round of rollouts found of each line.
struct Round {
    /// Its mean score over its R copies.
    means: Vec<f32>,
    /// Whether it won the game in every one of them.
    won: Vec<bool>,
}

/// One copy of a candidate's rollout.
struct Copy {
    game: Game,
    log: TurnLog,
    rng: Rng,
    candidate: usize,
    score: Option<f32>,
    /// Whether the copy ended with the searcher's win.
    won: bool,
    /// The searcher's later turns this copy has reached, and the last of them.
    own_turns: u32,
    own_turn: u32,
}

impl Bot for LookaheadV1 {
    fn work(&self) -> Option<u64> {
        let t = self.tally.borrow();
        Some(t.rows_decision + t.rows_rollout + t.rows_leaf)
    }

    fn decide(&self, input: &BotInput) -> Move {
        let k = &self.knobs;
        let net = &*self.net;
        let record = read_history(input.view, input.history)
            .unwrap_or_else(|e| panic!("lookahead-v1 can't read its seat's history: {e}"));
        let log = TurnLog::read(input.history);
        let position = Position::from_input(input, &record, log);
        let obs = observe(&position, net.clock, net.graph, k.cap);
        let legal = legal_main(input.options);
        let y = net.trunk(&[&obs]);
        let z = net.main_logits(&y, &legal);
        let mut tally = self.tally.borrow_mut();
        tally.rows_decision += 1;
        let mut sampler = (k.pick == Pick::Sample).then(|| Rng::from_seed(input.seed));
        let main0 = match (k.pick, &mut sampler) {
            (Pick::WeighEnds, _) => weigh_ends(&z, &legal),
            (_, Some(rng)) => sample_index(&z, rng.next(), Some(&legal)),
            _ => argmax(&z, Some(&legal)),
        };
        let za0 = net.amount_logits(&y, main0);
        let a0 = match &mut sampler {
            Some(rng) => sample_index(&za0, rng.next(), None),
            None => argmax(&za0, None),
        };
        let view = input.view;
        let me = view.active;
        let mut owner = [0; 42];
        let mut armies = [0; 42];
        for (t, tv) in view.territories.iter().enumerate() {
            owner[t] = tv.owner;
            armies[t] = tv.armies;
        }
        let first = decode(main0, a0, input.options, me, &owner, &armies);

        let kind = kind_of(input.options);
        if !k.kinds[kind] {
            return first;
        }
        let lp_main = log_softmax(&z, Some(&legal));
        let lp_a0 = log_softmax(&za0, None);
        let p_first = (lp_main[main0] + lp_a0[a0]).exp();
        let legal_count = legal.iter().filter(|&&l| l).count();
        let forced = legal_count == 1 && amount_buckets(main0) == 1;
        if forced || p_first >= k.skip_mass {
            tally.skipped[kind] += 1;
            return first;
        }
        if k.turn_searches > 0 && acts_this_turn(input.history) >= k.turn_searches {
            tally.late[kind] += 1;
            return first;
        }

        // The candidates, as (main, amount) beside their moves: the first choice, then the most
        // likely of the grid of the K most likely main choices by their K most likely amounts, or
        // the next most likely main choices, each at its own most likely amount.
        let mut cells: Vec<(f64, usize, usize)> = Vec::new(); // (joint log-probability, main, amount)
        match k.candidates {
            Candidates::Ideas => {
                cells.push((f64::INFINITY, main0, a0));
                cells.extend(
                    candidates::ideas(net, &y, &z, &legal, main0, k.k)
                        .into_iter()
                        .map(|(m, a)| (0.0, m, a)),
                );
            }
            Candidates::Grid => {
                let mut mains = vec![main0];
                mains.extend(top(&z, |i| legal[i] && i != main0, k.k - 1));
                for (mi, &m) in mains.iter().enumerate() {
                    let za = if m == main0 {
                        za0.clone()
                    } else {
                        net.amount_logits(&y, m)
                    };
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
                // The first cell is the pick's main choice with its most likely amount: under a
                // sampled pick the first choice's amount may be another, so the first candidate is
                // the move played.
                cells.sort_by(|x, y| y.0.total_cmp(&x.0));
                cells.truncate(k.k);
            }
        }
        #[cfg(test)]
        candidates::LAST_MAINS.with(|l| *l.borrow_mut() = cells.iter().map(|c| c.1).collect());
        let mut candidates: Vec<Move> = vec![first];
        candidates.extend(
            cells
                .iter()
                .skip(1)
                .map(|&(_, m, a)| decode(m, a, input.options, me, &owner, &armies)),
        );

        if k.tree > 1 {
            return tree::search(self, input, &record, log, &candidates, kind, &mut tally);
        }

        // Each candidate is a line of the searcher's own moves: its one move, or under
        // `"placement":"plan"` a whole placement, the rows that built it counted with the search's.
        let planned = placement::plans(k, net, input, &record, log, &z, &legal, first);
        let whole = planned.is_some();
        let (lines, plan_rows) =
            planned.unwrap_or_else(|| (candidates.iter().map(|&mv| vec![mv]).collect(), 0));
        tally.rows_decision += plan_rows;
        let candidates: Vec<Move> = lines.iter().map(|line| line[0]).collect();

        // The rollouts, every copy of every candidate side by side; the bound of rows counts every
        // round of a decision together.
        let mut spent = plan_rows;
        let Some(Round { means, won }) =
            self.rollouts(input, &record, log, &lines, &mut spent, &mut *tally)
        else {
            tally.given_up[kind] += 1;
            return first;
        };
        let best = (0..means.len()).fold(0, |b, i| if means[i] > means[b] { i } else { b });
        tally.searched[kind] += 1;
        if k.finish != Finish::Off {
            // A candidate that won the game in every rollout is played, the first choice first.
            if let Some(c) = won.iter().position(|&w| w) {
                if candidates[c] != first {
                    tally.overruled[kind] += 1;
                }
                return candidates[c];
            }
        }
        let winner = if means[best] > means[0] + k.margin && candidates[best] != candidates[0] {
            best
        } else {
            0
        };
        let mut played = candidates[winner];
        if k.amounts && !whole {
            // The winning idea's other sizes, each against the winner by the same margin.
            let (_, m, a) = cells[winner];
            let mut sizes: Vec<Vec<Move>> = Vec::new();
            for a in candidates::other_amounts(m, if winner == 0 { a0 } else { a }) {
                let mv = decode(m, a, input.options, me, &owner, &armies);
                if !candidates.contains(&mv) && !sizes.contains(&vec![mv]) {
                    sizes.push(vec![mv]);
                }
            }
            if !sizes.is_empty() {
                let Some(Round { means: more, .. }) =
                    self.rollouts(input, &record, log, &sizes, &mut spent, &mut *tally)
                else {
                    tally.searched[kind] -= 1;
                    tally.given_up[kind] += 1;
                    return first;
                };
                let top_size =
                    (0..more.len()).fold(0, |b, i| if more[i] > more[b] { i } else { b });
                if more[top_size] > means[winner] + k.margin {
                    played = sizes[top_size][0];
                }
            }
        }
        if played != first {
            tally.overruled[kind] += 1;
        }
        played
    }
}

impl LookaheadV1 {
    /// What R copies of each line found, or `None` once the search's bound of rows is passed with
    /// a copy still unscored. A line is the searcher's own moves a copy starts with.
    fn rollouts(
        &self,
        input: &BotInput,
        record: &PublicRecord,
        log: TurnLog,
        lines: &[Vec<Move>],
        spent: &mut u64,
        tally: &mut Tally,
    ) -> Option<Round> {
        let k = &self.knobs;
        let net = &*self.net;
        let view = input.view;
        let seat = input.seat;
        let turn0 = view.turn;
        let mut copies: Vec<Copy> = Vec::with_capacity(lines.len() * k.r);
        for r in 0..k.r {
            let hidden = sample_hidden(
                view,
                record,
                &mut Rng::from_seed(&format!("{}|hidden|{r}", input.seed)),
            );
            let world = build_world(view, record, &hidden, &format!("{}|dice|{r}", input.seed));
            for (c, line) in lines.iter().enumerate() {
                let mut game = world;
                let mut log = log;
                for &mv in line {
                    game.apply_with(seat, mv, &mut log).unwrap_or_else(|e| {
                        panic!("lookahead-v1's candidate {mv:?} is illegal: {e}")
                    });
                }
                copies.push(Copy {
                    game,
                    log,
                    rng: Rng::from_seed(&format!("{}|play|{r}", input.seed)),
                    candidate: c,
                    score: None,
                    won: false,
                    own_turns: 0,
                    own_turn: turn0,
                });
            }
        }
        let size = TOKENS * net.width;
        loop {
            let mut acting: Vec<(usize, Options)> = Vec::new();
            let mut leaves: Vec<usize> = Vec::new();
            for (i, c) in copies.iter_mut().enumerate() {
                if c.score.is_some() {
                    continue;
                }
                if let Some(s) = real_score(&c.game, seat, k.cap) {
                    c.score = Some(s);
                    c.won = c.game.phase == Phase::GameOver && c.game.winner == Some(seat);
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
            if k.search_rows > 0 && *spent >= k.search_rows {
                return None;
            }
            *spent += (leaves.len() + acting.len()) as u64;
            // Leaves first, then the seats to move: one batch through the trunk.
            let leaf_options: Vec<Options> = leaves
                .iter()
                .map(|&i| {
                    copies[i]
                        .game
                        .options(copies[i].game.active)
                        .expect("a leaf has a seat to move")
                })
                .collect();
            let mut observations: Vec<Observation> =
                Vec::with_capacity(leaves.len() + acting.len());
            for (j, &i) in leaves.iter().enumerate() {
                let c = &copies[i];
                observations.push(observe(
                    &Position::from_world(&c.game, &leaf_options[j], c.log),
                    net.clock,
                    net.graph,
                    k.cap,
                ));
            }
            for (i, options) in &acting {
                let c = &copies[*i];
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
                let g = &copies[i].game;
                let order = g.turn_order();
                let at = |s: Seat| order.iter().position(|&x| x == s).unwrap();
                let slot = (at(seat) + order.len() - at(g.active)) % order.len();
                let value = net.values(&ys[j * size..(j + 1) * size])[slot];
                copies[i].score = Some(if k.finish == Finish::Clamp {
                    value.clamp(-1.0, 1.0)
                } else {
                    value
                });
            }
            for (n, (i, options)) in acting.iter().enumerate() {
                let y = &ys[(leaves.len() + n) * size..(leaves.len() + n + 1) * size];
                let c = &mut copies[*i];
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

        if k.finish == Finish::Top {
            let top = copies
                .iter()
                .filter_map(|c| c.score)
                .fold(1.0f32, f32::max);
            for c in copies.iter_mut().filter(|c| c.won) {
                c.score = Some(top);
            }
        }
        let mut means = vec![0.0f32; lines.len()];
        for c in &copies {
            means[c.candidate] += c.score.expect("every copy is scored");
        }
        for m in means.iter_mut() {
            *m /= k.r as f32;
        }
        let won = (0..lines.len())
            .map(|c| copies.iter().all(|x| x.candidate != c || x.won))
            .collect();
        Some(Round { means, won })
    }
}
