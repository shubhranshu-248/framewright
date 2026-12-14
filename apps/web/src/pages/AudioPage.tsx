import { useCallback, useEffect, useRef, useState } from "react";
import { VoiceoverPanel } from "./mix/Voiceover";
import { TextVoiceoverPanel } from "./mix/TextVoiceover";
import type { MixBusView, ProjectView, TrackView } from "@framewright/engine-wasm";
import { BusStrip, TrackRoute, nextBusName } from "./mix/Buses";
import { Panel } from "./Panel";
import { Ducking } from "./mix/Ducking";
import { LoudnessPanel } from "./mix/LoudnessPanel";
import { PanSlider } from "./mix/Pan";
import { ProgramViewer } from "./edit/ProgramViewer";
import type { Player } from "../player/player";
import { EQ_BANDS, dbToGain, type StereoPeak, type TrackFx } from "../player/audio";
import { useProject, useProjectView } from "../state/project";
import { useView } from "../state/view";

/** Meter scale, dBFS. */
const METER_MIN = -60;
const METER_MAX = 6;

/** Tracks that can make sound: audio tracks, and video tracks holding clips with sound. */
export function soundTracks(view: ProjectView | null): TrackView[] {
  if (!view) return [];
  const withAudio = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
  // Mixer order: audio tracks first (A1, A2…), then the sound of video tracks.
  const audio = view.tracks.filter((t) => t.kind === "audio");
  const video = view.tracks.filter((t) => t.kind === "video" && t.clips.some((c) => withAudio.has(c.media) && !c.silent && !c.freeze));
  return [...audio, ...video];
}

/** Where a level sits on the meter, 0 (bottom) to 1 (top). */
export function meterFraction(db: number): number {
  if (!Number.isFinite(db) || db <= METER_MIN) return 0;
  return Math.min(1, (db - METER_MIN) / (METER_MAX - METER_MIN));
}

export function formatDb(db: number): string {
  if (db <= -60) return "-∞";
  return `${db > 0 ? "+" : ""}${db.toFixed(1)}`;
}

export default function AudioPage() {
  const view = useProjectView();
  const player = useRef<Player | null>(null);
  const onPlayer = useCallback((p: Player | null) => {
    player.current = p;
  }, []);
  const tracks = soundTracks(view);
  const buses = view?.mixBuses ?? [];
  const addBus = () => {
    try {
      useProject.getState().session?.addMixBus(nextBusName(buses));
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const active = useView((s) => s.page === "audio");
  const meters = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const peaks = useRef<Map<string, { db: StereoPeak; hold: number; holdAt: number }>>(new Map());

  // Meters run only while the Audio page is showing.
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      const m = player.current?.meters();
      const now = performance.now();
      const read = (id: string, db: StereoPeak) => {
        const canvas = meters.current.get(id);
        if (!canvas) return;
        const prev = peaks.current.get(id);
        const top = Math.max(db[0], db[1]);
        const hold = prev && now - prev.holdAt < 1500 && prev.hold >= top ? prev : { db, hold: top, holdAt: now };
        peaks.current.set(id, { db, hold: hold.hold, holdAt: hold.holdAt });
        drawMeter(canvas, db, hold.hold);
      };
      const silent: StereoPeak = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
      read("master", m?.master ?? silent);
      for (const t of tracks) read(t.id, m?.tracks[t.id] ?? silent);
      for (const b of buses) read(b.id, m?.tracks[b.id] ?? silent);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, [...tracks, ...buses].map((t) => t.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const meterRef = (id: string) => (el: HTMLCanvasElement | null) => {
    if (el) meters.current.set(id, el);
    else meters.current.delete(id);
  };

  return (
    <>
      <Panel className="area-mixer" title="Mixer" extra={<span className="muted">Peak meters, dBFS</span>}>
        {tracks.length === 0 ? (
          <p className="pool__empty">Put clips with sound on the timeline to mix them here.</p>
        ) : (
          <div className="mixer" role="group" aria-label="Mixer">
            {tracks.map((t) => (
              <Strip key={t.id} track={t} buses={buses} meterRef={meterRef(t.id)} player={player} />
            ))}
            {buses.map((b) => (
              <BusStrip key={b.id} bus={b} meterRef={meterRef(b.id)} player={player} />
            ))}
            <button type="button" className="strip strip--add" onClick={addBus} title="Add a mix bus: route tracks into it to process and level them together">
              + Bus
            </button>
            <div className="strip strip--master">
              <span className="strip__name">Master</span>
              <canvas ref={meterRef("master")} className="strip__meter" width={22} height={200} aria-label="Master level meter" />
              <span className="strip__db timecode">out</span>
            </div>
          </div>
        )}
        {view && tracks.length > 1 ? <Ducking view={view} tracks={tracks} /> : null}
        {view ? <VoiceoverPanel /> : null}
        {view ? <TextVoiceoverPanel /> : null}
        {tracks.length ? (
          <>
            <h3 className="deliver__sub">Loudness</h3>
            <LoudnessPanel />
          </>
        ) : null}
      </Panel>
      <ProgramViewer page="audio" onPlayer={onPlayer} />
    </>
  );
}

function Strip({ track, buses, meterRef, player }: { track: TrackView; buses: MixBusView[]; meterRef: (el: HTMLCanvasElement | null) => void; player: React.RefObject<Player | null> }) {
  const saved = (track.volumeMb ?? 0) / 100;
  const [db, setDb] = useState(saved);
  useEffect(() => setDb(saved), [saved]);
  const session = () => useProject.getState().session;
  const commit = (v: number) => {
    const mb = Math.round(v * 100);
    if (mb === (track.volumeMb ?? 0)) return;
    try {
      session()?.setTrackVolume(track.id, mb);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const flag = (f: "muted" | "solo") => {
    session()?.setTrackFlags(track.id, { [f]: !track[f] });
    const p = player.current;
    if (p && p.rate === 1) {
      p.pause();
      p.play();
    }
  };
  return (
    <div className={`strip${track.muted ? " strip--muted" : ""}`}>
      <span className="strip__name" title={track.kind === "video" ? "Sound of a video track" : undefined}>
        {track.name}
      </span>
      <div className="strip__body">
        <canvas ref={meterRef} className="strip__meter" width={22} height={200} aria-label={`${track.name} level meter`} />
        <input
          className="strip__fader"
          type="range"
          min={-60}
          max={12}
          step={0.5}
          value={db}
          aria-label={`${track.name} volume`}
          aria-valuetext={`${formatDb(db)} dB`}
          onChange={(e) => {
            const v = Number(e.target.value);
            setDb(v);
            player.current?.setTrackGain(track.id, dbToGain(v));
          }}
          onPointerUp={() => commit(db)}
          onKeyUp={() => commit(db)}
          onDoubleClick={() => {
            setDb(0);
            player.current?.setTrackGain(track.id, 1);
            commit(0);
          }}
          title="Double-click to reset to 0 dB"
        />
      </div>
      <output className="strip__db timecode">{formatDb(db)} dB</output>
      <PanSlider
        className="strip__pan"
        value={track.pan ?? 0}
        label={`${track.name} pan`}
        onLive={(p) => player.current?.setTrackPan(track.id, p)}
        onCommit={(p) => {
          try {
            session()?.setTrackPan(track.id, p);
          } catch (e) {
            useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
          }
        }}
      />
      <div className="strip__switches">
        <button type="button" className="tl__switch tl__switch--muted" aria-pressed={!!track.muted} aria-label={`Mute ${track.name}`} onClick={() => flag("muted")}>
          M
        </button>
        <button type="button" className="tl__switch tl__switch--solo" aria-pressed={!!track.solo} aria-label={`Solo ${track.name}`} onClick={() => flag("solo")}>
          S
        </button>
      </div>
      {buses.length ? <TrackRoute track={track} buses={buses} player={player} /> : null}
      <TrackEq track={track} player={player} />
    </div>
  );
}

const BANDS = [
  { label: "Low", hint: `Low shelf at ${EQ_BANDS.low} Hz: body and rumble` },
  { label: "Mid", hint: `Bell at ${EQ_BANDS.mid / 1000} kHz: presence, honk` },
  { label: "High", hint: `High shelf at ${EQ_BANDS.high / 1000} kHz: air and hiss` },
] as const;

export type Switch = "compressor" | "clean" | "deEss" | "reverb" | "limiter";

const SWITCHES: { key: Switch; label: string; name: string; hint: string }[] = [
  { key: "clean", label: "Clean", name: "clean up", hint: "Clean up: cuts rumble below 80 Hz and turns background noise down between words (up to 18 dB)" },
  { key: "deEss", label: "De-ess", name: "de-esser", hint: "De-esser: turns down sharp \"s\" and \"sh\" sounds above 4.5 kHz only while they happen (up to 12 dB)" },
  { key: "compressor", label: "Comp", name: "voice compressor", hint: "Voice compressor: evens out loud and quiet words (4:1 above -24 dB)" },
  { key: "reverb", label: "Verb", name: "reverb", hint: "Reverb: a little room around the sound (1.6 s, mixed in quietly)" },
  { key: "limiter", label: "Limit", name: "limiter", hint: "Limiter: holds peaks under about -1 dBFS so the track never clips" },
];

/** What an EQ panel edits: a track's or a mix bus's EQ and switches. */
export interface FxTarget {
  name: string;
  eq?: [number, number, number];
  compressor?: boolean;
  clean?: boolean;
  deEss?: boolean;
  reverb?: boolean;
  limiter?: boolean;
}

/** Three EQ bands and the processing switches; `live` is heard while playing, `save` keeps it. */
export function FxPanel({ target, live, save }: { target: FxTarget; live: (fx: TrackFx) => void; save: (eq: [number, number, number], sw: Record<Switch, boolean>) => void }) {
  const saved = target.eq ?? [0, 0, 0];
  const [eq, setEq] = useState<[number, number, number]>(saved);
  const key = saved.join(",");
  useEffect(() => setEq(target.eq ?? [0, 0, 0]), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const on: Record<Switch, boolean> = {
    compressor: !!target.compressor,
    clean: !!target.clean,
    deEss: !!target.deEss,
    reverb: !!target.reverb,
    limiter: !!target.limiter,
  };
  const fxOf = (e: [number, number, number], sw: Record<Switch, boolean>): TrackFx => ({ eq: e, ...sw });
  const commit = (next: [number, number, number], sw: Record<Switch, boolean> = on) => {
    if (next.join(",") === key && SWITCHES.every((x) => sw[x.key] === on[x.key])) return;
    try {
      save(next, sw);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const change = (i: number, v: number) => {
    const next = [...eq] as [number, number, number];
    next[i] = v;
    setEq(next);
    live(fxOf(next, on));
  };
  return (
    <div className="eq" role="group" aria-label={`${target.name} EQ`}>
      {BANDS.map((b, i) => (
        <label key={b.label} className="eq__band" title={`${b.hint}. Double-click to reset.`}>
          <span>{b.label}</span>
          <input
            type="range"
            min={-1500}
            max={1500}
            step={50}
            value={eq[i]}
            aria-label={`${target.name} ${b.label} EQ`}
            onChange={(e) => change(i, Number(e.target.value))}
            onPointerUp={() => commit(eq)}
            onKeyUp={() => commit(eq)}
            onDoubleClick={() => {
              const next = [...eq] as [number, number, number];
              next[i] = 0;
              setEq(next);
              live(fxOf(next, on));
              commit(next);
            }}
          />
          <output className="timecode">
            {eq[i]! > 0 ? "+" : ""}
            {(eq[i]! / 100).toFixed(1)}
          </output>
        </label>
      ))}
      <div className="eq__switches">
        {SWITCHES.map((x) => (
          <button
            key={x.key}
            type="button"
            className="tl__switch eq__comp"
            aria-pressed={on[x.key]}
            aria-label={`${target.name} ${x.name}`}
            title={x.hint}
            onClick={() => {
              const sw = { ...on, [x.key]: !on[x.key] };
              live(fxOf(eq, sw));
              commit(eq, sw);
            }}
          >
            {x.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function TrackEq({ track, player }: { track: TrackView; player: React.RefObject<Player | null> }) {
  return (
    <FxPanel
      target={track}
      live={(fx) => player.current?.setTrackFx(track.id, fx)}
      save={(eq, sw) => useProject.getState().session?.setTrackFx(track.id, eq, sw.compressor, sw.clean, { deEss: sw.deEss, reverb: sw.reverb, limiter: sw.limiter })}
    />
  );
}

export function drawMeter(canvas: HTMLCanvasElement, db: StereoPeak, holdDb: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#0d0e10";
  ctx.fillRect(0, 0, w, h);
  const bar = Math.floor((w - 3) / 2);
  db.forEach((v, i) => {
    const x = 1 + i * (bar + 1);
    const top = h - meterFraction(v) * h;
    // Green to -18, amber to -6, red above, like most console meters.
    const yAmber = h - meterFraction(-18) * h;
    const yRed = h - meterFraction(-6) * h;
    ctx.fillStyle = "#45c486";
    ctx.fillRect(x, Math.max(top, yAmber), bar, h - Math.max(top, yAmber));
    if (top < yAmber) {
      ctx.fillStyle = "#e8cf52";
      ctx.fillRect(x, Math.max(top, yRed), bar, yAmber - Math.max(top, yRed));
    }
    if (top < yRed) {
      ctx.fillStyle = "#f4676c";
      ctx.fillRect(x, top, bar, yRed - top);
    }
  });
  if (Number.isFinite(holdDb) && holdDb > METER_MIN) {
    ctx.fillStyle = holdDb > 0 ? "#f4676c" : "#e6e8eb";
    ctx.fillRect(1, Math.round(h - meterFraction(holdDb) * h), w - 2, 1);
  }
  // 0 dBFS line.
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.fillRect(0, Math.round(h - meterFraction(0) * h), w, 1);
}
