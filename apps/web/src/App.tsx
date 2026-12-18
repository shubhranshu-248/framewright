import { useEffect } from "react";
import { FindClip } from "./shell/FindClip";
import { RenameClip } from "./shell/RenameClip";
import { ClipDuration } from "./shell/ClipDuration";
import { GoToTime } from "./shell/GoToTime";
import { ErrorBoundary } from "./shell/ErrorBoundary";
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
import { Welcome } from "./shell/Welcome";
import { LibraryDialog } from "./shell/Library";
import "./state/spectrum-load";
// Linked clips are picked together: registers the selection expander.
import "./state/link";
import { PasteAttributesDialog } from "./shell/PasteAttributes";
import { AutoCaptionsDialog } from "./shell/AutoCaptions";
import { SlideshowDialog } from "./shell/Slideshow";
import { DropAnywhere } from "./shell/DropAnywhere";
import { StoryboardDialog } from "./shell/Storyboard";
import { PreferencesDialog } from "./shell/Preferences";
import { MessageBar } from "./shell/MessageBar";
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
      <div className="app__banners">
        <ErrorBoundary name="The recovery banner" compact>
          <RecoveryBanner />
        </ErrorBoundary>
        <ErrorBoundary name="The shape banner" compact>
          <ShapeBanner />
        </ErrorBoundary>
        <ErrorBoundary name="The message bar" compact>
          <MessageBar />
        </ErrorBoundary>
      </div>
      <PageHost />
      <StatusLine />
      <ErrorBoundary name="Keyboard shortcuts" compact>
        <ShortcutsHelp />
      </ErrorBoundary>
      <ErrorBoundary name="The command palette" compact>
        <CommandPalette />
      </ErrorBoundary>
      <ErrorBoundary name="Rename clip" compact>
        <RenameClip />
      </ErrorBoundary>
      <ErrorBoundary name="Find clip" compact>
        <FindClip />
      </ErrorBoundary>
      <ErrorBoundary name="Go to time" compact>
        <GoToTime />
      </ErrorBoundary>
      <ErrorBoundary name="Clip duration" compact>
        <ClipDuration />
      </ErrorBoundary>
      <ErrorBoundary name="Find and replace" compact>
        <FindReplace />
      </ErrorBoundary>
      <ErrorBoundary name="Colour swatches" compact>
        <ColourSwatches />
      </ErrorBoundary>
      <ErrorBoundary name="Project settings" compact>
        <ProjectSettingsDialog />
      </ErrorBoundary>
      <ErrorBoundary name="Projects" compact>
        <ProjectsDialog />
      </ErrorBoundary>
      <ErrorBoundary name="The start screen" compact>
        <Welcome />
      </ErrorBoundary>
      <ErrorBoundary name="The library" compact>
        <LibraryDialog />
      </ErrorBoundary>
      <ErrorBoundary name="Paste attributes" compact>
        <PasteAttributesDialog />
      </ErrorBoundary>
      <ErrorBoundary name="Auto captions" compact>
        <AutoCaptionsDialog />
      </ErrorBoundary>
      <ErrorBoundary name="Photo slideshow" compact>
        <SlideshowDialog />
      </ErrorBoundary>
      <ErrorBoundary name="Drop to import" compact>
        <DropAnywhere />
      </ErrorBoundary>
      <ErrorBoundary name="The storyboard" compact>
        <StoryboardDialog />
      </ErrorBoundary>
      <ErrorBoundary name="Preferences" compact>
        <PreferencesDialog />
      </ErrorBoundary>
    </div>
  );
}
