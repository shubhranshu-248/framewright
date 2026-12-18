import { describe, expect, it, vi } from "vitest";
import { sendForm } from "./forms";

describe("sendForm", () => {
  it("sends nothing until the Console address is set", async () => {
    const f = vi.fn();
    const r = await sendForm("", "/api/public/contact", { message: "hi" }, f as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("drops honeypot submissions without sending", async () => {
    const f = vi.fn();
    const r = await sendForm("https://c.example", "/api/public/contact", { message: "hi", website: "spam" }, f as unknown as typeof fetch);
    expect(r.ok).toBe(true);
    expect(f).not.toHaveBeenCalled();
  });

  it("posts JSON to the Console path", async () => {
    const f = vi.fn(async () => new Response(null, { status: 201 }));
    const r = await sendForm("https://c.example/", "/api/public/contact", { message: "hi" }, f as unknown as typeof fetch);
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledWith("https://c.example/api/public/contact", expect.objectContaining({ method: "POST", body: '{"message":"hi"}' }));
  });

  it("explains a rate limit", async () => {
    const f = vi.fn(async () => new Response(null, { status: 429 }));
    const r = await sendForm("https://c.example", "/x", {}, f as unknown as typeof fetch);
    expect(r).toEqual({ ok: false, message: expect.stringContaining("Too many") });
  });
});
