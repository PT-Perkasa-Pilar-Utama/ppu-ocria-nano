// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Which CPUs get the uint8-weight Latin recognizer (`needs_u8_weights` in
// liteparse crates-v2.23.3). The host's own answer is not tested: this project's
// CI cannot run x86-64 without VNNI, so the cases below feed recorded flag text.

import { describe, expect, test } from "bun:test";

import type { CpuProbe } from "../src/processor/cpu-features.js";
import {
  linuxHasVnni,
  macHasVnni,
  needsU8Weights,
  needsU8WeightsOn,
} from "../src/processor/cpu-features.js";

const NO_FILE = (): never => {
  throw new Error("unreadable");
};

function probe(over: Partial<CpuProbe>): CpuProbe {
  return {
    arch: "x64",
    platform: "linux",
    cpuinfo: NO_FILE,
    leaf7Features: NO_FILE,
    ...over,
  };
}

const ZEN3 = "processor\t: 0\nflags\t\t: fpu vme sse4_2 avx avx2 bmi2 vaes vpclmulqdq rdpid\n";
const ICE_LAKE = "flags\t: fpu avx2 avx512f avx512bw avx512_vnni avx512_vbmi2\n";
const ALDER_LAKE = "flags\t: fpu avx2 avx_vnni gfni\n";

describe("linuxHasVnni", () => {
  test("reads the avx512_vnni and avx_vnni flags", () => {
    expect(linuxHasVnni(ICE_LAKE)).toBe(true);
    expect(linuxHasVnni(ALDER_LAKE)).toBe(true);
    expect(linuxHasVnni(ZEN3)).toBe(false);
  });

  test("does not take a longer flag name for a VNNI flag", () => {
    expect(linuxHasVnni("flags\t: avx512_vnni_extra avx_vnnix\n")).toBe(false);
  });

  test("is undefined without a flags line", () => {
    expect(linuxHasVnni("model name\t: some cpu\n")).toBeUndefined();
  });
});

describe("macHasVnni", () => {
  test("reads AVX512VNNI and AVXVNNI in any case", () => {
    expect(macHasVnni("RDWRFSGS AVX2 AVX512F AVX512VNNI GFNI")).toBe(true);
    expect(macHasVnni("avx_vnni")).toBe(true);
    expect(macHasVnni("RDWRFSGS AVX2 AVX512F GFNI")).toBe(false);
  });

  test("is undefined for an empty list", () => {
    expect(macHasVnni("  \n")).toBeUndefined();
  });
});

describe("needsU8WeightsOn", () => {
  test("no on other architectures", () => {
    expect(needsU8WeightsOn(probe({ arch: "arm64", platform: "darwin" }))).toBe(false);
    expect(needsU8WeightsOn(probe({ arch: "arm64", platform: "linux" }))).toBe(false);
    expect(needsU8WeightsOn(probe({ arch: "arm64", platform: "win32" }))).toBe(false);
  });

  test("on Linux x86-64: yes without VNNI, no with it", () => {
    expect(needsU8WeightsOn(probe({ cpuinfo: () => ZEN3 }))).toBe(true);
    expect(needsU8WeightsOn(probe({ cpuinfo: () => ICE_LAKE }))).toBe(false);
    expect(needsU8WeightsOn(probe({ cpuinfo: () => ALDER_LAKE }))).toBe(false);
  });

  test("on macOS x86-64: yes without VNNI, no with it", () => {
    const mac = { platform: "darwin" };
    expect(needsU8WeightsOn(probe({ ...mac, leaf7Features: () => "AVX2 BMI2" }))).toBe(true);
    expect(needsU8WeightsOn(probe({ ...mac, leaf7Features: () => "AVX2 AVX512VNNI" }))).toBe(false);
  });

  test("yes where the flags cannot be read, as the uint8 copy is exact on every CPU", () => {
    expect(needsU8WeightsOn(probe({}))).toBe(true);
    expect(needsU8WeightsOn(probe({ cpuinfo: () => "model name : x\n" }))).toBe(true);
    expect(needsU8WeightsOn(probe({ platform: "darwin" }))).toBe(true);
    expect(needsU8WeightsOn(probe({ platform: "win32" }))).toBe(true);
  });
});

test("this host's answer is a boolean that stays the same", () => {
  expect(needsU8Weights()).toBe(needsU8Weights());
  if (process.arch !== "x64") expect(needsU8Weights()).toBe(false);
});
