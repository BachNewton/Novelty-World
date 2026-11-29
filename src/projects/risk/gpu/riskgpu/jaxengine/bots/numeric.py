"""The arithmetic the ported bots share: their floats, integers in 32 bits, and the first-maximum
searches their ties go by.

A bot is built for one float type and traced inside `precision`, which every helper here reads:

- **float64**, as the PyTorch ports (and the TypeScript) compute, so the moves are theirs bit for
  bit. The bot runs inside `jax.enable_x64(True)`, so it has float64 inside a computation traced
  without it (the engine and the play loop stay in 32 bits). A TPU emulates float64 in software.
- **float32**, every float in 32 bits and nothing in 64: the same play wherever its scores aren't
  near a tie, at a TPU's native speed.

Either way the moves come out as int32.
"""

import contextlib
from collections.abc import Iterator

import jax
import jax.numpy as jnp

I32 = jnp.int32
F64 = jnp.float64
NONE = 1 << 30
_REAL = [F64]


@contextlib.contextmanager
def precision(dtype) -> Iterator[None]:
    """Traces the bot inside it in `dtype` (float64 or float32)."""
    assert dtype in (jnp.float64, jnp.float32), dtype
    _REAL.append(dtype)
    try:
        with jax.enable_x64(True) if dtype == F64 else contextlib.nullcontext():
            yield
    finally:
        _REAL.pop()


def real_dtype():
    return _REAL[-1]


def exact() -> bool:
    """Whether the floats are the ports' float64."""
    return real_dtype() == F64


def arange(n: int) -> jnp.ndarray:
    return jnp.arange(n, dtype=I32)


def count(mask: jnp.ndarray, axis=-1) -> jnp.ndarray:
    return mask.sum(axis, dtype=I32)


def real(x) -> jnp.ndarray:
    return jnp.asarray(x).astype(real_dtype())


def div(numerator, denominator) -> jnp.ndarray:
    """`numerator / denominator`, in float64 correctly rounded as written: XLA turns a division by
    a constant into a product with its reciprocal and `(a / b) / c` into `a / (b * c)`, either of
    which can differ from the quotient in the last bit (and a GD near-tie then breaks the other
    way), so both sides are hidden from its rewrites behind a barrier."""
    numerator, denominator = real(numerator), real(denominator)
    if exact():
        numerator, denominator = jax.lax.optimization_barrier((numerator, denominator))
    return numerator / denominator


def fround(x) -> jnp.ndarray:
    """`Math.fround`: a float32 round trip."""
    return real(x).astype(jnp.float32).astype(real_dtype())


def round_half_even(x: jnp.ndarray) -> jnp.ndarray:
    """`roundHalfEven`, branch for branch: NaN takes the last branch and stays NaN."""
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
    lowest = -jnp.inf if jnp.issubdtype(score.dtype, jnp.floating) else jnp.iinfo(score.dtype).min
    top = jnp.where(allowed, score, lowest).max(-1, keepdims=True)
    return first_true(allowed & (score == top))


def move(kind, x=0, y=0, z=0, w=0, *, batch: int) -> jnp.ndarray:
    """Moves `[B, 5]` int32 from fields that are numbers or `[B]`."""
    return jnp.stack([jnp.broadcast_to(jnp.asarray(v).astype(I32), (batch,)) for v in (kind, x, y, z, w)], 1)
