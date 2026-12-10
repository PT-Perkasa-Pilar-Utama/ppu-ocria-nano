//! ppu-ocria-nano goldens: the check that the recorder patch changes no pipeline logic. Copy this
//! file to `crates/liteparse/examples/` of an UNPATCHED checkout of the reference tag, build it,
//! and run it as `ocria_parse_dump` is run (without OCRIA_DUMP). It parses with the same
//! configuration and writes `<name>.plain.json` with the markdown, each page's text and the
//! serialized pages, which scripts/golden/verify-unpatched.py compares with the goldens.
//! Usage: verify_unpatched <model_dir> <ort_dylib> <out_dir> <png-or-pdf>...
use liteparse::config::{LiteParseConfig, OutputFormat};
use liteparse::ocr::ocria::{OcriaEngine, OcriaOptions};
use liteparse::parser::LiteParse;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let dir = Path::new(&a[1]);
    let engine = Arc::new(
        OcriaEngine::load(dir, Some(Path::new(&a[2])), OcriaOptions::default()).expect("load"),
    );
    let out_dir = Path::new(&a[3]);
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
    for png in &a[4..] {
        let abs = std::fs::canonicalize(png).unwrap().to_string_lossy().to_string();
        let mut config = LiteParseConfig::default();
        config.output_format = OutputFormat::Markdown;
        config.table_model = Some(dir.join("tablenet.onnx").to_string_lossy().to_string());
        if !abs.ends_with(".pdf") {
            config.ocr_page_images = HashMap::from([(1u32, abs.clone())]);
        }
        config.quiet = true;
        config.ocr_enabled = true;
        config.extract_blocks = true;
        config.num_workers = 1;
        let parser = LiteParse::new(config).with_ocr_engine(engine.clone());
        let res = match rt.block_on(parser.parse(&abs)) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("{png}: skipped ({e})");
                continue;
            }
        };
        let name = Path::new(png).file_stem().unwrap().to_string_lossy().to_string();
        let doc = serde_json::json!({
            "text": res.text,
            "page_text": res.pages.iter().map(|p| p.text.clone()).collect::<Vec<_>>(),
            "pages": res.pages,
        });
        std::fs::write(out_dir.join(format!("{name}.plain.json")), serde_json::to_string(&doc).unwrap()).unwrap();
        eprintln!("{name}: {} chars of markdown", res.text.len());
    }
}
