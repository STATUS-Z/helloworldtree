//! HOS constraint engine for Hello World Tree.
//!
//! `slice_ms` is a **hard `tau_2` for the extraction layer** and a soft hint for
//! everything else. A file whose extraction exceeds `tau_2` is a miss, is
//! excluded from the next bundle, and is never retried — see `deadline.rs`.
//!
//! `concurrency`, `max_files`, and `max_bytes` remain soft constraints: they
//! bound a run but do not fail it.
//!
//! Tuned for Intel HD 520-class hosts (`cpu_simd_first`). Not `hos.exe`.

/// Hard caps applied to feed / extract work.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct JobCap {
    pub concurrency: u32,
    pub max_files: u32,
    pub max_bytes: u64,
    pub slice_ms: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MemPrio {
    Low,
    Normal,
    High,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IoPrio {
    Idle,
    Normal,
    High,
}

/// Full host constraint set. Affinity is native-only; wasm ignores the mask.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HostConstraints {
    pub affinity_mask: Option<u64>,
    pub mem_prio: MemPrio,
    pub io_prio: IoPrio,
    pub job: JobCap,
}

/// Defaults for HD 520 / GitHub Pages guests.
pub fn default_hd520() -> HostConstraints {
    HostConstraints {
        affinity_mask: None,
        mem_prio: MemPrio::Normal,
        io_prio: IoPrio::Normal,
        job: JobCap {
            concurrency: 3,
            max_files: 48,
            max_bytes: 96_000,
            slice_ms: 12,
        },
    }
}

pub fn admit_blob(cap: &JobCap, bytes: u64) -> bool {
    bytes > 0 && bytes <= cap.max_bytes
}

pub fn admit_count(cap: &JobCap, n: usize) -> usize {
    n.min(cap.max_files as usize)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SlicePlan {
    pub workers: u32,
    pub slice_ms: u32,
}

pub fn plan_slices(n_items: usize, cap: &JobCap) -> SlicePlan {
    let n = n_items.max(1) as u32;
    SlicePlan {
        workers: cap.concurrency.min(n).max(1),
        slice_ms: cap.slice_ms.max(1),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hd520_defaults() {
        let c = default_hd520();
        assert_eq!(c.job.concurrency, 3);
        assert_eq!(c.job.max_files, 48);
        assert_eq!(c.job.max_bytes, 96_000);
        assert_eq!(c.job.slice_ms, 12);
    }

    #[test]
    fn admit_respects_bytes() {
        let cap = default_hd520().job;
        assert!(admit_blob(&cap, 1));
        assert!(admit_blob(&cap, 96_000));
        assert!(!admit_blob(&cap, 96_001));
        assert!(!admit_blob(&cap, 0));
    }

    #[test]
    fn plan_caps_workers() {
        let cap = default_hd520().job;
        let p = plan_slices(100, &cap);
        assert_eq!(p.workers, 3);
        assert_eq!(plan_slices(1, &cap).workers, 1);
    }
}
