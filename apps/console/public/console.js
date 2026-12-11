// Console page: plain DOM, no framework, no third-party code.
const $ = (id) => document.getElementById(id);
let me = null;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body;
}

function say(text, bad = false) {
  const s = $("status");
  s.textContent = text;
  s.hidden = !text;
  s.classList.toggle("status--bad", bad);
}

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c) => c !== null && c !== undefined));
  return e;
}

const mb = (b) => (b ? `${(b / 1048576).toFixed(1)} MB` : "-");
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "-");

async function act(fn, done) {
  try {
    await fn();
    say(done);
    await refresh();
  } catch (e) {
    say(e.message, true);
    await refresh().catch(() => {});
  }
}

function releaseRow(r) {
  const owner = me?.role === "owner";
  const channel = el(
    "select",
    { disabled: !owner, ariaLabel: `Channel of ${r.version}` },
    ...["nightly", "beta", "stable"].map((c) => el("option", { value: c, selected: c === r.channel }, c)),
  );
  channel.addEventListener("change", () =>
    act(() => api(`/api/releases/${r.version}/channel`, { method: "POST", body: { channel: channel.value } }), `${r.version} is now on ${channel.value}`),
  );
  const rollout = el("input", { type: "number", min: 0, max: 100, step: 5, value: r.rollout, disabled: !owner, ariaLabel: `Rollout of ${r.version} in percent` });
  rollout.addEventListener("change", () =>
    act(() => api(`/api/releases/${r.version}/rollout`, { method: "POST", body: { rollout: Number(rollout.value) } }), `${r.version} offered to ${rollout.value}% of installs`),
  );
  const toggle = el("button", { type: "button", disabled: !owner, className: r.paused ? "" : "danger" }, r.paused ? "Resume" : "Pause");
  toggle.addEventListener("click", () =>
    act(() => api(`/api/releases/${r.version}/${r.paused ? "resume" : "pause"}`, { method: "POST" }), `${r.version} ${r.paused ? "resumed" : "paused"}`),
  );
  return el(
    "tr",
    {},
    el("td", {}, el("b", {}, r.version), el("div", { className: "muted small" }, when(r.published_at))),
    el("td", {}, channel),
    el("td", {}, rollout, " %"),
    el("td", {}, r.paused ? el("span", { className: "pill pill--bad" }, "paused") : el("span", { className: "pill pill--ok" }, "live")),
    el("td", {}, mb(r.size_bytes), el("div", { className: "muted small mono", title: r.sha256 }, r.sha256 ? `${r.sha256.slice(0, 12)}…` : "")),
    el("td", {}, toggle),
  );
}

async function refresh() {
  const [dash, releases, audit] = await Promise.all([api("/api/dashboard"), api("/api/releases"), api("/api/audit?limit=100")]);
  $("t-releases").textContent = dash.releases;
  $("t-live").textContent = dash.live;
  $("t-downloads").textContent = dash.downloads ? dash.downloads.reduce((n, d) => n + d.downloads, 0) : "GitHub unavailable";
  $("downloads").replaceChildren(
    ...(dash.downloads ?? []).map((d) => el("tr", {}, el("td", {}, d.tag, d.prerelease ? el("span", { className: "pill" }, "pre-release") : null), el("td", {}, when(d.published)), el("td", {}, String(d.downloads)))),
  );
  $("release-rows").replaceChildren(...(releases.length ? releases.map(releaseRow) : [el("tr", {}, el("td", { colSpan: 6, className: "muted" }, "No releases yet. Import one from GitHub."))]));
  $("audit-rows").replaceChildren(
    ...audit.map((a) => el("tr", {}, el("td", {}, when(a.at)), el("td", {}, a.actor), el("td", { className: "mono" }, a.action), el("td", { className: "mono small" }, a.detail))),
  );
}

async function start() {
  try {
    me = await api("/api/me");
    $("me").textContent = `${me.email} · ${me.role}`;
    document.body.classList.toggle("is-owner", me.role === "owner");
    await refresh();
  } catch (e) {
    say(`${e.message}. Open the Console through its Cloudflare Access address.`, true);
  }
}

$("import").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const tag = new FormData(ev.target).get("tag");
  act(() => api("/api/releases/import", { method: "POST", body: { tag } }), `Imported ${tag} as Nightly`);
});

start();
