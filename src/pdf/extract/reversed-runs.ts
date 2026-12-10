// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): fix_reversed_runs.

import { f32, totalCmp } from "../../ocria/rust.js";
import type { TextItem } from "../../ocria/types/text-item.js";

/** Bracket pairs PDFium mirrors when it reorders a line: `[opening, closing]`. */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["（", "）"],
  ["［", "］"],
  ["｛", "｝"],
];

/**
 * `fix_reversed_runs`: clean up the runs split off a line PDFium handed back in right-to-left
 * order (see `reversed_run` in page-text.ts). The spaces it emitted between them sit on whichever
 * side of a run the reordering left them, so a run is followed by a space only when the next run
 * on its line starts a visible gap away. PDFium also mirrors the brackets it reorders: "(40)" comes
 * back as ")", "40", "(" from left to right. A lone bracket is turned to face the text it touches:
 * opening when only the run on its right abuts it, closing when only the one on its left does.
 */
export function fixReversedRuns(items: TextItem[], reversed: readonly number[]): void {
  if (reversed.length === 0) return;
  // Upright items by top edge. A run's line-mates must overlap it vertically, so each run scans
  // only the window from one tallest-item height above its top to its bottom, instead of the
  // whole page (a dense reversed page splits into thousands of runs). The Rust sort is unstable:
  // items of equal `y` all fall on the same side of the window bounds, and the scan reduces them
  // by `min` and `or`, so their order never reaches the output.
  const upright: number[] = [];
  items.forEach((it, j) => {
    if (it.rotation === 0) upright.push(j);
  });
  upright.sort((a, b) => totalCmp(items[a].y, items[b].y));
  let maxH = 0;
  for (const j of upright) maxH = Math.max(maxH, items[j].height);
  for (const i of reversed) {
    const it = items[i];
    const left = it.x;
    const right = f32(it.x + it.width);
    const itBottom = f32(it.y + it.height);
    const sameLine = (o: TextItem): boolean => {
      const overlap = f32(Math.min(f32(o.y + o.height), itBottom) - Math.max(o.y, it.y));
      return overlap > f32(f32(0.5) * Math.min(o.height, it.height)) && o.rotation === 0;
    };
    // A gap narrower than this is kerning or overhang, not a space.
    const tol = f32(f32(0.12) * Math.max(it.height, 1));
    let nextGap: number | null = null;
    let abutsLeft = false;
    // `partition_point`: the first upright item whose top is above the window.
    const windowTop = f32(it.y - maxH);
    let lo = 0;
    let hi = upright.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[upright[mid]].y <= windowTop) lo = mid + 1;
      else hi = mid;
    }
    for (let k = lo; k < upright.length; k++) {
      const j = upright[k];
      const o = items[j];
      if (o.y >= itBottom) break;
      if (j === i || !sameLine(o)) continue;
      const oRight = f32(o.x + o.width);
      if (oRight > right && o.x > left) {
        const gap = f32(o.x - right);
        nextGap = nextGap === null ? gap : Math.min(nextGap, gap);
      }
      if (o.x < left && Math.abs(f32(oRight - left)) <= tol) abutsLeft = true;
    }
    const followedBySpace = nextGap !== null && nextGap > tol;
    const abutsRight = nextGap !== null && Math.abs(nextGap) <= tol;
    const cs = Array.from(it.text);
    const pair =
      cs.length === 1
        ? PAIRS.find(([open, close]) => cs[0] === open || cs[0] === close)
        : undefined;
    const item = items[i];
    item.followed_by_space = followedBySpace;
    if (pair !== undefined) {
      if (!abutsLeft && abutsRight) item.text = pair[0];
      else if (abutsLeft && !abutsRight) item.text = pair[1];
    }
  }
}
