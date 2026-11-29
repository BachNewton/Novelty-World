"""Puts `gpu/` on the path so the tests import `riskgpu` from any working directory."""

import os
import sys

import torch

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# The tests' batches are tiny: a thread pool's overhead outweighs its work, many times over on a
# loaded machine.
torch.set_num_threads(1)

# XLA fuses a float64 multiply and add on a CPU with FMA, rounding once where PyTorch rounds twice,
# so the JAX bots would differ from the PyTorch ports in the last bit. Capping its instruction set
# below FMA keeps them apart; it must be set before JAX starts its backend.
os.environ["XLA_FLAGS"] = f"{os.environ.get('XLA_FLAGS', '')} --xla_cpu_max_isa=AVX".strip()
