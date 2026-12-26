//! Used by `compare.mjs`: encodes each text of a JSON-free batch (4-byte length, then UTF-8) and
//! writes the results the same way. `decode` as an argument decodes instead, `time` measures.
use std::io::{Read, Write};

fn main() {
    let mode = std::env::args().nth(1).unwrap_or_default();
    let mut input = Vec::new();
    std::io::stdin().read_to_end(&mut input).expect("read");
    let mut texts = Vec::new();
    let mut rest = &input[..];
    while let Some((len, tail)) = rest.split_first_chunk::<4>() {
        let (text, tail) = tail.split_at(u32::from_le_bytes(*len) as usize);
        texts.push(std::str::from_utf8(text).expect("UTF-8"));
        rest = tail;
    }
    if mode == "time" {
        let mut best = [f64::MAX; 2];
        let packed: Vec<String> = texts.iter().map(|t| pinti_logger::encode(t)).collect();
        for _ in 0..7 {
            let start = std::time::Instant::now();
            for t in &texts { std::hint::black_box(pinti_logger::encode(t)); }
            best[0] = best[0].min(start.elapsed().as_secs_f64() * 1e3);
            let start = std::time::Instant::now();
            for t in &packed { std::hint::black_box(pinti_logger::decode(t).expect("decode")); }
            best[1] = best[1].min(start.elapsed().as_secs_f64() * 1e3);
        }
        println!("{:.1} {:.1}", best[0], best[1]);
        return;
    }
    let mut out = Vec::new();
    for t in texts {
        let result = if mode == "decode" { pinti_logger::decode(t).expect("decode") } else { pinti_logger::encode(t) };
        out.extend((result.len() as u32).to_le_bytes());
        out.extend(result.as_bytes());
    }
    std::io::stdout().write_all(&out).expect("write");
}
