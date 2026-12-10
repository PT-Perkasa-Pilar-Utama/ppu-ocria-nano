// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

import { describe, expect, test } from "bun:test";

import { ModelLoader } from "../src/core/model-loader.js";
import type { PlatformProvider } from "../src/core/platform.js";
import type { OcriaNanoOptions } from "../src/interface.js";

function loader(needsU8: boolean | undefined, options: OcriaNanoOptions = {}): ModelLoader {
  // SAFETY: recognizerFile reads only `needsU8Weights`.
  const platform = {
    needsU8Weights: needsU8 === undefined ? undefined : () => needsU8,
  } as unknown as PlatformProvider;
  return new ModelLoader(platform, options, () => {});
}

describe("ModelLoader.recognizerFile", () => {
  test("the Latin recognizer is the int8 file unless the platform needs uint8 weights", () => {
    expect(loader(false).recognizerFile(0)).toBe("recLatin");
    expect(loader(undefined).recognizerFile(0)).toBe("recLatin");
    expect(loader(true).recognizerFile(0)).toBe("recLatinU8");
  });

  test("the other groups have no uint8 copy", () => {
    for (const group of [1, 2, 3]) {
      expect(loader(true).recognizerFile(group)).not.toBe("recLatinU8");
    }
    expect(loader(true).recognizerFile(1)).toBe("recCjk");
  });

  test("a Latin recognizer the caller names stays, unless they name a uint8 one too", () => {
    const mine = new ArrayBuffer(1);
    expect(loader(true, { models: { recLatin: mine } }).recognizerFile(0)).toBe("recLatin");
    expect(loader(true, { models: { recLatin: mine, recLatinU8: mine } }).recognizerFile(0)).toBe(
      "recLatinU8"
    );
    expect(loader(true, { models: { recLatinU8: mine } }).recognizerFile(0)).toBe("recLatinU8");
  });
});
