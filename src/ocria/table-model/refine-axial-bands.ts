// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/mod.rs `refine_grid_axial`, `fill_bands` (crates-v2.23.3, Apache-2.0): row and column bands of a grid.

import { clamp, f32 } from "../rust.js";

const BAND_SPREAD = f32(0.45);
const BAND_EPS = f32(1e-3);
const BAND_GAP_EPS = f32(1e-4);

/** Whether band `k` has a measured extent (finite ends, `hi > lo`). */
function measured(lo: Float32Array, hi: Float32Array, k: number): boolean {
  return Number.isFinite(lo[k]) && Number.isFinite(hi[k]) && hi[k] > lo[k];
}

/**
 * Fill the bands no one-row (one-column) cell measured: interpolate between the nearest
 * measured bands (or extend from the one beside), then pull overlapping neighbours apart.
 * `lo` and `hi` are the bands' normalised ends, updated in place.
 */
export function fillBands(lo: Float32Array, hi: Float32Array): void {
  const n = lo.length;
  const valid: number[] = [];
  for (let k = 0; k < n; k++) if (measured(lo, hi, k)) valid.push(k);
  if (valid.length === 0) {
    for (let k = 0; k < n; k++) {
      lo[k] = f32(k / n);
      hi[k] = f32(f32(k + 1) / n);
    }
    return;
  }
  for (let k = 0; k < n; k++) {
    if (measured(lo, hi, k)) continue;
    const lt = valid.findLast((j) => j < k);
    const rt = valid.find((j) => j > k);
    let c: number;
    let h: number;
    if (lt !== undefined && rt !== undefined) {
      const t = f32(f32(k - lt) / f32(rt - lt));
      c = f32(
        f32(f32(f32(1 - t) * 0.5) * f32(lo[lt] + hi[lt])) + f32(f32(t * 0.5) * f32(lo[rt] + hi[rt]))
      );
      h = f32(0.5 * f32(f32(hi[lt] - lo[lt]) + f32(hi[rt] - lo[rt])));
    } else if (lt !== undefined) {
      h = f32(hi[lt] - lo[lt]);
      c = f32(f32(hi[lt] + f32(f32(k - lt) * h)) - f32(0.5 * h));
    } else if (rt !== undefined) {
      h = f32(hi[rt] - lo[rt]);
      c = f32(f32(lo[rt] - f32(f32(rt - k) * h)) + f32(0.5 * h));
    } else {
      c = 0.5;
      h = f32(1 / n);
    }
    lo[k] = clamp(f32(c - f32(BAND_SPREAD * h)), 0, 1);
    hi[k] = clamp(f32(c + f32(BAND_SPREAD * h)), Math.min(f32(lo[k] + BAND_EPS), 1), 1);
  }
  for (let k = 0; k < n - 1; k++) {
    if (hi[k] > lo[k + 1]) {
      const m = f32(0.5 * f32(hi[k] + lo[k + 1]));
      hi[k] = Math.max(f32(lo[k] + BAND_GAP_EPS), m);
      lo[k + 1] = Math.min(f32(hi[k + 1] - BAND_GAP_EPS), m);
    }
  }
}
