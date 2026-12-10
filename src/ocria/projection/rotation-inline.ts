// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/projection.rs (crates-v2.23.3, Apache-2.0): join_inline_label_pieces.

import { f32 } from "../rust.js";
import { sumF32 } from "./projected-item.js";
import type { ProjectedTextItem } from "./types.js";

/**
 * Join the pieces of a rotated label that extraction cut at a word space.
 *
 * Extraction cuts a vertical run at a wide word space, as it cuts a horizontal one. Line
 * assembly puts the pieces of a restacked block back side by side, but a label kept inline
 * (an axis title) is placed as the one item it arrives as: pieces that share its column
 * would each take the label's row. `dead` marks the pieces folded into another; `rot` is the
 * group's canonical rotation (90 or 270).
 */
export function joinInlineLabelPieces(
  items: ProjectedTextItem[],
  group: readonly number[],
  dead: boolean[],
  rot: number
): void {
  for (const i of group) {
    // Only a piece cut at a space continues: neighbouring tick labels in one column
    // ("MoCo", "BYOL") are items of their own.
    while (!dead[i] && items[i].item.followed_by_space) {
      const cur = items[i].item;
      // Same column (a vertical item's width is its line height), starting within one
      // line height of where `cur` ends. Rotation 90 reads down the page, 270 up.
      const tol = f32(f32(0.25) * cur.width);
      const j = group.find((k) => {
        const o = items[k].item;
        const gap =
          rot === 90 ? f32(o.y - f32(cur.y + cur.height)) : f32(cur.y - f32(o.y + o.height));
        return (
          k !== i &&
          !dead[k] &&
          Math.abs(f32(o.x - cur.x)) <= tol &&
          Math.abs(f32(o.width - cur.width)) <= tol &&
          gap > -tol &&
          gap < cur.width
        );
      });
      if (j === undefined) break;
      dead[j] = true;
      const piece = items[j].item;
      const { text, followed_by_space: followedBySpace, words } = piece;
      const [px, py, pw, ph] = [piece.x, piece.y, piece.width, piece.height];
      piece.text = "";
      piece.words = [];
      const head = items[i].item;
      if (!head.text.endsWith(" ")) head.text += " ";
      head.text += text;
      head.followed_by_space = followedBySpace;
      head.words = [...head.words, ...words];
      const x2 = Math.max(f32(head.x + head.width), f32(px + pw));
      const y2 = Math.max(f32(head.y + head.height), f32(py + ph));
      head.x = Math.min(head.x, px);
      head.y = Math.min(head.y, py);
      head.width = f32(x2 - head.x);
      head.height = f32(y2 - head.y);
    }
  }
}

/** Keep a rotated group inline: put it on the page's own lines, unrotated. */
export function placeGroupInline(
  items: ProjectedTextItem[],
  fullGroup: readonly number[],
  groupRotation: number,
  dead: boolean[]
): void {
  // Pieces of an inline label cut at a word space fold into their neighbour.
  joinInlineLabelPieces(items, fullGroup, dead, groupRotation);
  const group = fullGroup.filter((i) => !dead[i]);
  // For 90/270 groups kept inline, compute a common y from the
  // group's average vertical midpoint so all labels land on one row.
  // Keep original w/h to preserve x-spacing between labels.
  let commonY = 0;
  let avgW = 0;
  const count = group.length;
  if (groupRotation === 90 || groupRotation === 270) {
    const avgCy = f32(
      sumF32(group.map((idx) => f32(items[idx].item.y + f32(items[idx].item.height / 2)))) / count
    );
    avgW = f32(sumF32(group.map((idx) => items[idx].item.width)) / count);
    commonY = f32(avgCy - f32(avgW / 2));
  }
  for (const idx of group) {
    const p = items[idx];
    if (p.d !== 0) {
      p.item.y = f32(p.item.y + p.d);
      p.d = 0;
    }
    if (groupRotation === 90 || groupRotation === 270) {
      p.item.y = commonY;
      p.item.height = avgW;
    }
    p.item.rotation = 0;
    p.rotated = true;
  }
}
