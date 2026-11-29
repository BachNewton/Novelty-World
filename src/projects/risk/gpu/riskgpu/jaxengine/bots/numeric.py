"""The arithmetic the ported bots share: float64 as the PyTorch ports (and the TypeScript) compute,
integers in 32 bits, and the first-maximum searches their ties go by.

Every bot runs inside `jax.enable_x64(True)`, so it has float64 inside a computation traced
without it (the engine and the play loop stay in 32 bits); its moves come out as int32.
"""

import jax
import jax.numpy as jnp

I32 = jnp.int32
F64 = jnp.float64
NONE = 1 << 30


def arange(n: int) -> jnp.ndarray:
    return jnp.arange(n, dtype=I32)


def count(mask: jnp.ndarray, axis=-1) -> jnp.ndarray:
    return mask.sum(axis, dtype=I32)


def f64(x) -> jnp.ndarray:
    return jnp.asarray(x).astype(F64)


def div(numerator, denominator) -> jnp.ndarray:
    """`numerator / denominator`, correctly rounded as written: XLA turns a division by a constant
    into a product with its reciprocal and `(a / b) / c` into `a / (b * c)`, either of which can
    differ from the quotient in the last bit (and a GD near-tie then breaks the other way), so both
    sides are hidden from its rewrites behind a barrier."""
    numerator, denominator = jax.lax.optimization_barrier((f64(numerator), f64(denominator)))
    return numerator / denominator


def fround(x) -> jnp.ndarray:
    """`Math.fround`: a float32 round trip."""
    return f64(x).astype(jnp.float32).astype(F64)


def round_half_even(x: jnp.ndarray) -> jnp.ndarray:
    """`roundHalfEven` on float64, branch for branch: NaN takes the last branch and stays NaN."""
    floor = jnp.floor(x)
    fraction = x - floor
    even = jnp.remainder(floor, 2) == 0
    return jnp.where(fraction > 0.5, floor + 1, jnp.where(fraction < 0.5, floor, jnp.where(even, floor, floor + 1)))


def at(values: jnp.ndarray, index: jnp.ndarray) -> jnp.ndarray:
    """`values [B, N]` read at `index [B, ...]`, each row its own."""
    flat = index.reshape(index.shape[0], -1)
    return jnp.take_along_axis(values, flat, axis=1).reshape(index.shape)


def column(x: jnp.ndarray, like: jnp.ndarray) -> jnp.ndarray:
    """A per-game value `[B]` shaped to broadcast against `like [B, ...]`."""
    return x.reshape(-1, *([1] * (like.ndim - 1)))


def first_true(allowed: jnp.ndarray) -> tuple[jnp.ndarray, jnp.ndarray]:
    """The lowest true index along the last axis (0 where none) and whether there is one."""
    index = jnp.where(allowed, arange(allowed.shape[-1]), NONE).min(-1)
    found = index < NONE
    return jnp.where(found, index, 0), found


def first_max(score: jnp.ndarray, allowed: jnp.ndarray) -> tuple[jnp.ndarray, jnp.ndarray]:
    """The lowest index of the highest `score` among the `allowed` along the last axis, and whether
    any is allowed (index 0 where none)."""
    top = jnp.where(allowed, score, -jnp.inf).max(-1, keepdims=True)
    return first_true(allowed & (score == top))


def move(kind, x=0, y=0, z=0, w=0, *, batch: int) -> jnp.ndarray:
    """Moves `[B, 5]` int32 from fields that are numbers or `[B]`."""
    return jnp.stack([jnp.broadcast_to(jnp.asarray(v).astype(I32), (batch,)) for v in (kind, x, y, z, w)], 1)
