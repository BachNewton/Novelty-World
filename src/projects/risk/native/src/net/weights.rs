//! net-v1's weight sets, read from the export the TypeScript bot plays (`python -m
//! riskgpu.selfplay.export` writes `bots/net-v1/weights/<name>.ts`): the net's shape and every
//! tensor of its PyTorch state dict, by name, as little-endian float32 in base64. The crate parses
//! that module's text, so the bytes that play in TypeScript are the bytes that play here.

use std::collections::HashMap;

/// A weight set: the net's shape and its tensors by name.
#[derive(Clone, Debug)]
pub struct NetWeights {
    pub width: usize,
    pub layers: usize,
    pub heads: usize,
    /// The feed-forward's width.
    pub ff: usize,
    /// Whether the net reads the clock (the trainer's `--obs-turn`).
    pub clock: bool,
    /// Whether the net reads the graph inputs (the trainer's `--obs-graph`).
    pub graph: bool,
    pub tensors: HashMap<String, Vec<f32>>,
}

/// The weight sets compiled into the crate, by the name the export gave them.
const SETS: &[(&str, &str)] = &[
    #[cfg(feature = "field-weights")]
    (
        "d4-500",
        include_str!("../../../bots/net-v1/weights/d4-500.ts"),
    ),
    (
        "t4c-ema100-200",
        include_str!("../../../bots/net-v1/weights/t4c-ema100-200.ts"),
    ),
];

/// The names of the compiled-in weight sets.
pub fn names() -> impl Iterator<Item = &'static str> {
    SETS.iter().map(|(name, _)| *name)
}

/// A compiled-in weight set by name.
pub fn named(name: &str) -> Result<NetWeights, String> {
    let (_, text) = SETS.iter().find(|(n, _)| *n == name).ok_or_else(|| {
        format!(
            "no compiled-in net-v1 weight set \"{name}\" (known: {})",
            names().collect::<Vec<_>>().join(", ")
        )
    })?;
    parse_module(text)
}

/// The base64 of `text` decoded as little-endian float32.
pub fn floats(text: &str) -> Result<Vec<f32>, String> {
    let bytes = base64(text)?;
    if bytes.len() % 4 != 0 {
        return Err(format!("{} bytes are no whole float32s", bytes.len()));
    }
    Ok(bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|&b| f32::from_le_bytes(b))
        .collect())
}

fn base64(text: &str) -> Result<Vec<u8>, String> {
    fn digit(c: u8) -> Result<u32, String> {
        Ok(match c {
            b'A'..=b'Z' => (c - b'A') as u32,
            b'a'..=b'z' => (c - b'a') as u32 + 26,
            b'0'..=b'9' => (c - b'0') as u32 + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return Err(format!("'{}' is not base64", c as char)),
        })
    }
    let raw = text.trim_end_matches('=').as_bytes();
    let mut out = Vec::with_capacity(raw.len() * 3 / 4);
    for chunk in raw.chunks(4) {
        let mut n = 0u32;
        for (i, &c) in chunk.iter().enumerate() {
            n |= digit(c)? << (18 - 6 * i);
        }
        let bytes = n.to_be_bytes();
        out.extend_from_slice(&bytes[1..chunk.len()]);
    }
    Ok(out)
}

/// A weight set from the export's TypeScript module: its shape's lines (`width: 128,`) and its
/// tensors' (`"name": "<base64>",`).
pub fn parse_module(text: &str) -> Result<NetWeights, String> {
    let mut shape: HashMap<&str, &str> = HashMap::new();
    let mut tensors = HashMap::new();
    let mut in_tensors = false;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with("tensors:") {
            in_tensors = true;
            continue;
        }
        if in_tensors {
            if line.starts_with('}') {
                in_tensors = false;
                continue;
            }
            let (name, value) = line
                .split_once("\": \"")
                .ok_or_else(|| format!("not a tensor's line: {}", &line[..line.len().min(60)]))?;
            let name = name.trim_start_matches('"');
            let value = value.trim_end_matches(',').trim_end_matches('"');
            tensors.insert(name.to_string(), floats(value)?);
        } else if let Some((key, value)) = line.split_once(": ") {
            if matches!(key, "width" | "layers" | "heads" | "ff" | "clock" | "graph") {
                shape.insert(key, value.trim_end_matches(','));
            }
        }
    }
    let number = |key: &str| -> Result<usize, String> {
        shape
            .get(key)
            .ok_or_else(|| format!("the weight set has no {key}"))?
            .parse()
            .map_err(|e| format!("{key}: {e}"))
    };
    let flag = |key: &str| shape.get(key).is_some_and(|v| *v == "true");
    Ok(NetWeights {
        width: number("width")?,
        layers: number("layers")?,
        heads: number("heads")?,
        ff: number("ff")?,
        clock: flag("clock"),
        graph: flag("graph"),
        tensors,
    })
}

/// A weight set as JSON (`NetWeights` in `bots/net-v1/network.ts`), as a fixture inlines it.
pub fn from_json(v: &serde_json::Value) -> Result<NetWeights, String> {
    let number = |key: &str| -> Result<usize, String> {
        v[key]
            .as_u64()
            .map(|n| n as usize)
            .ok_or_else(|| format!("the weight set has no {key}"))
    };
    let flag = |key: &str| v[key].as_bool().unwrap_or(false);
    let mut tensors = HashMap::new();
    for (name, value) in v["tensors"]
        .as_object()
        .ok_or("the weight set has no tensors")?
    {
        let text = value
            .as_str()
            .ok_or_else(|| format!("tensor {name} isn't base64"))?;
        tensors.insert(name.clone(), floats(text)?);
    }
    Ok(NetWeights {
        width: number("width")?,
        layers: number("layers")?,
        heads: number("heads")?,
        ff: number("ff")?,
        clock: flag("clock"),
        graph: flag("graph"),
        tensors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_decodes_whole_and_padded_groups() {
        assert_eq!(base64("TWFu").unwrap(), b"Man");
        assert_eq!(base64("TWE=").unwrap(), b"Ma");
        assert_eq!(base64("TQ==").unwrap(), b"M");
        assert_eq!(floats("AACAPw==").unwrap(), vec![1.0f32]);
    }
}
