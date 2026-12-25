import React from "react";
import { Composition, Folder } from "remotion";
import { FullVideo } from "./FullVideo";
import { Promo } from "./promo/Promo";
import { promoTotalFrames } from "./config/promo";
import { Launch, launchTotalFrames } from "./launch/Launch";
import { Cinematic, CINEMATIC_FRAMES } from "./cinematic/Cinematic";
import { SupervisorPitch, supervisorTotalFrames } from "./supervisor/SupervisorPitch";
import { AttorneyPromoDark, DARK_PROMO_FRAMES } from "./darkpromo/AttorneyPromoDark";
import { adminScene, clientScene, lawyerScene } from "./config/storyboard";
import { ARCH_FRAMES, INTRO_FRAMES, OUTRO_FRAMES, roleSceneFrames, totalFrames } from "./config/timeline";
import { ArchitectureScene } from "./scenes/ArchitectureScene";
import { LogoIntro } from "./scenes/LogoIntro";
import { Outro } from "./scenes/Outro";
import { RoleScene } from "./scenes/RoleScene";
import { CinematicCampaign, cinematicCampaignFrames } from "./cinematic/CinematicCampaign";
import { VIDEO } from "./theme";

const base = { fps: VIDEO.fps, width: VIDEO.width, height: VIDEO.height };

export const Root: React.FC = () => (
  <>
    <Composition id="AttorneyPromoDark" component={AttorneyPromoDark} durationInFrames={DARK_PROMO_FRAMES} {...base} />
    <Composition id="SupervisorPitch" component={SupervisorPitch} durationInFrames={supervisorTotalFrames()} defaultProps={{ showSubtitles: true }} {...base} />
    <Composition id="Cinematic" component={Cinematic} durationInFrames={CINEMATIC_FRAMES} {...base} />
    <Composition id="Launch" component={Launch} durationInFrames={launchTotalFrames()} {...base} />
    <Composition id="CinematicCampaign" component={CinematicCampaign} durationInFrames={cinematicCampaignFrames()} {...base} width={1280} height={720} />
    <Composition id="Promo" component={Promo} durationInFrames={promoTotalFrames()} defaultProps={{ showSubtitles: true }} {...base} />
    <Composition id="FullVideo" component={FullVideo} durationInFrames={totalFrames()} defaultProps={{ showSubtitles: true }} {...base} />
    <Folder name="Scenes">
      <Composition id="S1-LogoIntro" component={LogoIntro} durationInFrames={INTRO_FRAMES} defaultProps={{ showSubtitles: true }} {...base} />
      <Composition
        id="S2-Client"
        component={RoleScene}
        durationInFrames={roleSceneFrames(clientScene)}
        defaultProps={{ config: clientScene, showSubtitles: true }}
        {...base}
      />
      <Composition
        id="S3-Lawyer"
        component={RoleScene}
        durationInFrames={roleSceneFrames(lawyerScene)}
        defaultProps={{ config: lawyerScene, showSubtitles: true }}
        {...base}
      />
      <Composition
        id="S4-Admin"
        component={RoleScene}
        durationInFrames={roleSceneFrames(adminScene)}
        defaultProps={{ config: adminScene, showSubtitles: true }}
        {...base}
      />
      <Composition id="S5-Architecture" component={ArchitectureScene} durationInFrames={ARCH_FRAMES} defaultProps={{ showSubtitles: true }} {...base} />
      <Composition id="S6-Outro" component={Outro} durationInFrames={OUTRO_FRAMES} {...base} />
    </Folder>
  </>
);
