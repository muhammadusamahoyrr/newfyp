import React from "react";
import { AbsoluteFill, Composition, Img, registerRoot, staticFile } from "remotion";
import { LogoVector } from "./LogoVector";
import { IdeaSample, SAMPLE_SECONDS } from "./Sample";

// Original logo next to the vector redraw.
const LogoCheck: React.FC = () => (
  <AbsoluteFill style={{ background: "#071318" }}>
    <Img src={staticFile("brand/logo-tile.png")} style={{ position: "absolute", left: 0, top: 0, width: 752, height: 744 }} />
    <LogoVector size={744} style={{ position: "absolute", left: 752, top: 16 }} />
  </AbsoluteFill>
);

registerRoot(() => (
  <>
    <Composition id="IdeaSample" component={IdeaSample} width={1920} height={1080} fps={30} durationInFrames={SAMPLE_SECONDS * 30} defaultProps={{ voice: "sonia" }} />
    <Composition id="LogoCheck" component={LogoCheck} width={1504} height={760} fps={30} durationInFrames={1} />
  </>
));
