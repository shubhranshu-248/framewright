import { beforeEach, describe, expect, it, vi } from "vitest";
import { scrub } from "./scrub";
import { parsePolicy, usePolicy } from "./policy";
import { bucket, effective, usePrefs } from "./prefs";
import { featureOn, markSeen, refreshRemoteConfig, unseenMessages, useRemoteConfig, versionIn, verify, type RemoteConfig } from "./remote-config";
import { buildReport, osName, reportCrash } from "./crash";
import { count, flushUsage, forgetUsage, pendingReports } from "./usage";
import { pickUpdate, checkForUpdate } from "./updates";
import { aiBlocked, aiStart } from "./gate";
import { safeLink } from "../shell/MessageBar";

const optIn = (p: Partial<{ crashReports: boolean; usageCounts: boolean }>) => usePrefs.getState().set(p);

beforeEach(() => {
  localStorage.clear();
  usePolicy.setState({ policy: {}, loaded: true });
  usePrefs.getState().set({ crashReports: false, usageCounts: false, updates: "auto", channel: "stable" });
  useRemoteConfig.setState({ config: null });
});

describe("scrub", () => {
  it("removes paths, file names, emails, long numbers and query strings", () => {
    const out = scrub(
      "Failed C:\\Users\\asha\\Videos\\wedding.mp4 at /home/asha/clip.mov from https://example.com/a/b.mp4?token=1 blob:http://x/123 asha@example.com 1234567 holiday.mkv",
    );
    expect(out).not.toMatch(/asha|wedding|holiday|token|1234567/);
    expect(out).toContain("<path>");
    expect(out).toContain("<email>");
    expect(out).toContain("https://example.com/a/<file>");
  });
});

describe("policy", () => {
  it("keeps only known keys with allowed values", () => {
    expect(parsePolicy({ crashReports: "off", updates: "sometimes", extra: 1, modelDownloads: "block" })).toEqual({ crashReports: "off", modelDownloads: "block" });
    expect(parsePolicy(null)).toEqual({});
    expect(parsePolicy("nope")).toEqual({});
  });

  it("locks settings the policy sets", () => {
    optIn({ crashReports: true, usageCounts: true });
    usePolicy.setState({ policy: { crashReports: "off", updateChannel: "beta" } });
    const e = effective();
    expect(e.crashReports).toBe(false);
    expect(e.usageCounts).toBe(true);
    expect(e.channel).toBe("beta");
    expect(e.locked).toEqual({ crashReports: true, channel: true });
  });
});

describe("prefs", () => {
  it("start with both reports off", () => {
    localStorage.clear();
    expect(effective().crashReports).toBe(false);
    expect(effective().usageCounts).toBe(false);
  });

  it("pick one bucket and keep it", () => {
    const b = bucket();
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThan(100);
    expect(bucket()).toBe(b);
  });
});

async function keyPair() {
  const k = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
  const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  const sign = async (body: string) => b64(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, k.privateKey, new TextEncoder().encode(body))));
  return { pub: b64(raw), sign };
}

describe("remote config", () => {
  it("compares versions", () => {
    expect(versionIn("1.2.3", "1.2.0", "1.3.0")).toBe(true);
    expect(versionIn("1.1.9", "1.2.0")).toBe(false);
    expect(versionIn("2.0.0", undefined, "1.9.9")).toBe(false);
  });

  it("uses a feed only when its signature checks", async () => {
    const { pub, sign } = await keyPair();
    const body = JSON.stringify({ flags: { "ai.cutout": { on: false, percent: 100 } }, messages: [{ id: 1, text: "Hello", level: "info" }] });
    const sig = await sign(body);
    expect(await verify(body, sig, pub)).toBe(true);
    expect(await verify(body.replace("Hello", "Hullo"), sig, pub)).toBe(false);

    const fetchOk = vi.fn(async () => new Response(body, { headers: { "X-Framewright-Signature": sig } }));
    const got = await refreshRemoteConfig(Date.now(), fetchOk as unknown as typeof fetch, { url: "https://console.test", key: pub });
    expect(got?.flags["ai.cutout"]?.on).toBe(false);
    expect(fetchOk).toHaveBeenCalledWith("https://console.test/config/stable.json", expect.anything());
    expect(aiBlocked("cutout")).toMatch(/switched off/);
    expect(aiBlocked("captions")).toBeNull();

    // A second call the same day uses the cache and does not fetch.
    await refreshRemoteConfig(Date.now(), fetchOk as unknown as typeof fetch, { url: "https://console.test", key: pub });
    expect(fetchOk).toHaveBeenCalledTimes(1);
  });

  it("ignores a tampered feed", async () => {
    const { pub } = await keyPair();
    const body = JSON.stringify({ flags: { "ai.cutout": { on: false, percent: 100 } } });
    const bad = vi.fn(async () => new Response(body, { headers: { "X-Framewright-Signature": btoa("x".repeat(64)) } }));
    expect(await refreshRemoteConfig(Date.now(), bad as unknown as typeof fetch, { url: "https://console.test", key: pub })).toBeNull();
    expect(useRemoteConfig.getState().config).toBeNull();
  });

  it("does nothing without a Console or when policy blocks it", async () => {
    const f = vi.fn();
    expect(await refreshRemoteConfig(Date.now(), f as unknown as typeof fetch, { url: "", key: "k" })).toBeNull();
    usePolicy.setState({ policy: { remoteConfig: "block" } });
    expect(await refreshRemoteConfig(Date.now(), f as unknown as typeof fetch, { url: "https://c", key: "k" })).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("rolls a flag out by the local bucket and treats unknown flags as on", () => {
    localStorage.setItem("fw.bucket", "40");
    const config: RemoteConfig = { flags: { a: { on: true, percent: 50 }, b: { on: true, percent: 30 }, c: { on: false, percent: 100 } }, messages: [] };
    expect(featureOn("a", config)).toBe(true);
    expect(featureOn("b", config)).toBe(false);
    expect(featureOn("c", config)).toBe(false);
    expect(featureOn("zzz", config)).toBe(true);
  });

  it("shows a message once and only to matching versions", () => {
    const config: RemoteConfig = {
      flags: {},
      messages: [
        { id: 1, text: "For everyone", level: "info" },
        { id: 2, text: "Old builds only", level: "warning", maxVersion: "0.0.0" },
        { id: 3, text: "New builds only", level: "info", minVersion: "9.0.0" },
      ],
    };
    useRemoteConfig.setState({ config });
    expect(unseenMessages(config, "1.0.0").map((m) => m.id)).toEqual([1]);
    markSeen(1);
    expect(unseenMessages(config, "1.0.0")).toEqual([]);
  });

  it("only links to https addresses", () => {
    expect(safeLink("https://framewright.app/notes")).toBe("https://framewright.app/notes");
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("http://plain.example")).toBeNull();
    expect(safeLink(undefined)).toBeNull();
  });
});

describe("crash reports", () => {
  it("names the system without the full user agent", () => {
    expect(osName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows 10 or 11");
    expect(osName("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe("macOS");
  });

  it("build a scrubbed report", () => {
    const e = new Error("Could not open D:\\Footage\\client-name.mov");
    const r = buildReport(e, "Mozilla/5.0 (X11; Linux x86_64)");
    expect(r.os).toBe("Linux");
    expect(r.message).not.toMatch(/client-name|Footage/);
    expect(JSON.stringify(r)).not.toMatch(/Mozilla/);
  });

  it("send nothing unless switched on, then each error once", async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await reportCrash(new Error("a"), f as unknown as typeof fetch, "https://c")).toBe(false);
    expect(f).not.toHaveBeenCalled();
    optIn({ crashReports: true });
    // The same error thrown again (a re-render hitting the same fault) is sent once.
    const again = new Error("b");
    expect(await reportCrash(again, f as unknown as typeof fetch, "https://c")).toBe(true);
    expect(await reportCrash(again, f as unknown as typeof fetch, "https://c")).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith("https://c/api/public/crash", expect.objectContaining({ method: "POST", credentials: "omit" }));
    usePolicy.setState({ policy: { crashReports: "off" } });
    expect(await reportCrash(new Error("c"), f as unknown as typeof fetch, "https://c")).toBe(false);
  });
});

describe("usage counts", () => {
  const day1 = new Date("2026-12-10T10:00:00Z");
  const day2 = new Date("2026-12-11T10:00:00Z");

  it("count nothing while off", () => {
    count("exports", 1, day1);
    expect(pendingReports("mid", day2)).toEqual([]);
  });

  it("send finished days only, then forget them", async () => {
    optIn({ usageCounts: true });
    count("exports", 1, day1);
    count("exports", 2, day1);
    count("imports", 5, day2);
    expect(pendingReports("high", day2)).toEqual([{ version: "0.0.0", tier: "high", day: "2026-12-10", counts: { exports: 3 } }]);
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await flushUsage("high", f as unknown as typeof fetch, "https://c", day2)).toBe(1);
    expect(pendingReports("high", day2)).toEqual([]);
    expect(pendingReports("high", new Date("2026-12-12T00:00:00Z"))[0]?.counts).toEqual({ imports: 5 });
    forgetUsage();
    expect(pendingReports("high", new Date("2026-12-12T00:00:00Z"))).toEqual([]);
  });

  it("count AI runs only when the tool may run", () => {
    optIn({ usageCounts: true });
    expect(aiStart("captions")).toBeNull();
    usePolicy.setState({ policy: { modelDownloads: "block" } });
    expect(aiStart("captions")).toMatch(/organisation/);
    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86_400_000);
    expect(pendingReports("mid", tomorrow).at(-1)?.counts).toEqual({ ai_runs: 1 });
  });
});

describe("updates", () => {
  const feed = { version: "1.4.0", notes: "Faster exports", framewright: { channel: "stable", rollout: 50 } };

  it("offer a newer release inside the rollout share", () => {
    expect(pickUpdate(feed, "1.3.2", 10)).toEqual({ version: "1.4.0", notes: "Faster exports", channel: "stable" });
    expect(pickUpdate(feed, "1.3.2", 60)).toBeNull();
    expect(pickUpdate(feed, "1.4.0", 0)).toBeNull();
    expect(pickUpdate(feed, "1.5.0", 0)).toBeNull();
    expect(pickUpdate(null, "1.0.0", 0)).toBeNull();
  });

  it("check the feed for the chosen channel", async () => {
    usePrefs.getState().set({ channel: "beta" });
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    const s = await checkForUpdate(true, f as unknown as typeof fetch, "https://c", 1000);
    expect(s.kind).toBe("none");
    expect(f).toHaveBeenCalledWith("https://c/feed/beta.json", expect.anything());
  });

  it("check by itself only on auto, and say why", async () => {
    usePrefs.getState().set({ updates: "off" });
    const f = vi.fn();
    expect((await checkForUpdate(false, f as unknown as typeof fetch, "https://c")).kind).toBe("off");
    usePrefs.getState().set({ updates: "notify" });
    expect((await checkForUpdate(false, f as unknown as typeof fetch, "https://c")).kind).toBe("off");
    expect(f).not.toHaveBeenCalled();
    // Check now still works unless the organisation turned checks off.
    const ok = vi.fn(async () => new Response(null, { status: 204 }));
    expect((await checkForUpdate(true, ok as unknown as typeof fetch, "https://c")).kind).toBe("none");
    usePolicy.setState({ policy: { updates: "off" } });
    expect((await checkForUpdate(true, ok as unknown as typeof fetch, "https://c")).kind).toBe("off");
    expect(ok).toHaveBeenCalledTimes(1);
  });
});
