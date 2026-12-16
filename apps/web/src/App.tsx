import { useEffect } from "react";
import { TopBar } from "./shell/TopBar";
import { PageHost } from "./shell/PageHost";
import { installPageShortcuts } from "./shell/shortcuts";
import { installEditShortcuts } from "./shell/edit-shortcuts";
import { installKeymap } from "./shell/keymap";
import { warmAllPages } from "./shell/preload";
import { RecoveryBanner, ShapeBanner, StatusLine } from "./shell/RecoveryBanner";
import { ShortcutsHelp } from "./shell/ShortcutsHelp";
import { CommandPalette } from "./shell/CommandPalette";
import { FindReplace } from "./shell/FindReplace";
import { ColourSwatches } from "./shell/ColourSwatches";
import { ProjectSettingsDialog } from "./shell/ProjectSettings";
import { ProjectsDialog } from "./shell/Projects";
import { LibraryDialog } from "./shell/Library";
import "./state/spectrum-load";
import { PasteAttributesDialog } from "./shell/PasteAttributes";
import { AutoCaptionsDialog } from "./shell/AutoCaptions";
import { SlideshowDialog } from "./shell/Slideshow";
import { DropAnywhere } from "./shell/DropAnywhere";
import { StoryboardDialog } from "./shell/Storyboard";
import { installExportAlerts } from "./state/export-alerts";

installExportAlerts();

export function App() {
  useEffect(() => installKeymap(), []);
  useEffect(() => installPageShortcuts(), []);
  useEffect(() => installEditShortcuts(), []);
  useEffect(() => warmAllPages(), []);
  return (
    <div className="app">
      <TopBar />
      <RecoveryBanner />
      <ShapeBanner />
      <PageHost />
      <StatusLine />
      <ShortcutsHelp />
      <CommandPalette />
      <FindReplace />
      <ColourSwatches />
      <ProjectSettingsDialog />
      <ProjectsDialog />
      <LibraryDialog />
      <PasteAttributesDialog />
      <AutoCaptionsDialog />
      <SlideshowDialog />
      <DropAnywhere />
      <StoryboardDialog />
    </div>
  );
}
