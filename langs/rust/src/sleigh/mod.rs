//! SLEIGH: compile a processor spec, decode bytes, lift to p-code, encode back.
//!
//! The Sem layer's whole claim rests on this. It now decodes for real: the
//! precompiled x86-64 `.sla` from `sleigh-config` is instantiated through
//! `libsla`, and `89 d8` decodes to a `Copy` (mov eax, ebx).
//!
//! The module is behind the `sleigh` feature so a build without the crate still
//! produces a vessel — with a refusal row, which is the delivered state in that
//! case. `twin` itself is pure `std`, but `encode` and `lift` are written against
//! `decode`, so the whole module shares the gate.

pub mod decode;
pub mod encode;
pub mod lift;
pub mod pcode;
pub mod twin;

use crate::gate::GateRow;

/// The refusal a caller gets when the decoder is unavailable.
pub const NO_DECODER: &str = "no SLEIGH decoder present";

/// Why a SLEIGH operation could not complete.
///
/// Every variant names a specific missing analog rather than a generic failure,
/// because a caller that cannot distinguish "no decoder" from "bad bytes" cannot
/// report either honestly.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SleighError {
    /// The compiled `.sla` could not be loaded, or the crate is not linked.
    DecoderUnavailable,
    /// The decoder ran but produced no operations for these bytes.
    NoOperations,
    /// The byte sequence is outside the forms the encoder can invert.
    InverseNotExact,
    /// The address could not be used to index the instruction buffer.
    BadAddress(u64),
}

impl SleighError {
    /// The exact reason string for this error.
    pub fn reason(&self) -> String {
        match self {
            SleighError::DecoderUnavailable => NO_DECODER.to_string(),
            SleighError::NoOperations => format!("{NO_DECODER}: no operations produced"),
            SleighError::InverseNotExact => "encode: inverse not yet exact".to_string(),
            SleighError::BadAddress(a) => {
                format!("{NO_DECODER}: address {a:#x} outside the decode window")
            }
        }
    }
}

/// The Sem layer's gate row: measured when decode works, refused when it does
/// not. Never a zero standing in for a measurement.
pub fn sem_row(decoded: Option<u64>) -> GateRow {
    match decoded {
        Some(n) => GateRow::measured("sem.decode", n as f64),
        None => GateRow::refused("sem.decode", NO_DECODER),
    }
}

/// Whether the compiled decoder path is available in this build.
pub fn available() -> bool {
    decode::probe()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gate::adm;

    #[test]
    fn sem_row_is_measured_when_decoded() {
        let r = sem_row(Some(3));
        assert!(adm(&r));
        assert_eq!(r.value, Some(3.0));
    }

    #[test]
    fn sem_row_is_a_refusal_when_not_decoded() {
        let r = sem_row(None);
        assert!(adm(&r));
        assert_eq!(r.value, None);
        assert_eq!(r.reason.as_deref(), Some(NO_DECODER));
    }
}
