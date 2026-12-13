import "../styles/left-panel.css";
import { Panel } from "./Panel";
import { History } from "./edit/History";
import { SourceViewer } from "./edit/SourceViewer";
import { MediaPool } from "./edit/MediaPool";
import { Timeline } from "./edit/Timeline";
import { TimelinePicker } from "./edit/TimelinePicker";
import { ProgramViewer, TimelineTimecode } from "./edit/ProgramViewer";
import { Inspector } from "./edit/Inspector";
import { MulticamPanel } from "./edit/Multicam";
import { Transcript } from "./edit/Transcript";
import { useEditLeftTab, type LeftTab } from "../state/transcript";
import { EditSplitters } from "./edit/Splitters";

const TAB_NAMES: Record<LeftTab, string> = { media: "Media", transcript: "Transcript", history: "History" };

export default function EditPage() {
  const tab = useEditLeftTab((s) => s.tab);
  const setTab = (t: LeftTab) => useEditLeftTab.setState({ tab: t });
  return (
    <>
      <Panel
        className="area-left"
        title={null}
        extra={
          <span className="panel__tabs" aria-label="Left panel">
            {(["media", "transcript", "history"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tab === t} className="panel__tab" onClick={() => setTab(t)}>
                {TAB_NAMES[t]}
              </button>
            ))}
          </span>
        }
      >
        {tab === "media" ? <MediaPool /> : tab === "transcript" ? <Transcript /> : <History />}
      </Panel>
      <SourceViewer />
      <ProgramViewer />
      <Panel title="Inspector">
        <Inspector />
      </Panel>
      <Panel className="area-timeline" title={<TimelinePicker />} extra={<TimelineTimecode />}>
        <Timeline />
      </Panel>
      <MulticamPanel />
      <EditSplitters />
    </>
  );
}
