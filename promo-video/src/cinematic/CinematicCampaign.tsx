import React from "react";
import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import voice from "../launch/voice.generated.json";
import { music } from "../config/assets";
import { ease, fonts } from "../theme";

const FPS = 30;
const f = (s: number) => Math.round(s * FPS);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const C = { ink: "#18343A", green: "#087D70", aqua: "#48C7B8", paper: "#F5F3EC", cream: "#E8E1D3", dark: "#10272C", skin: "#D49A77", skin2: "#B9795D" };

type Beat = { id: string; from: number; to: number; audio?: keyof typeof voice.lines; audioAt?: number; visual: string };
const beats: Beat[] = [
  { id: "open", from: 0, to: 6.5, audio: "splash", audioAt: 0.25, visual: "open" },
  { id: "problem", from: 5.8, to: 14.1, audio: "problem", audioAt: 6.75, visual: "problem" },
  { id: "solution", from: 13.4, to: 22.8, audio: "solution", audioAt: 14.2, visual: "solution" },
  { id: "intake", from: 22.1, to: 28.5, audio: "intake", audioAt: 23.0, visual: "intake" },
  { id: "sources", from: 27.8, to: 34.4, audio: "summary", audioAt: 29.0, visual: "sources" },
  { id: "lawyer", from: 33.7, to: 40.9, audio: "lawyer", audioAt: 35.0, visual: "lawyer" },
  { id: "chat", from: 40.2, to: 47.0, audio: "chat", audioAt: 41.2, visual: "chat" },
  { id: "practice", from: 46.3, to: 57.8, audio: "pros", audioAt: 47.8, visual: "practice" },
  { id: "meeting", from: 57.1, to: 67.2, visual: "meeting" },
  { id: "end", from: 66.5, to: 75, audio: "cta", audioAt: 69.4, visual: "end" },
];
const TOTAL = f(75);

const Room: React.FC<{ dark?: boolean; office?: boolean }> = ({ dark = false, office = false }) => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 105) * 18;
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: dark ? "linear-gradient(135deg,#10272C,#183B3E 56%,#0F2025)" : "linear-gradient(140deg,#F5F3EC,#E9E3D8 62%,#D9DED6)" }}>
      <div style={{ position: "absolute", inset: "0 0 25%", background: dark ? "radial-gradient(ellipse at 70% 20%,rgba(72,199,184,.18),transparent 52%)" : "radial-gradient(ellipse at 72% 12%,rgba(255,255,255,.9),transparent 50%)" }} />
      <div style={{ position: "absolute", left: 1050 + drift, top: 105, width: 620, height: 430, border: `16px solid ${dark ? "rgba(233,242,234,.1)" : "rgba(24,52,58,.09)"}`, background: dark ? "linear-gradient(135deg,#315550,#1A3233 70%)" : "linear-gradient(135deg,#D6E5DF,#ABC8BF 62%,#E7E5D8)", boxShadow: "0 36px 80px rgba(18,39,42,.12)", borderRadius: 9 }}>
        <div style={{ position: "absolute", inset: 0, opacity: .38, background: "linear-gradient(115deg,transparent 35%,rgba(255,255,255,.42) 47%,transparent 62%)", transform: `translateX(${drift * 1.5}px)` }} />
        <div style={{ position: "absolute", bottom: -4, left: "12%", width: "76%", height: 130, background: "linear-gradient(90deg,#6F8878,#92AA83,#657F70)", borderRadius: "55% 55% 0 0", filter: "blur(8px)" }} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "26%", background: dark ? "linear-gradient(#193A3C,#10272C)" : "linear-gradient(#D7D0C3,#C9C2B5)" }} />
      <div style={{ position: "absolute", left: "6%", bottom: "21%", width: 300, height: 30, borderRadius: "50%", background: dark ? "rgba(0,0,0,.17)" : "rgba(29,49,47,.12)", filter: "blur(22px)" }} />
      {office ? <Plant dark={dark} /> : null}
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "linear-gradient(90deg,rgba(255,255,255,.10),transparent 28%,transparent 75%,rgba(0,0,0,.05))" }} />
    </AbsoluteFill>
  );
};

const Plant: React.FC<{ dark?: boolean }> = ({ dark }) => (
  <svg viewBox="0 0 180 300" style={{ position: "absolute", left: 1070, bottom: 200, width: 180, height: 300, opacity: dark ? .56 : .7 }}>
    <path d="M89 266 Q80 150 88 42 M86 183 Q35 147 31 93 M88 145 Q132 118 143 67 M83 228 Q42 214 24 174 M89 203 Q126 184 151 139" fill="none" stroke="#567C68" strokeWidth="9" strokeLinecap="round" />
    <g fill="#71957A"><ellipse cx="52" cy="103" rx="25" ry="54" transform="rotate(-34 52 103)"/><ellipse cx="128" cy="79" rx="24" ry="55" transform="rotate(38 128 79)"/><ellipse cx="42" cy="181" rx="22" ry="48" transform="rotate(-52 42 181)"/><ellipse cx="137" cy="151" rx="24" ry="50" transform="rotate(43 137 151)"/><ellipse cx="87" cy="47" rx="22" ry="50"/></g>
    <path d="M57 263h66l-9 37H66z" fill="#B68162"/><ellipse cx="90" cy="263" rx="34" ry="9" fill="#D1A17F"/>
  </svg>
);

/** A restrained editorial character illustration, drawn locally so the film renders offline. */
const Person: React.FC<{ kind: "client" | "lawyer"; x?: number; y?: number; scale?: number; turn?: number }> = ({ kind, x = 0, y = 0, scale = 1, turn = 0 }) => {
  const client = kind === "client";
  const bob = Math.sin(useCurrentFrame() / 34) * 2.5;
  return (
    <div style={{ position: "absolute", left: x, top: y + bob, width: 520, height: 720, transform: `scale(${scale}) rotate(${turn}deg)`, transformOrigin: "50% 100%", filter: "drop-shadow(0 28px 24px rgba(15,35,35,.16))" }}>
      <svg viewBox="0 0 520 720" width="520" height="720">
        <defs>
          <linearGradient id={`coat-${kind}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={client ? "#367B73" : "#233B48"}/><stop offset="1" stopColor={client ? "#1D5F59" : "#142C38"}/></linearGradient>
          <linearGradient id={`cloth-${kind}`} x1="0" y1="0" x2="0.9" y2="1"><stop stopColor="#F7F3E9"/><stop offset="1" stopColor="#DED8CC"/></linearGradient>
        </defs>
        {/* shoulders, torso and clothing folds */}
        <path d="M81 714 Q83 492 130 394 Q159 344 221 329 L302 329 Q368 345 397 398 Q443 492 445 714Z" fill={`url(#coat-${kind})`}/>
        <path d="M219 339 L260 395 L304 339 L335 714 L181 714Z" fill={`url(#cloth-${kind})`} opacity=".92"/>
        <path d="M153 429 Q122 521 121 671 M364 427 Q397 540 402 669" fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="8"/>
        <path d="M218 341 L257 393 L299 340" fill="none" stroke={client ? "#D9C6A8" : "#A9B8B2"} strokeWidth="6"/>
        {/* neck and face */}
        <path d="M216 279 L217 351 Q257 377 302 347 L294 274Z" fill={C.skin}/>
        <ellipse cx="259" cy="222" rx="101" ry="125" fill={C.skin}/>
        {/* hair / dupatta */}
        {client ? <path d="M157 264 Q126 110 231 76 Q333 43 365 173 Q378 238 350 302" fill="none" stroke="#193C3E" strokeWidth="46" strokeLinecap="round"/> : <path d="M163 221 Q153 88 255 79 Q360 81 358 222 L331 210 Q328 139 259 130 Q198 136 188 214Z" fill="#263139"/>}
        {/* face details */}
        <ellipse cx="222" cy="223" rx="7" ry="5" fill="#302B28"/><ellipse cx="293" cy="223" rx="7" ry="5" fill="#302B28"/>
        <path d="M250 230 Q240 258 257 261" fill="none" stroke="#A96E59" strokeWidth="5" strokeLinecap="round"/>
        <path d="M232 286 Q257 300 283 285" fill="none" stroke="#8F5147" strokeWidth="5" strokeLinecap="round"/>
        <path d="M207 206 Q220 197 234 204 M281 204 Q296 197 309 206" fill="none" stroke="#54382E" strokeWidth="5" strokeLinecap="round"/>
        {/* scarf edge or lapels */}
        {client ? <path d="M153 292 Q170 358 215 388 L165 475 Q134 421 122 359Z" fill="#1B4947" stroke="#7FA99A" strokeWidth="4"/> : <><path d="M211 342 L256 399 L214 455 L182 356Z" fill="#F4F0E7"/><path d="M305 342 L257 399 L299 455 L337 356Z" fill="#F4F0E7"/><path d="M255 396V711" stroke="#B8B8AB" strokeWidth="3"/></>}
        {/* sleeve arms resting toward a desk */}
        <path d="M125 423 Q79 476 102 558 L191 583 Q221 559 207 529 L160 518 L186 459Z" fill={`url(#coat-${kind})`}/>
        <path d="M377 426 Q423 475 405 553 L331 581 Q299 558 314 527 L357 516 L337 462Z" fill={`url(#coat-${kind})`}/>
        <ellipse cx="151" cy="565" rx="43" ry="25" fill={C.skin}/><ellipse cx="365" cy="563" rx="42" ry="25" fill={C.skin}/>
      </svg>
    </div>
  );
};

const Desk: React.FC<{ file?: boolean; phone?: boolean; dark?: boolean }> = ({ file = true, phone = false, dark = false }) => {
  const frame = useCurrentFrame();
  const tilt = Math.sin(frame / 42) * 1.2;
  return (
    <div style={{ position: "absolute", left: 305, right: 250, bottom: 154, height: 255, zIndex: 4 }}>
      <div style={{ position: "absolute", inset: "0 0 35px", background: dark ? "linear-gradient(110deg,#8C654D,#B58A69 44%,#72503E)" : "linear-gradient(110deg,#947257,#C19A73 46%,#88664D)", borderRadius: "20px 20px 9px 9px", transform: `perspective(900px) rotateX(${tilt}deg)`, boxShadow: "0 30px 50px rgba(26,43,39,.18)" }} />
      <div style={{ position: "absolute", top: 42, left: 72, width: 280, height: 160, background: "#F7F5EE", border: "1px solid #D8D3C7", borderRadius: 7, transform: "rotate(-7deg)", boxShadow: "0 16px 24px rgba(34,38,34,.15)" }}>
        <div style={{ width: "44%", height: 7, background: "#8AA49B", margin: "25px auto 15px" }}/><div style={{ height: 5, width: "68%", background: "#D6D6CC", margin: "9px auto" }}/><div style={{ height: 5, width: "74%", background: "#D6D6CC", margin: "9px auto" }}/><div style={{ height: 5, width: "62%", background: "#D6D6CC", margin: "9px auto" }}/><div style={{ height: 5, width: "70%", background: "#D6D6CC", margin: "9px auto" }}/>
      </div>
      {file ? <div style={{ position: "absolute", top: 29, right: 100, width: 250, height: 168, padding: 22, background: "#E9E4D6", border: "1px solid #D5CEBE", borderRadius: 7, transform: "rotate(5deg)", boxShadow: "0 14px 22px rgba(34,38,34,.14)" }}><div style={{ height: 6, width: "58%", background: "#547E75", marginBottom: 17 }}/>{[0,1,2,3,4].map(i=><div key={i} style={{ height: 4, width: `${72+(i%2)*12}%`, background: "#C7C5B9", margin: "10px 0" }}/>)}</div> : null}
      {phone ? <div style={{ position: "absolute", right: 27, top: 18, width: 90, height: 150, borderRadius: 18, background: "#17292D", padding: 6, transform: "rotate(9deg)", boxShadow: "0 17px 30px rgba(18,35,36,.28)" }}><div style={{ height: "100%", borderRadius: 13, background: "linear-gradient(#ECF2EC,#D9E6DF)", display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ width: 31, height: 31, borderRadius: 9, background: C.green, color: "white", textAlign: "center", lineHeight: "31px", fontWeight: 700 }}>A</div></div></div> : null}
    </div>
  );
};

const Logo: React.FC = () => (
  <div style={{ position: "absolute", zIndex: 30, left: 58, top: 42, display: "flex", alignItems: "center", gap: 12, padding: "8px 18px 8px 10px", borderRadius: 40, background: "rgba(255,255,255,.82)", border: "1px solid rgba(26,46,53,.1)", boxShadow: "0 10px 25px rgba(17,40,39,.08)" }}>
    <Img src={staticFile("brand/logo-mark.png")} style={{ width: 46, height: 46, objectFit: "contain" }}/>
    <span style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 25, color: C.ink, letterSpacing: -.5 }}>Attorney<span style={{ color: C.green }}>.AI</span></span>
  </div>
);

const Heading: React.FC<{ eyebrow: string; title: string; align?: "left" | "right"; dark?: boolean }> = ({ eyebrow, title, align = "left", dark = false }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - 7, fps, config: { damping: 20, stiffness: 75 } });
  return <div style={{ position: "absolute", zIndex: 5, top: 230, [align]: 120, width: 680, opacity: p, transform: `translateY(${(1-p)*28}px)`, textAlign: align, color: dark ? "#F9F7F0" : C.ink }}>
    <div style={{ color: dark ? C.aqua : C.green, fontFamily: fonts.mono, fontSize: 18, letterSpacing: 4, textTransform: "uppercase", marginBottom: 18 }}>{eyebrow}</div>
    <div style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 61, lineHeight: 1.13, letterSpacing: -1.8, whiteSpace: "pre-line" }}>{title}</div>
    <div style={{ width: 110, height: 4, borderRadius: 4, background: dark ? C.aqua : C.green, marginTop: 28, transformOrigin: "left", transform: `scaleX(${p})` }}/>
  </div>;
};

const Proof: React.FC<{ image: string; label: string; left?: number; top?: number; wide?: boolean }> = ({ image, label, left = 1050, top = 360, wide = false }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - 9, fps, config: { damping: 18, stiffness: 72, mass: .9 } });
  const out = interpolate(frame, [f(3.0), f(3.8)], [1, 0], clamp);
  return <div style={{ position: "absolute", zIndex: 7, left, top, width: wide ? 620 : 520, opacity: p * out, transform: `translateY(${(1-p)*35-out*18}px) rotateY(-5deg) scale(${.96+.04*p})`, transformOrigin: "50% 50%", perspective: 1400 }}>
    <div style={{ padding: 11, borderRadius: 18, background: "rgba(255,255,255,.91)", boxShadow: "0 42px 90px rgba(18,40,40,.26),0 8px 20px rgba(18,40,40,.1)", border: "1px solid rgba(255,255,255,.92)" }}><Img src={staticFile(image)} style={{ display: "block", width: "100%", height: "auto", borderRadius: 9 }}/></div>
    <div style={{ display: "inline-flex", alignItems: "center", gap: 10, marginTop: 15, padding: "11px 18px", borderRadius: 30, background: C.ink, color: "#F7F5EE", fontFamily: fonts.sans, fontSize: 18, fontWeight: 600, boxShadow: "0 13px 26px rgba(13,35,39,.2)" }}><span style={{ width: 9, height: 9, borderRadius: 9, background: C.aqua }}/>{label}</div>
  </div>;
};

const PersonCard: React.FC<{ title: string; detail: string }> = ({ title, detail }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig(); const p = spring({ frame: frame - 10, fps, config: { damping: 18, stiffness: 90 } });
  return <div style={{ position: "absolute", right: 230, top: 400, zIndex: 8, width: 360, padding: 25, borderRadius: 20, background: "rgba(255,255,255,.93)", boxShadow: "0 28px 60px rgba(18,40,40,.18)", opacity: p, transform: `translateY(${(1-p)*22}px) rotate(-2deg)`, color: C.ink }}>
    <div style={{ display: "flex", alignItems: "center", gap: 17 }}><div style={{ width: 70, height: 70, borderRadius: 24, background: "linear-gradient(135deg,#D9E8DF,#A6C7B9)", display: "grid", placeItems: "center", color: C.green, fontSize: 29, fontWeight: 700 }}>L</div><div><div style={{ fontFamily: fonts.sans, fontWeight: 700, fontSize: 24 }}>{title}</div><div style={{ fontFamily: fonts.sans, fontSize: 16, color: "#55706D", marginTop: 5 }}>{detail}</div></div></div>
    <div style={{ display: "flex", gap: 6, marginTop: 18 }}>{[0,1,2,3,4].map(i=><div key={i} style={{ width: 20, height: 5, borderRadius: 5, background: i<4?C.green:"#D9E1DB" }}/>)}</div>
  </div>;
};

const Scene: React.FC<{ beat: Beat }> = ({ beat }) => {
  const frame = useCurrentFrame();
  const localSec = frame / FPS;
  const enter = interpolate(frame, [0, 18], [0, 1], { ...clamp, easing: ease });
  const exit = interpolate(frame, [f(beat.to - beat.from) - 20, f(beat.to - beat.from)], [0, 1], { ...clamp, easing: ease });
  const fade = enter * (1-exit);
  const drift = Math.sin(frame / 70) * 14;
  const imageMap: Record<string, string> = { intake:"screens/c-intake.png", sources:"screens/c-case.png", lawyer:"screens/c-match.png", chat:"screens/c-chat.png", practice:"screens/l-research.png" };
  const labelMap: Record<string, string> = { intake:"Guided legal intake", sources:"Pakistani legal sources", lawyer:"Lawyer matching & booking", chat:"English and Roman Urdu", practice:"Lawyer research with citations" };
  return (
    <AbsoluteFill style={{ opacity: fade, overflow: "hidden", transform: `scale(${1.025-.025*enter+.008*exit})` }}>
      <Room dark={beat.visual === "end"} office={["lawyer","practice","meeting"].includes(beat.visual)} />
      {beat.visual === "open" ? <>
        <div style={{ position:"absolute", left: 270, top: 255, zIndex: 4, width: 590, color:C.ink, transform:`translateY(${drift}px)` }}>
          <div style={{ fontFamily:fonts.mono, fontSize:19, letterSpacing:4, color:C.green, marginBottom:24 }}>LEGAL HELP FOR PAKISTAN</div>
          <div style={{ fontFamily:fonts.serif, fontSize:76, fontWeight:600, lineHeight:1.08, letterSpacing:-2 }}>A clearer path<br/>through legal matters.</div>
          <div style={{ width:110, height:5, background:C.green, marginTop:30, borderRadius:4 }}/>
        </div>
        <div style={{ position:"absolute", right:230, bottom:140, width:610, height:590, borderRadius:"50%", background:"radial-gradient(circle at 48% 35%,#E8F0E8,#B7D2C4 64%,#819E90)", opacity:.9 }}/>
        <Person kind="client" x={1030+drift} y={295} scale={.82} turn={-1}/>
        <div style={{ position:"absolute", right:280, bottom:290, width:320, height:180, borderRadius:24, background:"rgba(255,255,255,.45)", border:"1px solid rgba(255,255,255,.8)", transform:"rotate(-8deg)", boxShadow:"0 30px 60px rgba(20,55,49,.15)" }}/>
      </> : null}
      {beat.visual === "problem" ? <>
        <Heading eyebrow="THE FIRST STEP" title="Qanooni masla.\nPehla qadam?" />
        <Person kind="client" x={1120-drift} y={310} scale={.9} turn={2}/><Desk phone file/>
        <div style={{ position:"absolute", zIndex:6, left:560, top:310, width:340, height:235, background:"#FCFAF4", borderRadius:9, transform:`rotate(${-5+Math.sin(localSec*1.4)*2}deg)`, boxShadow:"0 26px 48px rgba(20,39,36,.16)", padding:25 }}>
          <div style={{ color:C.green, fontFamily:fonts.mono, fontSize:15, letterSpacing:2 }}>LEGAL DOCUMENT</div><div style={{ width:"54%", height:7, background:"#B7C4B8", margin:"22px 0 19px" }}/>{[0,1,2,3].map(i=><div key={i} style={{ height:5, width:`${73+(i%2)*10}%`, background:"#D4D4CC", margin:"13px 0" }}/>) }
        </div>
        <div style={{ position:"absolute", zIndex:6, left:760, top:515, width:110, height:80, background:"#D8C5A7", borderRadius:9, transform:"rotate(8deg)", boxShadow:"0 18px 26px rgba(30,45,38,.14)" }}/>
        <div style={{ position:"absolute", zIndex:5, left:500, top:615, color:"#A76D55", fontFamily:fonts.sans, fontSize:20, letterSpacing:2, transform:"rotate(-8deg)" }}>QUESTIONS · PAPERS · NEXT STEP</div>
      </> : null}
      {beat.visual === "solution" ? <>
        <Heading eyebrow="A MORE ORDERED START" title="Pehle samajh.\nPhir agla qadam." />
        <Person kind="client" x={1010-drift} y={305} scale={.87}/><Desk phone file={false}/>
        <div style={{ position:"absolute", zIndex:6, left:680, top:392, width:260, height:180, borderRadius:18, background:"rgba(255,255,255,.9)", boxShadow:"0 24px 55px rgba(18,42,40,.14)", padding:22, transform:`translateY(${Math.sin(frame/23)*5}px)` }}>
          <div style={{ fontFamily:fonts.mono, fontSize:14, letterSpacing:2, color:C.green }}>YOUR STORY</div><div style={{ fontFamily:fonts.serif, fontSize:23, lineHeight:1.25, color:C.ink, marginTop:17 }}>One question at a time.</div><div style={{ display:"flex", gap:7, marginTop:20 }}>{[1,2,3,4].map((v)=><span key={v} style={{ width:35,height:5,borderRadius:5,background:v<3?C.green:"#D9E1DB" }}/>)}</div>
        </div>
      </> : null}
      {["intake","sources","chat"].includes(beat.visual) ? <>
        <Heading eyebrow={beat.visual === "intake" ? "FOR CLIENTS" : beat.visual === "sources" ? "INFORMATION YOU CAN REVIEW" : "ASK IN YOUR WORDS"} title={beat.visual === "intake" ? "Tell your story.\nGet it organized." : beat.visual === "sources" ? "See the sources\nbehind the answer." : "Ask in English\nor Roman Urdu."} />
        <Person kind="client" x={620-drift} y={355} scale={.72}/>
        <Proof image={imageMap[beat.visual]} label={labelMap[beat.visual]} left={1030} top={365} wide={beat.visual === "sources"}/>
      </> : null}
      {beat.visual === "lawyer" ? <>
        <Heading eyebrow="FIND THE NEXT STEP" title="Connect with a\nlawyer. Book a talk." />
        <Person kind="client" x={620-drift} y={355} scale={.72} turn={-4}/>
        <div style={{ position:"absolute", zIndex:6, left:830, top:570, width:150, height:3, background:C.green, transform:`scaleX(${interpolate(frame,[8,45],[0,1],clamp)})`, transformOrigin:"left", boxShadow:"0 0 12px rgba(8,125,112,.32)" }}/>
        <div style={{position:"absolute",left:760,top:551,width:38,height:38,borderRadius:50,background:C.aqua,opacity:interpolate(frame,[18,30,45],[0,1,0],clamp),boxShadow:"0 0 0 14px rgba(72,199,184,.17)"}}/>
        <Proof image={imageMap.lawyer} label={labelMap.lawyer} left={1090} top={440}/>
      </> : null}
      {beat.visual === "practice" ? <>
        <Heading eyebrow="FOR LEGAL PROFESSIONALS" title="Research. Manage.\nDraft with AI." />
        <Person kind="lawyer" x={620-drift} y={355} scale={.72}/>
        <Proof image={imageMap.practice} label={labelMap.practice} left={1000} top={370}/>
      </> : null}
      {beat.visual === "meeting" ? <>
        <div style={{ position:"absolute", left:300, top:230, zIndex:4, width:760, color:C.ink }}>
          <div style={{fontFamily:fonts.mono,fontSize:18,letterSpacing:4,color:C.green,marginBottom:20}}>THE HUMAN MOMENT</div>
          <div style={{fontFamily:fonts.serif,fontSize:62,lineHeight:1.15,fontWeight:600}}>Technology helps<br/>people move forward.</div>
        </div>
        <div style={{position:"absolute",left:500,right:350,bottom:150,height:250,borderRadius:"24px 24px 8px 8px",background:"linear-gradient(110deg,#977354,#C19A73,#8D6A50)",boxShadow:"0 38px 80px rgba(25,46,40,.2)"}}/>
        <Person kind="client" x={500+drift} y={330} scale={.78} turn={-6}/><Person kind="lawyer" x={1180-drift} y={330} scale={.78} turn={6}/>
        <div style={{position:"absolute",left:850,bottom:340,width:160,height:104,borderRadius:8,background:"#F6F3E9",transform:"rotate(-3deg)",boxShadow:"0 14px 24px rgba(20,39,36,.17)"}}><div style={{height:6,width:"55%",background:C.green,margin:"21px auto 15px"}}/><div style={{height:4,width:"70%",background:"#D2D2C8",margin:"9px auto"}}/><div style={{height:4,width:"62%",background:"#D2D2C8",margin:"9px auto"}}/></div>
      </> : null}
      {beat.visual === "end" ? <>
        <div style={{position:"absolute",left:0,right:0,top:0,bottom:0,background:"radial-gradient(ellipse at 50% 38%,#244A4C 0%,#153538 48%,#10272C 100%)"}}/>
        <div style={{position:"absolute",left:"50%",top:175,transform:"translateX(-50%)",width:165,height:165,borderRadius:42,background:"rgba(255,255,255,.95)",boxShadow:"0 26px 80px rgba(0,0,0,.24)",display:"grid",placeItems:"center"}}><Img src={staticFile("brand/logo-mark.png")} style={{width:125,height:125,objectFit:"contain"}}/></div>
        <div style={{position:"absolute",top:370,width:"100%",textAlign:"center",fontFamily:fonts.serif,fontSize:86,fontWeight:600,color:"#F7F6EF",letterSpacing:-2}}>Attorney<span style={{color:C.aqua}}>.AI</span></div>
        <div style={{position:"absolute",top:480,width:"100%",textAlign:"center",fontFamily:fonts.sans,fontSize:31,color:"rgba(247,246,239,.82)"}}>Legal help for Pakistan</div>
        <div style={{position:"absolute",top:570,left:"50%",transform:"translateX(-50%)",padding:"19px 38px",borderRadius:50,background:C.aqua,color:C.ink,fontFamily:fonts.sans,fontWeight:700,fontSize:27,boxShadow:"0 18px 45px rgba(72,199,184,.2)"}}>Explore Attorney.AI  ·  Request a live demo</div>
        <div style={{position:"absolute",bottom:118,width:"100%",textAlign:"center",fontFamily:fonts.sans,fontSize:20,color:"rgba(247,246,239,.66)"}}>Muhammad Usama  ·  COMSATS University Islamabad</div>
        <div style={{position:"absolute",bottom:82,width:"100%",textAlign:"center",fontFamily:fonts.sans,fontSize:17,color:"rgba(247,246,239,.47)"}}>Supervisor: Dr. Tehseen Riaz Abbasi</div>
        <div style={{position:"absolute",bottom:40,width:"100%",textAlign:"center",fontFamily:fonts.sans,fontSize:14,color:"rgba(247,246,239,.35)"}}>Legal information and tools; not a substitute for advice from a qualified lawyer.</div>
      </> : null}
    </AbsoluteFill>
  );
};

const Captions: React.FC = () => {
  const frame = useCurrentFrame();
  const cues = beats.filter(b => b.audio).map(b => {
    const line = voice.lines[b.audio as keyof typeof voice.lines];
    return { at: f(b.audioAt || b.from), dur: f(line.dur), text: line.text, vo: line.vo };
  });
  const cue = cues.find(c => frame >= c.at - 4 && frame < c.at + c.dur + 6);
  if (!cue) return null;
  const local = frame-cue.at;
  const opacity = interpolate(local,[-4,3,cue.dur,cue.dur+6],[0,1,1,0],clamp);
  const lit = interpolate(local,[4,cue.dur-5],[0,cue.text.length],clamp);
  let acc=0;
  return <AbsoluteFill style={{justifyContent:"flex-end",alignItems:"center",paddingBottom:40,pointerEvents:"none",zIndex:38}}><div style={{maxWidth:1510,padding:"14px 28px",borderRadius:15,background:"rgba(14,34,37,.92)",border:"1px solid rgba(255,255,255,.16)",fontFamily:fonts.sans,fontWeight:600,fontSize:27,lineHeight:1.35,textAlign:"center",opacity,boxShadow:"0 12px 34px rgba(0,0,0,.2)"}}>{cue.text.split(" ").map((word,i)=>{const on=acc<lit;acc+=word.length+1;return <React.Fragment key={i}><span style={{color:on?"#FFF":"rgba(255,255,255,.5)"}}>{word}</span>{i<cue.text.split(" ").length-1?" ":""}</React.Fragment>})}</div></AbsoluteFill>;
};

const volumeAt = (frame:number) => {
  const talking = beats.some(b=>b.audio && frame>=f((b.audioAt||b.from)-.2) && frame<f((b.audioAt||b.from)+voice.lines[b.audio as keyof typeof voice.lines].dur+.2));
  const start=interpolate(frame,[0,f(.8)],[0,.26],clamp);
  const end=interpolate(frame,[TOTAL-f(2),TOTAL],[.26,0],clamp);
  return Math.min(start,end) * (talking ? 0.24 : 0.68);
};

export const cinematicCampaignFrames = () => TOTAL;
const CinematicCanvas: React.FC = () => (
  <AbsoluteFill style={{background:C.paper,overflow:"hidden"}}>
    {beats.map((beat)=>{
      const from=f(beat.from); const duration=f(beat.to-beat.from);
      return <Sequence key={beat.id} from={from} durationInFrames={duration} layout="none"><Scene beat={beat}/></Sequence>;
    })}
    <Logo/>
    <Captions/>
    {beats.filter(b=>b.audio).map((beat)=>{
      const line=voice.lines[beat.audio as keyof typeof voice.lines];
      return <Sequence key={`vo-${beat.id}`} from={f(beat.audioAt||beat.from)} durationInFrames={f(line.dur)+8} layout="none"><Audio src={staticFile(line.vo)}/></Sequence>;
    })}
    {music.file ? <Audio src={staticFile(music.file)} volume={volumeAt}/> : null}
  </AbsoluteFill>
);

/** Render the 1920×1080 design canvas into a standard 1280×720 master. */
export const CinematicCampaign: React.FC = () => (
  <AbsoluteFill style={{ background: C.paper, overflow: "hidden" }}>
    <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, transform: "scale(0.6666666667)", transformOrigin: "top left" }}>
      <CinematicCanvas />
    </div>
  </AbsoluteFill>
);
