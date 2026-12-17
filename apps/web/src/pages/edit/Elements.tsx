import {
  ArrowRight,
  AudioWaveform,
  BadgePlus,
  CircleDot,
  Clock,
  CloudRain,
  CloudSnow,
  Droplets,
  Film,
  Flag,
  Heading,
  Layers,
  ListVideo,
  Minus,
  PanelBottom,
  PartyPopper,
  RectangleHorizontal,
  Sparkle,
  Sparkles,
  Sun,
  Timer,
  Type,
  UserPlus,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { useProjectView } from "../../state/project";
import { PARTICLE_NAMES } from "../../player/particles";
import { VISUAL_NAMES } from "../../player/visualiser";
import { END_SCREEN_SECS } from "../../player/shapes";
import {
  PARTICLE_MENU,
  SHAPE_MENU,
  TIMER_MENU,
  VISUAL_MENU,
  addAdjustmentAtPlayhead,
  addEndScreen,
  addParticlesAtPlayhead,
  addShapeAtPlayhead,
  addTimerAtPlayhead,
  addTitleAtPlayhead,
  addVisualiserAtPlayhead,
  type ShapeKind,
} from "./Timeline";
import "../../styles/elements.css";

interface Tile {
  key: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  add: () => void;
}

const SHAPE_ICONS: Partial<Record<ShapeKind, LucideIcon>> = {
  lower: PanelBottom,
  box: RectangleHorizontal,
  circle: CircleDot,
  line: Minus,
  arrow: ArrowRight,
  progress: ListVideo,
  bars: Film,
  subscribe: BadgePlus,
  follow: UserPlus,
};

const PARTICLE_ICONS: Record<string, LucideIcon> = {
  snow: CloudSnow,
  confetti: PartyPopper,
  sparks: Sparkle,
  bubbles: Droplets,
  dust: Wind,
  rain: CloudRain,
  leaks: Sun,
};

const short = (label: string) => label.replace(/\s*\(.*\)$/, "");

function sections(): { title: string; tiles: Tile[] }[] {
  const shapes = SHAPE_MENU.map((m) => ({
    key: `shape-${m.kind}`,
    label: short(m.label),
    hint: `Add ${m.label.toLowerCase()} at the playhead`,
    icon: SHAPE_ICONS[m.kind] ?? RectangleHorizontal,
    add: () => addShapeAtPlayhead(m.kind),
  }));
  const isOverlay = (k: string) => ["shape-progress", "shape-bars", "shape-subscribe", "shape-follow"].includes(k);
  return [
    {
      title: "Text",
      tiles: [
        { key: "title", label: "Title", hint: "Add a 5-second title at the playhead (T)", icon: Type, add: addTitleAtPlayhead },
        ...shapes.filter((t) => t.key === "shape-lower").map((t) => ({ ...t, icon: Heading })),
        ...TIMER_MENU.map((m) => ({
          key: `timer-${m.text}`,
          label: m.label,
          hint: `${m.label}: text that fills in as the video plays`,
          icon: m.text === "{countdown}" ? Timer : m.text === "{elapsed}" ? Clock : Flag,
          add: () => addTimerAtPlayhead(m.text, m.size, m.y),
        })),
      ],
    },
    { title: "Shapes", tiles: shapes.filter((t) => t.key !== "shape-lower" && !isOverlay(t.key)) },
    {
      title: "For YouTube",
      tiles: [
        ...shapes.filter((t) => isOverlay(t.key)),
        { key: "end-screen", label: "End screen", hint: `Thank-you heading, two frames for videos to watch next and a subscribe button, over the last ${END_SCREEN_SECS} s`, icon: ListVideo, add: addEndScreen },
      ],
    },
    {
      title: "Effects",
      tiles: [
        ...PARTICLE_MENU.map((k) => ({ key: `fx-${k}`, label: PARTICLE_NAMES[k], hint: `${PARTICLE_NAMES[k]} over the whole picture for 5 seconds`, icon: PARTICLE_ICONS[k] ?? Sparkles, add: () => addParticlesAtPlayhead(k) })),
        { key: "adjust", label: "Adjustment layer", hint: "Its grade and effects apply to every track below while it plays", icon: Layers, add: addAdjustmentAtPlayhead },
      ],
    },
    {
      title: "Audio visualisers",
      tiles: VISUAL_MENU.map((k) => ({ key: `vis-${k}`, label: VISUAL_NAMES[k], hint: `${VISUAL_NAMES[k]} that move with the sound under the playhead`, icon: AudioWaveform, add: () => addVisualiserAtPlayhead(k) })),
    },
  ];
}

/** Titles, shapes, overlays and effects as tiles, like the asset panels of other editors: a click adds one at the playhead. */
export function Elements() {
  const view = useProjectView();
  return (
    <div className="elements">
      {sections().map((s) => (
        <section key={s.title} className="elements__section" aria-label={s.title}>
          <h3 className="elements__title">{s.title}</h3>
          <div className="elements__grid">
            {s.tiles.map((t) => {
              const Icon = t.icon;
              return (
                <button key={t.key} type="button" className="elements__tile" title={t.hint} disabled={!view} onClick={t.add}>
                  <span className="elements__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <span className="elements__label">{t.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      <p className="elements__hint">Each one lands at the playhead on the target track, selected, so the Inspector can change it.</p>
    </div>
  );
}
