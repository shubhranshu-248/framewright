// Framewright Console: plain DOM, no framework, no third-party code.
// One page per module, picked from the sidebar (the address keeps it, so
// reload and back work). Owners change everything; moderators look at all
// of it and change only reviews, the inbox and website text.

const $ = (id) => document.getElementById(id);
let me = null;
let counts = {};

/* ---------- helpers ---------- */

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body;
}

let toastTimer = 0;
function say(text, bad = false) {
  const t = $("status");
  t.textContent = text;
  t.hidden = !text;
  t.classList.toggle("bad", bad);
  clearTimeout(toastTimer);
  if (text) toastTimer = setTimeout(() => (t.hidden = true), bad ? 8000 : 3500);
}

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === "style") e.style.cssText = v;
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

const isOwner = () => me?.role === "owner";
const mb = (b) => (b ? (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${(b / 1048576).toFixed(1)} MB`) : "-");
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-");
const ago = (iso) => {
  if (!iso) return "-";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
};
const parse = (s, f) => {
  try {
    return JSON.parse(s);
  } catch {
    return f;
  }
};

async function act(fn, done) {
  try {
    await fn();
    say(done);
  } catch (e) {
    say(e.message, true);
  }
  await render();
}

function confirmAct(question, fn, done) {
  // A native confirm keeps destructive steps deliberate without extra UI code.
  if (window.confirm(question)) return act(fn, done);
}

const card = (title, extra, ...body) => el("section", { class: "card" }, el("header", {}, el("h2", {}, title), el("span", { class: "grow" }), extra), ...body);
const table = (heads, rows, emptyTitle, emptyText) =>
  rows.length
    ? el("table", {}, el("thead", {}, el("tr", {}, heads.map((h) => el("th", {}, h)))), el("tbody", {}, rows))
    : el("div", { class: "empty" }, el("b", {}, emptyTitle), emptyText);
const pill = (text, kind = "") => el("span", { class: `pill ${kind}` }, text);
const btn = (label, onClick, kind = "", ownerOnly = false) => el("button", { type: "button", class: `btn small ${kind} ${ownerOnly ? "owner-only" : ""}`, on: { click: onClick } }, label);

function formOf(fields, submitLabel, onSubmit, opts = {}) {
  const f = el(
    "form",
    { class: `form ${opts.ownerOnly ? "owner-only" : ""}` },
    fields.map((x) => {
      if (x.type === "checkbox") return el("label", { class: "check" }, el("input", { type: "checkbox", name: x.name, checked: x.value ?? false }), x.label);
      const input =
        x.type === "select"
          ? el("select", { name: x.name }, x.options.map((o) => el("option", { value: o.value ?? o, selected: (o.value ?? o) === x.value }, o.label ?? o)))
          : x.type === "textarea"
            ? el("textarea", { name: x.name, placeholder: x.placeholder ?? "", required: x.required, maxLength: x.max ?? 2000 }, x.value ?? "")
            : el("input", { name: x.name, type: x.type ?? "text", placeholder: x.placeholder ?? "", required: x.required, value: x.value ?? "", min: x.min, max: x.max, step: x.step, pattern: x.pattern });
      return el("label", { class: x.wide ? "wide" : "" }, x.label, input);
    }),
    el("div", { class: "buttons" }, el("button", { type: "submit", class: "btn primary" }, submitLabel), opts.extraButtons),
  );
  f.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const data = {};
    for (const x of fields) {
      const input = f.elements.namedItem(x.name);
      if (x.type === "checkbox") data[x.name] = input.checked;
      else if (x.type === "number") data[x.name] = input.value === "" ? undefined : Number(input.value);
      else data[x.name] = input.value.trim();
    }
    onSubmit(data, f);
  });
  return f;
}

/* ---------- icons (simple strokes) ---------- */

const ICON = {
  dashboard: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  releases: "M12 3v12M7 10l5 5 5-5M4 21h16",
  flags: "M5 21V4M5 4h11l-2 4 2 4H5",
  messages: "M4 5h16v11H8l-4 4z",
  models: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  assets: "M4 4h16v16H4zM4 15l5-5 4 4 3-3 4 4",
  reviews: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.8 6.7 19.4l1.2-6L3.4 9.3l6-.7z",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  website: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  crashes: "M12 3l9 16H3zM12 10v4M12 17v.5",
  usage: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  policy: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  audit: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3",
};
const icon = (name) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "1.7");
  s.setAttribute("stroke-linecap", "round");
  s.setAttribute("stroke-linejoin", "round");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", ICON[name]);
  s.append(p);
  return s;
};

/* ---------- pages ---------- */

const PAGES = [
  { group: "Overview", id: "dashboard", label: "Dashboard", sub: "Downloads, queues and what changed lately." },
  { group: "Ship", id: "releases", label: "Releases", sub: "Move builds between Nightly, Beta and Stable; stage and pause rollouts." },
  { group: "Ship", id: "flags", label: "Feature flags", sub: "Turn features on or off per channel; kill switches for broken ones." },
  { group: "Ship", id: "messages", label: "In-app messages", sub: "Short notices shown once in the Projects screen." },
  { group: "Catalogues", id: "models", label: "AI models", sub: "The models the Editor may download, with hashes and licences." },
  { group: "Catalogues", id: "assets", label: "Assets", sub: "Sound effects, music, LUTs, templates and stickers." },
  { group: "People", id: "reviews", label: "Reviews", sub: "Approve what reaches the website. Only with consent.", count: "pendingReviews" },
  { group: "People", id: "inbox", label: "Inbox", sub: "Messages from the website's contact form.", count: "unreadMessages" },
  { group: "People", id: "website", label: "Website text", sub: "Announcement bar and extra questions on Learn." },
  { group: "Health", id: "crashes", label: "Crash reports", sub: "Opt-in reports, grouped by signature. Kept 90 days.", count: "openCrashes" },
  { group: "Health", id: "usage", label: "Usage counts", sub: "Opt-in daily totals. No install ids, no timelines." },
  { group: "Admin", id: "policy", label: "Organisation policy", sub: "Make a policy file IT can place next to the app." },
  { group: "Admin", id: "audit", label: "Audit log", sub: "Every change, who made it and when." },
];

function nav() {
  const current = location.hash.slice(1) || "dashboard";
  const out = [];
  let group = "";
  for (const p of PAGES) {
    if (p.group !== group) {
      group = p.group;
      out.push(el("h2", {}, group));
    }
    const n = p.count ? counts[p.count] : 0;
    out.push(el("a", { href: `#${p.id}`, "aria-current": p.id === current ? "page" : undefined }, icon(p.id), el("span", {}, p.label), n ? el("span", { class: "count", title: `${n} waiting` }, String(n)) : null));
  }
  $("nav").replaceChildren(...out);
}

/* Dashboard */
async function dashboard() {
  const d = await api("/api/dashboard");
  counts = d;
  const downloads = d.downloads ? d.downloads.reduce((n, x) => n + x.downloads, 0) : null;
  const tile = (label, value, href, warn = false) => el(href ? "a" : "div", { class: `tile ${warn ? "warn" : ""}`, href }, el("span", {}, label), el("b", {}, String(value)));
  return [
    el(
      "div",
      { class: "tiles" },
      tile("Installer downloads", downloads ?? "–", "#releases"),
      tile("Live releases", `${d.live} of ${d.releases}`, "#releases"),
      tile("Reviews waiting", d.pendingReviews, "#reviews", d.pendingReviews > 0),
      tile("Unread messages", d.unreadMessages, "#inbox", d.unreadMessages > 0),
      tile("Open crash groups", d.openCrashes, "#crashes", d.openCrashes > 0),
      tile("Crash events (open)", d.crashEvents, "#crashes"),
    ),
    el(
      "div",
      { class: "grid2" },
      card(
        "Downloads by release",
        el("a", { class: "btn small ghost", href: "#releases" }, "Releases"),
        d.downloads
          ? table(["GitHub release", "Published", "Downloads"], d.downloads.map((x) => el("tr", {}, el("td", {}, x.tag, " ", x.prerelease ? pill("pre-release") : null), el("td", {}, when(x.published)), el("td", { class: "mono" }, String(x.downloads)))), "No releases on GitHub yet", "The release workflow publishes builds there.")
          : el("div", { class: "empty" }, el("b", {}, "GitHub did not answer"), "Download counts come from the public GitHub API."),
      ),
      card(
        "Recent changes",
        el("a", { class: "btn small ghost", href: "#audit" }, "Audit log"),
        table(["When", "Who", "What"], d.recent.map((a) => el("tr", {}, el("td", { class: "small" }, ago(a.at)), el("td", { class: "small" }, a.actor), el("td", { class: "mono" }, a.action))), "Nothing changed yet", "Every change made here is listed."),
      ),
    ),
  ];
}

/* Releases */
async function releases() {
  const rows = await api("/api/releases");
  const row = (r) => {
    const channel = el("select", { disabled: !isOwner(), "aria-label": `Channel of ${r.version}` }, ["nightly", "beta", "stable"].map((c) => el("option", { value: c, selected: c === r.channel }, c)));
    channel.addEventListener("change", () => act(() => api(`/api/releases/${r.version}/channel`, { method: "POST", body: { channel: channel.value } }), `${r.version} is now on ${channel.value}`));
    const rollout = el("input", { type: "number", min: 0, max: 100, step: 5, value: r.rollout, disabled: !isOwner(), "aria-label": `Rollout of ${r.version} in percent` });
    rollout.addEventListener("change", () => act(() => api(`/api/releases/${r.version}/rollout`, { method: "POST", body: { rollout: Number(rollout.value) } }), `${r.version} offered to ${rollout.value}% of installs`));
    return el(
      "tr",
      {},
      el("td", {}, el("b", {}, r.version), el("div", { class: "sub" }, when(r.published_at))),
      el("td", {}, channel),
      el("td", {}, rollout, " %"),
      el("td", {}, r.paused ? pill("paused", "bad") : pill("live", "ok")),
      el("td", {}, mb(r.size_bytes), el("div", { class: "sub mono", title: r.sha256 }, r.sha256 ? `${r.sha256.slice(0, 12)}…` : "")),
      el("td", { class: "actions" }, btn(r.paused ? "Resume" : "Pause", () => act(() => api(`/api/releases/${r.version}/${r.paused ? "resume" : "pause"}`, { method: "POST" }), `${r.version} ${r.paused ? "resumed" : "paused"}`), r.paused ? "" : "danger", true)),
    );
  };
  return [
    el("p", { class: "note" }, "Builds come from the release workflow on GitHub, already signed for the updater. Each channel serves the newest live release on that channel or a more stable one. Pausing makes the feed fall back to the previous live release."),
    card(
      "Import a build",
      null,
      el("div", { class: "body" }, formOf([{ name: "tag", label: "GitHub tag", placeholder: "v0.1.0", required: true, pattern: "v?\\d+\\.\\d+\\.\\d+.*" }], "Import as Nightly", (d) => act(() => api("/api/releases/import", { method: "POST", body: d }), `Imported ${d.tag} as Nightly`), { ownerOnly: true })),
    ),
    card("Releases", el("span", { class: "muted small" }, "Feeds: ", el("a", { href: "/feed/stable.json" }, "stable"), " · ", el("a", { href: "/feed/beta.json" }, "beta"), " · ", el("a", { href: "/feed/nightly.json" }, "nightly")), table(["Version", "Channel", "Rollout", "State", "Size", ""], rows.map(row), "No releases yet", "Import one from GitHub above.")),
  ];
}

/* Flags */
async function flags() {
  const rows = await api("/api/flags");
  const CH = ["nightly", "beta", "stable"];
  const row = (f) => {
    const chans = parse(f.channels, []);
    const toggle = el("input", { type: "checkbox", checked: f.enabled === 1, disabled: !isOwner(), "aria-label": `${f.key} on` });
    toggle.addEventListener("change", () => act(() => api("/api/flags", { method: "POST", body: { key: f.key, enabled: toggle.checked } }), `${f.key} ${toggle.checked ? "on" : "switched off"}`));
    const pct = el("input", { type: "number", min: 0, max: 100, step: 5, value: f.percent, disabled: !isOwner(), "aria-label": `${f.key} rollout` });
    pct.addEventListener("change", () => act(() => api("/api/flags", { method: "POST", body: { key: f.key, percent: Number(pct.value) } }), `${f.key} at ${pct.value}%`));
    const chBoxes = CH.map((c) => {
      const b = el("input", { type: "checkbox", checked: chans.includes(c), disabled: !isOwner(), "aria-label": `${f.key} on ${c}` });
      b.addEventListener("change", () => {
        const next = CH.filter((x) => (x === c ? b.checked : chans.includes(x)));
        act(() => api("/api/flags", { method: "POST", body: { key: f.key, channels: next } }), `${f.key} channels: ${next.join(", ") || "none"}`);
      });
      return el("label", { style: "display:inline-flex;gap:4px;align-items:center;margin-right:10px" }, b, c);
    });
    return el(
      "tr",
      {},
      el("td", {}, el("b", { class: "mono" }, f.key), el("div", { class: "sub" }, f.description || "")),
      el("td", {}, toggle, " ", f.enabled ? pill("on", "ok") : pill("killed", "bad")),
      el("td", {}, chBoxes),
      el("td", {}, pct, " %"),
      el("td", { class: "small muted" }, ago(f.updated_at)),
      el("td", { class: "actions" }, btn("Delete", () => confirmAct(`Delete the flag ${f.key}? The Editor goes back to its built-in default.`, () => api(`/api/flags/${encodeURIComponent(f.key)}`, { method: "DELETE" }), `Deleted ${f.key}`), "danger", true)),
    );
  };
  return [
    el("p", { class: "note" }, "The Editor fetches its channel's flags at most once a day, checks the signature, and falls back to built-in defaults when offline. Switching a flag off is a kill switch: the feature disappears on the next fetch."),
    card(
      "Add a flag",
      null,
      el(
        "div",
        { class: "body" },
        formOf(
          [
            { name: "key", label: "Key", placeholder: "ai.captions", required: true },
            { name: "description", label: "What it controls", placeholder: "Automatic captions" },
            { name: "percent", label: "Share of installs (%)", type: "number", min: 0, max: 100, value: 100 },
          ],
          "Add flag",
          (d) => act(() => api("/api/flags", { method: "POST", body: d }), `Saved ${d.key}`),
          { ownerOnly: true },
        ),
      ),
    ),
    card("Flags", el("a", { class: "btn small ghost", href: "/config/stable.json", target: "_blank" }, "View stable feed"), table(["Flag", "State", "Channels", "Rollout", "Changed", ""], rows.map(row), "No flags yet", "Every feature is on by default.")),
  ];
}

/* Messages */
async function messages() {
  const rows = await api("/api/messages");
  const now = new Date().toISOString();
  const state = (m) => (!m.active ? pill("hidden") : m.starts_at > now ? pill("scheduled", "warn") : m.ends_at && m.ends_at <= now ? pill("ended") : pill("showing", "ok"));
  return [
    card(
      "New message",
      null,
      el(
        "div",
        { class: "body" },
        formOf(
          [
            { name: "text", label: "Message (280 characters)", type: "textarea", required: true, max: 280, wide: true, placeholder: "Update 0.2.1 fixes export on Intel drivers 31.x." },
            { name: "level", label: "Kind", type: "select", options: [{ value: "info", label: "Information" }, { value: "warning", label: "Warning" }] },
            { name: "link", label: "Link (optional)", type: "url", placeholder: "https://" },
            { name: "min_version", label: "From version", placeholder: "0.1.0" },
            { name: "max_version", label: "Up to version", placeholder: "0.2.0" },
            { name: "ends_at", label: "Show until", type: "datetime-local" },
          ],
          "Publish",
          (d) => {
            if (d.ends_at) d.ends_at = new Date(d.ends_at).toISOString();
            for (const k of Object.keys(d)) if (d[k] === "") delete d[k];
            act(() => api("/api/messages", { method: "POST", body: d }), "Message published");
          },
          { ownerOnly: true },
        ),
      ),
    ),
    card(
      "Messages",
      null,
      table(
        ["Message", "Versions", "Window", "State", ""],
        rows.map((m) =>
          el(
            "tr",
            {},
            el("td", {}, m.level === "warning" ? pill("warning", "amber") : null, " ", m.text, m.link ? el("div", { class: "sub" }, m.link) : null),
            el("td", { class: "mono" }, `${m.min_version || "any"} – ${m.max_version || "any"}`),
            el("td", { class: "small" }, when(m.starts_at), el("div", { class: "sub" }, m.ends_at ? `until ${when(m.ends_at)}` : "no end")),
            el("td", {}, state(m)),
            el("td", { class: "actions" }, btn(m.active ? "Hide" : "Show", () => act(() => api(`/api/messages/${m.id}/${m.active ? "hide" : "show"}`, { method: "POST" }), m.active ? "Hidden" : "Showing again"), "", true)),
          ),
        ),
        "No messages",
        "Use them sparingly: one line, only when users need to act.",
      ),
    ),
  ];
}

/* Models */
const LICENCES = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "CC0-1.0", "CC-BY-4.0", "OFL-1.1", "Unlicense"];
async function models() {
  const rows = await api("/api/models");
  return [
    el("p", { class: "note" }, "Only licences that allow an AGPL app and commercial use can be listed. The Editor shows the licence before downloading and checks the SHA-256 before it uses a file."),
    card(
      "Add or update a model",
      null,
      el(
        "div",
        { class: "body" },
        formOf(
          [
            { name: "id", label: "Id", placeholder: "whisper-base", required: true },
            { name: "task", label: "Task", placeholder: "captions", required: true },
            { name: "name", label: "Name", placeholder: "Whisper base", required: true },
            { name: "version", label: "Version", placeholder: "2024-10" },
            { name: "licence", label: "Licence", type: "select", options: LICENCES },
            { name: "min_tier", label: "Lowest tier", type: "select", options: ["low", "mid", "high"] },
            { name: "bytes", label: "Size in bytes", type: "number", min: 0 },
            { name: "url", label: "Download address", type: "url", required: true, wide: true, placeholder: "https://huggingface.co/…" },
            { name: "sha256", label: "SHA-256", wide: true, placeholder: "64 hex characters" },
          ],
          "Save model",
          (d) => act(() => api("/api/models", { method: "POST", body: d }), `Saved ${d.id}`),
          { ownerOnly: true },
        ),
      ),
    ),
    card(
      "Registry",
      el("a", { class: "btn small ghost", href: "/registry/models.json", target: "_blank" }, "View feed"),
      table(
        ["Model", "Task", "Licence", "Size", "Tier", "State", ""],
        rows.map((m) => {
          const toggle = btn(m.enabled ? "Withdraw" : "Offer again", () => act(() => api("/api/models", { method: "POST", body: { ...m, mirrors: parse(m.mirrors, []), enabled: !m.enabled } }), m.enabled ? `${m.id} withdrawn` : `${m.id} offered`), m.enabled ? "danger" : "", true);
          return el(
            "tr",
            {},
            el("td", {}, el("b", {}, m.name), el("div", { class: "sub mono" }, m.id, m.version ? ` · ${m.version}` : "")),
            el("td", {}, m.task),
            el("td", {}, pill(m.licence)),
            el("td", { class: "mono" }, mb(m.bytes)),
            el("td", {}, m.min_tier),
            el("td", {}, m.enabled ? pill("offered", "ok") : pill("withdrawn")),
            el("td", { class: "actions" }, toggle, btn("Delete", () => confirmAct(`Delete ${m.id} from the registry?`, () => api(`/api/models/${m.id}`, { method: "DELETE" }), `Deleted ${m.id}`), "danger", true)),
          );
        }),
        "The registry is empty",
        "Until it has entries, the Editor uses the models built into it.",
      ),
    ),
  ];
}

/* Assets */
async function assets() {
  const rows = await api("/api/assets");
  return [
    card(
      "Add or update an asset",
      null,
      el(
        "div",
        { class: "body" },
        formOf(
          [
            { name: "id", label: "Id", placeholder: "whoosh-soft", required: true },
            { name: "kind", label: "Kind", type: "select", options: [{ value: "sfx", label: "Sound effect" }, { value: "music", label: "Music" }, { value: "lut", label: "LUT" }, { value: "template", label: "Template" }, { value: "sticker", label: "Sticker" }, { value: "font", label: "Font" }] },
            { name: "title", label: "Title", required: true },
            { name: "licence", label: "Licence", type: "select", options: LICENCES },
            { name: "author", label: "Author" },
            { name: "bytes", label: "Size in bytes", type: "number", min: 0 },
            { name: "url", label: "File address", type: "url", required: true, wide: true },
            { name: "preview", label: "Preview address (optional)", type: "url", wide: true },
            { name: "tags", label: "Tags, separated by commas", wide: true, placeholder: "transition, air" },
          ],
          "Save asset",
          (d) => {
            d.tags = d.tags ? d.tags.split(",").map((t) => t.trim()).filter(Boolean) : [];
            for (const k of ["preview", "author"]) if (!d[k]) delete d[k];
            act(() => api("/api/assets", { method: "POST", body: d }), `Saved ${d.id}`);
          },
          { ownerOnly: true },
        ),
      ),
    ),
    card(
      "Catalogue",
      el("a", { class: "btn small ghost", href: "/registry/assets.json", target: "_blank" }, "View feed"),
      table(
        ["Asset", "Kind", "Licence", "Tags", "Size", ""],
        rows.map((a) =>
          el(
            "tr",
            {},
            el("td", {}, el("b", {}, a.title), el("div", { class: "sub mono" }, a.id, a.author ? ` · ${a.author}` : "")),
            el("td", {}, a.kind),
            el("td", {}, pill(a.licence)),
            el("td", { class: "small" }, parse(a.tags, []).join(", ")),
            el("td", { class: "mono" }, mb(a.bytes)),
            el("td", { class: "actions" }, btn("Delete", () => confirmAct(`Delete ${a.title}?`, () => api(`/api/assets/${a.id}`, { method: "DELETE" }), `Deleted ${a.id}`), "danger", true)),
          ),
        ),
        "No assets yet",
        "Add CC0 or self-made packs; each keeps its own licence.",
      ),
    ),
  ];
}

/* Reviews and showcase */
let reviewFilter = "pending";
async function reviews() {
  const rows = await api(`/api/submissions${reviewFilter === "all" ? "" : `?state=${reviewFilter}`}`);
  const filter = el(
    "div",
    { class: "tabs", role: "group", "aria-label": "Show" },
    ["pending", "approved", "rejected", "all"].map((s) => el("button", { type: "button", "aria-pressed": String(s === reviewFilter), on: { click: () => ((reviewFilter = s), render()) } }, s[0].toUpperCase() + s.slice(1))),
  );
  return [
    el("p", { class: "note" }, "Every submission came with the sender's consent to publish. Approved ones appear on the website at its next build. Delete removes a submission completely, for example when someone asks."),
    card(
      "Submissions",
      filter,
      table(
        ["From", "What they sent", "State", ""],
        rows.map((s) =>
          el(
            "tr",
            {},
            el("td", {}, el("b", {}, s.name), el("div", { class: "sub" }, s.role || "-"), el("div", { class: "sub" }, ago(s.created_at))),
            el("td", { style: "max-width:520px" }, pill(s.kind), " ", s.url ? el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer nofollow" }, "link") : null, el("blockquote", { style: "margin-top:6px" }, s.text)),
            el("td", {}, s.state === "approved" ? pill("approved", "ok") : s.state === "rejected" ? pill("rejected", "bad") : pill("pending", "warn")),
            el(
              "td",
              { class: "actions" },
              s.state !== "approved" ? btn("Approve", () => act(() => api(`/api/submissions/${s.id}`, { method: "POST", body: { state: "approved" } }), `Approved ${s.name}'s ${s.kind}`), "primary") : null,
              s.state !== "rejected" ? btn("Reject", () => act(() => api(`/api/submissions/${s.id}`, { method: "POST", body: { state: "rejected" } }), "Rejected")) : null,
              btn("Delete", () => confirmAct(`Delete ${s.name}'s ${s.kind} completely?`, () => api(`/api/submissions/${s.id}`, { method: "DELETE" }), "Deleted"), "danger"),
            ),
          ),
        ),
        reviewFilter === "pending" ? "Nothing waiting" : "Nothing here",
        "Submissions arrive from the website's showcase page.",
      ),
    ),
  ];
}

/* Inbox */
async function inbox() {
  const rows = await api("/api/inbox");
  return [
    el("p", { class: "note" }, "Reply from your own email. Messages are deleted automatically after a year; delete one sooner when someone asks."),
    card(
      "Messages",
      null,
      table(
        ["From", "Message", "", ""],
        rows.map((m) =>
          el(
            "tr",
            { style: m.done ? "opacity:0.6" : "" },
            el("td", {}, el("b", {}, m.name), el("div", { class: "sub" }, el("a", { href: `mailto:${m.email}` }, m.email)), el("div", { class: "sub" }, ago(m.created_at))),
            el("td", { style: "max-width:560px;white-space:pre-wrap" }, pill(m.topic), "\n", m.message),
            el("td", {}, m.done ? pill("done", "ok") : pill("new", "amber")),
            el("td", { class: "actions" }, btn(m.done ? "Reopen" : "Mark done", () => act(() => api(`/api/inbox/${m.id}`, { method: "POST", body: { done: !m.done } }), m.done ? "Reopened" : "Marked done")), btn("Delete", () => confirmAct(`Delete the message from ${m.name}?`, () => api(`/api/inbox/${m.id}`, { method: "DELETE" }), "Deleted"), "danger")),
          ),
        ),
        "Inbox zero",
        "Messages from the website's contact page appear here.",
      ),
    ),
  ];
}

/* Website text */
async function website() {
  const c = await api("/api/content");
  const ann = c.announcement ?? null;
  const faq = c.faq ?? [];
  const faqBox = el("textarea", { style: "min-height:220px;font-family:var(--mono);font-size:12.5px", "aria-label": "Extra questions as JSON" }, JSON.stringify(faq, null, 2));
  return [
    card(
      "Announcement bar",
      ann ? pill("showing", "ok") : pill("off"),
      el(
        "div",
        { class: "body" },
        formOf(
          [
            { name: "text", label: "Text (200 characters)", value: ann?.text ?? "", max: 200, wide: true, placeholder: "Framewright 0.2 is out: faster export on Intel graphics." },
            { name: "link", label: "Link (optional)", type: "url", value: ann?.link ?? "", wide: true },
          ],
          "Save announcement",
          (d) => act(() => api("/api/content", { method: "POST", body: { key: "announcement", value: d.text ? { text: d.text, link: d.link || undefined } : null } }), d.text ? "Announcement saved" : "Announcement removed"),
          { extraButtons: ann ? btn("Remove", () => act(() => api("/api/content", { method: "POST", body: { key: "announcement", value: null } }), "Announcement removed"), "danger") : null },
        ),
      ),
    ),
    card(
      "Extra questions on Learn",
      el("span", { class: "muted small" }, `${faq.length} questions`),
      el(
        "div",
        { class: "body" },
        el("p", { class: "note" }, 'A list of {"q": "…", "a": "…"}. They are added after the built-in questions at the next website build.'),
        faqBox,
        el(
          "div",
          { style: "margin-top:12px" },
          btn("Save questions", () => {
            let value;
            try {
              value = JSON.parse(faqBox.value);
            } catch {
              return say("That is not valid JSON.", true);
            }
            act(() => api("/api/content", { method: "POST", body: { key: "faq", value } }), "Questions saved");
          }, "primary"),
        ),
      ),
    ),
  ];
}

/* Crashes */
let crashFilter = "open";
async function crashes() {
  const rows = await api(`/api/crashes${crashFilter === "all" ? "" : `?state=${crashFilter}`}`);
  const filter = el("div", { class: "tabs", role: "group", "aria-label": "Show" }, ["open", "fixed", "ignored", "all"].map((s) => el("button", { type: "button", "aria-pressed": String(s === crashFilter), on: { click: () => ((crashFilter = s), render()) } }, s[0].toUpperCase() + s.slice(1))));
  const top = (json) =>
    Object.entries(parse(json, {}))
      .slice(0, 3)
      .map(([k, n]) => `${k} (${n})`)
      .join(", ");
  return [
    el("p", { class: "note" }, "Only from people who switched crash reports on. Paths, file names, emails and long numbers are removed on arrival. A group marked fixed reopens if it comes back in a newer version."),
    card(
      "Crash groups",
      filter,
      table(
        ["Error", "Count", "Versions", "Graphics", "Last seen", ""],
        rows.map((c) => {
          const sample = parse(c.sample, {});
          const details = el("details", {}, el("summary", { class: "small muted", style: "cursor:pointer" }, "Sample report"), el("pre", { style: "margin-top:8px" }, `${sample.message ?? ""}\n\n${sample.stack ?? ""}\n\n${sample.os ?? ""} · ${sample.gpu ?? ""} ${sample.driver ?? ""} · tier ${sample.tier ?? ""}`));
          return el(
            "tr",
            {},
            el("td", { style: "max-width:460px" }, el("b", { class: "mono" }, c.message), el("div", { class: "sub mono" }, c.signature), details),
            el("td", { class: "mono" }, String(c.count)),
            el("td", { class: "small" }, top(c.versions)),
            el("td", { class: "small" }, top(c.gpus)),
            el("td", { class: "small" }, ago(c.last_seen), el("div", { class: "sub" }, `first ${ago(c.first_seen)}`)),
            el(
              "td",
              { class: "actions" },
              c.state !== "fixed" ? btn("Fixed", () => act(() => api(`/api/crashes/${c.signature}`, { method: "POST", body: { state: "fixed" } }), "Marked fixed"), "", true) : null,
              c.state !== "ignored" ? btn("Ignore", () => act(() => api(`/api/crashes/${c.signature}`, { method: "POST", body: { state: "ignored" } }), "Ignored"), "ghost", true) : null,
              c.state !== "open" ? btn("Reopen", () => act(() => api(`/api/crashes/${c.signature}`, { method: "POST", body: { state: "open" } }), "Reopened"), "", true) : null,
            ),
          );
        }),
        crashFilter === "open" ? "No open crashes" : "Nothing here",
        "Reports arrive only from installs that opted in.",
      ),
    ),
  ];
}

/* Usage */
async function usage() {
  const u = await api("/api/usage?days=30");
  const metrics = ["sessions", "exports", "projects_opened", "imports", "ai_runs", "export_failures", "crashes_recovered"];
  const label = { sessions: "Sessions", exports: "Exports", projects_opened: "Projects opened", imports: "Imports", ai_runs: "AI tool runs", export_failures: "Failed exports", crashes_recovered: "Recovered after a crash" };
  const days = [];
  for (let i = 29; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
  const chart = (metric) => {
    const by = Object.fromEntries(u.byDay.filter((r) => r.metric === metric).map((r) => [r.day, r.total]));
    const max = Math.max(1, ...Object.values(by));
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    return card(
      label[metric],
      el("b", { class: "mono" }, String(total)),
      el("div", { class: "body" }, el("div", { class: "bars", role: "img", "aria-label": `${label[metric]} per day for 30 days, ${total} in total` }, days.map((d) => el("div", { title: `${d}: ${by[d] ?? 0}`, style: `height:${((by[d] ?? 0) / max) * 100}%` }))), el("div", { class: "legend" }, el("span", {}, days[0]), el("span", {}, days[29]))),
    );
  };
  const mix = (rows, key) => {
    const total = rows.reduce((n, r) => n + r.reports, 0) || 1;
    return rows.length
      ? el("div", { style: "display:grid;gap:10px" }, rows.map((r) => el("div", {}, el("div", { style: "display:flex;justify-content:space-between" }, el("span", {}, r[key]), el("span", { class: "mono muted" }, `${Math.round((r.reports / total) * 100)}%`)), el("div", { class: "meter" }, el("i", { style: `width:${(r.reports / total) * 100}%` })))))
      : el("div", { class: "empty" }, el("b", {}, "No reports yet"), "Counts arrive once a day from installs that opted in.");
  };
  return [
    el("p", { class: "note" }, "Daily totals from installs that opted in. There are no install ids, so a person cannot be followed over time; these numbers show trends only."),
    el("div", { class: "grid2" }, metrics.slice(0, 4).map(chart)),
    el("div", { class: "grid2" }, card("Performance tiers", null, el("div", { class: "body" }, mix(u.tiers, "tier"))), card("Versions", null, el("div", { class: "body" }, mix(u.versions, "version")))),
    el("div", { class: "grid2" }, metrics.slice(4).map(chart)),
  ];
}

/* Organisation policy */
function policy() {
  const out = el("pre", { "aria-live": "polite" });
  const fields = [
    { name: "crashReports", label: "Crash reports", type: "select", options: [{ value: "user", label: "Let each person choose" }, { value: "off", label: "Always off" }] },
    { name: "usageCounts", label: "Usage counts", type: "select", options: [{ value: "user", label: "Let each person choose" }, { value: "off", label: "Always off" }] },
    { name: "updates", label: "Updates", type: "select", options: [{ value: "auto", label: "Download and install" }, { value: "notify", label: "Only tell people" }, { value: "off", label: "Off (IT installs updates)" }] },
    { name: "updateChannel", label: "Update channel", type: "select", options: [{ value: "", label: "Let each person choose" }, { value: "stable", label: "Stable only" }, { value: "beta", label: "Beta" }] },
    { name: "modelDownloads", label: "AI model downloads", type: "select", options: [{ value: "allow", label: "Allowed" }, { value: "block", label: "Blocked" }] },
    { name: "assetDownloads", label: "Asset downloads", type: "select", options: [{ value: "allow", label: "Allowed" }, { value: "block", label: "Blocked" }] },
    { name: "remoteConfig", label: "Remote settings", type: "select", options: [{ value: "allow", label: "Allowed" }, { value: "block", label: "Blocked" }] },
  ];
  const make = (d) => {
    const p = { schema: 1, crashReports: d.crashReports, usageCounts: d.usageCounts, updates: d.updates, modelDownloads: d.modelDownloads, assetDownloads: d.assetDownloads, remoteConfig: d.remoteConfig };
    if (d.updateChannel) p.updateChannel = d.updateChannel;
    return JSON.stringify(p, null, 2);
  };
  const form = formOf(fields, "Download policy.json", (d) => {
    const text = make(d);
    out.textContent = text;
    const a = el("a", { href: URL.createObjectURL(new Blob([`${text}\n`], { type: "application/json" })), download: "policy.json" });
    a.click();
    URL.revokeObjectURL(a.href);
  });
  form.addEventListener("change", () => {
    const d = Object.fromEntries(fields.map((f) => [f.name, form.elements.namedItem(f.name).value]));
    out.textContent = make(d);
  });
  out.textContent = make({ crashReports: "user", usageCounts: "user", updates: "auto", updateChannel: "", modelDownloads: "allow", assetDownloads: "allow", remoteConfig: "allow" });
  return [
    el("p", { class: "note" }, "For schools and companies. Put policy.json in the folder where Framewright is installed (or deploy it with your management tools). The app reads it at start-up, and settings it locks are shown as managed by your organisation. Nothing here is stored in the Console."),
    el("div", { class: "grid2" }, card("Choices", null, el("div", { class: "body" }, form)), card("policy.json", null, el("div", { class: "body" }, out))),
  ];
}

/* Audit */
async function audit() {
  const rows = await api("/api/audit?limit=300");
  return [
    card(
      "Every change",
      el("span", { class: "muted small" }, `latest ${rows.length}`),
      table(
        ["When", "Who", "What", "Details"],
        rows.map((a) => el("tr", {}, el("td", { class: "small", title: when(a.at) }, ago(a.at)), el("td", { class: "small" }, a.actor), el("td", { class: "mono" }, a.action), el("td", { class: "mono small", style: "max-width:520px;word-break:break-word" }, a.detail))),
        "Nothing yet",
        "Changes made here are recorded with who and when.",
      ),
    ),
  ];
}

const RENDER = { dashboard, releases, flags, messages, models, assets, reviews, inbox, website, crashes, usage, policy, audit };

/* ---------- shell ---------- */

async function render() {
  const id = RENDER[location.hash.slice(1)] ? location.hash.slice(1) : "dashboard";
  const page = PAGES.find((p) => p.id === id);
  $("title").textContent = page.label;
  $("subtitle").textContent = page.sub;
  document.title = `${page.label} · Framewright Console`;
  try {
    if (id !== "dashboard") counts = await api("/api/dashboard").catch(() => counts);
    const content = await RENDER[id]();
    $("view").replaceChildren(...content);
  } catch (e) {
    $("view").replaceChildren(el("div", { class: "empty" }, el("b", {}, "Could not load this page"), e.message));
  }
  nav();
}

window.addEventListener("hashchange", () => {
  render().then(() => $("view").focus({ preventScroll: true }));
  window.scrollTo(0, 0);
});

async function start() {
  try {
    me = await api("/api/me");
    $("me").replaceChildren(el("b", {}, me.email), me.role === "owner" ? "Owner" : "Moderator: reviews, inbox and website text");
    document.body.classList.toggle("is-owner", me.role === "owner");
  } catch (e) {
    nav();
    $("view").replaceChildren(el("div", { class: "empty" }, el("b", {}, "Not signed in"), `${e.message}. Open the Console through its Cloudflare Access address.`));
    return;
  }
  await render();
}

start();
