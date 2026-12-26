"use client";

import { useEffect, useState } from "react";
import { describe, loadData, type FileRef } from "@/lib/files";
import { I, Icon } from "./Figures";

/** A photo you added, from this device's storage. Undefined while it loads, null when it's gone. */
function usePicture(f: FileRef): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let here = true;
    if (f.kind === "image") void loadData(f.id).then((d) => here && setSrc(d && `data:${f.type};base64,${d}`));
    return () => {
      here = false;
    };
  }, [f.id, f.kind, f.type]);
  return src;
}

export function FileCard({ f, onOpen, onRemove }: { f: FileRef; onOpen?: () => void; onRemove?: () => void }) {
  const src = usePicture(f);
  const face =
    f.kind === "image" && src ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={f.name} />
    ) : (
      <span className="file-icon">
        <Icon d={f.kind === "image" ? I.photo : I.file} size={22} />
      </span>
    );
  return (
    <div className={`file${f.kind === "image" ? " pic" : ""}`}>
      {f.kind === "image" && src && onOpen ? (
        <button className="pic-open" onClick={onOpen} aria-label={`Open ${f.name}`}>
          {face}
        </button>
      ) : (
        face
      )}
      {(f.kind !== "image" || !src) && (
        <span className="row-text">
          <b>{f.name}</b>
          <small>{src === null ? "Not on this device any more" : describe(f)}</small>
        </span>
      )}
      {onRemove && (
        <button className="ib drop" onClick={onRemove} aria-label={`Remove ${f.name}`}>
          <Icon d={I.close} size={16} />
        </button>
      )}
    </div>
  );
}

export function BigPicture({ f }: { f: FileRef }) {
  const src = usePicture(f);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="big" src={src} alt={f.name} /> : null;
}
