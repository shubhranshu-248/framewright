import { useEffect, useState } from "react";
import "../../styles/buses.css";
import type { MixBusView, TrackView } from "@framewright/engine-wasm";
import type { Player } from "../../player/player";
import { dbToGain, type TrackFx } from "../../player/audio";
import { useProject } from "../../state/project";
import { FxPanel, formatDb } from "../AudioPage";

/** The first free "Bus N" name. */
export function nextBusName(buses: readonly { name: string }[]): string {
  const taken = new Set(buses.map((b) => b.name.trim().toLowerCase()));
  for (let n = 1; ; n++) if (!taken.has(`bus ${n}`)) return `Bus ${n}`;
}

/** Buses a track can send to: any but the one it plays into. */
export function sendChoices(buses: readonly MixBusView[], out: string | undefined): MixBusView[] {
  return buses.filter((b) => b.id !== out);
}

const session = () => useProject.getState().session;

function tryEdit(f: () => void): void {
  try {
    f();
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** Restart playback so a new route is heard straight away. */
function replay(player: React.RefObject<Player | null>): void {
  const p = player.current;
  if (p && p.rate === 1) {
    p.pause();
    p.play();
  }
}

/** A track's output (master or a bus) and its send to another bus. */
export function TrackRoute({ track, buses, player }: { track: TrackView; buses: MixBusView[]; player: React.RefObject<Player | null> }) {
  const out = track.outBus ?? "";
  const send = track.sendBus ?? "";
  const saved = (track.sendMb ?? 0) / 100;
  const [db, setDb] = useState(saved);
  useEffect(() => setDb(saved), [saved]);
  const route = (o: string, s: string, mb: number) => {
    tryEdit(() => session()?.routeTrack(track.id, o, s === o ? "" : s, mb));
    replay(player);
  };
  return (
    <div className="route" role="group" aria-label={`${track.name} routing`}>
      <label title="Where this track's sound goes after its fader">
        <span>Out</span>
        <select value={out} aria-label={`${track.name} output`} onChange={(e) => route(e.target.value, send, track.sendMb ?? 0)}>
          <option value="">Master</option>
          {buses.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label title="Also feed a bus (after the fader), such as a shared reverb">
        <span>Send</span>
        <select value={send} aria-label={`${track.name} send`} onChange={(e) => route(out, e.target.value, track.sendMb ?? 0)}>
          <option value="">None</option>
          {sendChoices(buses, out).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      {send ? (
        <label className="route__level" title="Send level. Double-click to reset to 0 dB.">
          <input
            type="range"
            min={-60}
            max={12}
            step={0.5}
            value={db}
            aria-label={`${track.name} send level`}
            aria-valuetext={`${formatDb(db)} dB`}
            onChange={(e) => setDb(Number(e.target.value))}
            onPointerUp={() => Math.round(db * 100) !== (track.sendMb ?? 0) && route(out, send, Math.round(db * 100))}
            onKeyUp={() => Math.round(db * 100) !== (track.sendMb ?? 0) && route(out, send, Math.round(db * 100))}
            onDoubleClick={() => {
              setDb(0);
              route(out, send, 0);
            }}
          />
          <output className="timecode">{formatDb(db)}</output>
        </label>
      ) : null}
    </div>
  );
}

function specOf(bus: MixBusView, volumeDb: number, muted: boolean, fx?: TrackFx) {
  return {
    id: bus.id,
    gain: muted ? 0 : dbToGain(volumeDb),
    fx: fx ?? { eq: bus.eq, compressor: bus.compressor, clean: bus.clean, deEss: bus.deEss, reverb: bus.reverb, limiter: bus.limiter },
  };
}

/** A mix bus: name, meter, fader, mute, delete and its processing. */
export function BusStrip({ bus, meterRef, player }: { bus: MixBusView; meterRef: (el: HTMLCanvasElement | null) => void; player: React.RefObject<Player | null> }) {
  const saved = bus.volumeMb / 100;
  const [db, setDb] = useState(saved);
  const [name, setName] = useState(bus.name);
  useEffect(() => setDb(saved), [saved]);
  useEffect(() => setName(bus.name), [bus.name]);
  const set = (n: string, mb: number, muted: boolean) => tryEdit(() => session()?.setMixBus(bus.id, n, mb, muted));
  const commitDb = (v: number) => {
    const mb = Math.round(v * 100);
    if (mb !== bus.volumeMb) set(bus.name, mb, bus.muted);
  };
  const rename = () => {
    const n = name.trim();
    if (!n) setName(bus.name);
    else if (n !== bus.name) set(n, bus.volumeMb, bus.muted);
  };
  return (
    <div className={`strip strip--bus${bus.muted ? " strip--muted" : ""}`}>
      <input
        className="strip__name strip__rename"
        value={name}
        maxLength={40}
        aria-label="Bus name"
        onChange={(e) => setName(e.target.value)}
        onBlur={rename}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setName(bus.name);
        }}
      />
      <div className="strip__body">
        <canvas ref={meterRef} className="strip__meter" width={22} height={200} aria-label={`${bus.name} level meter`} />
        <input
          className="strip__fader"
          type="range"
          min={-60}
          max={12}
          step={0.5}
          value={db}
          aria-label={`${bus.name} volume`}
          aria-valuetext={`${formatDb(db)} dB`}
          onChange={(e) => {
            const v = Number(e.target.value);
            setDb(v);
            player.current?.setMixBus(specOf(bus, v, bus.muted));
          }}
          onPointerUp={() => commitDb(db)}
          onKeyUp={() => commitDb(db)}
          onDoubleClick={() => {
            setDb(0);
            player.current?.setMixBus(specOf(bus, 0, bus.muted));
            commitDb(0);
          }}
          title="Double-click to reset to 0 dB"
        />
      </div>
      <output className="strip__db timecode">{formatDb(db)} dB</output>
      <div className="strip__switches">
        <button
          type="button"
          className="tl__switch tl__switch--muted"
          aria-pressed={bus.muted}
          aria-label={`Mute ${bus.name}`}
          onClick={() => {
            player.current?.setMixBus(specOf(bus, db, !bus.muted));
            set(bus.name, bus.volumeMb, !bus.muted);
          }}
        >
          M
        </button>
        <button
          type="button"
          className="tl__switch"
          aria-label={`Delete ${bus.name}`}
          title="Delete this bus; its tracks go back to the master"
          onClick={() => {
            tryEdit(() => session()?.deleteMixBus(bus.id));
            replay(player);
          }}
        >
          ×
        </button>
      </div>
      <FxPanel
        target={bus}
        live={(fx) => player.current?.setMixBus(specOf(bus, db, bus.muted, fx))}
        save={(eq, sw) => session()?.setMixBusFx(bus.id, eq, sw.compressor, sw.clean, { deEss: sw.deEss, reverb: sw.reverb, limiter: sw.limiter })}
      />
    </div>
  );
}
