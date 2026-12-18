import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/ui.css";
import { App } from "./App";
import { ErrorBoundary } from "./shell/ErrorBoundary";
import { startProject, useProject } from "./state/project";
import { setDeviceTier } from "./state/media-cache";
import { detectTier } from "./perf/tier";
import { installTooltips } from "./ui/tooltip";
import { installPlatform } from "./platform/install";
import { installTheme } from "./platform/theme";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary name="Framewright">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Load the engine and open the project while the shell paints; pick the
// device tier (ADR-007) in parallel so proxies match this machine.
installTooltips();
installTheme();
void startProject();
void detectTier().then(({ tier, reason }) => {
  if (tier === "unsupported") {
    useProject.setState({ notice: `This browser can't run the editor (${reason}). Use the desktop app or Chrome.` });
  } else {
    setDeviceTier(tier);
  }
  void installPlatform(tier);
});
