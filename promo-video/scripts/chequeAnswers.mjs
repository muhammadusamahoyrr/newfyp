// Answers for the AI's follow-up questions in the cheque-bounce intake
// (facts from Documents/AttorneyAI demo documents/DEMO-SCRIPT-cheque-bounce.txt).
// First matching rule wins; null = press "I don't know".
const RULES = [
  [/notice|written demand/i, "No, I have not sent a legal notice yet."],
  [/police|\bfir\b|complaint/i, "No, I have not gone to the police yet."],
  [/deposit|when did you receive|which bank|branch/i, "I deposited it in Lahore a few days after 5 November 2026 and got the return slip the same day."],
  [/(date|when).{0,40}(bank|return|unpaid|dishono)|(bank|return).{0,40}(date|when)/i, "The bank returned it in mid-November 2026, a few days after I deposited it."],
  [/anyone else|witness|saw|see you|know about/i, "No one else was there. He gave me the cheque himself."],
  [/original cheque|still have|copy of the cheque/i, "Yes, I have the original cheque and the bank's return slip."],
  [/written|agreement|contract|receipt|proof|loan|lent|messages|emails/i, "There is no written agreement. I have the cheque and the bank's return slip."],
  [/reason|insufficient|why/i, "The bank returned it for insufficient funds."],
  [/relationship|know him|who is|acquaint/i, "He is a business acquaintance in Lahore. I lent him the money."],
  [/contact|call|reach|respond|repaid|paid (you|back|any)|any part|partial/i, "He has not paid anything back and stopped answering my calls."],
  [/amount|how much/i, "PKR 250,000."],
  [/when|date/i, "The cheque is dated 5 November 2026."],
  [/where|city|address/i, "Lahore, Punjab."],
];

export function chequeAnswer(q) {
  for (const [re, a] of RULES) if (re.test(q)) return a;
  return null;
}
