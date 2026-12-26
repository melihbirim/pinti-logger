//! Writes byte for byte what the original encoder in `reference.js` writes, which `compare.mjs` checks.
#![forbid(unsafe_op_in_unsafe_fn)]

mod decode;
mod encode;
#[cfg(feature = "python")]
mod python;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use decode::{decode, DecodeError};
pub use encode::{encode, encode_utf16};

const MAGIC: &str = "#pintilogger/";
const HEADER: &str = concat!(
    "#pintilogger/3 \"=N xC text\" is template N, used by C lines below it, until \"=N\" comes again. ",
    "\"~\" is a slot, \"~2\" repeats value 2 of the line. ",
    "\"N v1 v2\" is a log line: template N with its slots filled in order. ",
    "\"!text\" is a log line as is. Lines are in original order. ",
    "To count an event, add up C of every template that shows it, plus its \"!\" lines; if a slot decides it, count the lines with that value."
);
const HEADER_2: &str = concat!(
    "#pintilogger/2 \"=N text\" defines template N, \"~\" marks a slot; a later \"=N\" replaces it from there on. ",
    "\"N v1 v2\" is a log line: template N with its slots filled in order. ",
    "\"!text\" is a log line as is. Lines are in original order."
);
