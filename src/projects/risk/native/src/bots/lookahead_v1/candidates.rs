//! How a searched decision's candidates are chosen, past the first choice (the raw net's move).

use super::top;
use crate::net::actions::amount_buckets;
use crate::net::argmax;
use crate::net::network::Net;

/// What the candidates are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Candidates {
    /// The most likely cells of the grid of the K most likely main choices by their K most likely
    /// amounts, by joint probability.
    Grid,
    /// K different main choices, the most likely legal ones, each at its own most likely amount.
    Ideas,
}

impl Candidates {
    pub fn parse(name: &str) -> Result<Candidates, String> {
        match name {
            "grid" => Ok(Candidates::Grid),
            "ideas" => Ok(Candidates::Ideas),
            _ => Err(format!("no candidates \"{name}\" (grid, ideas)")),
        }
    }
}

/// The candidates after the first, as (main, amount): K different main choices, the first's
/// excluded, each with its most likely amount.
pub(super) fn ideas(
    net: &Net,
    y: &[f32],
    z: &[f32],
    legal: &[bool],
    main0: usize,
    k: usize,
) -> Vec<(usize, usize)> {
    top(z, |i| legal[i] && i != main0, k - 1)
        .into_iter()
        .map(|m| (m, argmax(&net.amount_logits(y, m), None)))
        .collect()
}

/// The amounts of `main` other than `searched`, for the second round that settles the winning
/// idea's size.
pub(super) fn other_amounts(main: usize, searched: usize) -> Vec<usize> {
    (0..amount_buckets(main))
        .filter(|&a| a != searched)
        .collect()
}

#[cfg(test)]
thread_local! {
    /// The main choices of the last searched decision's first round, for the tests.
    pub(super) static LAST_MAINS: std::cell::RefCell<Vec<usize>> =
        const { std::cell::RefCell::new(Vec::new()) };
}
