// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Ports the `#[cfg(test)]` module of liteparse crates/liteparse/src/encoding_repair.rs
// (crates-v2.23.3) against src/pdf/encoding-repair/.

import { describe, expect, test } from "bun:test";

import { textItem } from "../src/ocria/types/text-item.js";
import {
  asCp1251,
  isCp1251Mojibake,
  isGreekShifted,
  repairTextItems,
  unshiftGreek,
} from "../src/pdf/encoding-repair/index.js";
import { CP1251_HIGH, CP1252_C1 } from "../src/pdf/encoding-repair/tables.js";

const RUSSIAN =
  "Монтаж конвектора. Этот конвектор может быть установлен в любом " +
  "помещении: в ванных комнатах при условии, что человек не прикасается к нему.";
const UKRAINIAN =
  "Ідеологічне підґрунтя інформаційного суспільства: вплив, тому " +
  "гроші, титули, слава тут не мають значення. До речі, думка її є цікавою.";

/** Windows-1251 bytes of `s`, read as Windows-1252. */
function mojibake(s: string): string {
  let out = "";
  for (const c of s) {
    const u = c.codePointAt(0) ?? 0;
    let b: number | null = null;
    if (u >= 0x0410 && u <= 0x044f) b = u - 0x0410 + 0xc0;
    else if (CP1251_HIGH.includes(u)) b = 0x80 + CP1251_HIGH.indexOf(u);
    if (b === null) out += c;
    else if (b >= 0x80 && b <= 0x9f) out += String.fromCodePoint(CP1252_C1[b - 0x80]);
    else out += String.fromCodePoint(b);
  }
  return out;
}

describe("encoding repair", () => {
  test("cp1251_mojibake_round_trips", () => {
    for (const s of [RUSSIAN, UKRAINIAN]) {
      const bad = mojibake(s);
      expect(bad).not.toBe(s);
      expect(isCp1251Mojibake(bad), bad).toBe(true);
      expect(asCp1251(bad)).toBe(s);
    }
  });

  test("greek_shift_round_trips", () => {
    const s = "ΕΛΛΗΝΙΚΗ ΔΗΜΟΚΡΑΤΙΑ ΝΟΜΟΣ ΗΜΑΘΙΑΣ ΔΗΜΟΣ ΗΡΩΙΚΗΣ ΠΟΛΕΩΣ ΝΑΟΥΣΑΣ ΦΥΣΙΟΛΟΓΙΑ";
    const shift = new Map([
      ["\u03a3", "\u03a2"],
      ["\u03a4", "\u03a3"],
      ["\u03a5", "\u03a4"],
    ]);
    const bad = Array.from(s)
      .map((c) => shift.get(c) ?? c)
      .join("");
    expect(isGreekShifted(bad)).toBe(true);
    expect(unshiftGreek(bad)).toBe(s);
    expect(isGreekShifted(s)).toBe(false);
  });

  // Clean text in languages dense in the characters each repair looks at is left alone.
  test("clean_text_is_not_repaired", () => {
    const clean = [
      "Événement créé à l'été : élève, théâtre, déjà réglé, frère aîné, où ça ? Très âgé.",
      "Tiếng Việt có rất nhiều dấu: được, đã, đến, để, là, và, các, những, một, người.",
      "Þetta er íslenska: það, ég, þú, hún, við, þið, þeir, þær, þau, áður, síðan, núna.",
      "ÀÉÎÕÜ ÇÑ ÆØÅ ÀÉÎÕÜ ÇÑ ÆØÅ ÀÉÎÕÜ ÇÑ ÆØÅ ÀÉÎÕÜ ÇÑ ÆØÅ ÀÉÎÕÜ ÇÑ ÆØÅ ÀÉÎÕÜ",
      // Armenian (ArmSCII) read as Latin-1: garbled, but not Windows-1251
      "ÐÐ ï³ñ³Íù³ÛÇÝ Ï³é³í³ñÙ³Ý ¨ ½³ñ·³óÙ³Ý Ý³Ë³ñ³ñáõÃÛáõÝ",
      RUSSIAN,
      "ΕΛΛΗΝΙΚΗ ΔΗΜΟΚΡΑΤΙΑ ΝΟΜΟΣ ΗΜΑΘΙΑΣ ΥΠΟΥΡΓΕΙΟ",
      "وزيادة على هذا، لم يعالج الفضيل قضايا وطنه فحسب، فقد كان غيره متأثرا بالمدرسة",
    ];
    for (const c of clean) {
      const text = Array.from({ length: 8 }, () => c).join("\n");
      expect(isCp1251Mojibake(text), c).toBe(false);
      expect(isGreekShifted(text), c).toBe(false);
    }
  });

  test("repairs_only_the_broken_font", () => {
    const item = (font: string, text: string) => textItem({ text, font_name: font });
    const items = [
      item("Helvetica", "Résumé of the café menu, déjà vu."),
      item("Pragmatica", mojibake(RUSSIAN)),
    ];
    expect(repairTextItems(items)).toBe(1);
    expect(items[0].text).toBe("Résumé of the café menu, déjà vu.");
    expect(items[1].text).toBe(RUSSIAN);
  });
});
