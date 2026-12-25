import { Config } from "@remotion/cli/config";

// 1920x1080 @ 30 fps is set on the compositions (src/Root.tsx).
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
Config.setCodec("h264");
Config.setCrf(16); // high quality: UI text must stay sharp
Config.setPixelFormat("yuv420p");
Config.setOverwriteOutput(true);
// Low-RAM machine: keep parallel renders modest.
Config.setConcurrency(2);
