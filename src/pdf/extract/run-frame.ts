// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): char_rotation_deg and RunFrame.

import { f32 } from "../../ocria/rust.js";
import type { RectF } from "../pdfium/types.js";
import { adjustAngleForRotation, PI32, toDegrees } from "./misc.js";

/**
 * `char_rotation_deg`: what the reader sees as a character's rotation, in degrees, from PDFium's
 * char angle.
 *
 * PDFium's per-char angle comes from the char matrix (Tm x CTM, including horizontal scaling) and
 * ignores the sign of the font size. A negative `Tf` operand scales glyph space by -1 on both axes,
 * i.e. a 180 degree rotation, so a page that pairs a y-flipped CTM and `-100 Tz` with a negative
 * font size renders perfectly upright while PDFium reports 180 degrees. Fold the font-size sign back in.
 */
export function charRotationDeg(angleRad: number, fontSize: number, pageRotation: number): number {
  if (angleRad < 0) return 0;
  const visual = fontSize < 0 ? f32(angleRad + PI32) : angleRad;
  return toDegrees(adjustAngleForRotation(visual, pageRotation));
}

/**
 * `RunFrame`: the frame a run's characters are compared in while it is assembled.
 *
 * The run assembly is written for horizontal text: gaps are measured along x, and a glyph that sits
 * lower marks a wrapped line. A run turned a quarter turn advances along y instead, so in viewport
 * coordinates its word gaps were read from the glyphs' ink heights, and a run reading top to bottom
 * was cut at every glyph (each one sits "below" the last). Such a run's boxes are turned into its
 * own reading frame first (x along the baseline, y towards the next line) and its item is turned
 * back in `flush`.
 *
 * - `Viewport`: horizontal text, and any angle that is not a quarter turn: viewport coordinates.
 * - `Down`: rotation 90, reads top to bottom, lines stack right to left.
 * - `Up`: rotation 270, reads bottom to top, lines stack left to right.
 */
export type RunFrame = "Viewport" | "Down" | "Up";

/** `RunFrame::of`. */
export function runFrameOf(rotationDeg: number): RunFrame {
  if (Math.abs(f32(rotationDeg - 90)) <= 2) return "Down";
  if (Math.abs(f32(rotationDeg - 270)) <= 2) return "Up";
  return "Viewport";
}

/** `RunFrame::y_of`: a viewport point's distance towards the next line, the frame's y. */
export function frameYOf(frame: RunFrame, x: number, y: number): number {
  if (frame === "Down") return -x;
  if (frame === "Up") return x;
  return y;
}

/** `RunFrame::to_frame`. */
export function toFrame(frame: RunFrame, r: RectF): RectF {
  if (frame === "Down") return { left: r.top, top: -r.right, right: r.bottom, bottom: -r.left };
  if (frame === "Up") return { left: -r.bottom, top: r.left, right: -r.top, bottom: r.right };
  return r;
}

/** `RunFrame::to_viewport`. */
export function toViewport(frame: RunFrame, r: RectF): RectF {
  if (frame === "Down") return { left: -r.bottom, top: r.left, right: -r.top, bottom: r.right };
  if (frame === "Up") return { left: r.top, top: -r.right, right: r.bottom, bottom: -r.left };
  return r;
}
