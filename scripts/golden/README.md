# Goldens

The parity tests compare each ported stage with the values LiteParse itself
computes. LiteParse is the reference: tag `crates-v2.23.3` (commit
`11a004267b7c3733c55ce957baddb50ef6a512f7`) of
<https://github.com/run-llama/liteparse>, Apache-2.0. The models are
OCRia-nano v1.5.0 (`llamaindex/OCRia-nano` at commit
`9e074d140b17716aa81dc697c2836726a62e0848`).

`liteparse-crates-v2.23.3.patch` adds a stage recorder to a clone of that tag.
The recorder writes values only when `OCRIA_DUMP` is set and changes no
pipeline logic (see "Check that the recorder changes nothing"). The patch also
adds two example programs:

| Program            | Writes                                        | What it records                                                                                                                                    |
| ------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ocria_dump`       | `tests/fixtures/golden/ocr/*.ocr.json.gz`     | The OCR stage on each PNG: detector passes, quarter-turn decisions, gutter split, crops, routing, readings, results                                |
| `ocria_parse_dump` | `tests/fixtures/golden/parse/*.parse.json.gz` | The full parse of each PNG and PDF: extract, merge, projection, LayoutNet (features, logits, axial grid head, decoded blocks and tables), markdown |

The patch makes three changes that are not recording:

- It derives `serde::Serialize` on the table-model and projection-signal types,
  and serializes `TextItem` and `ParsedPage` fields that are `#[serde(skip)]`
  upstream, so the internal state between stages is in the goldens.
- When `OCRIA_RAW_IMAGE` names an image, `table_model::features::render_raw`
  builds the LayoutNet raster from that image (area resample to the 150 dpi
  page size, in PDFium's BGR order) instead of a PDFium render. See below.
- It makes `ocr::ocria::img` public so the override can use `resize_area`.

## The LayoutNet raster of an image page

LiteParse crates-v2.23.3 (#759) added `stages::attach_layout_image`, which
builds the LayoutNet raster from a page image the caller already has, at the
image's own dpi. Nothing in the default parse path calls it: `LiteParse::parse`
still renders every page through `table_model::features::render_raw`, also for
a page that has an `ocr_page_images` entry. So the `OCRIA_RAW_IMAGE` override
is still needed, and it stays in `render_raw`: the goldens of the PNG fixtures
record the raster the TypeScript image path builds (the decoded pixels,
area-resampled to 150 dpi), not a PDFium render of the PDF that wraps the image
(`docs/decisions/`, Q10).

The override is not `attach_layout_image`. The upstream function keeps the
image at its own resolution, and `RawRaster::from_rgb` converts to grey with
the same weights as a PDFium render. The override resamples to 150 dpi first,
as the TypeScript image path does, and the grey conversion then runs on that
raster. A TypeScript port of #759 for callers that pass screenshots can use
`attach_layout_image` semantics (no resample, `dpi` from the image). The
goldens do not cover it.

On the 11 PNG fixtures the markdown and the serialized pages are the same with
and without the override, so the override does not hide a difference there.

## Regenerate

Run these steps only when the reference version or a fixture changes. Then
commit the new goldens with the change.

```sh
git clone https://github.com/run-llama/liteparse.git /tmp/liteparse
cd /tmp/liteparse && git checkout crates-v2.23.3
git apply /path/to/ppu-ocria-nano/scripts/golden/liteparse-crates-v2.23.3.patch
CARGO_TARGET_DIR=/tmp/lp-target cargo build --release -p liteparse \
  --no-default-features --features ocria-nano --examples
```

Building rewrites the version lines in `Cargo.lock`; the patch leaves that
file out. On an Apple M-series host the build takes about 4 minutes (900 s of
CPU) and the target directory takes 0.9 GB.

Download the v1.5.0 model files into one directory (`MODELS`): `det.onnx`,
`router.onnx`, `tablenet.onnx`, `tablenet_axial.bin`, and each recognizer's
`.onnx`, `.charset.json` and `.meta.json`. Use the ONNX Runtime library that
`onnxruntime-node` ships (`ORT`), so that both sides run the same kernels, for
example
`node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/libonnxruntime.1.29.0.dylib`.
`ORT_DYLIB_PATH` must also name it: LayoutNet loads its ONNX Runtime from there,
and without it the parse silently runs with no layout model.

```sh
cd /path/to/ppu-ocria-nano
export ORT_DYLIB_PATH="$ORT"
OCRIA_DUMP=1 /tmp/lp-target/release/examples/ocria_dump "$MODELS" "$ORT" \
  tests/fixtures/golden/ocr tests/fixtures/pages/*.png
OCRIA_DUMP=1 /tmp/lp-target/release/examples/ocria_parse_dump "$MODELS" "$ORT" \
  tests/fixtures/golden/parse tests/fixtures/pages/*.png tests/fixtures/pages/*.pdf
gzip -9 -n -f tests/fixtures/golden/ocr/*.json tests/fixtures/golden/parse/*.json
```

Four more pages reach OCR paths the shared fixtures do not: the second
detection pass for small print, a turned page read upside down, a rejected
quarter-turn retry, and a table of symbols. Their PNGs and OCR goldens are in
`tests/fixtures/golden/extra/ocr/`, and `tests/ocria/ocr-extra.test.ts` checks
them. The PNGs are fixed inputs: re-record their goldens, never redraw them.

```sh
OCRIA_DUMP=1 /tmp/lp-target/release/examples/ocria_dump "$MODELS" "$ORT" \
  tests/fixtures/golden/extra/ocr tests/fixtures/golden/extra/ocr/*.png
gzip -9 -n -f tests/fixtures/golden/extra/ocr/*.json
```

`locked.pdf` needs a password and is skipped. The PDF fixtures use the host's
Arial, Times New Roman and Courier New from `/System/Library/Fonts/Supplemental`
(see `tests/ocria/pdf-golden.ts`).

## Check that the recorder changes nothing

`verify-unpatched.rs` parses with the same configuration as `ocria_parse_dump`
and writes the markdown and the serialized pages. Build it in an unpatched
checkout of the tag and compare:

```sh
git clone /tmp/liteparse /tmp/liteparse-clean && cd /tmp/liteparse-clean
git checkout crates-v2.23.3
cp /path/to/ppu-ocria-nano/scripts/golden/verify-unpatched.rs crates/liteparse/examples/verify_unpatched.rs
CARGO_TARGET_DIR=/tmp/lp-target cargo build --release -p liteparse \
  --no-default-features --features ocria-nano --example verify_unpatched
mkdir /tmp/plain && ORT_DYLIB_PATH="$ORT" /tmp/lp-target/release/examples/verify_unpatched \
  "$MODELS" "$ORT" /tmp/plain tests/fixtures/pages/*.png tests/fixtures/pages/*.pdf
python -I scripts/golden/verify-unpatched.py /tmp/plain tests/fixtures/golden/parse
```

Result for these goldens: all 21 fixtures give the same markdown and the same
serialized pages. The check covers the pipeline from extraction to markdown.
The OCR dumps run the engine alone; on every PNG their `results` equal (text,
box, confidence) the engine output in the parse golden's `merge.input`
outcomes, so the unpatched check covers them too.

## Recorded checkpoints

Each dump holds a list of `{k, v}` stages in call order; `k` names the
checkpoint. The OCR dump also has `image`, `width`, `height`, `pixels_sha` and
`results`. The parse dump also has `image`, `text` (the markdown) and `pages`.
A checkpoint with a prefix (`turn.`, `retry.`, `sample.`, `first.`) comes from
the same code run on something other than the page's own final read.

OCR dump (`ocria_dump`), in the order the engine runs:

| Key                                                                                          | Value                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page.input`                                                                                 | Facts (`w`, `h`, `ch`, `sha`) of the RGB page.                                                                                                                                                                                      |
| `det.small`, `det.raw`, `det.pass`                                                           | One record per detector pass on the page. A page of small print has a second pass (`det.pass.long_side` tells them apart). New in `det.pass`: `scale`.                                                                              |
| `det.detect`                                                                                 | New. The result of one `detect_with_faint`: `second` (a second pass ran), `side`, `small_h`, `first` and `fine` boxes (second pass only), merged `boxes`, `faint`.                                                                  |
| `turn.det.*`, `turn.sample.*`, `turn.base.*`                                                 | New. The quarter-turn check: detection on the turned page, and the confidence samples of the turned and of the upright page (`read.*`, `rec.*` records).                                                                            |
| `page.turn`                                                                                  | New. `tried`, `tall`, `longer`, `margin`, `sampled`, `conf_turned`, `flip_turned`, `conf_upright`, `kept`.                                                                                                                          |
| `read.crops`, `router.probs`, `route`, `rec.prep`, `rec.read`, `read.routed`, `read.rescued` | The page's reading. `router.probs` has `gs` (group) and `os` (4-way orientation, was `fs`); `route` adds `orient_share` and `flip_hint`; `rec.read`, `read.routed` and `read.rescued` entries are `[text, confidence, word spans]`. |
| `retry.det.*`, `retry.sample.*`                                                              | New. The sideways retry (#667): coarse and full detection on the turned page, and its confidence sample.                                                                                                                            |
| `page.retry`                                                                                 | New. `router_sideways`, `low_conf_sideways`, `read_conf`, `tried`, and when tried `coarse_boxes`, `long_turned`, `long_upright`, `full`, `margin`, `conf_turned`, `flip_turned`, `kept`.                                            |
| `first.*`                                                                                    | New. The page reading that an accepted retry replaced. Without a retry, the plain keys are the only reading.                                                                                                                        |
| `page.sideways`, `page.gutter`, `page.reads`                                                 | Final values, after turn and retry. `page.reads` adds `orient_share` and `symbol`.                                                                                                                                                  |

The page's detection boxes are `det.detect[0]` (upright), or, after an accepted
turn, `turn.det.detect[0]`, or, after an accepted retry, `retry.det.detect`
(its last record). No fixture takes the retry path, so no golden has `retry.*`
records beyond `page.retry` with `tried: false`.

Parse dump (`ocria_parse_dump`), keys unchanged from v2.21.2 unless noted:
`extract.pages` (pages carry `auto_upright_turns` when it is not 0),
`table.inputs`, `table.raw` (PNG pages only), `merge.input`, `merge.pages`,
`project.pages`, `project.signals` (items carry `ocr` and `words`),
`table.inputs.final`, `table.raster`, `table.units`, `table.feats`,
`table.logits` (adds `x`, the unit embeddings `[n, d]`, and `order`),
`table.axial` (new: the axial grid head's input `grid_feats` `[rows * cols, d + 7]`,
band edges, and its outputs `merge_r`, `merge_d`, `hdr`, with the decoded
`grid_in`), `table.axial.grid` (new: the grid after the head's merging),
`table.model` (now with `blocks` and `classes`), `resegment.page`,
`reorder.page` (new: after the reading-order head), `layout.input`,
`layout.signals`, `layout.blocks`, `layout.pages`, `layout.text`, `final.pages`.
`table.axial` exists only for unruled tables on a model with the axial head
(`borderless.pdf`, `sideways.pdf`).

## Fixtures

The PNG and PDF pages in `tests/fixtures/pages` are made by PT Perkasa Pilar
Utama. `make-pdf-fixtures.py` writes `structured.pdf`, `borderless.pdf` and
`multipage.pdf`:

```sh
uv run --with reportlab==4.4.4 python -I scripts/golden/make-pdf-fixtures.py tests/fixtures/pages
```

No golden contains a model file, a charset or a model metadata file. Those
are Licensed Code under the OCRia-nano-1 license and stay out of this
repository.
