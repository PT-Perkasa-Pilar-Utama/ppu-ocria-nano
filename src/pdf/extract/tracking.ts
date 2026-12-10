// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): tracking_generated_spaces, tracking_line.

import { f32, isWhitespace, totalCmp } from "../../ocria/rust.js";
import type { TextPage } from "../pdfium/text-page.js";
import type { RectF } from "../pdfium/types.js";
import { CharInfoChunks, charFromU32, isGenerated } from "./chars.js";

/** Generated spaces on a line for it to be read as tracked (letter-spaced) text. */
const MIN_GENERATED_SPACES = 3;
/** Least tracking (per em) that counts: ordinary text abuts at about 0. */
const MIN_TRACKING = f32(0.1);
/** Slack (per em) a generated space may exceed the tracking by and still be tracking only. */
const TRACKING_SLACK = f32(0.12);

/** The generated spaces that only mark letter-spacing, and the tracking (per em) of every character on a tracked line. */
export type Tracking = { spaces: Set<number>; perChar: Map<number, number> };

/** One adjacent glyph pair: its gap, the generated space between them, and the larger em of the two. */
type Pair = { gap: number; space: number | null; em: number };

/**
 * `tracking_generated_spaces`: PDFium-generated spaces that only mark letter-spacing: with
 * character spacing (Tc) every glyph sits apart from the next, and PDFium inserts a space wherever
 * the gap passes its own threshold ("P h o n e", "TRI NI TY"). On a line whose glyphs without a
 * space between them sit at least 0.1 em (of the loose box height) apart (tracked text; ordinary
 * text abuts at ~0), a generated space whose gap is no wider than that tracking plus 0.12 em is
 * dropped. Gaps come from the loose (advance) boxes, so they measure spacing, not glyph shape.
 * The tracking of every character on a tracked line is returned too: the missing-space recovery
 * subtracts it from the gaps it measures.
 */
export function trackingGeneratedSpaces(textPage: TextPage, charCount: number): Tracking {
  const out: Tracking = { spaces: new Set(), perChar: new Map() };
  const chunks = new CharInfoChunks(textPage);
  let start = 0;
  while (start < charCount) {
    let end = start;
    let generated = 0;
    while (end < charCount) {
      const rec = chunks.record(end);
      if (rec === undefined || rec.unicode === 0x0a || rec.unicode === 0x0d) break;
      if (rec.unicode === 0x20 && isGenerated(rec)) generated += 1;
      end += 1;
    }
    if (generated >= MIN_GENERATED_SPACES) trackingLine(chunks, start, end, out);
    start = end + 1;
  }
  return out;
}

function trackingLine(chunks: CharInfoChunks, start: number, end: number, out: Tracking): void {
  let last: RectF | null = null;
  let pending: number | null = null;
  // a real (drawn) space since the last glyph
  let spaced = false;
  const pairs: Pair[] = [];
  for (let k = start; k < end; k++) {
    const rec = chunks.record(k);
    if (rec === undefined) continue;
    const ch = charFromU32(rec.unicode);
    if (ch !== null && isWhitespace(ch)) {
      if (isGenerated(rec)) pending = k;
      else spaced = true;
      continue;
    }
    const b = rec.looseBox;
    const h = Math.abs(f32(b.top - b.bottom));
    if (last !== null) {
      const ph = Math.abs(f32(last.top - last.bottom));
      const sameRow =
        Math.abs(f32(f32(f32(last.top + last.bottom) / 2) - f32(f32(b.top + b.bottom) / 2))) <
        f32(f32(0.3) * Math.max(ph, h));
      if (sameRow && b.left >= last.left && !spaced && h > 0) {
        pairs.push({ gap: f32(b.left - last.right), space: pending, em: Math.max(ph, h) });
      } else if (!sameRow || b.left < last.left) {
        // breaks the line's run: not usable
        pairs.push({ gap: Number.NaN, space: null, em: 0 });
      }
    }
    last = b;
    pending = null;
    spaced = false;
  }
  const usable = (p: Pair): boolean => Number.isFinite(p.gap) && p.em > 0;
  let tight = pairs.filter((p) => p.space === null && usable(p)).map((p) => f32(p.gap / p.em));
  // every glyph followed by a generated space ("E - m a i l"): the spacing itself is the tracking,
  // read from the spaced pairs when they are most of the line
  const spacedPairs = pairs
    .filter((p) => p.space !== null && usable(p))
    .map((p) => f32(p.gap / p.em));
  if (tight.length < 3 && pairs.length >= 6 && spacedPairs.length * 10 >= pairs.length * 6) {
    tight = spacedPairs;
  }
  if (tight.length < 3) return;
  tight.sort(totalCmp);
  const tracking = tight[Math.floor(tight.length / 2)];
  if (tracking < MIN_TRACKING) return;
  for (const p of pairs) {
    if (
      p.space !== null &&
      Number.isFinite(p.gap) &&
      f32(p.gap / p.em) <= f32(tracking + TRACKING_SLACK)
    )
      out.spaces.add(p.space);
  }
  for (let k = start; k < end; k++) out.perChar.set(k, tracking);
}
