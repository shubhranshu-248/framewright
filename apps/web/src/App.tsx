import { useEffect } from "react";
import { TopBar } from "./shell/TopBar";
import { PageHost } from "./shell/PageHost";
import { installPageShortcuts } from "./shell/shortcuts";
import { warmAllPages } from "./shell/preload";

export function App() {
  useEffect(() => installPageShortcuts(), []);
  useEffect(() => warmAllPages(), []);
  return (
    <div className="app">
      <TopBar />
      <PageHost />
    </div>
  );
}
