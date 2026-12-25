// Consistent answers for the AI's follow-up questions (they vary per run).
const RULES = [
  [/mehr|dower|dowry/i, "Yes, the nikahnama is registered. Haq mehr of Rs. 100,000 is written in it and is still unpaid."],
  [/(husband|his|he ).*(income|earn|salary|shop|work|business)|(income|earn|salary).*(husband|his )/i, "He runs a mobile phone shop in Anarkali. I think it earns around Rs. 150,000 a month."],
  [/income|employment|job|assets|you rely on|support yourself/i, "I have no income of my own. The children and I depend on his support."],
  [/nikah/i, "Yes, our nikah is registered and I have the nikahnama."],
  [/child|kids|son|daughter|custody|live with/i, "Two children, a son aged 6 and a daughter aged 4. Both live with me in Lahore."],
  [/income|earn|salary|shop|work/i, "He runs a mobile phone shop in Anarkali. I think it earns around Rs. 150,000 a month."],
  [/amount|how much|expens|cost|per month|monthly/i, "We need about Rs. 45,000 a month for school, food and rent."],
  [/mehr|dower|dowry/i, "Haq mehr of Rs. 100,000 was written in the nikahnama and it is still unpaid."],
  [/notice|demand|ask(ed)? him|contact|council|union/i, "I asked him many times by phone, but no written notice has been sent yet."],
  [/when|date|since|separat/i, "We separated in July 2026. His last payment was in August 2026."],
];
export const answerFor = (q) => (RULES.find(([re]) => re.test(q)) ?? [null, null])[1];

/** Answers questions until the review step appears. typer(locator, text) types visibly. */
export async function answerQuestions(page, h, typer) {
  for (let i = 0; i < 6; i++) {
    const qLoc = page.locator("text=/^Question \\d/").first();
    if (!(await qLoc.isVisible().catch(() => false))) break;
    const q = await page.evaluate(() => {
      const label = [...document.querySelectorAll("*")].find((e) => /^Question \d/.test(e.textContent?.trim() || "") && e.children.length < 3);
      const block = label?.closest("div")?.parentElement;
      return block ? block.innerText : document.body.innerText;
    });
    const ans = answerFor(q);
    const box = page.getByPlaceholder(/Type your answer/);
    if (ans) await typer(box, ans);
    else await h.glideClick(page, page.locator("button", { hasText: /^I don't know$/ }).first());
    await h.sleep(700);
    const next = page.locator("button", { hasText: /Next Question|See summary|Review|Finish|Continue/ }).last();
    await h.glideClick(page, next);
    await page.waitForTimeout(1500);
    // wait while the AI prepares the next question or the review
    for (let w = 0; w < 120; w++) {
      const busy = await page.locator("text=/Thinking|Analy[sz]ing|Preparing|Generating|Loading/i").first().isVisible().catch(() => false);
      if (!busy) break;
      await h.sleep(1000);
    }
    await h.sleep(1200);
  }
}
