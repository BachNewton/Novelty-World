//! The crate as WebAssembly, called by a JavaScript host through the module's memory: the host
//! asks for a buffer (`alloc`), writes its input there, calls a function with the buffer's place
//! and length, and reads the answer (`answer_ptr`, `answer_len`), a UTF-8 string.

use risk_native::net::bench::{read_positions, run, BenchPosition};
use risk_native::net::network::Net;
use std::cell::RefCell;

thread_local! {
    static ANSWER: RefCell<String> = const { RefCell::new(String::new()) };
    static BENCH: RefCell<Option<(Net, Vec<BenchPosition>)>> = const { RefCell::new(None) };
    static SEATED: RefCell<std::collections::HashMap<String, Box<dyn risk_native::bot::Bot>>> =
        RefCell::new(std::collections::HashMap::new());
}

/// A buffer of `len` bytes the host writes into, freed by the call it is handed to.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len);
    let at = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    at
}

/// The bytes the host wrote, taken back.
///
/// # Safety
/// `at` and `len` are a buffer `alloc` gave and the host filled, handed over once.
unsafe fn take(at: *mut u8, len: usize) -> String {
    String::from_utf8(Vec::from_raw_parts(at, len, len)).expect("the host writes UTF-8")
}

fn answer(text: String) {
    ANSWER.with(|a| *a.borrow_mut() = text);
}

#[no_mangle]
pub extern "C" fn answer_ptr() -> *const u8 {
    ANSWER.with(|a| a.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn answer_len() -> usize {
    ANSWER.with(|a| a.borrow().len())
}

/// A parity fixture's fingerprint (`net::parity`): the input is `{"fixture": …, "weights": "<the
/// named set's module, or null>"}`, the answer `{"decisions": n, "fingerprint": "<hex>"}` or
/// `{"error": "…"}`.
///
/// # Safety
/// `at` and `len` are a buffer from `alloc`, filled by the host.
#[no_mangle]
pub unsafe extern "C" fn net_fingerprint(at: *mut u8, len: usize) {
    let input: serde_json::Value = serde_json::from_str(&take(at, len)).expect("the input is JSON");
    let out =
        risk_native::net::parity::fixture_fingerprint(&input["fixture"], input["weights"].as_str());
    answer(
        match out {
            Ok((decisions, fingerprint)) => {
                serde_json::json!({ "decisions": decisions, "fingerprint": fingerprint })
            }
            Err(e) => serde_json::json!({ "error": e }),
        }
        .to_string(),
    );
}

/// A parity fixture's decisions' outputs (`net::parity::decision_outputs`), as a JSON list; the
/// input is `net_fingerprint`'s.
///
/// # Safety
/// `at` and `len` are a buffer from `alloc`, filled by the host.
#[no_mangle]
pub unsafe extern "C" fn net_outputs(at: *mut u8, len: usize) {
    let input: serde_json::Value = serde_json::from_str(&take(at, len)).expect("the input is JSON");
    let out =
        risk_native::net::parity::decision_outputs(&input["fixture"], input["weights"].as_str());
    answer(serde_json::to_string(&out.expect("the fixture's outputs")).unwrap());
}

/// Readies the bench (`net::bench`): the input is `{"weights": "<a weight set's module>",
/// "positions": [...]}`; the answer is the number of positions.
///
/// # Safety
/// `at` and `len` are a buffer from `alloc`, filled by the host.
#[no_mangle]
pub unsafe extern "C" fn bench_load(at: *mut u8, len: usize) {
    let input: serde_json::Value = serde_json::from_str(&take(at, len)).expect("the input is JSON");
    let weights =
        risk_native::net::weights::parse_module(input["weights"].as_str().expect("weights"))
            .expect("a weight set's module");
    let net = Net::load(&weights).expect("a net");
    let positions = read_positions(&input["positions"]).expect("positions");
    answer(positions.len().to_string());
    BENCH.with(|b| *b.borrow_mut() = Some((net, positions)));
}

/// Runs the readied positions once, `batch` at a time; the host times the call. Returns the
/// outputs' checksum.
#[no_mangle]
pub extern "C" fn bench_run(batch: usize) -> f64 {
    BENCH.with(|b| {
        let b = b.borrow();
        let (net, positions) = b.as_ref().expect("bench_load first");
        run(net, positions, batch)
    })
}

/// One decision (`serve::decide_once`): the input is its request, the answer `{"move", "work"}`
/// or `{"error"}`. Bots stay seated between calls, so a net is read once.
///
/// # Safety
/// `at` and `len` are a buffer from `alloc`, filled by the host.
#[no_mangle]
pub unsafe extern "C" fn decide(at: *mut u8, len: usize) {
    let request = take(at, len);
    let out = SEATED.with(|s| risk_native::serve::decide_once(&request, &mut s.borrow_mut()));
    answer(
        match out {
            Ok(v) => v,
            Err(e) => serde_json::json!({ "error": e }),
        }
        .to_string(),
    );
}
