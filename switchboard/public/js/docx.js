// Builds a Word (.docx) file in the browser, with no outside libraries.
// A .docx is a zip of XML files; this writes both.
//
//   buildDocx({ title, subtitle, sections }, lexer) -> Uint8Array
//   sections: [{ heading?, label?, markdown? }]
//   lexer:    marked's lexer (text -> tokens)

const esc = (s) =>
  String(s ?? '')
    // Characters XML 1.0 does not allow at all (model output and terminal logs can contain them).
    .replace(/[^\x09\x0A\x0D\x20-퟿-�\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const unentity = (s) =>
  String(s ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

// ---------------------------------------------------------------- runs (inline text)

function run(text, fmt = {}) {
  if (!text) return '';
  const props =
    (fmt.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '') +
    (fmt.bold ? '<w:b/>' : '') +
    (fmt.italic ? '<w:i/>' : '') +
    (fmt.strike ? '<w:strike/>' : '') +
    (fmt.link ? '<w:color w:val="1F4E79"/><w:u w:val="single"/>' : '') +
    (fmt.code ? '<w:sz w:val="20"/>' : '');
  // Line breaks inside a run become Word line breaks.
  const body = String(text)
    .split('\n')
    .map((part) => (part ? `<w:t xml:space="preserve">${esc(part)}</w:t>` : ''))
    .join('<w:br/>');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${body}</w:r>`;
}

function inline(tokens, ctx, fmt = {}) {
  let out = '';
  for (const t of tokens || []) {
    switch (t.type) {
      case 'strong':
        out += inline(t.tokens, ctx, { ...fmt, bold: true });
        break;
      case 'em':
        out += inline(t.tokens, ctx, { ...fmt, italic: true });
        break;
      case 'del':
        out += inline(t.tokens, ctx, { ...fmt, strike: true });
        break;
      case 'codespan':
        out += run(unentity(t.text), { ...fmt, code: true });
        break;
      case 'br':
        out += '<w:r><w:br/></w:r>';
        break;
      case 'link': {
        const href = String(t.href || '');
        const inner = inline(t.tokens, ctx, { ...fmt, link: true }) || run(href, { ...fmt, link: true });
        // Only ordinary web and mail links become clickable.
        if (/^(https?:|mailto:)/i.test(href)) out += `<w:hyperlink r:id="${ctx.link(href)}" w:history="1">${inner}</w:hyperlink>`;
        else out += inner;
        break;
      }
      case 'image':
        out += run(`[image: ${t.text || t.href || ''}]`, { ...fmt, italic: true });
        break;
      case 'html':
        // Raw HTML has no meaning in Word; keep it visible as typed.
        out += run(t.text, fmt);
        break;
      case 'text':
      case 'escape':
      default:
        if (t.tokens?.length) out += inline(t.tokens, ctx, fmt);
        else out += run(t.escaped ? unentity(t.text) : (t.text ?? t.raw ?? ''), fmt);
    }
  }
  return out;
}

// ---------------------------------------------------------------- blocks

function para(runs, { style, indent = 0, num, keepNext, shade, border } = {}) {
  const props =
    (style ? `<w:pStyle w:val="${style}"/>` : '') +
    (keepNext ? '<w:keepNext/>' : '') +
    (num ? `<w:numPr><w:ilvl w:val="${num.level}"/><w:numId w:val="${num.id}"/></w:numPr>` : '') +
    (border ? '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="B8B2A4"/></w:pBdr>' : '') +
    (shade ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F0EA"/>' : '') +
    (indent ? `<w:ind w:left="${indent}"/>` : '');
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
}

function blocks(tokens, ctx, env = {}) {
  let out = '';
  const indent = env.indent || 0;
  for (const t of tokens || []) {
    switch (t.type) {
      case 'heading':
        out += para(inline(t.tokens, ctx), { style: `Heading${Math.min(6, Math.max(1, t.depth + (ctx.headingShift || 0)))}`, indent });
        break;
      case 'paragraph':
        out += para(inline(t.tokens, ctx, env.fmt), { indent, border: env.quote, style: env.quote ? 'Quote' : undefined });
        break;
      case 'text':
        out += para(t.tokens ? inline(t.tokens, ctx, env.fmt) : run(t.text, env.fmt), { indent, border: env.quote, num: env.num });
        break;
      case 'code':
        for (const line of String(t.text || '').split('\n')) out += para(run(line || ' ', { code: true }), { style: 'Code', indent, shade: true });
        out += para('', { style: 'CodeEnd' });
        break;
      case 'blockquote':
        out += blocks(t.tokens, ctx, { ...env, quote: true, indent: indent + 360, num: undefined });
        break;
      case 'list': {
        const level = Math.min(8, env.listLevel ?? 0);
        const id = ctx.list(Boolean(t.ordered), Number(t.start) || 1);
        for (const item of t.items || []) {
          // marked puts a task item's tick box in the tokens; it is drawn as a marker instead.
          const [first, ...rest] = (item.tokens || []).filter((x) => x.type !== 'checkbox');
          const numbering = { id, level };
          const marker = item.task ? run(item.checked ? '☑ ' : '☐ ') : '';
          if (first && (first.type === 'text' || first.type === 'paragraph')) {
            out += para(marker + (first.tokens ? inline(first.tokens, ctx) : run(first.text)), { num: numbering });
          } else {
            out += para(marker, { num: numbering });
            if (first) rest.unshift(first);
          }
          // Anything further inside the item (more paragraphs, nested lists, code).
          out += blocks(rest, ctx, { listLevel: level + 1, indent: 720 * (level + 1) });
        }
        break;
      }
      case 'table':
        out += table(t, ctx);
        break;
      case 'hr':
        out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="B8B2A4"/></w:pBdr></w:pPr></w:p>';
        break;
      case 'html':
        if (String(t.text || '').trim()) out += para(run(t.text), { indent });
        break;
      case 'space':
      default:
        break;
    }
  }
  return out;
}

function table(t, ctx) {
  const cols = t.header?.length || 1;
  const width = Math.floor(9000 / cols);
  const cell = (c, header) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F0EA"/>' : ''}</w:tcPr>${para(inline(c.tokens, ctx, header ? { bold: true } : {}))}</w:tc>`;
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="B8B2A4"/>`;
  let out = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
  out += `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`;
  out += `<w:tr><w:trPr><w:tblHeader/></w:trPr>${t.header.map((c) => cell(c, true)).join('')}</w:tr>`;
  for (const row of t.rows || []) out += `<w:tr>${row.map((c) => cell(c, false)).join('')}</w:tr>`;
  // Word needs a paragraph after a table.
  return `${out}</w:tbl>${para('')}`;
}

// ---------------------------------------------------------------- the package

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function stylesXml() {
  const heading = (n, size, before) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  return (
    `${XML}<w:styles ${NS}>` +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:sz w:val="23"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="320"/></w:pPr><w:rPr><w:color w:val="6B665C"/><w:sz w:val="20"/></w:rPr></w:style>' +
    heading(1, 32, 320) + heading(2, 28, 280) + heading(3, 25, 240) + heading(4, 23, 200) + heading(5, 23, 200) + heading(6, 23, 200) +
    '<w:style w:type="paragraph" w:styleId="Speaker"><w:name w:val="Speaker"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:pBdr><w:top w:val="single" w:sz="4" w:space="6" w:color="D8D3C6"/></w:pBdr><w:spacing w:before="280" w:after="80"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:b/><w:caps/><w:color w:val="6B665C"/><w:spacing w:val="12"/><w:sz w:val="17"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="4A463E"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="CodeEnd"><w:name w:val="Code End"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60" w:line="120" w:lineRule="auto"/></w:pPr></w:style>' +
    '</w:styles>'
  );
}

function numberingXml(lists) {
  const level = (i, ordered) => {
    const fmt = ordered ? ['decimal', 'lowerLetter', 'lowerRoman'][i % 3] : 'bullet';
    const text = ordered ? `%${i + 1}.` : ['•', '◦', '▪'][i % 3];
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  };
  const abstract = (id, ordered) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, i) => level(i, ordered)).join('')}</w:abstractNum>`;
  // Each list gets its own number sequence so numbering restarts.
  const nums = lists
    .map((l) => `<w:num w:numId="${l.id}"><w:abstractNumId w:val="${l.ordered ? 2 : 1}"/>${l.ordered ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${l.start}"/></w:lvlOverride>` : ''}</w:num>`)
    .join('');
  return `${XML}<w:numbering ${NS}>${abstract(1, false)}${abstract(2, true)}${nums}</w:numbering>`;
}

export function buildDocx({ title, subtitle, sections }, lexer) {
  const links = [];
  const lists = [];
  const ctx = {
    link(href) {
      let i = links.indexOf(href);
      if (i < 0) i = links.push(href) - 1;
      return `rLink${i + 1}`;
    },
    list(ordered, start) {
      const id = lists.length + 1;
      lists.push({ id, ordered, start });
      return id;
    },
    // Headings inside a message sit below the document's own title.
    headingShift: 1,
  };

  let body = para(run(title || 'Conversation'), { style: 'Title' });
  if (subtitle) body += para(run(subtitle), { style: 'Subtitle' });
  for (const s of sections || []) {
    if (s.heading) body += para(run(s.heading), { style: 'Heading1' });
    if (s.label) body += para(run(s.label), { style: 'Speaker' });
    if (s.markdown) body += blocks(lexer(String(s.markdown)), ctx);
  }
  body += '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';

  const files = [
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${XML}<w:document ${NS}><w:body>${body}</w:body></w:document>`],
    ['word/styles.xml', stylesXml()],
    ['word/numbering.xml', numberingXml(lists)],
    [
      'word/_rels/document.xml.rels',
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${links
        .map((href, i) => `<Relationship Id="rLink${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(href)}" TargetMode="External"/>`)
        .join('')}</Relationships>`,
    ],
  ];
  return zip(files);
}

// ---------------------------------------------------------------- zip (stored, no compression)

let crcTable;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zip(files) {
  const enc = new TextEncoder();
  const entries = files.map(([name, text]) => {
    const data = typeof text === 'string' ? enc.encode(text) : text;
    return { name: enc.encode(name), data, crc: crc32(data) };
  });
  const size = entries.reduce((n, e) => n + 30 + e.name.length + e.data.length + 46 + e.name.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  const central = [];
  for (const e of entries) {
    const offset = at;
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true); // version needed
    view.setUint16(at + 6, 0x0800, true); // names are UTF-8
    view.setUint16(at + 8, 0, true); // stored
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 0x21, true); // 1980-01-01
    view.setUint32(at + 14, e.crc, true);
    view.setUint32(at + 18, e.data.length, true);
    view.setUint32(at + 22, e.data.length, true);
    view.setUint16(at + 26, e.name.length, true);
    view.setUint16(at + 28, 0, true);
    out.set(e.name, at + 30);
    out.set(e.data, at + 30 + e.name.length);
    at += 30 + e.name.length + e.data.length;
    central.push({ e, offset });
  }
  const centralStart = at;
  for (const { e, offset } of central) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, 0x0800, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 0, true);
    view.setUint16(at + 14, 0x21, true);
    view.setUint32(at + 16, e.crc, true);
    view.setUint32(at + 20, e.data.length, true);
    view.setUint32(at + 24, e.data.length, true);
    view.setUint16(at + 28, e.name.length, true);
    view.setUint32(at + 42, offset, true);
    out.set(e.name, at + 46);
    at += 46 + e.name.length;
  }
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - centralStart, true);
  view.setUint32(at + 16, centralStart, true);
  return out;
}
