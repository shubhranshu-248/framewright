/**
 * Sends a website form to the Console's public endpoint. The Console is not
 * deployed yet; until PUBLIC_CONSOLE_URL is set the form explains where to
 * go instead and sends nothing.
 */
export interface FormResult {
  ok: boolean;
  message: string;
}

export function formPayload(form: HTMLFormElement): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const el of Array.from(form.elements) as HTMLInputElement[]) {
    if (!el.name) continue;
    out[el.name] = el.type === "checkbox" ? el.checked : el.value.trim();
  }
  return out;
}

export async function sendForm(consoleUrl: string, path: string, body: Record<string, string | boolean>, fetchImpl: typeof fetch = fetch): Promise<FormResult> {
  if (!consoleUrl) return { ok: false, message: "Sending from this site is not switched on yet. Please use GitHub Discussions for now." };
  if (body.website) return { ok: true, message: "Thank you." }; // honeypot: bots fill the hidden field
  try {
    const res = await fetchImpl(`${consoleUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 429) return { ok: false, message: "Too many messages from here in a short time. Please try again in an hour." };
    if (!res.ok) return { ok: false, message: "That did not go through. Please try again, or use GitHub Discussions." };
    return { ok: true, message: "Thank you. It has arrived and a person will read it." };
  } catch {
    return { ok: false, message: "Could not reach the server. Check your connection and try again." };
  }
}

/** Wires every form with data-console-path on the page. */
export function wireForms(consoleUrl: string): void {
  document.querySelectorAll<HTMLFormElement>("form[data-console-path]").forEach((form) => {
    const status = form.querySelector<HTMLElement>(".form-status");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const button = form.querySelector<HTMLButtonElement>("button[type=submit]");
      if (button) button.disabled = true;
      const r = await sendForm(consoleUrl, form.dataset.consolePath!, formPayload(form));
      if (status) {
        status.textContent = r.message;
        status.dataset.state = r.ok ? "ok" : "error";
      }
      if (r.ok) form.reset();
      if (button) button.disabled = false;
    });
  });
}
