/* The lawyer's review shows the PDF with its empty side margins trimmed
 * (2026-12-07), so the words are larger at "fit width". */
import test from "node:test";
import assert from "node:assert/strict";

const { sideMargin } = await import("../src/components/lawyer/ReviewPdfView.jsx");
const page = (items, width = 595) => ({
    getViewport: () => ({ width }),
    getTextContent: async () => ({ items }),
});
const word = (x, w) => ({ str: "text", transform: [1, 0, 0, 1, x, 700], width: w });

test("trims to the text, keeping a 30pt border", async () => {
    // Text from x=72 to x=523 on A4 (595pt): 72pt each side -> trim 42.
    assert.equal(await sideMargin(page([word(72, 200), word(300, 223)])), 42);
});

test("uses the narrower side so the page stays centred", async () => {
    assert.equal(await sideMargin(page([word(100, 400)])), 65);   // left 100, right 95 -> 95-30
});

test("never trims more than a fifth of the page, and nothing without text", async () => {
    assert.equal(await sideMargin(page([word(280, 30)])), 119);
    assert.equal(await sideMargin(page([])), 0);
    assert.equal(await sideMargin(page([{ str: "  ", transform: [1, 0, 0, 1, 10, 0], width: 5 }])), 0);
    assert.equal(await sideMargin({ getViewport: () => ({ width: 595 }), getTextContent: async () => { throw new Error("x"); } }), 0);
});
