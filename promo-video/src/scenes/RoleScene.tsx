import React from "react";
import { Video } from "@remotion/media";
import { AbsoluteFill, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { clips } from "../config/assets";
import { footageMeta } from "../config/footageMeta.generated";
import type { RoleSceneConfig, Shot } from "../config/storyboard";
import { SHOT_OVERLAP, TITLE_FRAMES, roleLines, shotFrames, shotSpeed, shotStarts, stepOf } from "../config/timeline";
import { BrowserFrame3D, FRAME } from "../components/BrowserFrame3D";
import { CalloutRing } from "../components/CalloutRing";
import { cameraAt, cameraTransform } from "../components/camera";
import { PendingFootage } from "../components/PendingFootage";
import { SectionTitle } from "../components/SectionTitle";
import { Subtitles, VoiceOver } from "../components/Narration";
import { brand, ease, fonts, light, sec } from "../theme";

const W = FRAME.width;
const H = FRAME.contentHeight;

/** One segment of a real recording, at its playback speed, with optional camera and callouts. */
const ShotView: React.FC<{ shot: Shot }> = ({ shot }) => {
  const frame = useCurrentFrame();
  const clip = clips[shot.clip];
  const cam = cameraAt(shot.camera, frame / 30);

  if (!clip.file) return <PendingFootage clipKey={shot.clip} label={shot.label} />;

  return (
    <AbsoluteFill style={{ background: light.surface }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformOrigin: "50% 50%",
          transform: cameraTransform(cam, W, H),
        }}
      >
        <Video
          src={staticFile(clip.file)}
          trimBefore={sec(shot.from)}
          playbackRate={shotSpeed(shot)}
          muted
          objectFit="cover"
          style={{ width: W, height: H }}
        />
        {(shot.callouts ?? []).map((c, i) => (
          <CalloutRing key={i} callout={c} W={W} H={H} zoom={cam.zoom} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** Where in which recording we are. Use inside a Sequence that starts with the footage. */
const useClipTime = (config: RoleSceneConfig) => {
  const local = useCurrentFrame();
  const { starts } = shotStarts(config);
  let i = 0;
  for (let k = 0; k < starts.length; k++) if (local >= starts[k]) i = k;
  const shot = config.shots[i];
  const t = shot.from + (Math.max(0, local - starts[i]) / 30) * shotSpeed(shot);
  return { shot, t, index: i };
};

/** Step kicker + feature headline above the window; slides in when it changes. */
const FeatureLabel: React.FC<{ step: string; title: string; label?: string }> = ({ step, title, label }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, 14], [0, 1], { easing: ease, extrapolateRight: "clamp" });
  return (
    <div
      style={{
        position: "absolute",
        left: (1920 - W) / 2,
        top: 20,
        display: "flex",
        alignItems: "baseline",
        gap: 22,
      }}
    >
      <span style={{ fontFamily: fonts.mono, fontSize: 18, letterSpacing: 3, color: brand.emerald }}>
        {step} · {title.toUpperCase()}
      </span>
      {label ? (
        <span
          style={{
            fontFamily: fonts.serif,
            fontWeight: 600,
            fontSize: 38,
            color: light.ink,
            opacity: p,
            transform: `translateX(${(1 - p) * 18}px)`,
            display: "inline-block",
          }}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
};

/**
 * Honest speed marker, top right: shows whenever the footage plays faster than
 * real time. AI waits that the recorder sped up say so explicitly.
 */
const SpeedBadge: React.FC<{ config: RoleSceneConfig }> = ({ config }) => {
  const { shot, t } = useClipTime(config);
  const file = clips[shot.clip].file;
  const meta = file ? footageMeta[file] : undefined;
  const fast = meta?.fast.find((f) => t >= f.from && t < f.to);
  const total = shotSpeed(shot) * (fast?.speed ?? 1);
  if (total < 1.15) return null;
  const text = fast ? `AI working · shown ${Math.round(total)}× faster` : `${total.toFixed(1).replace(/\.0$/, "")}× speed`;
  return (
    <div
      style={{
        position: "absolute",
        right: (1920 - W) / 2,
        top: 30,
        padding: "6px 14px",
        borderRadius: 999,
        background: fast ? brand.emerald : "rgba(26,46,53,0.08)",
        color: fast ? "#fff" : light.inkSoft,
        fontFamily: fonts.mono,
        fontSize: 15,
        letterSpacing: 1,
        display: "flex",
        alignItems: "center",
        gap: 8,
      }}
    >
      <span style={{ fontSize: 13 }}>▶▶</span>
      {text}
    </div>
  );
};

/** The real page path, as the recorder saw it at this moment. */
const RouteFrame: React.FC<{ config: RoleSceneConfig; children: React.ReactNode }> = ({ config, children }) => {
  const { shot, t } = useClipTime(config);
  const clip = clips[shot.clip];
  const meta = clip.file ? footageMeta[clip.file] : undefined;
  let route = clip.route;
  if (meta) for (const r of meta.routes) if (r.t <= t + 0.05) route = r.path;
  return <BrowserFrame3D route={route}>{children}</BrowserFrame3D>;
};

export const RoleScene: React.FC<{ config: RoleSceneConfig; showSubtitles?: boolean }> = ({
  config,
  showSubtitles = true,
}) => {
  const step = stepOf(config.id);
  const { starts } = shotStarts(config);

  // a headline lasts from its segment until the next segment with a different headline
  const labelRuns: { from: number; to?: number; label?: string }[] = [];
  config.shots.forEach((s, i) => {
    const at = TITLE_FRAMES + starts[i];
    const last = labelRuns[labelRuns.length - 1];
    if (last && last.label === s.label) return;
    if (last) last.to = at;
    labelRuns.push({ from: at, label: s.label });
  });

  // one voice line per shot, spoken (and captioned) as the shot starts
  const captions = roleLines(config);

  return (
    <AbsoluteFill style={{ background: light.bg }}>
      <Sequence from={TITLE_FRAMES} layout="none">
        <RouteFrame config={config}>
          <TransitionSeries>
            {config.shots.flatMap((s, i) => {
              const items: React.ReactNode[] = [];
              if (i > 0 && !s.join)
                items.push(
                  <TransitionSeries.Transition
                    key={`t${i}`}
                    presentation={fade()}
                    timing={linearTiming({ durationInFrames: SHOT_OVERLAP })}
                  />,
                );
              items.push(
                <TransitionSeries.Sequence key={`s${i}`} durationInFrames={shotFrames(s)}>
                  <ShotView shot={s} />
                </TransitionSeries.Sequence>,
              );
              return items;
            })}
          </TransitionSeries>
        </RouteFrame>
      </Sequence>

      <Sequence from={TITLE_FRAMES} layout="none">
        <SpeedBadge config={config} />
      </Sequence>

      {labelRuns.map((r, i) => (
        <Sequence key={i} from={r.from} durationInFrames={r.to ? r.to - r.from : undefined} layout="none">
          <FeatureLabel step={step} title={config.title} label={r.label} />
        </Sequence>
      ))}

      <Sequence durationInFrames={TITLE_FRAMES}>
        <SectionTitle step={step} title={config.title} kicker="Attorney.AI" />
      </Sequence>

      <VoiceOver lines={captions} />
      <Subtitles lines={captions} show={showSubtitles} />
    </AbsoluteFill>
  );
};
