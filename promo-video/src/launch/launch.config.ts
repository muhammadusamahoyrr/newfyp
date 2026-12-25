// Launch promo ("Launch" composition, out/attorney-ai-launch-v1.mp4): every editable word,
// contact detail and timing lives here.
//
// CONTACT DETAILS: none are confirmed for this product yet, so these are placeholders.
// Replace a value to show it on the end card. A value still in [BRACKETS] is drawn as a
// dashed empty slot (set showPlaceholderSlots: false to hide unfilled slots instead).
// Never put an unverified website, email or number here.
export const launchContact = {
  website: "[WEBSITE URL]", // e.g. "attorney-ai.example" (no https://)
  email: "[EMAIL]",
  whatsapp: "[WHATSAPP]", // e.g. "+92 300 0000000"
  qrCode: "[QR CODE ASSET]", // a file under public/, e.g. "brand/qr.png"
  showPlaceholderSlots: true,
};

export const isPlaceholder = (v: string) => !v || /^\[.*\]$/.test(v.trim());

export const launchCopy = {
  name: "Attorney.AI",
  tagline: "Legal help for Pakistan",
  problem: ["Qanoon samajhna mushkil?", "Agla qadam kya ho?"],
  steps: ["Apni situation share karein", "Relevant legal information dekhein", "Lawyer se rabta karein"],
  features: [
    { title: "Guided intake", sub: "Apni baat aasaan alfaaz mein" },
    { title: "Case summary", sub: "Relevant Pakistani legal sources" },
    { title: "Lawyer & booking", sub: "Match dekhein, consultation book karein" },
    { title: "Legal chat", sub: "English ya Roman Urdu" },
  ],
  prosHeadline: "For clients and legal professionals",
  pros: ["Research with citations", "Case management", "AI drafting"],
  prosControl: "Lawyer khud review aur edit karta hai",
  primaryCta: "Attorney.AI explore karein",
  secondaryCta: "Live demo ke liye rabta karein",
  credit: "Muhammad Usama · COMSATS University Islamabad · Supervisor: Dr. Tehseen Riaz Abbasi",
  disclaimer: "Legal information and tools; not a substitute for advice from a qualified lawyer.",
};
