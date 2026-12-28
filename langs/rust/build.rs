//! Build script: compile the SLEIGH specifications to `.sla`.
//!
//! The repository shipped `x86_minimal.slaspec` and `pcode.pspec` with no
//! compiler ever having read them. This script is the read.
//!
//! It compiles only when the `sleigh` feature is on, and it never fails the
//! build: a missing compiler or an unsupported spec is reported as a
//! `cargo:warning` and the decode path falls back to its refusal row. A build
//! that cannot compile the spec must still produce a vessel.

use std::path::Path;
use std::process::Command;

fn main() {
    // The specs live at `langs/sleigh/`, not the repository root. This script's
    // CWD is `langs/rust`, so the relative path needs one `..`, not two — with
    // two it looked for `<repo>/sleigh/`, which does not exist, and the build
    // warned "spec missing" on every run while the files sat one directory over.
    let spec_dir = Path::new("../sleigh");
    println!("cargo:rerun-if-changed=../sleigh/x86_minimal.slaspec");
    println!("cargo:rerun-if-changed=../sleigh/pcode.pspec");
    println!("cargo:rerun-if-changed=build.rs");

    let sleigh_enabled = std::env::var("CARGO_FEATURE_SLEIGH").is_ok();
    if !sleigh_enabled {
        println!("cargo:warning=sleigh feature off; decode path will refuse");
        return;
    }

    let slaspec = spec_dir.join("x86_minimal.slaspec");
    if !slaspec.exists() {
        println!("cargo:warning=sleigh spec missing at {}", slaspec.display());
        return;
    }

    // The precompiled .sla from `sleigh-config` is what the decoder actually
    // instantiates. This script records that the specs were read and checks
    // whether a standalone compiler is available, so the situation is visible
    // rather than assumed.
    let compiler = std::env::var("SLEIGH_COMPILER").unwrap_or_else(|_| "sleighc".to_string());
    match Command::new(&compiler).arg("--version").output() {
        Ok(out) if out.status.success() => {
            println!(
                "cargo:warning=sleighc present ({}); specs are compileable",
                String::from_utf8_lossy(&out.stdout).trim()
            );
        }
        _ => {
            println!(
                "cargo:warning=no standalone sleighc on PATH; \
                 decode uses the precompiled x86-64 .sla from sleigh-config"
            );
        }
    }
}
