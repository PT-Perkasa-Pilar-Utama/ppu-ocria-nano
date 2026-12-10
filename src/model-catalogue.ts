// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The OCRia-nano files this package runs, pinned as LiteParse
// crates-v2.23.3 pins them (crates/liteparse/src/ocr/ocria/package.rs): by
// release, size and SHA-256. The weights, charsets and metadata are LlamaIndex's,
// under the OCRia-nano-1 license, not this package's license; they are
// downloaded at run time and never bundled.

/** The model files of OCRia-nano, by role. */
export type ModelFile =
  | "det"
  | "detMeta"
  | "router"
  | "recLatin"
  | "recLatinU8"
  | "recLatinCharset"
  | "recLatinMeta"
  | "recCjk"
  | "recCjkCharset"
  | "recCjkMeta"
  | "recRtl"
  | "recRtlCharset"
  | "recRtlMeta"
  | "recWorld"
  | "recWorldCharset"
  | "recWorldMeta"
  | "layout"
  | "layoutAxial";

/** A released file: its name in the model repository, its size in bytes and its SHA-256. */
export type PinnedFile = { name: string; size: number; sha256: string };

export const MODEL_FILES: Readonly<Record<ModelFile, PinnedFile>> = {
  det: {
    name: "det.onnx",
    size: 1841590,
    sha256: "1b02389ed66947eedf208dbf8547491d8c03a929b4e17b9529a9b601a21f7f83",
  },
  detMeta: {
    name: "det.meta.json",
    size: 17,
    sha256: "ada6b3c5de0800eb43fa81dbec714d47cd2a712a22952ef23cf38c805b27350e",
  },
  router: {
    name: "router.onnx",
    size: 159029,
    sha256: "daccb2e3ce3891b7cb95037ada3861e05fd288d7678d2a1e662d9483e04dd361",
  },
  recLatin: {
    name: "rec_latin.onnx",
    size: 4923509,
    sha256: "5e97fcd6a2ce80dc0dbf7f5765d1536344dd6f89bb83444861b6d9432940db10",
  },
  recLatinU8: {
    name: "rec_latin.u8.onnx",
    size: 4923509,
    sha256: "30cae919d054ab25a4cd161d268b3c8b54001d5a360fccb5a7c7385be3874508",
  },
  recLatinCharset: {
    name: "rec_latin.charset.json",
    size: 5106,
    sha256: "28750343723775058ac5f5455bca5d23bd31a9f93d887ae70260e3ac029988d0",
  },
  recLatinMeta: {
    name: "rec_latin.meta.json",
    size: 36,
    sha256: "955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd",
  },
  recCjk: {
    name: "rec_cjk.onnx",
    size: 5549085,
    sha256: "369272ef08815c473f99c54f7835ccb9efe3c30f44ae0ee140cd30cf04bfd266",
  },
  recCjkCharset: {
    name: "rec_cjk.charset.json",
    size: 43274,
    sha256: "0e48eca81c1c0afa5a3e081fdf5fcbdc669e746e7e0a7f264e85ac76c496035b",
  },
  recCjkMeta: {
    name: "rec_cjk.meta.json",
    size: 36,
    sha256: "955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd",
  },
  recRtl: {
    name: "rec_rtl.onnx",
    size: 4725018,
    sha256: "672586fdadcd5666887eafa9b58809644ec2e6d966884b3fcb16f2dfe6ed1637",
  },
  recRtlCharset: {
    name: "rec_rtl.charset.json",
    size: 1876,
    sha256: "8ad9b8f6c1bdc17b42a2351948e84a73c487f5bed7f783bc5e8474efad126a80",
  },
  recRtlMeta: {
    name: "rec_rtl.meta.json",
    size: 35,
    sha256: "1094046ecf470064c93cf757f569691e81f664fb62fbd1cbca0cc8421dd8c488",
  },
  recWorld: {
    name: "rec_world.onnx",
    size: 11045186,
    sha256: "48ecf28f1643f8a606e9fb15a523ef5480bc69d552a6fff70062262286ad588a",
  },
  recWorldCharset: {
    name: "rec_world.charset.json",
    size: 11602,
    sha256: "ebfd39142cec3f267eda2b81b42966ac9b0f73841a52285770f4db40a016d689",
  },
  recWorldMeta: {
    name: "rec_world.meta.json",
    size: 36,
    sha256: "955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd",
  },
  layout: {
    name: "tablenet.onnx",
    size: 25319221,
    sha256: "29835cbe0fb30eef1594b255fa474d2bffc261c01439dd6a6c4b8bb38aedfeba",
  },
  layoutAxial: {
    name: "tablenet_axial.bin",
    size: 1731674,
    sha256: "de72d28d308d8fac68c7d7277312abab36ba35a2c53fd71c79bdf6f149727921",
  },
};

/**
 * The files of one script group's recognizer. `modelU8` is the uint8-weight copy LiteParse
 * loads on x86-64 without VNNI, where ONNX Runtime's int8 convolutions saturate.
 */
export type RecognizerFiles = {
  model: ModelFile;
  modelU8?: ModelFile;
  charset: ModelFile;
  meta: ModelFile;
};

/** Each script group's recognizer files, in the router's group order. */
export const RECOGNIZER_FILES: Readonly<
  Record<"latin" | "cjk" | "rtl" | "world", RecognizerFiles>
> = {
  latin: {
    model: "recLatin",
    modelU8: "recLatinU8",
    charset: "recLatinCharset",
    meta: "recLatinMeta",
  },
  cjk: { model: "recCjk", charset: "recCjkCharset", meta: "recCjkMeta" },
  rtl: { model: "recRtl", charset: "recRtlCharset", meta: "recRtlMeta" },
  world: { model: "recWorld", charset: "recWorldCharset", meta: "recWorldMeta" },
};

/** The files a service loads when it starts; the other recognizers load on first use. */
export const BASE_FILES: readonly ModelFile[] = [
  "det",
  "detMeta",
  "router",
  "recLatin",
  "recLatinCharset",
  "recLatinMeta",
];

/** The OCRia-nano release these pins belong to. */
export const MODEL_VERSION = "1.5.0";

/** Commit of llamaindex/OCRia-nano at tag v1.5.0 (the tag can move; the commit cannot). */
export const MODEL_REVISION = "9e074d140b17716aa81dc697c2836726a62e0848";

/** LlamaIndex's Hugging Face repository at {@link MODEL_REVISION}. */
export const MODEL_BASE_URL: string = `https://huggingface.co/llamaindex/OCRia-nano/resolve/${MODEL_REVISION}`;

/**
 * The unmodified v1.5.0 files on this project's Hugging Face mirror, with
 * LlamaIndex's license and credit; read when the upstream download fails.
 */
export const MODEL_MIRROR_BASE_URL =
  "https://huggingface.co/snowfluke/ppu-ocria-nano-models/resolve/main/v1.5.0";

/** Upstream URL of a model file. */
export function defaultModelUrl(file: ModelFile): string {
  return `${MODEL_BASE_URL}/${MODEL_FILES[file].name}`;
}

/** Mirror URL of a model file. */
export function mirrorModelUrl(file: ModelFile): string {
  return `${MODEL_MIRROR_BASE_URL}/${MODEL_FILES[file].name}`;
}

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Check downloaded bytes against a file's pin: the size always, the SHA-256
 * where the runtime has WebCrypto (Node, Bun, Deno and browsers; React Native
 * has none, and the download is then checked by size over HTTPS only).
 */
export async function verifyModelFile(file: ModelFile, bytes: ArrayBuffer): Promise<void> {
  const pin = MODEL_FILES[file];
  if (bytes.byteLength !== pin.size) {
    throw new Error(
      `${pin.name}: ${bytes.byteLength} bytes, expected ${pin.size} (OCRia-nano ${MODEL_VERSION})`
    );
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return;
  const got = hex(await subtle.digest("SHA-256", bytes));
  if (got !== pin.sha256) {
    throw new Error(
      `${pin.name}: sha256 ${got}, expected ${pin.sha256} (OCRia-nano ${MODEL_VERSION})`
    );
  }
}
