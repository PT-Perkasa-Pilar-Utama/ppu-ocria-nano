# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **Tooling moved to Bun 1.5.0.** `bun check`, `bun lint` and `bun fmt` replace
  `tsc --noEmit`, oxlint and oxfmt in the scripts and the commit hook, with the
  same rules and format options. The published `.d.ts` files still come from
  `tsc`. CI and the serve images pin Bun 1.5.0.

## [0.2.0] - 2026-12-11

OCRia-nano v1.5.0 through a TypeScript port of LiteParse crates-v2.23.3.
Output changes for most pages, because the models and LiteParse changed.

### Added

- `outline` in the JSON result (the PDF's bookmarks).
- The LayoutNet stages as exported functions: `markOcrLayoutInputs`,
  `projectWithSignals` and `runLayoutModel`.
- `auto_upright_turns` on pages.

### Changed

- The model files are OCRia-nano v1.5.0 from `llamaindex/OCRia-nano`
  (LlamaIndex renamed the repository), pinned to commit `9e074d1`, as
  LiteParse crates-v2.23.3 pins them. The recognizers read 48-pixel lines,
  and every recognizer now has a `.meta.json`. The license is unchanged.
- LayoutNet takes the page image and line boxes, and a table grid head
  (`tablenet_axial.bin`, run in JavaScript) refines unruled tables.
- On x86-64 without VNNI, Node loads `rec_latin.u8.onnx`, as LiteParse does.
- PDF input runs on pdfium `chromium/8193`.
- The port follows LiteParse crates-v2.23.3: a second detection pass for
  small print, quarter-turn checks and retries for sideways lines, word
  boxes, auto-upright for wholly rotated PDF pages, repair of text layers in
  the wrong code page, letter-spacing and underline/strikeout handling,
  U+FFFD for unmapped composite-font glyphs, table structure fixes, wrapped
  bookmark headings, soft hyphens in blocks, and plain lines instead of
  ` ```text ` fences for pages without layout.
- The PDF playground preview renders each page with pdfium.
- The web build skips the second detection pass, as LiteParse's WebAssembly
  build does, so small print can read differently in a browser than in Node.

## [0.1.0] - 2026-11-25

First release: OCRia-nano-1 v1.0.0 through a TypeScript port of LiteParse
crates-v2.21.2.

### Added

- `OcriaNanoService` for Node.js and Bun (`ppu-ocria-nano`), browsers and web
  workers (`ppu-ocria-nano/web`), and React Native (`ppu-ocria-nano/mobile`):
  `initialize`, `convert` (an image to a `Page` with markdown, text, items and
  blocks), `recognize` (the OCR stage), `detect` (line quads),
  `convertBatch`, `convertStream`, `destroy`. One-shots `ocr()` and
  `detect()`.
- The OCR stage of LiteParse's ocria-nano engine: the line detector with the
  faint short-token pass, the column-gutter split, the sideways-page retry,
  the script router, the four recognizers with the script rescue, homoglyph
  folding and the junk filter.
- LiteParse's stages after OCR as exported functions: OCR merge with deskew,
  grid projection, LayoutNet (`tablenet.onnx` on ONNX Runtime) with table
  decoding and resegmentation, block classification, markdown, layout
  blocks, and LiteParse's JSON and text output.
- PDF input (`ppu-ocria-nano/pdf`) on LiteParse's patched pdfium, linked into
  WebAssembly by this repository (`scripts/pdfium/build.sh`). It ports
  LiteParse's text extraction, OCR page selection and the table inputs. With
  the host's standard-14 substitute fonts (`hostFonts()`, the default on Node,
  Bun and Deno) it matches LiteParse's output on the ten test PDFs.
- The model files download from `llamaindex/OCRia-nano-1` at the v1.0.0 commit
  and are checked against LiteParse's size and SHA-256 pins, with
  `snowfluke/ppu-ocria-nano-models` as the mirror.
- CLI `ppu-ocria-nano` (`convert`, `detect`, `download-models`,
  `clear-cache`, `models`), the REST server in `apps/serve`, and the
  playground.

[Unreleased]: https://github.com/PT-Perkasa-Pilar-Utama/ppu-ocria-nano/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/PT-Perkasa-Pilar-Utama/ppu-ocria-nano/releases/tag/v0.1.0
