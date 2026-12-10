---
license: other
license_name: ocria-nano-1-license
license_link: https://huggingface.co/snowfluke/ppu-ocria-nano-models/blob/main/v1.5.0/LICENSE
tags:
  - onnx
  - ocr
---

# OCRia-nano model files (mirror)

This repository is an unmodified copy of the OCRia-nano v1.5.0 model files
by **LlamaIndex, Inc.** The original is
[llamaindex/OCRia-nano](https://huggingface.co/llamaindex/OCRia-nano),
tag `v1.5.0`, commit `9e074d140b17716aa81dc697c2836726a62e0848`. The folder
`v1.0.0` keeps the OCRia-nano-1 v1.0.0 files, which ppu-ocria-nano 0.1.x reads.

[ppu-ocria-nano](https://github.com/PT-Perkasa-Pilar-Utama/ppu-ocria-nano)
downloads from LlamaIndex's repository and reads this copy only when that
download fails. Every file in `v1.5.0` has the size and SHA-256 that LiteParse
crates-v2.23.3 pins, and the library checks both.

No file is modified. This repository is not affiliated with or endorsed by
LlamaIndex.

## License

The files are licensed by LlamaIndex under the OCRia-nano-1 license, a
modified AI Pubs Open RAIL-M license. A copy is in
[`v1.5.0/LICENSE`](v1.5.0/LICENSE). The use restrictions of its Attachment A
apply to you when you download or use these files. In short, they forbid use:

- by an entity with more than USD 2,000,000 in gross revenue in the prior
  year, or more than USD 2,000,000 in total funding, except for personal use
  or Research Purposes;
- to provide, or as part of, a product or service that offers document
  parsing, OCR or extraction and competes with a product of LlamaIndex or its
  affiliates (such as LlamaParse and LlamaCloud), except for Research
  Purposes.

Read the license itself; this summary does not replace it. For other uses,
contact LlamaIndex at <https://www.llamaindex.ai/contact>.

## Files

The files of `v1.5.0`:

| File                     | Role                             | SHA-256                                                            |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------ |
| `det.onnx`               | text-line detector               | `1b02389ed66947eedf208dbf8547491d8c03a929b4e17b9529a9b601a21f7f83` |
| `det.meta.json`          | detector threshold               | `ada6b3c5de0800eb43fa81dbec714d47cd2a712a22952ef23cf38c805b27350e` |
| `router.onnx`            | script router                    | `daccb2e3ce3891b7cb95037ada3861e05fd288d7678d2a1e662d9483e04dd361` |
| `rec_latin.onnx`         | Latin recognizer                 | `5e97fcd6a2ce80dc0dbf7f5765d1536344dd6f89bb83444861b6d9432940db10` |
| `rec_latin.u8.onnx`      | Latin recognizer, uint8 weights  | `30cae919d054ab25a4cd161d268b3c8b54001d5a360fccb5a7c7385be3874508` |
| `rec_latin.charset.json` | Latin character set              | `28750343723775058ac5f5455bca5d23bd31a9f93d887ae70260e3ac029988d0` |
| `rec_latin.meta.json`    | Latin recognizer metadata        | `955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd` |
| `rec_cjk.onnx`           | CJK recognizer                   | `369272ef08815c473f99c54f7835ccb9efe3c30f44ae0ee140cd30cf04bfd266` |
| `rec_cjk.charset.json`   | CJK character set                | `0e48eca81c1c0afa5a3e081fdf5fcbdc669e746e7e0a7f264e85ac76c496035b` |
| `rec_cjk.meta.json`      | CJK recognizer metadata          | `955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd` |
| `rec_rtl.onnx`           | Arabic and Hebrew recognizer     | `672586fdadcd5666887eafa9b58809644ec2e6d966884b3fcb16f2dfe6ed1637` |
| `rec_rtl.charset.json`   | RTL character set                | `8ad9b8f6c1bdc17b42a2351948e84a73c487f5bed7f783bc5e8474efad126a80` |
| `rec_rtl.meta.json`      | RTL recognizer metadata          | `1094046ecf470064c93cf757f569691e81f664fb62fbd1cbca0cc8421dd8c488` |
| `rec_world.onnx`         | world-script recognizer          | `48ecf28f1643f8a606e9fb15a523ef5480bc69d552a6fff70062262286ad588a` |
| `rec_world.charset.json` | world-script character set       | `ebfd39142cec3f267eda2b81b42966ac9b0f73841a52285770f4db40a016d689` |
| `rec_world.meta.json`    | world-script recognizer metadata | `955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd` |
| `tablenet.onnx`          | LayoutNet (tables, layout)       | `29835cbe0fb30eef1594b255fa474d2bffc261c01439dd6a6c4b8bb38aedfeba` |
| `tablenet_axial.bin`     | LayoutNet table grid head        | `de72d28d308d8fac68c7d7277312abab36ba35a2c53fd71c79bdf6f149727921` |

`rec_latin.u8.onnx` holds the Latin weights as uint8. LiteParse loads it on x86-64
processors without VNNI, where the int8 copy gives different output.
