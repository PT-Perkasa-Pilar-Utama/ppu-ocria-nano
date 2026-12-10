// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

import { describe, expect, test } from "bun:test";

import type { ModelFile } from "../src/model-catalogue.js";
import {
  BASE_FILES,
  MODEL_BASE_URL,
  MODEL_FILES,
  MODEL_MIRROR_BASE_URL,
  MODEL_REVISION,
  MODEL_VERSION,
  RECOGNIZER_FILES,
  defaultModelUrl,
  mirrorModelUrl,
  verifyModelFile,
} from "../src/model-catalogue.js";
import { NodePlatformProvider } from "../src/processor/platform.node.js";

/**
 * LiteParse crates-v2.23.3, crates/liteparse/src/ocr/ocria/package.rs: the
 * size and SHA-256 of each file of the OCRia-nano v1.5.0 package, copied
 * here on purpose. MODEL_FILES must equal this list; do not derive one from
 * the other.
 */
const LITEPARSE_PINS: readonly { name: string; size: number; sha256: string }[] = [
  {
    name: "det.onnx",
    size: 1841590,
    sha256: "1b02389ed66947eedf208dbf8547491d8c03a929b4e17b9529a9b601a21f7f83",
  },
  {
    name: "det.meta.json",
    size: 17,
    sha256: "ada6b3c5de0800eb43fa81dbec714d47cd2a712a22952ef23cf38c805b27350e",
  },
  {
    name: "router.onnx",
    size: 159029,
    sha256: "daccb2e3ce3891b7cb95037ada3861e05fd288d7678d2a1e662d9483e04dd361",
  },
  {
    name: "rec_latin.onnx",
    size: 4923509,
    sha256: "5e97fcd6a2ce80dc0dbf7f5765d1536344dd6f89bb83444861b6d9432940db10",
  },
  {
    name: "rec_latin.u8.onnx",
    size: 4923509,
    sha256: "30cae919d054ab25a4cd161d268b3c8b54001d5a360fccb5a7c7385be3874508",
  },
  {
    name: "rec_latin.charset.json",
    size: 5106,
    sha256: "28750343723775058ac5f5455bca5d23bd31a9f93d887ae70260e3ac029988d0",
  },
  {
    name: "rec_latin.meta.json",
    size: 36,
    sha256: "955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd",
  },
  {
    name: "rec_cjk.onnx",
    size: 5549085,
    sha256: "369272ef08815c473f99c54f7835ccb9efe3c30f44ae0ee140cd30cf04bfd266",
  },
  {
    name: "rec_cjk.charset.json",
    size: 43274,
    sha256: "0e48eca81c1c0afa5a3e081fdf5fcbdc669e746e7e0a7f264e85ac76c496035b",
  },
  {
    name: "rec_cjk.meta.json",
    size: 36,
    sha256: "955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd",
  },
  {
    name: "rec_rtl.onnx",
    size: 4725018,
    sha256: "672586fdadcd5666887eafa9b58809644ec2e6d966884b3fcb16f2dfe6ed1637",
  },
  {
    name: "rec_rtl.charset.json",
    size: 1876,
    sha256: "8ad9b8f6c1bdc17b42a2351948e84a73c487f5bed7f783bc5e8474efad126a80",
  },
  {
    name: "rec_rtl.meta.json",
    size: 35,
    sha256: "1094046ecf470064c93cf757f569691e81f664fb62fbd1cbca0cc8421dd8c488",
  },
  {
    name: "rec_world.onnx",
    size: 11045186,
    sha256: "48ecf28f1643f8a606e9fb15a523ef5480bc69d552a6fff70062262286ad588a",
  },
  {
    name: "rec_world.charset.json",
    size: 11602,
    sha256: "ebfd39142cec3f267eda2b81b42966ac9b0f73841a52285770f4db40a016d689",
  },
  {
    name: "rec_world.meta.json",
    size: 36,
    sha256: "955ab1af09fed77c7da9449693e4a1aab79ca50c9fb258a4c431e9acec0e21dd",
  },
  {
    name: "tablenet.onnx",
    size: 25319221,
    sha256: "29835cbe0fb30eef1594b255fa474d2bffc261c01439dd6a6c4b8bb38aedfeba",
  },
  {
    name: "tablenet_axial.bin",
    size: 1731674,
    sha256: "de72d28d308d8fac68c7d7277312abab36ba35a2c53fd71c79bdf6f149727921",
  },
];

// SAFETY: Object.keys of a Record<ModelFile, _> lists exactly its ModelFile keys.
const ROLES = Object.keys(MODEL_FILES) as ModelFile[];

/** The real bytes of a small pinned file, from the warmed disk cache. */
function realBytes(file: ModelFile): Promise<ArrayBuffer> {
  return new NodePlatformProvider().loadResource(undefined, defaultModelUrl(file));
}

describe("pinned files", () => {
  test("MODEL_FILES holds exactly the files LiteParse pins, with its sizes and SHA-256 sums", () => {
    const ours = ROLES.map((r) => MODEL_FILES[r]).toSorted((a, b) => a.name.localeCompare(b.name));
    const theirs = LITEPARSE_PINS.toSorted((a, b) => a.name.localeCompare(b.name));
    expect(ours).toEqual(theirs);
  });

  test("scripts/mirror/README.md lists the same SHA-256 for every file", async () => {
    const readme = await Bun.file(`${import.meta.dir}/../scripts/mirror/README.md`).text();
    for (const role of ROLES) {
      const pin = MODEL_FILES[role];
      expect(readme).toContain(`\`${pin.name}\``);
      expect(readme).toContain(`\`${pin.sha256}\``);
    }
  });

  test("the release is v1.5.0 at LlamaIndex's tagged commit", () => {
    expect(MODEL_VERSION).toBe("1.5.0");
    expect(MODEL_REVISION).toBe("9e074d140b17716aa81dc697c2836726a62e0848");
    expect(MODEL_BASE_URL).toBe(
      `https://huggingface.co/llamaindex/OCRia-nano/resolve/${MODEL_REVISION}`
    );
  });

  test("every recognizer and base file is in the catalogue", () => {
    const known = new Set<string>(ROLES);
    for (const files of Object.values(RECOGNIZER_FILES)) {
      expect(known.has(files.model)).toBe(true);
      expect(known.has(files.charset)).toBe(true);
      if (files.meta) expect(known.has(files.meta)).toBe(true);
    }
    for (const file of BASE_FILES) expect(known.has(file)).toBe(true);
    // The first service start needs the Latin recognizer; the others load on first use.
    expect(BASE_FILES).toContain(RECOGNIZER_FILES.latin.model);
    expect(BASE_FILES).not.toContain(RECOGNIZER_FILES.cjk.model);
  });
});

describe("model URLs", () => {
  test("the upstream URL is the file name under the pinned revision", () => {
    expect(defaultModelUrl("det")).toBe(`${MODEL_BASE_URL}/det.onnx`);
    expect(defaultModelUrl("layout")).toBe(`${MODEL_BASE_URL}/tablenet.onnx`);
  });

  test("the mirror URL is the same file name under the version folder", () => {
    expect(mirrorModelUrl("det")).toBe(`${MODEL_MIRROR_BASE_URL}/det.onnx`);
    expect(MODEL_MIRROR_BASE_URL.endsWith(`/v${MODEL_VERSION}`)).toBe(true);
  });
});

describe("verifyModelFile", () => {
  test("accepts the real bytes of a pinned file", async () => {
    await verifyModelFile("detMeta", await realBytes("detMeta"));
    await verifyModelFile("recRtlMeta", await realBytes("recRtlMeta"));
  });

  test("rejects a wrong size and names the file, both sizes and the release", async () => {
    const real = await realBytes("detMeta");
    const short = real.slice(0, real.byteLength - 1);
    await expect(verifyModelFile("detMeta", short)).rejects.toThrow(
      "det.meta.json: 16 bytes, expected 17 (OCRia-nano 1.5.0)"
    );
    await expect(verifyModelFile("detMeta", new ArrayBuffer(0))).rejects.toThrow("0 bytes");
  });

  test("rejects the right size with a wrong SHA-256", async () => {
    const real = new Uint8Array(await realBytes("detMeta"));
    const flipped = real.slice();
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    await expect(verifyModelFile("detMeta", flipped.buffer)).rejects.toThrow(
      `sha256 ${new Bun.CryptoHasher("sha256").update(flipped).digest("hex")}, expected ${MODEL_FILES.detMeta.sha256}`
    );
  });

  test("checks the size only where the runtime has no WebCrypto", async () => {
    const real = new Uint8Array(await realBytes("detMeta"));
    const flipped = real.slice();
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    const saved = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    try {
      await verifyModelFile("detMeta", flipped.buffer);
      await expect(verifyModelFile("detMeta", new ArrayBuffer(3))).rejects.toThrow("3 bytes");
    } finally {
      if (saved) Object.defineProperty(globalThis, "crypto", saved);
    }
  });
});
