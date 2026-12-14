import { useEffect, useState } from "react";
import { comboOf, LAYOUTS, useKeymap, type Combo } from "./keymap";

/** Key layout from another editor, and keys of your own (in the shortcuts help). */
export function KeySettings() {
  const { layout, own, setLayout, addOwn, removeOwn } = useKeymap();
  // Adding a key: first the new key, then the Framewright key it does.
  const [step, setStep] = useState<null | { from?: Combo }>(null);
  const current = LAYOUTS.find((l) => l.id === layout) ?? LAYOUTS[0]!;

  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setStep(null);
        return;
      }
      const c = comboOf(e);
      if (!c) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!step.from) setStep({ from: c });
      else {
        if (c !== step.from) addOwn(step.from, c);
        setStep(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [step, addOwn]);

  const entries = Object.entries(own);
  return (
    <section className="keys" data-keycapture>
      <h3>Your keys</h3>
      <label className="keys__row">
        <span>Keys from</span>
        <select value={layout} onChange={(e) => setLayout(e.target.value)}>
          {LAYOUTS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      {Object.keys(current.keys).length ? (
        <p className="keys__note">
          {Object.entries(current.keys)
            .filter(([a, b]) => a !== b)
            .map(([a, b]) => `${a} does ${b}`)
            .join(" · ")}
          . The keys below still work too.
        </p>
      ) : null}
      {entries.length ? (
        <ul className="keys__own">
          {entries.map(([from, to]) => (
            <li key={from}>
              <kbd>{from}</kbd> does <kbd>{to}</kbd>
              <button type="button" className="btn btn--ghost" aria-label={`Remove ${from}`} onClick={() => removeOwn(from)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className="btn" onClick={() => setStep(step ? null : {})} aria-live="polite">
        {!step ? "Add a key…" : !step.from ? "Press the new key (Esc to stop)" : `${step.from}: now press the key it should do`}
      </button>
    </section>
  );
}
