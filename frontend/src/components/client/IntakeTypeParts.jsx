"use client";
// Intake: category → sub-type → its own short form; documents check and
// papers readiness (2026-12-08, preview "Legal intake — improved current layout").
//
// Client UI only. Every button is filled (no transparent buttons). The
// documents list is SUGGESTED, the readiness counts papers only, and the
// category suggestion never changes the client's choice by itself.
import { DONT_KNOW, label, subtypesOf, visibleFields, toggleMulti, papersReadiness } from "@/lib/intakeForms.js";

export const TYPE_PARTS_CSS = `
[data-intake] .it-cats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:12px}
[data-intake] .it-cat{position:relative;text-align:left;padding:13px 14px;border-radius:16px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font:inherit;cursor:pointer;transition:border-color .15s,background .15s,transform .15s}
[data-intake] .it-cat:hover{border-color:var(--brand-text);transform:translateY(-2px)}
[data-intake] .it-cat b{display:block;font-size:14.5px}
[data-intake] .it-cat span{display:block;margin-top:2px;font-size:12px;color:var(--muted)}
[data-intake] .it-cat[aria-checked="true"]{border-color:color-mix(in srgb,#3ec79a 75%,transparent);background:linear-gradient(160deg,color-mix(in srgb,#3ec79a 22%,var(--surface)),color-mix(in srgb,#3ec79a 7%,var(--surface)))}
[data-intake] .it-cat[aria-checked="true"]::after{content:"✓";position:absolute;top:10px;right:12px;width:20px;height:20px;border-radius:50%;background:#1c9c66;color:#fff;font-size:12px;font-weight:800;display:grid;place-items:center}
[data-intake] .it-cat.unsure{border-style:dashed}
[data-intake] .it-subs{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 12px;padding:10px 14px;border-radius:16px;background:color-mix(in srgb,#3ec79a 8%,var(--surface));border:1px solid color-mix(in srgb,#3ec79a 25%,var(--line))}
[data-intake] .it-subs .q{font-size:13px;font-weight:700;color:var(--brand-text)}
[data-intake] .it-chip{display:inline-flex;align-items:center;min-height:32px;padding:0 12px;border-radius:999px;border:0;background:var(--chip-n);color:var(--ink);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap}
[data-intake] .it-chip.dk:not([aria-pressed="true"]):not([aria-checked="true"]){background:var(--chip-n);color:var(--muted);font-weight:600}
[data-intake] .it-qn{margin-left:8px;padding:2px 8px;border-radius:999px;background:var(--chip-n);color:var(--muted);font-size:11.5px;font-weight:700;vertical-align:middle}
[data-intake] .in-role{padding:12px 16px}
[data-intake] .in-role .art{width:46px;height:46px}
[data-intake] .in-role .art .glyph{width:32px;height:32px}
[data-intake] .in-role .nm{font-size:14.5px}
[data-intake] .in-role .eg{font-size:11.5px;margin-top:3px}
[data-intake] .in-roles{margin-bottom:16px}
[data-intake] .in-prov{padding:10px 12px}
[data-intake] .in-prov .pin{width:30px;height:30px;margin-bottom:2px}
[data-intake] .in-prov .pin svg{width:24px;height:24px}
[data-intake] .it-chip:hover{background:var(--hover-tint)}
[data-intake] .it-chip[aria-pressed="true"],[data-intake] .it-chip[aria-checked="true"]{background:linear-gradient(135deg,#12897f,#1c9c66);color:#fff;font-weight:700}
[data-intake] .it-chip.dk[aria-pressed="true"],[data-intake] .it-chip.dk[aria-checked="true"]{background:#7a8583;color:#fff}
[data-intake] .it-form{margin:0 0 18px;padding:18px;border-radius:18px;background:var(--surface);border:1.5px solid color-mix(in srgb,#3ec79a 35%,var(--line))}
[data-intake] .it-form h3{margin:0;font-size:16px;font-weight:700;color:var(--ink)}
[data-intake] .it-form .sub{margin-top:2px;font-size:12.5px;color:var(--muted)}
[data-intake] .it-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 18px;margin-top:12px}
[data-intake] .it-field.full{grid-column:1/-1}
[data-intake] .it-field .q{font-size:13.5px;font-weight:700;color:var(--ink)}
[data-intake] .it-field .req{color:#c2410c}
[data-intake] .it-field .opt{font-weight:500;color:var(--faint)}
[data-intake] .it-field .chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
[data-intake] .it-field .hint{margin-top:6px;font-size:12px;color:var(--faint)}
[data-intake] .it-text{display:flex;gap:8px;align-items:center;margin-top:8px}
[data-intake] .it-text input{flex:1;min-width:0;height:38px;box-sizing:border-box;padding:0 12px;border-radius:12px;border:1px solid var(--line-strong);background:var(--input);color:var(--ink);font:inherit;font-size:14px;outline:none}
[data-intake] .it-text input:focus{border-color:var(--brand-text)}
[data-intake] .it-count{font-size:12.5px;font-weight:700;color:var(--brand-text)}
[data-intake] .it-docs{padding:16px;border-radius:18px;background:var(--surface-2);border:1px solid var(--line)}
[data-intake] .it-docs h3{margin:0;font-size:16px;font-weight:700;color:var(--ink)}
[data-intake] .it-lbl{margin:14px 0 8px;font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--faint)}
[data-intake] .it-doc{padding:11px 13px;border-radius:14px;background:var(--surface);border:1px solid var(--line);margin-bottom:8px}
[data-intake] .it-doc.no{border-color:color-mix(in srgb,#b42318 40%,var(--line))}
[data-intake] .it-doc .row{display:flex;align-items:center;gap:12px}
[data-intake] .it-doc .t{flex:1;min-width:0}
[data-intake] .it-doc .t b{font-size:14px;color:var(--ink)}
[data-intake] .it-doc .why{font-size:12px;color:var(--muted)}
[data-intake] .it-seg{display:inline-flex;gap:4px;padding:3px;border-radius:12px;background:var(--surface-2);flex:none}
[data-intake] .it-seg button{height:30px;padding:0 11px;border:0;border-radius:9px;background:var(--chip-n);color:var(--ink);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
[data-intake] .it-seg button[data-v="have"][aria-checked="true"]{background:#1c9c66;color:#fff;font-weight:800}
[data-intake] .it-seg button[data-v="no"][aria-checked="true"]{background:#b42318;color:#fff;font-weight:800}
[data-intake] .it-seg button[data-v="unsure"][aria-checked="true"]{background:#f2b33d;color:#3a2600;font-weight:800}
[data-intake] .it-doc .note{display:flex;align-items:center;gap:10px;margin-top:8px;padding:7px 10px;border-radius:10px;font-size:12.5px;background:var(--surface-2);color:var(--muted)}
[data-intake] .it-doc .note.no{background:color-mix(in srgb,#b42318 10%,var(--surface));color:var(--ink)}
[data-intake] .it-doc .note.unsure{background:color-mix(in srgb,#f2b33d 14%,var(--surface));color:var(--ink)}
[data-intake] .it-attach{height:30px;padding:0 12px;border-radius:999px;border:0;background:#0b7a8c;color:#fff;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
[data-intake] .it-ready{padding:16px;border-radius:18px;border:1px solid color-mix(in srgb,#f2b33d 45%,var(--line));background:color-mix(in srgb,#f2b33d 7%,var(--surface))}
[data-intake] .it-ready h3{margin:0;font-size:16px;font-weight:700;color:var(--ink)}
[data-intake] .it-levels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:12px}
[data-intake] .it-levels span{padding:7px 4px;border-radius:10px;text-align:center;font-size:12px;font-weight:600;background:var(--chip-n);color:var(--muted)}
[data-intake] .it-levels span[data-on="true"]{font-weight:800;color:#fff}
[data-intake] .it-levels span[data-l="needs_documents"][data-on="true"]{background:#b42318}
[data-intake] .it-levels span[data-l="partly_ready"][data-on="true"]{background:#f2b33d;color:#3a2600}
[data-intake] .it-levels span[data-l="ready"][data-on="true"]{background:#1c9c66}
[data-intake] .it-ready ul{margin:6px 0 0;padding-left:18px;font-size:13px;line-height:1.6;color:var(--ink)}
[data-intake] .it-disc{margin-top:12px;padding:9px 11px;border-radius:12px;background:var(--surface);font-size:12px;line-height:1.5;color:var(--muted)}
[data-intake] .it-next{padding:16px;border-radius:18px;border:1px solid var(--line)}
[data-intake] .it-next ol{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
[data-intake] .it-next li{display:flex;gap:10px;font-size:13px;line-height:1.45;color:var(--ink)}
[data-intake] .it-next li i{width:22px;height:22px;flex:none;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:11.5px;font-weight:800;background:color-mix(in srgb,#3ec79a 22%,var(--surface));color:var(--brand-text)}
[data-intake] .it-mm{margin:16px 0 0;padding:16px 18px;border-radius:18px;background:color-mix(in srgb,#6b4fb0 8%,var(--surface));border:1px solid color-mix(in srgb,#6b4fb0 30%,var(--line))}
[data-intake] .it-mm h3{margin:8px 0 0;font-size:16px;font-weight:700;color:var(--ink)}
[data-intake] .it-tag{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;font-size:11.5px;font-weight:800;background:color-mix(in srgb,#6b4fb0 16%,var(--surface));color:var(--ink)}
[data-intake] .it-mm .btns{display:flex;gap:10px;margin-top:12px;flex-wrap:wrap}
[data-intake] .it-teal{display:inline-flex;align-items:center;height:36px;padding:0 16px;border:0;border-radius:999px;background:#0b7a8c;color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
[data-intake] .it-saved{display:flex;align-items:center;gap:12px;margin:0 0 12px;padding:10px 14px;border-radius:14px;background:color-mix(in srgb,#2c7bb8 10%,var(--surface));border:1px solid color-mix(in srgb,#2c7bb8 30%,var(--line));font-size:13px;color:var(--ink)}
`;

const CATEGORY_CARDS = [
    { id: "family", en: "Family", ur: "خاندانی", den: "Khula, custody, maintenance", dur: "خلع، حوالگی، نان نفقہ" },
    { id: "civil", en: "Civil", ur: "دیوانی", den: "Property, rent, money owed", dur: "جائیداد، کرایہ، واجب رقم" },
    { id: "criminal", en: "Criminal", ur: "فوجداری", den: "FIR, bail, cheque bounce", dur: "ایف آئی آر، ضمانت، چیک باؤنس" },
    { id: "constitutional", en: "Constitutional", ur: "آئینی", den: "Against a government office", dur: "سرکاری دفتر کے خلاف" },
];
export const UNSURE = "unsure";

export function CategoryPicker({ value, onChange, T }) {
    return (
        <div className="it-cats" role="radiogroup" aria-label={T("What is your case about?", "آپ کا معاملہ کس بارے میں ہے؟")}>
            {CATEGORY_CARDS.map(c => (
                <button key={c.id} type="button" role="radio" aria-checked={value === c.id} className="it-cat"
                    data-category={c.id} onClick={() => onChange(c.id)}>
                    <b>{T(c.en, c.ur)}</b><span>{T(c.den, c.dur)}</span>
                </button>
            ))}
            <button type="button" role="radio" aria-checked={value === UNSURE} className="it-cat unsure"
                data-category={UNSURE} onClick={() => onChange(UNSURE)}>
                <b>{T("I'm not sure", "مجھے معلوم نہیں")}</b>
                <span>{T("The AI suggests one after your story", "کہانی کے بعد اے آئی تجویز دے گا")}</span>
            </button>
        </div>
    );
}

export function SubtypeChips({ registry, category, value, onChange, T, lang }) {
    const subs = subtypesOf(registry, category);
    if (!subs.length) return null;
    const card = CATEGORY_CARDS.find(c => c.id === category);
    return (
        <div className="it-subs" role="radiogroup" aria-label={T("Which matter?", "کون سا معاملہ؟")}>
            <span className="q">{T(`Which ${card?.en.toLowerCase() || ""} matter?`, `کون سا ${card?.ur || ""} معاملہ؟`)}</span>
            {subs.map(s => (
                <button key={s.id} type="button" role="radio" aria-checked={value === s.id} className="it-chip"
                    data-subtype={s.id} onClick={() => onChange(s.id)}>{label(s.label, lang)}</button>
            ))}
        </div>
    );
}

function Field({ f, value, onSet, T, lang }) {
    const mark = f.required
        ? <span className="req"> *</span>
        : <span className="opt"> ({T("optional", "اختیاری")})</span>;
    const wide = f.kind === "multi" || (f.options || []).length > 3;
    let control;
    if (f.kind === "single") {
        control = (
            <div className="chips" role="radiogroup" aria-label={label(f.label, lang)}>
                {f.options.map(o => (
                    <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className="it-chip"
                        onClick={() => onSet(value === o.id ? undefined : o.id)}>{label(o.label, lang)}</button>
                ))}
                <button type="button" role="radio" aria-checked={value === DONT_KNOW} className="it-chip dk"
                    onClick={() => onSet(value === DONT_KNOW ? undefined : DONT_KNOW)}>{T("Don't know", "معلوم نہیں")}</button>
            </div>
        );
    } else if (f.kind === "multi") {
        control = (
            <div className="chips" role="group" aria-label={label(f.label, lang)}>
                {f.options.map(o => (
                    <button key={o.id} type="button" aria-pressed={Array.isArray(value) && value.includes(o.id)} className="it-chip"
                        onClick={() => onSet(toggleMulti(value, o.id))}>{label(o.label, lang)}</button>
                ))}
                <button type="button" aria-pressed={Array.isArray(value) && value.includes(DONT_KNOW)} className="it-chip dk"
                    onClick={() => onSet(toggleMulti(value, DONT_KNOW))}>{T("Don't know", "معلوم نہیں")}</button>
            </div>
        );
    } else {
        const dk = value === DONT_KNOW;
        control = (
            <div className="it-text">
                <input aria-label={label(f.label, lang)} maxLength={200} dir="auto" disabled={dk}
                    placeholder={f.placeholder || ""} value={dk ? "" : (value || "")}
                    onChange={e => onSet(e.target.value)} />
                <button type="button" aria-pressed={dk} className="it-chip dk"
                    onClick={() => onSet(dk ? "" : DONT_KNOW)}>{T("Don't know", "معلوم نہیں")}</button>
            </div>
        );
    }
    return (
        <div className={`it-field${wide ? " full" : ""}`} data-field={f.id}>
            <span className="q">{label(f.label, lang)}{mark}</span>
            {control}
            {f.hint && <div className="hint">{f.hint}</div>}
        </div>
    );
}

export function TypeForm({ form, answers, onChange, T, lang, missingCount }) {
    if (!form) return null;
    const fields = visibleFields(form, answers);
    const required = fields.filter(f => f.required).length;
    return (
        <div className="it-form" data-form-id={form.form_id}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                <h3 style={{ flex: 1 }}>{label(form.title, lang)} <span className="it-qn">{T(`${fields.length} questions`, `${fields.length} سوال`)}</span></h3>
                <span className="it-count">{required - missingCount} {T("of", "از")} {required} {T("required done", "ضروری مکمل")}</span>
            </div>
            <div className="sub">{T("These questions belong to this matter only. Choose “Don't know” when you don't — the AI never fills a gap for you.",
                "یہ سوال صرف اسی معاملے کے ہیں۔ معلوم نہ ہو تو “معلوم نہیں” چنیں — اے آئی خود سے کچھ نہیں بھرتا۔")}</div>
            <div className="it-grid">
                {fields.map(f => (
                    <Field key={f.id} f={f} value={answers?.[f.id]} T={T} lang={lang}
                        onSet={v => onChange({ ...(answers || {}), [f.id]: v })} />
                ))}
            </div>
        </div>
    );
}

const STATES = [["have", "✓ I have it", "✓ میرے پاس ہے"], ["no", "✕ No", "✕ نہیں"], ["unsure", "Not sure", "معلوم نہیں"]];

function DocRow({ d, state, onAnswer, onAttach, attached, T, lang }) {
    let note = null;
    if (d.upload && (state === "have" || attached)) {
        note = (
            <div className="note">
                <span style={{ flex: 1 }}>{attached
                    ? <><b>{attached}</b> {T("attached", "منسلک")}</>
                    : T("Attaching is optional now — you can add it later.", "ابھی منسلک کرنا ضروری نہیں — بعد میں بھی کر سکتے ہیں۔")}</span>
                <button type="button" className="it-attach" data-attach={d.id} onClick={() => onAttach(d.id)}>
                    {attached ? T("Attach another", "اور منسلک کریں") : T("Attach", "منسلک کریں")}</button>
            </div>
        );
    } else if (state === "have" && !d.upload && d.id === "cnic") {
        note = <div className="note"><span><b>{T("Don't upload it.", "اسے اپ لوڈ نہ کریں۔")}</b> {T("Show the original to your lawyer when you meet.", "ملاقات پر اصل کارڈ وکیل کو دکھائیں۔")}</span></div>;
    } else if (state === "no" && d.how_to_get) {
        note = <div className="note no"><span><b>{T("How to get it:", "کیسے ملے گا:")}</b> {label(d.how_to_get, lang)}</span></div>;
    } else if (state === "unsure" && (d.unsure_hint || d.how_to_get)) {
        note = <div className="note unsure"><span>{label(d.unsure_hint || d.how_to_get, lang)}</span></div>;
    }
    return (
        <div className={`it-doc${state === "no" && d.tier === "usual" ? " no" : ""}`} data-doc={d.id}>
            <div className="row">
                <div className="t"><b>{label(d.label, lang)}</b><div className="why">{label(d.why, lang)}</div></div>
                <div className="it-seg" role="radiogroup" aria-label={label(d.label, lang)}>
                    {STATES.map(([v, en, ur]) => (
                        <button key={v} type="button" role="radio" data-v={v} aria-checked={state === v}
                            onClick={() => onAnswer(d.id, state === v ? undefined : v)}>{T(en, ur)}</button>
                    ))}
                </div>
            </div>
            {note}
        </div>
    );
}

export function DocsCheck({ docs, answers, onAnswer, onAttach, attachedByDoc, T, lang, children }) {
    const usual = docs.filter(d => d.tier === "usual");
    const helpful = docs.filter(d => d.tier !== "usual");
    const row = d => (
        <DocRow key={d.id} d={d} state={answers?.[d.id]} onAnswer={onAnswer} onAttach={onAttach}
            attached={attachedByDoc?.[d.id]} T={T} lang={lang} />
    );
    return (
        <div className="it-docs" data-docs-check>
            <h3>{T("Suggested documents — do you have these?", "تجویز کردہ کاغذات — کیا یہ آپ کے پاس ہیں؟")}</h3>
            <div className="why" style={{ marginTop: 2, fontSize: 12.5, color: "var(--muted)" }}>
                {T("Based on your case type and answers. Attach now if you can, or later.", "آپ کے کیس اور جوابات کی بنیاد پر۔ ابھی منسلک کریں یا بعد میں۔")}</div>
            {usual.length > 0 && <div className="it-lbl">{T("Suggested · usually asked for", "تجویز · عموماً مانگے جاتے ہیں")}</div>}
            {usual.map(row)}
            {helpful.length > 0 && <div className="it-lbl">{T("Can also help", "یہ بھی مددگار ہیں")}</div>}
            {helpful.map(row)}
            {children}
        </div>
    );
}

const LEVELS = [["needs_documents", "Needs documents", "کاغذات درکار"], ["partly_ready", "Partly ready", "جزوی تیار"], ["ready", "Ready", "تیار"]];

export function ReadinessCard({ docs, answers, T, lang }) {
    const r = papersReadiness(docs, answers);
    if (r.level === "not_applicable") return null;
    return (
        <div className="it-ready" data-readiness={r.level}>
            <h3>{T("Papers readiness", "کاغذات کی تیاری")}</h3>
            <div className="it-levels" aria-label={T("Readiness level", "تیاری کی سطح")}>
                {LEVELS.map(([l, en, ur]) => <span key={l} data-l={l} data-on={r.level === l}>{T(en, ur)}</span>)}
            </div>
            <div style={{ marginTop: 12, fontSize: 14, color: "var(--ink)" }}>
                {r.level === "not_started"
                    ? T("Answer the list to see how ready your papers are.", "فہرست کے جواب دیں تاکہ تیاری معلوم ہو۔")
                    : <><b>{r.usualHave} {T("of", "از")} {r.usualTotal}</b> {T("usually asked-for documents you have.", "عموماً مانگے جانے والے کاغذات آپ کے پاس ہیں۔")}</>}
            </div>
            {r.missing.length > 0 && (<>
                <div style={{ marginTop: 10, fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>{T("Still missing", "ابھی نہیں ہیں")}</div>
                <ul>{r.missing.map(d => <li key={d.id}>{label(d.label, lang)}</li>)}</ul>
            </>)}
            {(r.toCheck.length > 0 || r.unanswered.length > 0) && (<>
                <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>{T("To check", "جانچنا ہے")}</div>
                <ul>
                    {r.toCheck.map(d => <li key={d.id}>{label(d.label, lang)}</li>)}
                    {r.unanswered.length > 0 && <li>{r.unanswered.length} {T("not answered yet", "کا ابھی جواب نہیں دیا")}</li>}
                </ul>
            </>)}
            <div className="it-disc">{T("This shows how ready your papers are — ", "یہ صرف آپ کے کاغذات کی تیاری دکھاتا ہے — ")}
                <b style={{ color: "var(--ink)" }}>{T("not whether you will win", "یہ نہیں کہ آپ جیتیں گے یا نہیں")}</b>.
                {T(" Only a lawyer can judge that. Suggested list; your lawyer confirms what is needed.", " یہ فیصلہ صرف وکیل کر سکتا ہے۔ یہ تجویز کردہ فہرست ہے؛ وکیل تصدیق کرے گا۔")}</div>
        </div>
    );
}

export function NextSteps({ steps, T, lang }) {
    if (!steps?.length) return null;
    return (
        <div className="it-next" data-next-steps>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>{T("What usually happens next", "عموماً آگے کیا ہوتا ہے")}</h3>
            <div style={{ marginTop: 2, fontSize: 12, color: "var(--muted)" }}>{T("General guidance — your lawyer explains your exact steps.", "عمومی رہنمائی — وکیل آپ کے اصل مراحل بتائے گا۔")}</div>
            <ol>{steps.map((s, i) => <li key={i}><i>{i + 1}</i><span>{label(s, lang)}</span></li>)}</ol>
        </div>
    );
}

export function MismatchPrompt({ chosenLabel, suggestedLabel, onStay, onSee, T }) {
    return (
        <div className="it-mm" role="dialog" aria-labelledby="it-mm-h" data-mismatch>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span className="it-tag">{T("AI suggestion", "اے آئی تجویز")}</span>
                <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{T("Nothing changes unless you choose.", "آپ کے چنے بغیر کچھ نہیں بدلے گا۔")}</span>
            </div>
            <h3 id="it-mm-h">{T(`You chose ${chosenLabel}. Your story could also be a ${suggestedLabel} matter.`,
                `آپ نے ${chosenLabel} چنا ہے۔ آپ کی کہانی ${suggestedLabel} معاملہ بھی ہو سکتی ہے۔`)}</h3>
            <div style={{ marginTop: 4, fontSize: 13.5, color: "var(--muted)" }}>{T("A lawyer decides the route. Your answers are kept either way — you can come back.",
                "راستہ وکیل طے کرے گا۔ آپ کے جوابات دونوں صورتوں میں محفوظ رہیں گے — آپ واپس آ سکتے ہیں۔")}</div>
            <div className="btns">
                <button type="button" className="in-next" data-mm-stay autoFocus onClick={onStay}>{T(`Stay on ${chosenLabel}`, `${chosenLabel} پر رہیں`)}</button>
                <button type="button" className="it-teal" data-mm-see onClick={onSee}>{T(`See ${suggestedLabel}`, `${suggestedLabel} دیکھیں`)}</button>
            </div>
        </div>
    );
}
