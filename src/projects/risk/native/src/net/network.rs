//! net-v1's network (`bots/net-v1/network.ts`, the trainer's `gpu/riskgpu/selfplay/net.py`) in
//! float32, over a batch of positions.
//!
//! Every sum runs in one order fixed here, so a `wasm32` build gives the native build's bits: a
//! linear layer's output starts from its bias and adds its inputs in index order; a mean, a
//! variance and a softmax add their entries in order. The parallelism is across outputs and tokens,
//! in explicit lanes of `LANES` outputs, never a split of one sum, and a product and a sum are
//! never fused into one rounding (Rust never contracts them unasked). `exp` is `fast_exp`, made of
//! adds, multiplies and bit operations only.

use super::actions::{
    amount_buckets, ATTACK, EDGES, END_ATTACK, END_TURN, FORTIFY, MAIN, OCCUPY, PLACE, TRADE,
};
use super::observe::{
    Observation, CLOCK, GLOBAL, GRAPH_GLOBAL, GRAPH_NODE, GRAPH_SLOT, NODE, SEATS, SLOT,
};
use super::weights::NetWeights;
use crate::map::{ADJACENT, TERRITORY_COUNT};
use std::collections::HashSet;

const COUNT: usize = TERRITORY_COUNT;
/// Tokens a position has: its territories, its seat slots and the global token.
pub const TOKENS: usize = COUNT + SEATS + 1;
const KEY: usize = 64;
const EPS: f32 = 1e-5;
/// Outputs a linear layer computes side by side.
const LANES: usize = 8;
/// Tokens a linear layer takes through each block of outputs at once.
const ROWS: usize = 4;

/// A linear layer, its weight stored a block of `LANES` outputs at a time, each block input-major,
/// with the outputs padded to whole lanes.
pub struct Linear {
    pub inputs: usize,
    pub outputs: usize,
    /// `[outputs / LANES][inputs][LANES]`: `w[(b * inputs + q) * LANES + k]` is PyTorch's
    /// `weight[b * LANES + k, q]`.
    w: Vec<f32>,
    /// `[padded outputs]`.
    bias: Vec<f32>,
}

struct Norm {
    weight: Vec<f32>,
    bias: Vec<f32>,
}

struct Block {
    ln1: Norm,
    qkv: Linear,
    out: Linear,
    ln2: Norm,
    ff1: Linear,
    ff2: Linear,
    border: Vec<f32>,
}

pub struct Net {
    pub width: usize,
    pub heads: usize,
    pub clock: bool,
    pub graph: bool,
    node_in: Linear,
    slot_in: Linear,
    glob_in: Linear,
    identity: Vec<f32>,
    blocks: Vec<Block>,
    ln: Norm,
    place: Linear,
    glob_out: Linear,
    attack_src: Linear,
    attack_dst: Linear,
    edge_bias: Vec<f32>,
    fortify_src: Linear,
    fortify_dst: Linear,
    value: Linear,
    place_amount: Linear,
    attack_amount: Linear,
    fortify_amount: Linear,
}

struct Reader<'a> {
    w: &'a NetWeights,
    used: HashSet<&'a str>,
}

impl<'a> Reader<'a> {
    fn tensor(&mut self, name: &str, size: usize) -> Result<Vec<f32>, String> {
        let (key, t) = self
            .w
            .tensors
            .get_key_value(name)
            .ok_or_else(|| format!("the weights have no \"{name}\""))?;
        if t.len() != size {
            return Err(format!("\"{name}\" has {} weights, not {size}", t.len()));
        }
        self.used.insert(key.as_str());
        Ok(t.clone())
    }

    fn linear(&mut self, name: &str, inputs: usize, outputs: usize) -> Result<Linear, String> {
        let weight = self.tensor(&format!("{name}.weight"), inputs * outputs)?;
        let bias = self.tensor(&format!("{name}.bias"), outputs)?;
        let padded = outputs.div_ceil(LANES) * LANES;
        let mut w = vec![0.0; inputs * padded];
        for o in 0..outputs {
            let (b, k) = (o / LANES, o % LANES);
            for q in 0..inputs {
                w[(b * inputs + q) * LANES + k] = weight[o * inputs + q];
            }
        }
        let mut b = vec![0.0; padded];
        b[..outputs].copy_from_slice(&bias);
        Ok(Linear {
            inputs,
            outputs,
            w,
            bias: b,
        })
    }

    fn norm(&mut self, name: &str, width: usize) -> Result<Norm, String> {
        Ok(Norm {
            weight: self.tensor(&format!("{name}.weight"), width)?,
            bias: self.tensor(&format!("{name}.bias"), width)?,
        })
    }
}

impl Net {
    /// The network of a weight set, every tensor checked against the shape its name has, and
    /// every tensor of the set read.
    pub fn load(weights: &NetWeights) -> Result<Net, String> {
        let mut r = Reader {
            w: weights,
            used: HashSet::new(),
        };
        let (width, heads, ff) = (weights.width, weights.heads, weights.ff);
        if width % heads != 0 || (width / heads) % LANES != 0 {
            return Err(format!(
                "width {width} doesn't split into {heads} heads of whole lanes"
            ));
        }
        let (clock, graph) = (weights.clock, weights.graph);
        let node = if graph { NODE + GRAPH_NODE } else { NODE };
        let slot = if graph { SLOT + GRAPH_SLOT } else { SLOT };
        let glob = GLOBAL + if clock { CLOCK } else { 0 } + if graph { GRAPH_GLOBAL } else { 0 };
        let mut blocks = Vec::new();
        for i in 0..weights.layers {
            blocks.push(Block {
                ln1: r.norm(&format!("blocks.{i}.ln1"), width)?,
                qkv: r.linear(&format!("blocks.{i}.qkv"), width, 3 * width)?,
                out: r.linear(&format!("blocks.{i}.out"), width, width)?,
                ln2: r.norm(&format!("blocks.{i}.ln2"), width)?,
                ff1: r.linear(&format!("blocks.{i}.ff1"), width, ff)?,
                ff2: r.linear(&format!("blocks.{i}.ff2"), ff, width)?,
                border: r.tensor(&format!("blocks.{i}.border"), heads)?,
            });
        }
        let net = Net {
            width,
            heads,
            clock,
            graph,
            node_in: r.linear("node_in", node, width)?,
            slot_in: r.linear("slot_in", slot, width)?,
            glob_in: r.linear("glob_in", glob, width)?,
            identity: r.tensor("identity", TOKENS * width)?,
            blocks,
            ln: r.norm("ln", width)?,
            place: r.linear("place", width, 1)?,
            glob_out: r.linear("glob_out", width, 6)?,
            attack_src: r.linear("attack_src", width, KEY)?,
            attack_dst: r.linear("attack_dst", width, KEY)?,
            edge_bias: r.tensor("edge_bias", EDGES.len())?,
            fortify_src: r.linear("fortify_src", width, KEY)?,
            fortify_dst: r.linear("fortify_dst", width, KEY)?,
            value: r.linear("value", width, 1)?,
            place_amount: r.linear("place_amount", width, 3)?,
            attack_amount: r.linear("attack_amount", 2 * width, 3)?,
            fortify_amount: r.linear("fortify_amount", 2 * width, 3)?,
        };
        // The auxiliary head is training's alone: checked, not kept.
        r.linear("aux", width, 1)?;
        let unknown: Vec<_> = weights
            .tensors
            .keys()
            .filter(|k| !r.used.contains(k.as_str()))
            .cloned()
            .collect();
        if !unknown.is_empty() {
            return Err(format!(
                "the net doesn't know the weights {}",
                unknown.join(", ")
            ));
        }
        Ok(net)
    }

    /// The widths of the observation this net reads: (node, slot, global).
    pub fn inputs(&self) -> (usize, usize, usize) {
        (
            self.node_in.inputs,
            self.slot_in.inputs,
            self.glob_in.inputs,
        )
    }

    /// Multiply-adds a position's trunk and value head cost (`trunk` and `values`; the policy's
    /// heads add a few percent where their choices are legal).
    pub fn trunk_work(&self) -> u64 {
        let w = self.width as u64;
        let t = TOKENS as u64;
        let mut n = COUNT as u64 * self.node_in.inputs as u64 * w
            + SEATS as u64 * self.slot_in.inputs as u64 * w
            + self.glob_in.inputs as u64 * w;
        for b in &self.blocks {
            n += t * (b.qkv.inputs * b.qkv.outputs + b.out.inputs * b.out.outputs) as u64;
            n += t * (b.ff1.inputs * b.ff1.outputs + b.ff2.inputs * b.ff2.outputs) as u64;
            n += 2 * t * t * w; // scores and the weighted sum, every head
        }
        n + SEATS as u64 * w
    }

    /// The trunk of every position: `[n × TOKENS × width]`, territories, then slots, then the global
    /// token, after the last norm.
    pub fn trunk(&self, obs: &[&Observation]) -> Vec<f32> {
        let w = self.width;
        let n = obs.len();
        let (node_w, slot_w, glob_w) = self.inputs();
        let mut node = Vec::with_capacity(n * COUNT * node_w);
        let mut slot = Vec::with_capacity(n * SEATS * slot_w);
        let mut glob = Vec::with_capacity(n * glob_w);
        for o in obs {
            assert!(
                o.node.len() == COUNT * node_w
                    && o.slot.len() == SEATS * slot_w
                    && o.glob.len() == glob_w,
                "the observation isn't the one this net reads"
            );
            node.extend_from_slice(&o.node);
            slot.extend_from_slice(&o.slot);
            glob.extend_from_slice(&o.glob);
        }
        let mut tn = vec![0.0; n * COUNT * w];
        let mut ts = vec![0.0; n * SEATS * w];
        let mut tg = vec![0.0; n * w];
        linear(&self.node_in, &node, n * COUNT, &mut tn);
        linear(&self.slot_in, &slot, n * SEATS, &mut ts);
        linear(&self.glob_in, &glob, n, &mut tg);
        let rows = n * TOKENS;
        let mut x = vec![0.0f32; rows * w];
        for p in 0..n {
            let at = p * TOKENS * w;
            x[at..at + COUNT * w].copy_from_slice(&tn[p * COUNT * w..(p + 1) * COUNT * w]);
            x[at + COUNT * w..at + (COUNT + SEATS) * w]
                .copy_from_slice(&ts[p * SEATS * w..(p + 1) * SEATS * w]);
            x[at + (TOKENS - 1) * w..at + TOKENS * w].copy_from_slice(&tg[p * w..(p + 1) * w]);
            for (xi, id) in x[at..at + TOKENS * w].iter_mut().zip(&self.identity) {
                *xi += id;
            }
        }

        let ff = self.blocks.first().map_or(0, |b| b.ff1.outputs);
        let mut h = vec![0.0f32; rows * w];
        let mut qkv = vec![0.0f32; rows * 3 * w];
        let mut attended = vec![0.0f32; rows * w];
        let mut projected = vec![0.0f32; rows * w];
        let mut hidden = vec![0.0f32; rows * ff];
        for block in &self.blocks {
            layer_norm(&block.ln1, &x, &mut h, w);
            linear(&block.qkv, &h, rows, &mut qkv);
            for p in 0..n {
                let span = p * TOKENS..(p + 1) * TOKENS;
                attention(
                    &qkv[span.start * 3 * w..span.end * 3 * w],
                    &mut attended[span.start * w..span.end * w],
                    w,
                    self.heads,
                    &block.border,
                );
            }
            linear(&block.out, &attended, rows, &mut projected);
            for (xi, pi) in x.iter_mut().zip(&projected) {
                *xi += pi;
            }
            layer_norm(&block.ln2, &x, &mut h, w);
            linear(&block.ff1, &h, rows, &mut hidden);
            for v in hidden.iter_mut() {
                if *v < 0.0 {
                    *v = 0.0;
                }
            }
            linear(&block.ff2, &hidden, rows, &mut projected);
            for (xi, pi) in x.iter_mut().zip(&projected) {
                *xi += pi;
            }
        }
        let mut y = vec![0.0f32; rows * w];
        layer_norm(&self.ln, &x, &mut y, w);
        y
    }

    /// The value vector of one position's trunk `y` (`[TOKENS × width]`): each slot's expected final
    /// score, read from its slot token.
    pub fn values(&self, y: &[f32]) -> [f32; SEATS] {
        let w = self.width;
        let mut out = [0.0; SEATS];
        for (k, v) in out.iter_mut().enumerate() {
            *v = dense(&self.value, &y[(COUNT + k) * w..(COUNT + k + 1) * w])[0];
        }
        out
    }

    /// The main logits of one position's trunk, `-inf` where `legal` says no: a place logit per
    /// territory, an attack logit per border and a fortify logit per pair (the scaled dot product of
    /// the source's and the target's projections), the rest from the global token.
    pub fn main_logits(&self, y: &[f32], legal: &[bool]) -> Vec<f32> {
        let w = self.width;
        let mut z = vec![f32::NEG_INFINITY; MAIN];
        let one = dense(&self.glob_out, &y[(TOKENS - 1) * w..TOKENS * w]);
        for (choice, k) in [
            (TRADE, 0),
            (END_ATTACK, 1),
            (OCCUPY, 2),
            (OCCUPY + 1, 3),
            (OCCUPY + 2, 4),
            (END_TURN, 5),
        ] {
            if legal[choice] {
                z[choice] = one[k];
            }
        }
        for t in 0..COUNT {
            if legal[PLACE + t] {
                z[PLACE + t] = dense(&self.place, &y[t * w..(t + 1) * w])[0];
            }
        }
        if legal[ATTACK..END_ATTACK].iter().any(|&l| l) {
            let src = self.project(&self.attack_src, y);
            let dst = self.project(&self.attack_dst, y);
            for (e, &(from, to)) in EDGES.iter().enumerate() {
                if legal[ATTACK + e] {
                    let d = dot(
                        &src[from * KEY..(from + 1) * KEY],
                        &dst[to * KEY..(to + 1) * KEY],
                    );
                    z[ATTACK + e] = d / 8.0 + self.edge_bias[e];
                }
            }
        }
        if legal[FORTIFY..END_TURN].iter().any(|&l| l) {
            let src = self.project(&self.fortify_src, y);
            let dst = self.project(&self.fortify_dst, y);
            for p in 0..COUNT * COUNT {
                if legal[FORTIFY + p] {
                    let (from, to) = (p / COUNT, p % COUNT);
                    z[FORTIFY + p] = dot(
                        &src[from * KEY..(from + 1) * KEY],
                        &dst[to * KEY..(to + 1) * KEY],
                    ) / 8.0;
                }
            }
        }
        z
    }

    /// Each territory token's projection by `l`, `[COUNT × KEY]`.
    fn project(&self, l: &Linear, y: &[f32]) -> Vec<f32> {
        let mut out = vec![0.0; COUNT * KEY];
        linear(l, &y[..COUNT * self.width], COUNT, &mut out);
        out
    }

    /// The amount logits of the main choice's buckets, read from the chosen territories' tokens;
    /// one zero for a choice without an amount.
    pub fn amount_logits(&self, y: &[f32], main: usize) -> Vec<f32> {
        let w = self.width;
        let buckets = amount_buckets(main);
        if buckets == 1 {
            return vec![0.0];
        }
        if main < TRADE {
            return dense(&self.place_amount, &y[main * w..(main + 1) * w])[..3].to_vec();
        }
        let (from, to, l) = if main < END_ATTACK {
            let (f, t) = EDGES[main - ATTACK];
            (f, t, &self.attack_amount)
        } else {
            let p = main - FORTIFY;
            (p / COUNT, p % COUNT, &self.fortify_amount)
        };
        let mut pair = Vec::with_capacity(2 * w);
        pair.extend_from_slice(&y[from * w..(from + 1) * w]);
        pair.extend_from_slice(&y[to * w..(to + 1) * w]);
        dense(l, &pair)[..buckets].to_vec()
    }
}

/// `out[r, o] = bias[o] + Σ_q x[r, q] · weight[o, q]`, the sum in `q`'s order, for `rows` rows of
/// `l.inputs` each; `out`'s rows are `l.outputs` wide.
pub fn linear(l: &Linear, x: &[f32], rows: usize, out: &mut [f32]) {
    #[cfg(target_arch = "x86_64")]
    if *AVX2 {
        // SAFETY: the CPU has AVX2, checked once at run time.
        return unsafe { linear_avx2(l, x, rows, out) };
    }
    #[cfg(target_arch = "wasm32")]
    // SAFETY: a WebAssembly engine without SIMD refuses the module at load; every engine the
    // build runs on has it.
    return unsafe { linear_simd128(l, x, rows, out) };
    #[cfg(not(target_arch = "wasm32"))]
    linear_lanes(l, x, rows, out)
}

/// The kernel alone is built with WebAssembly's SIMD, never the whole crate: built crate-wide, it
/// changed what integer code computed (a seat's reinforcements, from a mask of its territories), so
/// only the code whose bits the wasm build is held to gets it.
#[cfg(target_arch = "wasm32")]
#[target_feature(enable = "simd128")]
unsafe fn linear_simd128(l: &Linear, x: &[f32], rows: usize, out: &mut [f32]) {
    linear_lanes(l, x, rows, out)
}

/// Whether this CPU has AVX2, so the lanes run eight to a register rather than four. The bits are
/// the same either way: each output is still its own sum, in the same order.
#[cfg(target_arch = "x86_64")]
static AVX2: std::sync::LazyLock<bool> =
    std::sync::LazyLock::new(|| is_x86_feature_detected!("avx2"));

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn linear_avx2(l: &Linear, x: &[f32], rows: usize, out: &mut [f32]) {
    linear_lanes(l, x, rows, out)
}

#[inline(always)]
fn linear_lanes(l: &Linear, x: &[f32], rows: usize, out: &mut [f32]) {
    let (inputs, outputs) = (l.inputs, l.outputs);
    assert!(x.len() >= rows * inputs && out.len() >= rows * outputs);
    for (b, wb) in l.w.chunks_exact(inputs * LANES).enumerate() {
        let ob = b * LANES;
        let bias: [f32; LANES] = l.bias[ob..ob + LANES].try_into().unwrap();
        let keep = LANES.min(outputs - ob);
        let mut r = 0;
        while r + ROWS <= rows {
            let x0 = &x[r * inputs..(r + 1) * inputs];
            let x1 = &x[(r + 1) * inputs..(r + 2) * inputs];
            let x2 = &x[(r + 2) * inputs..(r + 3) * inputs];
            let x3 = &x[(r + 3) * inputs..(r + 4) * inputs];
            let (mut a0, mut a1, mut a2, mut a3) = (bias, bias, bias, bias);
            for ((((w, &v0), &v1), &v2), &v3) in wb
                .as_chunks::<LANES>()
                .0
                .iter()
                .zip(x0)
                .zip(x1)
                .zip(x2)
                .zip(x3)
            {
                for k in 0..LANES {
                    a0[k] += v0 * w[k];
                    a1[k] += v1 * w[k];
                    a2[k] += v2 * w[k];
                    a3[k] += v3 * w[k];
                }
            }
            for (i, a) in [a0, a1, a2, a3].iter().enumerate() {
                out[(r + i) * outputs + ob..(r + i) * outputs + ob + keep]
                    .copy_from_slice(&a[..keep]);
            }
            r += ROWS;
        }
        while r < rows {
            let mut a = bias;
            for (w, &v) in wb
                .as_chunks::<LANES>()
                .0
                .iter()
                .zip(&x[r * inputs..(r + 1) * inputs])
            {
                for k in 0..LANES {
                    a[k] += v * w[k];
                }
            }
            out[r * outputs + ob..r * outputs + ob + keep].copy_from_slice(&a[..keep]);
            r += 1;
        }
    }
}

/// One row through `l`, its outputs padded to whole lanes.
fn dense(l: &Linear, x: &[f32]) -> Vec<f32> {
    let mut out = vec![0.0; l.outputs];
    linear(l, x, 1, &mut out);
    out
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut s = 0.0f32;
    for (x, y) in a.iter().zip(b) {
        s += x * y;
    }
    s
}

/// Layer norm of each of `x`'s `width`-wide tokens into `out`.
fn layer_norm(n: &Norm, x: &[f32], out: &mut [f32], width: usize) {
    for (xs, os) in x.chunks_exact(width).zip(out.chunks_exact_mut(width)) {
        let mut sum = 0.0f32;
        for &v in xs {
            sum += v;
        }
        let mean = sum / width as f32;
        let mut sq = 0.0f32;
        for &v in xs {
            let d = v - mean;
            sq += d * d;
        }
        let inv = 1.0 / (sq / width as f32 + EPS).sqrt();
        for i in 0..width {
            os[i] = (xs[i] - mean) * inv * n.weight[i] + n.bias[i];
        }
    }
}

/// One position's attention, every head: `qkv` its tokens' queries, keys and values
/// (`[TOKENS × 3 width]`), `out` the attended values (`[TOKENS × width]`). A territory attending
/// to a territory it borders adds its head's `border` to the score.
fn attention(qkv: &[f32], out: &mut [f32], w: usize, heads: usize, border: &[f32]) {
    let hd = w / heads;
    let scale = 1.0 / (hd as f32).sqrt();
    // Keys transposed per head, `[hd × KEYS_PADDED]`, so a query's scores against a lane of keys
    // are computed side by side, each its own sum in the head's dimension order.
    const PADDED: usize = TOKENS.div_ceil(LANES) * LANES;
    let mut kt = vec![0.0f32; hd * PADDED];
    let mut scores = [0.0f32; PADDED];
    for (head, &b) in border.iter().enumerate().take(heads) {
        let off = head * hd;
        for j in 0..TOKENS {
            for d in 0..hd {
                kt[d * PADDED + j] = qkv[j * 3 * w + w + off + d];
            }
        }
        for i in 0..TOKENS {
            let q = &qkv[i * 3 * w + off..i * 3 * w + off + hd];
            for jb in (0..PADDED).step_by(LANES) {
                let mut acc = [0.0f32; LANES];
                for (d, &qd) in q.iter().enumerate() {
                    let k: &[f32; LANES] = kt[d * PADDED + jb..d * PADDED + jb + LANES]
                        .try_into()
                        .unwrap();
                    for lane in 0..LANES {
                        acc[lane] += qd * k[lane];
                    }
                }
                scores[jb..jb + LANES].copy_from_slice(&acc);
            }
            let adjacent = if i < COUNT { ADJACENT[i] } else { 0 };
            let mut max = f32::NEG_INFINITY;
            for (j, s) in scores[..TOKENS].iter_mut().enumerate() {
                let bias = if j < COUNT && adjacent >> j & 1 == 1 {
                    b
                } else {
                    0.0
                };
                *s = *s * scale + bias;
                if *s > max {
                    max = *s;
                }
            }
            let mut sum = 0.0f32;
            for s in scores[..TOKENS].iter_mut() {
                *s = fast_exp(*s - max);
                sum += *s;
            }
            let a = &mut out[i * w + off..i * w + off + hd];
            a.fill(0.0);
            for (j, &e) in scores[..TOKENS].iter().enumerate() {
                let p = e / sum;
                let v = &qkv[j * 3 * w + 2 * w + off..j * 3 * w + 2 * w + off + hd];
                for d in 0..hd {
                    a[d] += p * v[d];
                }
            }
        }
    }
}

/// `exp(x)` in float32 from adds, multiplies and bit operations alone, so every target computes
/// the same bits: Cody and Waite's reduction by ln 2 and Cephes's `expf` polynomial, within about
/// two units in the last place, and 0 below −87.
pub fn fast_exp(x: f32) -> f32 {
    const LOG2E: f32 = std::f32::consts::LOG2_E;
    const LN2_HI: f32 = 0.693_359_4;
    const LN2_LO: f32 = -2.121_944_4e-4;
    if x < -87.0 {
        return 0.0;
    }
    let x = if x > 88.0 { 88.0 } else { x };
    let n = (x * LOG2E + 0.5).floor();
    let r = x - n * LN2_HI;
    let r = r - n * LN2_LO;
    let r2 = r * r;
    let mut p = 1.987_569_1e-4f32;
    p = p * r + 1.398_199_9e-3;
    p = p * r + 8.333_452e-3;
    p = p * r + 4.166_579_6e-2;
    p = p * r + 1.666_666_5e-1;
    p = p * r + 0.5;
    let e = p * r2 + r + 1.0;
    let scale = f32::from_bits(((n as i32 + 127) as u32) << 23);
    e * scale
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fast_exp_is_close_to_exp() {
        let mut worst = 0.0f64;
        let mut x = -87.0f32;
        while x < 88.0 {
            let got = fast_exp(x) as f64;
            let want = (x as f64).exp();
            worst = worst.max(((got - want) / want).abs());
            x += 0.013;
        }
        assert!(worst < 3e-7, "relative error {worst}");
        assert_eq!(fast_exp(0.0), 1.0);
        assert_eq!(fast_exp(-100.0), 0.0);
    }
}
