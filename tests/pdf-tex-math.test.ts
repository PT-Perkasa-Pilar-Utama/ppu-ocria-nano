// Ports of the `#[cfg(test)]` tests of liteparse crates/liteparse/src/tex_math/mod.rs (crates-v2.23.3).
// structures.rs and encodings.rs have no Rust unit tests; the extra tests at the end pin their
// public entry points.

import { expect, test } from "bun:test";
import {
  alwaysUseCharCode,
  build,
  decode,
  emitted,
  family,
  foldBigOps,
  fontInfo,
  hasStructure,
  isTexMathFont,
  lines,
  pageMath,
  ruleFromBox,
  spansInLine,
  trimUnmatchedBrackets,
  unicodeMathToTex,
} from "../src/pdf/tex-math/index.js";
import type { G, MathSpan, RawChar, Role } from "../src/pdf/tex-math/index.js";

function glyph(
  t: string,
  role: Role | null,
  fam: string,
  size: number,
  base: number,
  x0: number,
  x1: number
): G {
  const f = Math.fround;
  const top = f(800 - f(base + f(size * 0.75)));
  const bottom = f(800 - f(base - f(size * 0.25)));
  return {
    t,
    role,
    fam,
    size,
    base,
    x0,
    x1,
    top,
    bottom,
    loose: [top, bottom],
    pre: "",
    post: "",
    src: [],
  };
}

test("family strips prefix, size and regular", () => {
  expect(family("ABCDEF+CMMI10")).toBe("CMMI");
  expect(family("LMMathItalic10-Regular")).toBe("LMMATHITALIC");
  expect(family("MSBM10")).toBe("MSBM");
});

test("font rules match prototype roles", () => {
  expect(fontInfo("CMMI")).toEqual(["Mi", "Oml"]);
  expect(fontInfo("CMSY")).toEqual(["Sy", "Oms"]);
  expect(fontInfo("CMEX")).toEqual(["Ex", "Omx"]);
  expect(fontInfo("MSBM")).toEqual(["Bb", null]);
  expect(fontInfo("MSAM")).toEqual(["Sy", "Msam"]);
  expect(fontInfo("CMR")).toEqual([null, null]);
  expect(fontInfo("TIMES-ROMAN")).toEqual([null, null]);
});

test("build writes sub and superscripts", () => {
  const all = [
    glyph("x", "Mi", "CMMI", 10, 100, 0, 5),
    glyph("i", "Mi", "CMMI", 7, 98, 5, 8),
    glyph("2", null, "CMR", 7, 104, 8, 11),
  ];
  // The 2 is a fresh first-level glyph above the baseline.
  expect(build(all, [0, 1, 2], 100, 10)).toBe("x_{i}^{2}");
});

test("primes stay outside superscript braces", () => {
  const all = [glyph("f", "Mi", "CMMI", 10, 100, 0, 5), glyph("\0'", "Sy", "CMSY", 7, 104, 5, 7)];
  expect(build(all, [0, 1], 100, 10)).toBe("f'");
});

test("footnote markers after words stay text", () => {
  // "Kim∗": a raised CMSY star tight after a roman word.
  let all = [
    glyph("K", null, "CMR", 10, 100, 0, 7),
    glyph("i", null, "CMR", 10, 100, 7, 10),
    glyph("m", null, "CMR", 10, 100, 10, 18),
    glyph("∗", "Sy", "CMSY", 7, 104, 18, 22),
  ];
  expect(spansInLine(all, [0, 1, 2, 3])).toEqual([]);
  // "Aut⁰(X)": the same shape tight against a bracket is a function.
  all = [
    glyph("A", null, "CMR", 10, 100, 0, 7),
    glyph("u", null, "CMR", 10, 100, 7, 12),
    glyph("t", null, "CMR", 10, 100, 12, 16),
    glyph("0", null, "CMR", 7, 104, 16, 20),
    glyph("(", null, "CMR", 10, 100, 20, 23),
    glyph("X", "Mi", "CMMI", 10, 100, 23, 31),
    glyph(")", null, "CMR", 10, 100, 31, 34),
  ];
  expect(spansInLine(all, [0, 1, 2, 3, 4, 5, 6])).toEqual([[0, 1, 2, 3, 4, 5, 6]]);
});

test("unmatched end brackets are trimmed", () => {
  const g = (t: string, x: number): G => glyph(t, null, "CMR", 10, 100, x, x + 3);
  const all = [g("q", 0), g(")", 3), g("[", 6), g("0", 9), g(")", 12)];
  let sp = [0, 1];
  trimUnmatchedBrackets(all, sp);
  expect(sp).toEqual([0]);
  // A half-open interval [0) is matched.
  sp = [2, 3, 4];
  trimUnmatchedBrackets(all, sp);
  expect(sp).toEqual([2, 3, 4]);
});

test("structure rule keeps plain symbols as text", () => {
  const span = (tex: string): MathSpan => ({
    tex,
    x0: 0,
    x1: 0,
    top: 0,
    bottom: 0,
    size: 0,
    chars: [],
  });
  expect(hasStructure(span("\\pm "))).toBe(false);
  expect(hasStructure(span("\\alpha "))).toBe(false);
  expect(hasStructure(span("x_{i}"))).toBe(true);
  expect(hasStructure(span("\\mathcal{O}(2^{M}\\cdot K)"))).toBe(true);
  expect(hasStructure(span("\\alpha \\in \\Phi "))).toBe(true);
  expect(hasStructure(span("\\log P(z) = \\log |P(z)|"))).toBe(true);
  expect(hasStructure(span("0.11 ± 0.02"))).toBe(false);
});

test("leading sentence punctuation stays outside math", () => {
  // "word. x_1": leading period before math must not be sucked in.
  const all = [
    glyph("d", null, "CMR", 10, 100, 0, 6),
    glyph(".", null, "CMR", 10, 100, 6, 9),
    glyph("x", "Mi", "CMMI", 10, 100, 12, 18),
    glyph("1", null, "CMR", 7, 98, 18, 22),
  ];
  expect(spansInLine(all, [0, 1, 2, 3])).toEqual([[2, 3]]);
});

test("bridges equals, an upper-case left side and a bold argument", () => {
  // "TOL = x_1" and "f(x)" where x is bold CMBX
  const all = [
    glyph("T", null, "CMR", 10, 100, 0, 7),
    glyph("O", null, "CMR", 10, 100, 7, 14),
    glyph("L", null, "CMR", 10, 100, 14, 20),
    glyph("=", null, "CMR", 10, 100, 24, 31),
    glyph("x", "Mi", "CMMI", 10, 100, 35, 41),
    glyph("1", null, "CMR", 7, 98, 41, 45),
  ];
  expect(spansInLine(all, [0, 1, 2, 3, 4, 5])).toEqual([[0, 1, 2, 3, 4, 5]]);

  const all2 = [
    glyph("f", "Mi", "CMMI", 10, 100, 0, 6),
    glyph("(", null, "CMR", 10, 100, 6.5, 10),
    glyph("x", null, "CMBX", 10, 100, 10, 16),
    glyph(")", null, "CMR", 10, 100, 16, 19.5),
  ];
  expect(spansInLine(all2, [0, 1, 2, 3])).toEqual([[0, 1, 2, 3]]);
});

test("foldBigOps attaches limits", () => {
  const all = [
    glyph("\0\\sum", "Ex", "CMEX", 10, 100, 20, 34),
    glyph("i", "Mi", "CMMI", 7, 88, 20, 23),
    glyph("=", null, "CMR", 7, 88, 23, 28),
    glyph("1", null, "CMR", 7, 88, 28, 32),
    glyph("d", "Mi", "CMMI", 7, 113, 25, 29),
  ];
  // Realistic ink boxes around the sum glyph (page height 800).
  all[0].top = 800 - 110;
  all[0].bottom = 800 - 94;
  const live = foldBigOps(all, [0, 1, 2, 3, 4], 800);
  expect(live.length).toBe(1);
  expect(all[live[0]].t).toBe("\0\\sum_{i=1}^{d}");
});

test("mathabx decodes raw slots and flags the char code", () => {
  expect(alwaysUseCharCode("IVSNAB+TeX-matha10")).toBe(true);
  expect(alwaysUseCharCode("KJSWVS+TeX-mathx10")).toBe(true);
  expect(alwaysUseCharCode("ABCDEF+CMMI10")).toBe(false);
  expect(fontInfo("TEX-MATHA")).toEqual(["Sy", "Matha"]);
  expect(fontInfo("TEX-MATHX")).toEqual(["Ex", "Mathx"]);
  expect(decode("Matha", 0x70)).toBe("(");
  expect(decode("Matha", 0x10)).toBe("=");
  expect(decode("Matha", 0xd1)).toBe("\\to");
  expect(decode("Matha", 0x50)).toBe("\\in");
  expect(decode("Mathx", 0xb0)).toBe("\\sum");
});

test("Unicode math alphanumerics decode to TeX", () => {
  expect(unicodeMathToTex("𝛼")).toBe("\\alpha");
  expect(unicodeMathToTex("𝐸")).toBe("E");
  expect(unicodeMathToTex("𝑽")).toBe("\\mathbf{V}");
  expect(unicodeMathToTex("𝑥")).toBe("x");
  expect(unicodeMathToTex("a")).toBeNull();
});

test("bridges bold and italic single variables in the grow loop", () => {
  // U(x; \theta) where x is CMBX bold
  const all = [
    glyph("U", "Mi", "CMMI", 10, 100, 0, 7),
    glyph("(", null, "CMR", 10, 100, 7.5, 11),
    glyph("x", null, "CMBX", 10, 100, 11.5, 17),
    glyph(";", null, "CMR", 10, 100, 17.5, 20.5),
    glyph("θ", "Mi", "CMMI", 10, 100, 22, 27),
    glyph(")", null, "CMR", 10, 100, 27.5, 31),
  ];
  expect(spansInLine(all, [0, 1, 2, 3, 4, 5])).toEqual([[0, 1, 2, 3, 4, 5]]);
  // x_0 \in B where x and B are NimbusRomNo9L-ReguItal
  const all2 = [
    glyph("x", null, "NIMBUSROMNO9L-REGUITAL", 10, 100, 0, 5),
    glyph("0", null, "CMR", 7, 98, 5.2, 8.5),
    glyph("∈", "Sy", "CMSY", 10, 100, 11, 17),
    glyph("B", null, "NIMBUSROMNO9L-REGUITAL", 10, 100, 19.5, 26),
  ];
  expect(spansInLine(all2, [0, 1, 2, 3])).toEqual([[0, 1, 2, 3]]);
});

// Behaviour of the OpenType math families and the script re-attachment added with them.

test("OpenType math fonts take the math role and make a TeX page", () => {
  expect(fontInfo("XITSMATH-REGULAR")).toEqual(["Mi", null]);
  expect(fontInfo("LATINMODERNMATH")).toEqual(["Mi", null]);
  expect(fontInfo("TEXGYREPAGELLAMATH")).toEqual(["Mi", null]);
  expect(fontInfo("STIXMATHCALLIGRAPHY")).toEqual(["Cal", null]);
  expect(fontInfo("BOONDOXDOUBLESTRUCK")).toEqual(["Bb", null]);
  expect(isTexMathFont("ABCDEF+LatinModernMath-Regular")).toBe(true);
  expect(isTexMathFont("ABCDEF+Times-Roman")).toBe(false);
});

test("an orphan script row joins the baseline it hangs from", () => {
  // The 8 pt ^T clears 0.85 * body (body is 9 pt) so it opens its own row, but it is under 0.9 of
  // the 10 pt parent row and sits inside its x-range: it belongs to that row.
  const all = [
    glyph("A", "Mi", "CMMI", 10, 100, 0, 7),
    glyph("B", "Mi", "CMMI", 9, 100, 7, 13),
    glyph("C", "Mi", "CMMI", 9, 100, 13, 19),
    glyph("D", "Mi", "CMMI", 9, 100, 19, 25),
    glyph("E", "Mi", "CMMI", 9, 100, 25, 31),
    glyph("T", null, "CMR", 8, 104, 31, 35),
  ];
  expect(lines(all, [0, 1, 2, 3, 4, 5])).toEqual([[0, 1, 2, 3, 4, 5]]);
});

// Entry points that have no Rust unit test.

function rawChar(
  index: number,
  text: RawChar["text"],
  font: string,
  x0: number,
  x1: number
): RawChar {
  return {
    index,
    text,
    font_name: font,
    size: 10,
    descent: -2.5,
    origin_y: 700,
    x0,
    x1,
    ink: null,
    loose: [690, 702.5],
  };
}

test("isTexMathFont gates on TeX encodings and AMS, Euler and rsfs alphabets", () => {
  expect(isTexMathFont("ABCDEF+CMMI10")).toBe(true);
  expect(isTexMathFont("ABCDEF+MSBM10")).toBe(true);
  expect(isTexMathFont("CMR10")).toBe(false);
  expect(isTexMathFont("Symbol")).toBe(false);
});

test("decode reads the TeX encodings", () => {
  expect(decode("Oms", 0)).toBe("-");
  expect(decode("Oms", 65)).toBeNull();
  expect(decode("Omx", 0)).toBe("(");
  expect(decode("Omx", 52)).toBe("");
  expect(decode("Omx", 112)).toBe("SQRT");
  expect(decode("Oml", 11)).toBe("\\alpha");
  expect(decode("Oml", 126)).toBe("ACC:vec");
  expect(decode("Msam", 54)).toBe("\\leqslant");
});

test("ruleFromBox keeps thin wide boxes only", () => {
  expect(ruleFromBox(10, 40, 100, 100.5, 800)).toEqual({ x0: 10, x1: 40, y: 699.75, w: 30 });
  expect(ruleFromBox(10, 40, 100, 102, 800)).toBeNull();
  expect(ruleFromBox(10, 11, 100, 100.5, 800)).toBeNull();
});

test("pageMath returns null for a page with no TeX math font", () => {
  const chars = [rawChar(0, { Unicode: "x" }, "ABCDEF+CMR10", 0, 5)];
  expect(pageMath(chars, [], 800)).toBeNull();
});

test("pageMath builds a span from cmmi glyphs and emitted keeps structured spans", () => {
  const chars = [
    rawChar(0, { Unicode: "x" }, "ABCDEF+CMMI10", 0, 5),
    { ...rawChar(1, { Code: 0x2b }, "ABCDEF+CMMI10", 5, 8), size: 7, origin_y: 697 },
    { ...rawChar(2, { Unicode: " " }, "ABCDEF+CMR10", 8, 10), size: 10 },
  ];
  const spans = pageMath(chars, [], 800);
  expect(spans).not.toBeNull();
  const [keep, consumed] = emitted(spans ?? []);
  expect(keep.length).toBeGreaterThan(0);
  expect(keep.every(hasStructure)).toBe(true);
  expect([...consumed].sort()).toEqual(keep.flatMap((s) => s.chars).sort());
});
