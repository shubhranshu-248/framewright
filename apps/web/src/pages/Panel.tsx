import type { ReactNode } from "react";

export function Panel({
  title,
  extra,
  className,
  children,
}: {
  title: ReactNode;
  extra?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`panel${className ? ` ${className}` : ""}`}>
      <div className="panel__head">
        {typeof title === "string" ? <strong>{title}</strong> : title}
        {extra}
      </div>
      <div className="panel__body">{children}</div>
    </div>
  );
}

export function Viewer({ title, timecode, className }: { title: string; timecode: string; className?: string }) {
  return (
    <div className={`panel${className ? ` ${className}` : ""}`}>
      <div className="panel__head">
        <strong>{title}</strong>
        <span className="timecode">{timecode}</span>
      </div>
      <div className="panel__body viewer">
        {/* The engine draws here on an OffscreenCanvas (P4). */}
        <div className="viewer__frame" />
      </div>
    </div>
  );
}
