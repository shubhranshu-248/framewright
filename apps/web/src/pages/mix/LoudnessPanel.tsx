import { useState } from "react";
import { useProject } from "../../state/project";
import { exportSource } from "../../state/media-files";
import { PLATFORM_TARGETS, loudnessReport, versusTarget, type LoudnessReport } from "../../export/loudness-report";
import "../../styles/loudness.css";

const fmt = (v: number, unit: string) => (Number.isFinite(v) ? `${v.toFixed(1)} ${unit}` : "silent");
const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;

/** Measure the whole mix (EBU R128) and compare it with platform targets. */
export function LoudnessPanel() {
  const [report, setReport] = useState<LoudnessReport | null>(null);
  const [busy, setBusy] = useState(false);

  const measure = async () => {
    const session = useProject.getState().session;
    if (!session) return;
    setBusy(true);
    try {
      const { renderMix } = await import("../../export/render");
      const buf = await renderMix(session.view(), exportSource);
      if (!buf) {
        useProject.setState({ notice: "There is no sound on the timeline to measure" });
        setReport(null);
        return;
      }
      const channels = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
      setReport(loudnessReport(channels, buf.sampleRate));
    } catch (e) {
      useProject.setState({ notice: `Could not measure the mix: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="loud">
      <div className="grade__actions">
        <button type="button" className="btn" disabled={busy} onClick={() => void measure()} title="Mixes the whole timeline as the export would and measures it (EBU R128)">
          {busy ? "Measuring…" : report ? "Measure again" : "Measure the mix"}
        </button>
      </div>
      {report ? (
        <>
          <dl className="loud__stats">
            <dt>Integrated</dt>
            <dd className="timecode">{fmt(report.integrated, "LUFS")}</dd>
            <dt>Short-term max</dt>
            <dd className="timecode">{fmt(report.shortTermMax, "LUFS")}</dd>
            <dt>Momentary max</dt>
            <dd className="timecode">{fmt(report.momentaryMax, "LUFS")}</dd>
            <dt>Range</dt>
            <dd className="timecode">{report.range.toFixed(1)} LU</dd>
            <dt>True peak</dt>
            <dd className={`timecode${report.truePeakDb > -1 ? " loud__warn" : ""}`}>{fmt(report.truePeakDb, "dBTP")}</dd>
          </dl>
          <table className="loud__targets">
            <thead>
              <tr>
                <th scope="col">Platform</th>
                <th scope="col">Target</th>
                <th scope="col">Change</th>
                <th scope="col" aria-label="Fits" />
              </tr>
            </thead>
            <tbody>
              {PLATFORM_TARGETS.map((t) => {
                const v = versusTarget(report, t);
                const peaky = v.peakAfter > t.peak;
                return (
                  <tr key={t.id}>
                    <th scope="row">{t.label}</th>
                    <td className="timecode">
                      {t.lufs} LUFS, {t.peak} dBTP
                    </td>
                    <td className="timecode">{Number.isFinite(report.integrated) ? `${signed(v.change)} dB` : "–"}</td>
                    <td title={v.ok ? "Within 1 dB of the target, peaks in range" : peaky ? "Turning it to the target would push peaks over the platform's limit: use the limiter or export with loudness set" : "Export with this loudness target to match"}>
                      {v.ok ? "✓" : peaky ? "peaks" : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="inspector__hint">
            {report.seconds.toFixed(1)} s measured. Export presets set the loudness for you, and a track's Limit switch keeps its peaks down.
          </p>
        </>
      ) : (
        <p className="inspector__hint">Measures integrated loudness, range and true peak the way streaming services and broadcasters do, and shows how far each platform's target is.</p>
      )}
    </div>
  );
}
