//! Providers: the boundary between HWT and one analysis engine.
//!
//! A provider is compiled in. It is not a process, a socket, or a download. That
//! is the single structural difference from REA, whose providers are external
//! installations and therefore must be probed for availability. Here availability
//! is a compile-time fact the binary already knows.
//!
//! No provider in this file may start a subprocess or open a socket. The analysis
//! is a function over bytes; the bytes come from the caller.

use super::Target;
use crate::gate::GateRow;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProviderKind {
    Static,
    Disassembler,
    Format,
}

pub trait Provider: Send + Sync {
    fn id(&self) -> &'static str;
    fn kind(&self) -> ProviderKind;
    fn compiled(&self) -> bool;
    fn route_depth(&self) -> u8;
    fn supports(&self, target: &Target) -> bool;
    fn analyze(&self, target: &Target, path: &str, bytes: &[u8]) -> Vec<GateRow>;
}

/// Bounded header and magic inspection. Never executes the target.
pub struct StaticHeaderProvider;

impl Provider for StaticHeaderProvider {
    fn id(&self) -> &'static str {
        "hwt-static"
    }
    fn kind(&self) -> ProviderKind {
        ProviderKind::Static
    }
    fn compiled(&self) -> bool {
        true
    }
    fn route_depth(&self) -> u8 {
        1
    }
    fn supports(&self, target: &Target) -> bool {
        target.provider == "hwt-static"
    }
    fn analyze(&self, target: &Target, _path: &str, bytes: &[u8]) -> Vec<GateRow> {
        let claim = format!("support.route.{}", target.id);
        if bytes.is_empty() {
            return vec![GateRow::refused(
                claim,
                format!("support.parse_refused: {} empty head", target.id),
            )];
        }
        vec![GateRow::measured(claim, target.route_depth as f64)]
    }
}

/// Instruction decoding through the twin channel.
///
/// The twin's `decode` is the only parser; `encode` is its exact inverse. This
/// provider asks whether the head parses as a known form, which is the cheapest
/// honest signal that the target is code in the twin's grammar.
pub struct SleighProvider;

impl Provider for SleighProvider {
    fn id(&self) -> &'static str {
        "hwt-sleigh"
    }
    fn kind(&self) -> ProviderKind {
        ProviderKind::Disassembler
    }
    fn compiled(&self) -> bool {
        cfg!(feature = "sleigh")
    }
    fn route_depth(&self) -> u8 {
        4
    }
    fn supports(&self, target: &Target) -> bool {
        target.provider == "hwt-sleigh"
    }
    fn analyze(&self, target: &Target, _path: &str, bytes: &[u8]) -> Vec<GateRow> {
        let claim = format!("support.route.{}", target.id);
        #[cfg(all(feature = "sleigh", feature = "support-sleigh"))]
        {
            match crate::sleigh::twin::decode(bytes, 0) {
                Ok(_) => vec![GateRow::measured(claim, target.route_depth as f64)],
                Err(e) => vec![GateRow::refused(
                    claim,
                    format!("support.parse_refused: {} sleigh: {e}", target.id),
                )],
            }
        }
        #[cfg(not(all(feature = "sleigh", feature = "support-sleigh")))]
        {
            let _ = bytes;
            vec![GateRow::refused(
                claim,
                format!(
                    "support.provider_not_compiled: {} requires hwt-sleigh",
                    target.id
                ),
            )]
        }
    }
}

/// ELF, PE and Mach-O header, section, symbol and relocation facts.
pub struct ObjectProvider;

impl Provider for ObjectProvider {
    fn id(&self) -> &'static str {
        "hwt-object"
    }
    fn kind(&self) -> ProviderKind {
        ProviderKind::Format
    }
    fn compiled(&self) -> bool {
        cfg!(feature = "support-object")
    }
    fn route_depth(&self) -> u8 {
        3
    }
    fn supports(&self, target: &Target) -> bool {
        target.provider == "hwt-object"
    }
    fn analyze(&self, target: &Target, _path: &str, bytes: &[u8]) -> Vec<GateRow> {
        let claim = format!("support.route.{}", target.id);
        #[cfg(feature = "support-object")]
        {
            match object::File::parse(bytes) {
                Ok(_) => vec![GateRow::measured(claim, target.route_depth as f64)],
                Err(e) => vec![GateRow::refused(
                    claim,
                    format!("support.parse_refused: {} object: {e}", target.id),
                )],
            }
        }
        #[cfg(not(feature = "support-object"))]
        {
            let _ = bytes;
            vec![GateRow::refused(
                claim,
                format!(
                    "support.provider_not_compiled: {} requires hwt-object",
                    target.id
                ),
            )]
        }
    }
}

/// ZIP-family and tar inventory. No class loading, no execution.
pub struct ArchiveProvider;

impl Provider for ArchiveProvider {
    fn id(&self) -> &'static str {
        "hwt-archive"
    }
    fn kind(&self) -> ProviderKind {
        ProviderKind::Format
    }
    fn compiled(&self) -> bool {
        cfg!(feature = "support-archive")
    }
    fn route_depth(&self) -> u8 {
        2
    }
    fn supports(&self, target: &Target) -> bool {
        target.provider == "hwt-archive"
    }
    fn analyze(&self, target: &Target, _path: &str, bytes: &[u8]) -> Vec<GateRow> {
        let claim = format!("support.route.{}", target.id);
        #[cfg(feature = "support-archive")]
        {
            if target.id == "tar-archive" {
                let mut ar = tar::Archive::new(std::io::Cursor::new(bytes));
                return match ar.entries() {
                    Ok(_) => vec![GateRow::measured(claim, target.route_depth as f64)],
                    Err(e) => vec![GateRow::refused(
                        claim,
                        format!("support.parse_refused: {} tar: {e}", target.id),
                    )],
                };
            }
            match zip::ZipArchive::new(std::io::Cursor::new(bytes)) {
                Ok(_) => vec![GateRow::measured(claim, target.route_depth as f64)],
                Err(e) => vec![GateRow::refused(
                    claim,
                    format!("support.parse_refused: {} zip: {e}", target.id),
                )],
            }
        }
        #[cfg(not(feature = "support-archive"))]
        {
            let _ = bytes;
            vec![GateRow::refused(
                claim,
                format!(
                    "support.provider_not_compiled: {} requires hwt-archive",
                    target.id
                ),
            )]
        }
    }
}

/// DWARF compile-unit and line facts.
pub struct DwarfProvider;

impl Provider for DwarfProvider {
    fn id(&self) -> &'static str {
        "hwt-gimli"
    }
    fn kind(&self) -> ProviderKind {
        ProviderKind::Format
    }
    fn compiled(&self) -> bool {
        cfg!(feature = "support-gimli")
    }
    fn route_depth(&self) -> u8 {
        2
    }
    fn supports(&self, target: &Target) -> bool {
        target.provider == "hwt-gimli"
    }
    fn analyze(&self, target: &Target, _path: &str, bytes: &[u8]) -> Vec<GateRow> {
        let claim = format!("support.route.{}", target.id);
        #[cfg(feature = "support-gimli")]
        {
            // `Dwarf::load` takes a section-loader closure, not a reader. The
            // single-pass form is `load` over a `SectionId`, so the closure maps
            // each section to the same slice — which is correct for a buffer that
            // is one whole object file, not a split DWARF set.
            let load = |_: gimli::SectionId| -> Result<gimli::EndianSlice<gimli::LittleEndian>, gimli::Error> {
                Ok(gimli::read::EndianSlice::new(bytes, gimli::LittleEndian))
            };
            match gimli::Dwarf::load(load) {
                Ok(_) => vec![GateRow::measured(claim, target.route_depth as f64)],
                Err(e) => vec![GateRow::refused(
                    claim,
                    format!("support.parse_refused: {} gimli: {e}", target.id),
                )],
            }
        }
        #[cfg(not(feature = "support-gimli"))]
        {
            let _ = bytes;
            vec![GateRow::refused(
                claim,
                format!(
                    "support.provider_not_compiled: {} requires hwt-gimli",
                    target.id
                ),
            )]
        }
    }
}

/// WASM section validation. Off by default so the not-compiled refusal path is
/// exercised on a default build.
pub struct WasmProvider;

impl Provider for WasmProvider {
    fn id(&self) -> &'static str {
        "hwt-wasm"
    }
    fn kind(&self) -> ProviderKind {
        ProviderKind::Format
    }
    fn compiled(&self) -> bool {
        cfg!(feature = "support-wasm")
    }
    fn route_depth(&self) -> u8 {
        3
    }
    fn supports(&self, target: &Target) -> bool {
        target.provider == "hwt-wasm"
    }
    fn analyze(&self, target: &Target, _path: &str, bytes: &[u8]) -> Vec<GateRow> {
        let claim = format!("support.route.{}", target.id);
        #[cfg(feature = "support-wasm")]
        {
            match wasmparser::Parser::new(0).parse_all(bytes).last() {
                Some(Ok(_)) => vec![GateRow::measured(claim, target.route_depth as f64)],
                Some(Err(e)) => vec![GateRow::refused(
                    claim,
                    format!("support.parse_refused: {} wasm: {e}", target.id),
                )],
                None => vec![GateRow::refused(
                    claim,
                    format!("support.parse_refused: {} wasm: empty module", target.id),
                )],
            }
        }
        #[cfg(not(feature = "support-wasm"))]
        {
            let _ = bytes;
            vec![GateRow::refused(
                claim,
                format!(
                    "support.provider_not_compiled: {} requires hwt-wasm",
                    target.id
                ),
            )]
        }
    }
}

/// Every provider the binary knows about, compiled or not.
pub fn compiled_providers() -> Vec<Box<dyn Provider>> {
    vec![
        Box::new(StaticHeaderProvider),
        Box::new(SleighProvider),
        Box::new(ObjectProvider),
        Box::new(ArchiveProvider),
        Box::new(DwarfProvider),
        Box::new(WasmProvider),
    ]
}

/// Resolve a target to exactly one provider, or refuse by name.
///
/// Mirrors REA's selection rule: filter by `supports`, sort by id, and refuse
/// rather than guess when the choice is ambiguous. The registry's `compiled`
/// flag is checked first so a target whose provider was left out of the build
/// gets the precise `provider_not_compiled` reason instead of a vague
/// `provider_unavailable`.
pub fn resolve(target: &Target) -> Result<Box<dyn Provider>, String> {
    let reg = super::registry();
    let spec = reg.providers.get(&target.provider).ok_or_else(|| {
        format!(
            "support.provider_unknown: {} names {}",
            target.id, target.provider
        )
    })?;

    if !spec.compiled {
        return Err(format!(
            "support.provider_not_compiled: {} requires {} (registry says compiled=false)",
            target.id, target.provider
        ));
    }

    let mut candidates: Vec<Box<dyn Provider>> = compiled_providers()
        .into_iter()
        .filter(|p| p.compiled() && p.supports(target))
        .collect();

    candidates.sort_by(|a, b| a.id().cmp(b.id()));

    match candidates.len() {
        0 => Err(format!(
            "support.provider_unavailable: {} requires {}; no compiled provider matched",
            target.id, target.provider
        )),
        1 => Ok(candidates.remove(0)),
        _ => Err(format!(
            "support.selection_required: {} has candidates {:?}",
            target.id,
            candidates.iter().map(|p| p.id()).collect::<Vec<_>>()
        )),
    }
}
