//! Whole placements (`"placement":"plan"`): placing is deterministic, so at a searched placement the
//! candidates are complete placements of every army left, each judged as the board it makes. The
//! first is the raw net's own placement from here; the rest put every army on one of the net's
//! next most likely territories. The bot plays a plan's first territory with every army the plan
//! puts there, and plans again at its next placement.

use super::{top, Knobs};
use crate::bot::BotInput;
use crate::engine::{Game, Move, Options, Territory};
use crate::net::actions::{decode, legal_main, PLACE, TRADE};
use crate::net::argmax;
use crate::net::network::Net;
use crate::net::observe::{observe, Position, TurnLog};
use crate::rng::Rng;
use crate::sim::{build_world, sample_hidden, PublicRecord};

/// How the search treats a placement.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Placement {
    /// Each placement a decision of its own, its candidates single moves.
    Step,
    /// Each candidate a whole placement of the armies left.
    Plan,
}

impl Placement {
    pub fn parse(s: &str) -> Option<Placement> {
        match s {
            "step" => Some(Placement::Step),
            "plan" => Some(Placement::Plan),
            _ => None,
        }
    }
}

/// Adds `armies` on `territory` to a plan, one move a territory, in the order first placed.
fn add(plan: &mut Vec<Move>, territory: Territory, armies: i32) {
    for mv in plan.iter_mut() {
        if let Move::Place {
            territory: t,
            armies: a,
        } = mv
        {
            if *t == territory {
                *a += armies;
                return;
            }
        }
    }
    plan.push(Move::Place { territory, armies });
}

/// The candidate plans at a searched placement whose first choice is `first`, and the rows of the
/// net building them cost; `None` where the decision isn't a placement under `"placement":"plan"`.
#[allow(clippy::too_many_arguments)]
pub(super) fn plans(
    k: &Knobs,
    net: &Net,
    input: &BotInput,
    record: &PublicRecord,
    log: TurnLog,
    z: &[f32],
    legal: &[bool],
    first: Move,
) -> Option<(Vec<Vec<Move>>, u64)> {
    let Options::Reinforce(r) = input.options else {
        return None;
    };
    if k.placement != Placement::Plan || !r.may_place || !matches!(first, Move::Place { .. }) {
        return None;
    }
    let left = r.armies_to_place;
    let seat = input.seat;
    // The raw net's placement, played out in one world: placing reads nothing hidden.
    let hidden = sample_hidden(
        input.view,
        record,
        &mut Rng::from_seed(&format!("{}|hidden|0", input.seed)),
    );
    let mut game: Game = build_world(
        input.view,
        record,
        &hidden,
        &format!("{}|dice|0", input.seed),
    );
    let mut log = log;
    let mut raw: Vec<Move> = Vec::new();
    let mut rows = 0u64;
    let mut mv = first;
    loop {
        let Move::Place { territory, armies } = mv else {
            break;
        };
        game.apply_with(seat, mv, &mut log)
            .unwrap_or_else(|e| panic!("lookahead-v1's planned placement {mv:?} is illegal: {e}"));
        add(&mut raw, territory, armies);
        if game.active != seat {
            break;
        }
        let Some(options) = game.options(seat) else {
            break;
        };
        let Options::Reinforce(ro) = &options else {
            break;
        };
        if !ro.may_place || ro.armies_to_place == 0 {
            break;
        }
        let mut legal = legal_main(&options);
        legal[TRADE] = false;
        let obs = observe(
            &Position::from_world(&game, &options, log),
            net.clock,
            net.graph,
            k.cap,
        );
        let y = net.trunk(&[&obs]);
        rows += 1;
        let z = net.main_logits(&y, &legal);
        let main = argmax(&z, Some(&legal));
        let amount = argmax(&net.amount_logits(&y, main), None);
        mv = decode(main, amount, &options, seat, &game.owner, &game.armies);
    }
    let mut plans = vec![raw];
    for main in top(z, |i| legal[i] && i < TRADE, k.k) {
        if plans.len() >= k.k {
            break;
        }
        let plan = vec![Move::Place {
            territory: (main - PLACE) as Territory,
            armies: left,
        }];
        if !plans.contains(&plan) {
            plans.push(plan);
        }
    }
    Some((plans, rows))
}
