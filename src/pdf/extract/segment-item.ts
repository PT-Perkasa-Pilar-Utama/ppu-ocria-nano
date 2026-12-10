// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): SegmentBuilder::flush (item construction).

import { f32 } from "../../ocria/rust.js";
import type { TextItem } from "../../ocria/types/text-item.js";
import { textItem } from "../../ocria/types/text-item.js";
import { toViewport } from "./run-frame.js";
import type { SegmentBuilder } from "./segment-builder.js";

/** The `TextItem` a segment flushes as. Records the host band of a script run in `s.lastScript`. */
export function segmentItem(s: SegmentBuilder, trimmed: string): TextItem {
  const [bandTop, bandBottom] = s.hostBand ?? [s.vpTop, s.vpBottom];
  if (s.hostBand !== null) s.lastScript = [s.hostBand[0], s.hostBand[1], s.vpRight];
  // `script_geom` is a top and a height on the item's line, which a quarter-turned item's viewport
  // box does not have.
  const scriptGeom: [number, number] | null =
    s.hostBand === null || s.frame !== "Viewport" ? null : [s.vpTop, f32(s.vpBottom - s.vpTop)];
  // The em height, read along the frame's y whichever way the run is turned.
  const lineHeight = f32(bandBottom - bandTop);
  // Back to viewport coordinates for the item and its word boxes.
  const bbox = toViewport(s.frame, {
    left: s.vpLeft,
    top: bandTop,
    right: s.vpRight,
    bottom: bandBottom,
  });
  if (s.frame !== "Viewport") {
    for (const w of s.words) {
      const b = toViewport(s.frame, {
        left: w.x,
        top: w.y,
        right: f32(w.x + w.width),
        bottom: f32(w.y + w.height),
      });
      [w.x, w.y, w.width, w.height] = [b.left, b.top, f32(b.right - b.left), f32(b.bottom - b.top)];
    }
  }
  return textItem({
    text: trimmed,
    x: bbox.left,
    y: bbox.top,
    width: f32(bbox.right - bbox.left),
    height: f32(bbox.bottom - bbox.top),
    rotation: s.rotationDeg,
    font_name: s.fontName,
    font_size: s.fontSize > 0 ? s.fontSize : lineHeight,
    font_height: s.fontHeight,
    font_ascent: s.fontAscent,
    font_descent: s.fontDescent,
    font_weight: s.fontWeight,
    font_flags: s.fontFlags,
    text_width: s.textWidth > 0 ? s.textWidth : null,
    font_is_buggy: s.fontIsBuggy,
    // Majority vote: a stray mapped char (a space) inside an otherwise unmappable Type3 run must not rescue the item.
    has_unicode_map_error: s.unmappedCharCount * 2 >= Math.max(s.charCount, 1),
    mcid: s.mcid,
    fill_color: s.fillColor,
    stroke_color: s.strokeColor,
    char_codes: s.charCodes,
    trailing_space_generated: s.pendingSpaceGenerated,
    followed_by_space: s.pendingSpace && s.dirRtl !== true,
    script_geom: scriptGeom,
    words: s.words,
  });
}
