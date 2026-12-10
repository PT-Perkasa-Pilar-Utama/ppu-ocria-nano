// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Whether the Latin recognizer must be the uint8-weight copy. Port of
// `needs_u8_weights` in liteparse crates/liteparse/src/ocr/ocria/mod.rs
// (crates-v2.23.3, Apache-2.0), which asks the CPU through
// `is_x86_feature_detected!`. Node has no such call, so the flags are read
// from the operating system instead.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** What the check reads from the machine; replaced in tests. */
export type CpuProbe = {
  arch: string;
  platform: string;
  /** The text of /proc/cpuinfo (Linux). */
  cpuinfo: () => string;
  /** The output of `sysctl -n machdep.cpu.leaf7_features` (macOS). */
  leaf7Features: () => string;
};

/** Both VNNI flags as the kernel spells them; either one makes int8 convolutions exact. */
const LINUX_VNNI_FLAGS = new Set(["avx512_vnni", "avx_vnni"]);

/** The macOS spellings, compared in lower case without underscores. */
const MAC_VNNI_FLAGS = new Set(["avx512vnni", "avxvnni"]);

/**
 * Whether the first `flags` line of a /proc/cpuinfo text lists a VNNI flag. Undefined when
 * the text has no `flags` line, so the CPU's features are unknown.
 */
export function linuxHasVnni(cpuinfo: string): boolean | undefined {
  const line = cpuinfo.split("\n").find((l) => /^flags\s*:/.test(l));
  if (line === undefined) return undefined;
  return line
    .slice(line.indexOf(":") + 1)
    .split(/\s+/)
    .some((flag) => LINUX_VNNI_FLAGS.has(flag));
}

/** Whether a `machdep.cpu.leaf7_features` list names a VNNI feature; undefined for an empty list. */
export function macHasVnni(leaf7Features: string): boolean | undefined {
  const flags = leaf7Features.trim().split(/\s+/).filter(Boolean);
  if (flags.length === 0) return undefined;
  return flags.some((flag) => MAC_VNNI_FLAGS.has(flag.toLowerCase().replaceAll("_", "")));
}

/**
 * Whether this CPU needs the uint8-weight recognizers. ONNX Runtime runs int8-weight (U8S8)
 * convolutions on x86-64 without VNNI with VPMADDUBSW, whose 16-bit pair sums saturate, so the
 * output differs from every other CPU (upstream measured CER 0.047 -> 0.065 on an EPYC 7R13).
 * The `*.u8.onnx` copy holds the same weights as uint8: the same output everywhere, but the
 * recognizer runs 1.75x slower than int8 where VNNI exists.
 *
 * Other architectures never need it. On x86-64 the flags come from /proc/cpuinfo (Linux) or
 * sysctl (macOS). Where they cannot be read (Windows, a restricted container, a failed
 * sysctl) the answer is true: the uint8 copy gives the same output on every CPU, and the
 * cost of a wrong answer is speed, not accuracy.
 */
export function needsU8WeightsOn(probe: CpuProbe): boolean {
  if (probe.arch !== "x64") return false;
  try {
    if (probe.platform === "linux") return !(linuxHasVnni(probe.cpuinfo()) ?? false);
    if (probe.platform === "darwin") return !(macHasVnni(probe.leaf7Features()) ?? false);
  } catch {
    // unreadable flags: take the safe answer below
  }
  return true;
}

const hostProbe: CpuProbe = {
  arch: process.arch,
  platform: process.platform,
  cpuinfo: () => readFileSync("/proc/cpuinfo", "utf8"),
  leaf7Features: () =>
    execFileSync("sysctl", ["-n", "machdep.cpu.leaf7_features"], {
      encoding: "utf8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    }),
};

let cached: boolean | undefined;

/** `needsU8WeightsOn` for this machine, read once per process. */
export function needsU8Weights(): boolean {
  cached ??= needsU8WeightsOn(hostProbe);
  return cached;
}
