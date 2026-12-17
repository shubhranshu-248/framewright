import "../styles/left-panel.css";
import { Panel } from "./Panel";
import { History } from "./edit/History";
import { SourceViewer } from "./edit/SourceViewer";
import { MediaPool } from "./edit/MediaPool";
import { Timeline } from "./edit/Timeline";
import { TimelineToolbar } from "./edit/TimelineToolbar";
import { ProgramViewer } from "./edit/ProgramViewer";
import { Inspector } from "./edit/Inspector";
import { MulticamPanel } from "./edit/Multicam";
import { Transcript } from "./edit/Transcript";
import { Elements } from "./edit/Elements";
import { FileText, Images, History as HistoryIcon, Shapes, type LucideIcon } from "lucide-react";
import { useEditLeftTab, type LeftTab } from "../state/transcript";
import { EditSplitters } from "./edit/Splitters";

const TABS: { id: LeftTab; label: string; icon: LucideIcon; hint: string }[] = [
  { id: "media", label: "Media", icon: Images, hint: "Your imported video, sound and photos" },
  { id: "elements", label: "Elements", icon: Shapes, hint: "Titles, shapes, overlays and effects to add at the playhead" },
  { id: "transcript", label: "Transcript", icon: FileText, hint: "Edit the video by editing its words" },
  { id: "history", label: "History", icon: HistoryIcon, hint: "Every change, to step back to any point" },
];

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
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={tab === t.id} className="panel__tab" title={t.hint} onClick={() => setTab(t.id)}>
                <t.icon size={14} aria-hidden="true" />
                <span className="panel__tab-label">{t.label}</span>
              </button>
            ))}
          </span>
        }
      >
        {tab === "media" ? <MediaPool /> : tab === "elements" ? <Elements /> : tab === "transcript" ? <Transcript /> : <History />}
      </Panel>
      <SourceViewer />
      <ProgramViewer />
      <Panel title="Inspector">
        <Inspector />
      </Panel>
      <Panel className="area-timeline" title={<TimelineToolbar />}>
        <Timeline />
      </Panel>
      <MulticamPanel />
      <EditSplitters />
    </>
  );
}
