import { useState } from "react";
import { AlertTriangle, Download, Info, X } from "lucide-react";
import { isDesktop } from "../platform/env";
import { markSeen, unseenMessages, useRemoteConfig } from "../platform/remote-config";
import { installUpdate, useUpdates } from "../platform/updates";

/** Only links to the project's own web addresses are shown as links. */
export function safeLink(link: string | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * A short note from the Framewright team, like "A fix for exports on
 * older Intel graphics is out." Comes in the signed remote config, shows
 * once, and goes for good when closed.
 */
export function MessageBar() {
  const config = useRemoteConfig((s) => s.config);
  const update = useUpdates((s) => s.state);
  const [later, setLater] = useState<string | null>(null);
  const msg = unseenMessages(config)[0];
  if (update.kind === "available" && later !== update.info.version) {
    return (
      <div className="msgbar" role="status" aria-label="Update ready">
        <Download size={16} aria-hidden />
        <span className="msgbar__text">
          Framewright <strong>{update.info.version}</strong> is ready.{update.info.notes ? ` ${update.info.notes}` : ""}
        </span>
        <button type="button" className="btn btn-accent" onClick={() => void installUpdate()}>
          {isDesktop() ? "Install and restart" : "Reload to update"}
        </button>
        <button type="button" className="icon-btn icon-btn--sm" onClick={() => setLater(update.info.version)} aria-label="Not now" title="Not now">
          <X size={14} aria-hidden />
        </button>
      </div>
    );
  }
  if (!msg) return null;
  const link = safeLink(msg.link);
  const warn = msg.level === "warning";
  return (
    <div className={`msgbar${warn ? " msgbar--warning" : ""}`} role="status" aria-label="Message from the Framewright team">
      {warn ? <AlertTriangle size={16} aria-hidden /> : <Info size={16} aria-hidden />}
      <span className="msgbar__text">
        {msg.text}
        {link ? (
          <>
            {" "}
            <a href={link} target="_blank" rel="noreferrer noopener">
              Read more
            </a>
          </>
        ) : null}
      </span>
      <button type="button" className="icon-btn icon-btn--sm" onClick={() => markSeen(msg.id)} aria-label="Close message" title="Close">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
