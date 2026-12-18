import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { Building2, Download, HardDrive, Info, Monitor, Moon, ShieldCheck, SlidersHorizontal, Sun, X } from "lucide-react";
import { APP_VERSION, CHANNELS, CONSOLE_URL, isDesktop, type Channel } from "../platform/env";
import { usePolicy } from "../platform/policy";
import { effective, usePrefs } from "../platform/prefs";
import { buildReport } from "../platform/crash";
import { forgetUsage, pendingReports } from "../platform/usage";
import { checkForUpdate, installUpdate, useUpdates } from "../platform/updates";
import { useTheme, type Theme } from "../platform/theme";
import { StorageSection } from "./StorageSection";
import "../styles/preferences.css";

export type PrefTab = "general" | "privacy" | "updates" | "storage" | "about";

export const usePreferences = create<{ open: boolean; tab: PrefTab; set: (open: boolean, tab?: PrefTab) => void }>((set) => ({
  open: false,
  tab: "general",
  set: (open, tab) => set((s) => ({ open, tab: tab ?? s.tab })),
}));

const TABS: { id: PrefTab; label: string; icon: ReactNode }[] = [
  { id: "general", label: "General", icon: <SlidersHorizontal size={16} aria-hidden /> },
  { id: "privacy", label: "Privacy", icon: <ShieldCheck size={16} aria-hidden /> },
  { id: "updates", label: "Updates", icon: <Download size={16} aria-hidden /> },
  { id: "storage", label: "Storage", icon: <HardDrive size={16} aria-hidden /> },
  { id: "about", label: "About", icon: <Info size={16} aria-hidden /> },
];

const CHANNEL_HINT: Record<Channel, string> = {
  stable: "Tested releases. Recommended.",
  beta: "New features a few weeks early. Mostly stable.",
  nightly: "Built every night from the newest code. Expect rough edges.",
};

/** A small tag beside a setting the organisation's policy file controls. */
function Managed({ on }: { on?: boolean }) {
  if (!on) return null;
  return (
    <span className="prefs__managed" title="Set by your organisation's policy file. Ask your IT team to change it.">
      <Building2 size={12} aria-hidden /> Managed
    </span>
  );
}

function Switch({ label, checked, disabled, onChange, children }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  return (
    <label className={`prefs__switch${disabled ? " is-disabled" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="prefs__switch-text">
        <strong>{label}</strong>
        {children}
      </span>
    </label>
  );
}

const THEMES: { id: Theme; label: string; hint: string; icon: ReactNode }[] = [
  { id: "dark", label: "Dark", hint: "Easiest on the eyes when judging colour", icon: <Moon size={18} aria-hidden /> },
  { id: "light", label: "Light", hint: "For bright rooms", icon: <Sun size={18} aria-hidden /> },
  { id: "system", label: "Match system", hint: "Follows your computer's setting", icon: <Monitor size={18} aria-hidden /> },
];

function General() {
  const { theme, set } = useTheme();
  return (
    <section aria-labelledby="prefs-general">
      <h3 id="prefs-general">General</h3>
      <p className="prefs__lead">How Framewright looks on this computer. Your projects and exports are not affected.</p>
      <div className="prefs__themes" role="radiogroup" aria-label="Appearance">
        {THEMES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} className="prefs__theme" onClick={() => set(t.id)}>
            <span className={`prefs__swatch prefs__swatch--${t.id}`} aria-hidden>
              {t.icon}
            </span>
            <strong>{t.label}</strong>
            <span className="muted">{t.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Privacy() {
  const prefs = usePrefs();
  usePolicy((s) => s.policy);
  const eff = effective();
  const [sample, setSample] = useState<"crash" | "usage" | null>(null);
  const crashSample = JSON.stringify(buildReport(new TypeError("Cannot read properties of undefined (reading 'width')")), null, 2);
  const usageSample = JSON.stringify(pendingReports("mid")[0] ?? { version: APP_VERSION, tier: "mid", day: "2026-12-18", counts: { sessions: 2, exports: 1, imports: 6 } }, null, 2);
  return (
    <section aria-labelledby="prefs-privacy">
      <h3 id="prefs-privacy">Privacy</h3>
      <p className="prefs__lead">
        Your media, projects and AI results never leave this computer. The two reports below are off until you switch them on, and you can switch them off at
        any time.
      </p>
      <div className="prefs__card">
        <Switch label="Send crash reports" checked={eff.crashReports} disabled={eff.locked.crashReports} onChange={(v) => prefs.set({ crashReports: v })}>
          <span className="muted">
            When something breaks: the app version, system, graphics card and the error, with paths, file names and emails removed. No project content.
          </span>
        </Switch>
        <div className="prefs__row-actions">
          <Managed on={eff.locked.crashReports} />
          <button type="button" className="btn-ghost" onClick={() => setSample(sample === "crash" ? null : "crash")} aria-expanded={sample === "crash"}>
            {sample === "crash" ? "Hide the sample" : "Show what is sent"}
          </button>
        </div>
        {sample === "crash" ? <pre className="prefs__sample" aria-label="Sample crash report">{crashSample}</pre> : null}
      </div>
      <div className="prefs__card">
        <Switch
          label="Send daily usage counts"
          checked={eff.usageCounts}
          disabled={eff.locked.usageCounts}
          onChange={(v) => {
            prefs.set({ usageCounts: v });
            if (!v) forgetUsage();
          }}
        >
          <span className="muted">A few totals per day, like "2 exports". No install id, no times, no names. Helps decide what to improve first.</span>
        </Switch>
        <div className="prefs__row-actions">
          <Managed on={eff.locked.usageCounts} />
          <button type="button" className="btn-ghost" onClick={() => setSample(sample === "usage" ? null : "usage")} aria-expanded={sample === "usage"}>
            {sample === "usage" ? "Hide the sample" : "Show what is sent"}
          </button>
        </div>
        {sample === "usage" ? <pre className="prefs__sample" aria-label="Sample usage report">{usageSample}</pre> : null}
      </div>
      {!CONSOLE_URL ? <p className="inspector__hint">This build has no report server set, so nothing is sent even with these on.</p> : null}
    </section>
  );
}

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Updates() {
  const prefs = usePrefs();
  usePolicy((s) => s.policy);
  const eff = effective();
  const state = useUpdates((s) => s.state);
  return (
    <section aria-labelledby="prefs-updates">
      <h3 id="prefs-updates">Updates</h3>
      <p className="prefs__lead">
        You are on version <strong className="mono">{APP_VERSION}</strong>
        {isDesktop() ? " of the desktop app" : " in the browser"}. Updates are signed; a file that fails the check is never installed.
      </p>
      <label className="prefs__field">
        <span>
          Channel <Managed on={eff.locked.channel} />
        </span>
        <select value={eff.channel} disabled={eff.locked.channel} onChange={(e) => prefs.set({ channel: e.target.value as Channel })}>
          {CHANNELS.map((c) => (
            <option key={c} value={c}>
              {c[0]!.toUpperCase() + c.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <p className="prefs__hint">{CHANNEL_HINT[eff.channel]}</p>
      <label className="prefs__field">
        <span>
          Checking <Managed on={eff.locked.updates} />
        </span>
        <select value={eff.updates} disabled={eff.locked.updates} onChange={(e) => prefs.set({ updates: e.target.value as typeof eff.updates })}>
          <option value="auto">Check every day and tell me</option>
          <option value="notify">Only when I press Check now</option>
          <option value="off">Never check</option>
        </select>
      </label>
      <div className="prefs__update" role="status" aria-live="polite">
        {state.kind === "available" ? (
          <>
            <span>
              Version <strong className="mono">{state.info.version}</strong> is ready.
              {state.info.notes ? <span className="muted"> {state.info.notes}</span> : null}
            </span>
            <button type="button" className="btn-accent" onClick={() => void installUpdate()}>
              {isDesktop() ? "Install and restart" : "Reload to update"}
            </button>
          </>
        ) : (
          <>
            <span className="muted">
              {state.kind === "checking"
                ? "Checking…"
                : state.kind === "none"
                  ? `You have the newest version. Checked ${when(state.at)}.`
                  : state.kind === "error"
                    ? "Couldn't reach the update server. Check your connection and try again."
                    : state.kind === "off"
                      ? state.reason
                      : "Not checked yet."}
            </span>
            <button type="button" className="btn" disabled={state.kind === "checking" || !CONSOLE_URL || (eff.locked.updates && eff.updates === "off")} onClick={() => void checkForUpdate(true)}>
              Check now
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function About() {
  const policy = usePolicy((s) => s.policy);
  const keys = Object.entries(policy);
  return (
    <section aria-labelledby="prefs-about">
      <h3 id="prefs-about">About Framewright</h3>
      <dl className="prefs__facts">
        <dt>Version</dt>
        <dd className="mono">{APP_VERSION}</dd>
        <dt>Runs as</dt>
        <dd>{isDesktop() ? "Desktop app" : "Web app"}</dd>
        <dt>Licence</dt>
        <dd>Free and open source under the AGPL-3.0</dd>
        <dt>Organisation policy</dt>
        <dd>
          {keys.length === 0 ? (
            "None. Every setting is yours."
          ) : (
            <ul className="prefs__policy">
              {keys.map(([k, v]) => (
                <li key={k}>
                  <span className="mono">{k}</span>: {String(v)}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </section>
  );
}

/** Settings that belong to this computer rather than the project: privacy, updates, storage. */
export function PreferencesDialog() {
  const { open, tab, set } = usePreferences();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.code !== "Comma" && e.key !== ",")) return;
      e.preventDefault();
      usePreferences.getState().set(!usePreferences.getState().open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    // On a narrow screen the sections scroll sideways: keep the open one in view.
    if (open) dialog.current?.querySelector<HTMLElement>('.prefs__tab[aria-pressed="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [open, tab]);
  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === "ArrowDown" ? 1 : TABS.length - 1)) % TABS.length]!;
    set(true, next.id);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus());
  };
  return (
    <dialog ref={dialog} className="help prefs" aria-labelledby="prefs-title" onClose={() => set(false)}>
      <div className="help__head">
        <h2 id="prefs-title">Preferences</h2>
        <button type="button" className="icon-btn" onClick={() => set(false)} aria-label="Close" title="Close (Esc)">
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="prefs__body">
        <nav className="prefs__tabs" aria-label="Preference sections" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button key={t.id} type="button" data-tab={t.id} className="prefs__tab" aria-pressed={tab === t.id} onClick={() => set(true, t.id)}>
              {t.icon}
              {t.label}
            </button>
          ))}
        </nav>
        <div className="prefs__panel">
          {open && tab === "general" ? <General /> : null}
          {open && tab === "privacy" ? <Privacy /> : null}
          {open && tab === "updates" ? <Updates /> : null}
          {open && tab === "storage" ? (
            <section aria-labelledby="prefs-storage">
              <h3 id="prefs-storage">Storage on this device</h3>
              <StorageSection />
            </section>
          ) : null}
          {open && tab === "about" ? <About /> : null}
        </div>
      </div>
    </dialog>
  );
}
