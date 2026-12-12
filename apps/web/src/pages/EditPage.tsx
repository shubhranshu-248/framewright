import { useState } from "react";
import { Panel } from "./Panel";
import { History } from "./edit/History";
import { SourceViewer } from "./edit/SourceViewer";
import { MediaPool } from "./edit/MediaPool";
import { Timeline } from "./edit/Timeline";
import { ProgramViewer, TimelineTimecode } from "./edit/ProgramViewer";
import { Inspector } from "./edit/Inspector";
import { MulticamPanel } from "./edit/Multicam";

export default function EditPage() {
  const [tab, setTab] = useState<"media" | "history">("media");
  return (
    <>
      <Panel
        title={tab === "media" ? "Media" : "History"}
        extra={
          <span className="panel__tabs" aria-label="Left panel">
            {(["media", "history"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tab === t} className="panel__tab" onClick={() => setTab(t)}>
                {t === "media" ? "Media" : "History"}
              </button>
            ))}
          </span>
        }
      >
        {tab === "media" ? <MediaPool /> : <History />}
      </Panel>
      <SourceViewer />
      <ProgramViewer />
      <Panel title="Inspector">
        <Inspector />
      </Panel>
      <Panel className="area-timeline" title="Timeline 1" extra={<TimelineTimecode />}>
        <Timeline />
      </Panel>
      <MulticamPanel />
    </>
  );
}
