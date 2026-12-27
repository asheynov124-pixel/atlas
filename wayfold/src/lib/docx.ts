// Reads the words out of a Word document. A .docx is a zip file with the text in word/document.xml.

const CAP = 30_000_000; // a zip can unpack to far more than it weighs

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return out + dec.decode();
    out += dec.decode(value, { stream: true });
    if (out.length > CAP) throw new Error("too big");
  }
}

/** One file out of a zip, or null if it isn't in there. */
async function unzip(buf: ArrayBuffer, name: string): Promise<string | null> {
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) return null;
    const nameLen = v.getUint16(at + 28, true);
    if (new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen)) === name) {
      const start = v.getUint32(at + 42, true);
      const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true);
      const data = new Uint8Array(buf, from, v.getUint32(at + 20, true));
      return v.getUint16(at + 10, true) === 0 ? new TextDecoder().decode(data) : inflate(data);
    }
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return null;
}

const plain = (s: string) =>
  s.replace(/&(?:lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+)|amp);/gi, (e, dec?: string, hex?: string) => {
    if (dec || hex) return String.fromCodePoint(Math.min(0x10ffff, parseInt(dec ?? hex!, dec ? 10 : 16)));
    return ({ "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" } as Record<string, string>)[e.toLowerCase()] ?? "&";
  });

const words = (xml: string) =>
  plain(
    xml
      .replace(/<w:(delText|instrText)\b[\s\S]*?<\/w:\1>/g, "") // deleted text and field codes
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:(br|cr)\b[^>]*\/>/g, "\n")
      .replace(/<\/w:p>\s*<\/w:tc>/g, " | ")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  );

/** The document's text, with footnotes at the end. Null when it isn't a Word document. */
export async function docxText(buf: ArrayBuffer): Promise<string | null> {
  try {
    const main = await unzip(buf, "word/document.xml");
    if (main === null) return null;
    const notes = await unzip(buf, "word/footnotes.xml");
    const foot = [...(notes ?? "").matchAll(/<w:footnote\b[^>]*w:id="(\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)]
      .map(([, id, xml]) => [id, words(xml).trim()])
      .filter(([, t]) => t);
    const marked = main.replace(/<w:footnoteReference\b[^>]*w:id="(\d+)"[^>]*\/>/g, "[note $1]");
    return [words(marked).trim(), foot.length ? "Footnotes\n" + foot.map(([id, t]) => `[note ${id}] ${t}`).join("\n") : ""].filter(Boolean).join("\n\n");
  } catch {
    return null;
  }
}
