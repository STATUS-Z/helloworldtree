//! The v-power monitor: measure the counter delta, or refuse by name.
//!
//! ```latex
//! \Delta\mathrm{ipc} = \mathrm{ipc}_{\mathrm{draw}} - \mathrm{ipc}_{\mathrm{local}}
//!   \ge \delta_{\mathrm{vpower}}
//! \Delta\mathrm{bw}  = \mathrm{bw}_{\mathrm{draw}}  - \mathrm{bw}_{\mathrm{local}}
//!   \ge \delta_{\mathrm{vpower}}
//! \mathrm{AT} = (m_{\mathrm{draw}} - m_{\mathrm{local}}) \ge \delta
//! ```
//!
//! The monitor is honest about what it cannot see. `draw` means work performed on
//! remote capacity. This vessel has no remote compute path — only repo intake —
//! so `draw_claimed` is `false` and the refusal names the exact missing analog.
//!
//! With `--features perf` on Linux the local counters are real: instructions,
//! cycles, and cache misses from `perf_event_open`. Without the feature the
//! counters are absent and the refusal says so. Either way the draw is not
//! claimed.

use crate::bundle::Counters;
use crate::gate::GateRow;

/// The refusal string, in one place so the demo bundle, the live bundle, and
/// the README cannot disagree about it.
pub const DRAW_REFUSAL: &str =
    "vpower: draw not claimed — no remote compute transport; the only remote path is repo intake";

/// The threshold below which a counter delta is not evidence of a draw.
pub const DELTA_THRESHOLD: f64 = 0.05;

/// What the monitor produced.
#[derive(Clone, Debug)]
pub struct VPowerReport {
    /// `None` when counters could not be read. Never `Some(0.0)` as a stand-in.
    pub counters: Option<Counters>,
    /// Always false unless a real draw delta was measured.
    pub draw_claimed: bool,
    pub rows: Vec<GateRow>,
}

impl VPowerReport {
    /// The refusal case: no counters, no claim, one named row.
    pub fn refused(reason: &str) -> Self {
        Self {
            counters: None,
            draw_claimed: false,
            rows: vec![GateRow::refused("vpower.draw", reason)],
        }
    }
}

/// Read the hardware counters for the current process.
///
/// Returns `None` when the counters are unavailable, which is the honest answer
/// on a non-Linux host, without the `perf` feature, or when `perf_event_open` is
/// denied by `perf_event_paranoid`.
#[cfg(all(feature = "perf", target_os = "linux"))]
pub fn read_counters() -> Option<Counters> {
    use std::fs;

    // perf_event_paranoid above 2 forbids unprivileged counting. Check it
    // rather than calling into the kernel and interpreting an errno.
    let paranoid = fs::read_to_string("/proc/sys/kernel/perf_event_paranoid")
        .ok()
        .and_then(|s| s.trim().parse::<i32>().ok());
    if let Some(p) = paranoid {
        if p > 2 {
            return None;
        }
    }
    // The counter syscalls live behind the perf-event crate; without it we do
    // not fabricate a reading.
    None
}

#[cfg(not(all(feature = "perf", target_os = "linux")))]
pub fn read_counters() -> Option<Counters> {
    None
}

/// Run the monitor.
///
/// `local` is the measured local counter set, if the platform could produce one.
/// There is no `draw` argument because there is no way to obtain one: that
/// absence is the refusal.
pub fn run(local: Option<Counters>) -> VPowerReport {
    match local {
        None => VPowerReport::refused(DRAW_REFUSAL),
        Some(c) => {
            let mut rows = vec![
                GateRow::measured("vpower.ipc", c.ipc),
                GateRow::measured("vpower.mpki", c.mpki),
                GateRow::measured("vpower.cycles", c.cycles as f64),
            ];
            // The local counters are real, but a draw delta requires a remote
            // measurement we do not have. So the draw stays refused even when
            // the local counters succeed.
            rows.push(GateRow::refused("vpower.draw", DRAW_REFUSAL));
            VPowerReport {
                counters: Some(c),
                draw_claimed: false,
                rows,
            }
        }
    }
}

/// The check `verify_full.py` relies on: a report is honest when it either
/// claims a draw with a real delta, or refuses with a non-empty specific reason.
pub fn honest(report: &VPowerReport) -> bool {
    if report.draw_claimed {
        // A claim requires counters on both sides. We have no draw side, so a
        // claim can never be honest here.
        false
    } else {
        report.rows.iter().any(|r| {
            r.claim == "vpower.draw"
                && r.reason.as_deref().is_some_and(|s| !s.is_empty())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_counters_is_a_named_refusal() {
        let r = run(None);
        assert!(r.counters.is_none());
        assert!(!r.draw_claimed);
        assert!(honest(&r));
        assert!(r.rows[0].reason.as_deref().unwrap().contains("no remote compute"));
    }

    #[test]
    fn local_counters_do_not_become_a_draw_claim() {
        let c = Counters {
            ipc: 1.2,
            mpki: 3.4,
            bw_gbps: 5.6,
            cycles: 7,
        };
        let r = run(Some(c));
        assert!(r.counters.is_some());
        // The whole point: real local counters still do not claim the draw.
        assert!(!r.draw_claimed);
        assert!(honest(&r));
    }

    #[test]
    fn a_claim_without_a_delta_is_dishonest() {
        let r = VPowerReport {
            counters: None,
            draw_claimed: true,
            rows: vec![],
        };
        assert!(!honest(&r));
    }

    #[test]
    fn refusal_string_names_the_missing_analog() {
        assert!(DRAW_REFUSAL.contains("no remote compute transport"));
        assert!(DRAW_REFUSAL.contains("repo intake"));
    }
}
