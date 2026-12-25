import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, staticFile } from "remotion";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { music } from "./config/assets";
import { adminScene, clientScene, lawyerScene } from "./config/storyboard";
import { script, type SceneId } from "./config/subtitles";
import { SCENE_TRANSITION, roleLines, sceneOrder, sceneStarts, totalFrames } from "./config/timeline";
import { ArchitectureScene } from "./scenes/ArchitectureScene";
import { LogoIntro } from "./scenes/LogoIntro";
import { Outro } from "./scenes/Outro";
import { RoleScene } from "./scenes/RoleScene";
import { sec } from "./theme";

export type FullVideoProps = { showSubtitles: boolean };

const renderScene = (id: SceneId, showSubtitles: boolean) => {
  switch (id) {
    case "intro":
      return <LogoIntro showSubtitles={showSubtitles} />;
    case "client":
      return <RoleScene config={clientScene} showSubtitles={showSubtitles} />;
    case "lawyer":
      return <RoleScene config={lawyerScene} showSubtitles={showSubtitles} />;
    case "admin":
      return <RoleScene config={adminScene} showSubtitles={showSubtitles} />;
    case "architecture":
      return <ArchitectureScene showSubtitles={showSubtitles} />;
    case "outro":
      return <Outro />;
  }
};

/** Absolute [start, end] frames of every voiced line, for music ducking. */
const voicedWindows = () => {
  const starts = sceneStarts();
  const role = { client: clientScene, lawyer: lawyerScene, admin: adminScene } as const;
  return sceneOrder.flatMap(({ id }) => {
    const ls = id in role ? roleLines(role[id as keyof typeof role]) : script[id];
    return ls.filter((l) => l.vo).map((l) => [starts[id] + sec(l.at), starts[id] + sec(l.at + l.dur)] as const);
  });
};

export const FullVideo: React.FC<FullVideoProps> = ({ showSubtitles }) => {
  const windows = voicedWindows();
  const end = totalFrames();
  return (
    <AbsoluteFill>
      <TransitionSeries>
        {sceneOrder.flatMap((s, i) => {
          const items = [
            <TransitionSeries.Sequence key={s.id} durationInFrames={s.frames}>
              {renderScene(s.id, showSubtitles)}
            </TransitionSeries.Sequence>,
          ];
          if (i < sceneOrder.length - 1)
            items.push(
              <TransitionSeries.Transition
                key={`t-${s.id}`}
                // one product scene pushes the next sideways like a deck; the rest cross-fade
                presentation={
                  ["lawyer", "admin"].includes(sceneOrder[i + 1].id) ? slide({ direction: "from-right" }) : fade()
                }
                timing={linearTiming({ durationInFrames: SCENE_TRANSITION })}
              />,
            );
          return items;
        })}
      </TransitionSeries>

      {music.file ? (
        <Audio
          src={staticFile(music.file)}
          loop
          volume={(f) => {
            const near = windows.some(([a, b]) => f >= a - 8 && f <= b + 8);
            const v = near ? music.duckedVolume : music.volume;
            // fade in over 1 s, out over the last 2.5 s
            const edge = Math.min(1, f / 30, (end - f) / 75);
            return v * Math.max(0, edge);
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
