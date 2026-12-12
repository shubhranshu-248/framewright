import { useRef, useState } from "react";
import type { TitleStyle } from "@framewright/engine-wasm";
import { lookOf, useBrandKit } from "../../state/brand-kit";
import { useProject } from "../../state/project";
import "../../styles/brand-kit.css";

/** Brand colours as swatches next to a title's colour; the + keeps the current colour. */
export function BrandColours({ colour, onPick }: { colour: string; onPick: (hex: string) => void }) {
  const { colours, addColour, removeColour } = useBrandKit();
  return (
    <div className="brand__swatches" role="group" aria-label="Brand colours">
      {colours.map((c) => (
        <button
          key={c}
          type="button"
          className="brand__swatch"
          style={{ background: c }}
          aria-label={`Use brand colour ${c}`}
          aria-pressed={c === colour.toLowerCase()}
          title={`${c}. Right-click to remove it from the brand kit.`}
          onClick={() => onPick(c)}
          onContextMenu={(e) => {
            e.preventDefault();
            removeColour(c);
          }}
        />
      ))}
      <button type="button" className="brand__swatch brand__swatch--add" aria-label="Add this colour to the brand kit" title="Keep this colour in the brand kit" onClick={() => addColour(colour)} disabled={colours.includes(colour.toLowerCase())}>
        +
      </button>
    </div>
  );
}

/** Saved looks (font, size, colour, place, outline, animation) to apply to any title; kept across projects on this device. */
export function BrandStyles({ style, apply }: { style: TitleStyle; apply: (patch: Partial<TitleStyle>) => void }) {
  const kit = useBrandKit();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const notice = (n: string) => useProject.setState({ notice: n });

  const saveLook = () => {
    const n = name.trim();
    if (!n) return;
    kit.saveStyle(n, lookOf(style));
    setNaming(false);
    setName("");
    notice(`Saved “${n}” to the brand kit`);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([kit.exportKit()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "brand-kit.framewright.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  return (
    <div className="inspector__row inspector__row--wide">
      <span>Brand</span>
      <div className="brand">
        {kit.styles.length ? (
          <select
            aria-label="Apply a brand style"
            value=""
            onChange={(e) => {
              const s = kit.styles.find((x) => x.name === e.target.value);
              if (s) apply(s.look);
            }}
          >
            <option value="">Apply a brand style…</option>
            {kit.styles.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        {naming ? (
          <form
            className="brand__name"
            onSubmit={(e) => {
              e.preventDefault();
              saveLook();
            }}
          >
            <input autoFocus aria-label="Brand style name" maxLength={40} placeholder="Name, e.g. Lower third" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setNaming(false)} />
            <button type="submit" className="btn" disabled={!name.trim()}>
              Save
            </button>
          </form>
        ) : (
          <div className="inspector__buttons">
            <button type="button" className="btn" onClick={() => setNaming(true)} title="Keep this title's look (not its words) to use on any title, in any project">
              Save look
            </button>
            {kit.styles.length ? (
              <select
                aria-label="Remove a brand style"
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  kit.removeStyle(e.target.value);
                  notice(`Removed “${e.target.value}” from the brand kit`);
                }}
              >
                <option value="">Remove…</option>
                {kit.styles.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : null}
            <button type="button" className="btn" disabled={!kit.styles.length && !kit.colours.length} onClick={download} title="Save the brand kit as a file to use on another computer">
              Export
            </button>
            <button type="button" className="btn" onClick={() => file.current?.click()} title="Add the styles and colours from a brand kit file">
              Import
            </button>
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const got = kit.importKit(await f.text());
                  notice(`Imported ${got.styles} style${got.styles === 1 ? "" : "s"} and ${got.colours} colour${got.colours === 1 ? "" : "s"}`);
                } catch {
                  notice("That file is not a brand kit");
                }
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
