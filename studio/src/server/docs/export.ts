import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { marked, type Token, type Tokens } from 'marked';
import PptxGenJS from 'pptxgenjs';
import ExcelJS from 'exceljs';
import { createWorkbook, excelNumFmt, formatValue, isErr, parseAddr, numToCol, type SheetData } from './formula.js';
import { chartSvg } from './chart.js';
import { theme } from './themes.js';
import type { AnimationContent, MemoContent, SheetContent, Slide, SlidesContent } from './model.js';

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ════════════════════════ Memo → DOCX ════════════════════════

type RunOpts = { bold?: boolean; italics?: boolean; strike?: boolean; code?: boolean; font: string; size: number; link?: string };

function inlineRuns(tokens: Token[] | undefined, o: RunOpts): (TextRun | ExternalHyperlink)[] {
  const out: (TextRun | ExternalHyperlink)[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        out.push(...inlineRuns((t as Tokens.Strong).tokens, { ...o, bold: true }));
        break;
      case 'em':
        out.push(...inlineRuns((t as Tokens.Em).tokens, { ...o, italics: true }));
        break;
      case 'del':
        out.push(...inlineRuns((t as Tokens.Del).tokens, { ...o, strike: true }));
        break;
      case 'codespan':
        out.push(new TextRun({ text: decode((t as Tokens.Codespan).text), font: 'Consolas', size: o.size - 2, shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F1F1' } }));
        break;
      case 'br':
        out.push(new TextRun({ text: '', break: 1 }));
        break;
      case 'link': {
        const l = t as Tokens.Link;
        out.push(new ExternalHyperlink({ link: l.href, children: inlineRuns(l.tokens, { ...o, link: l.href }).filter((r): r is TextRun => r instanceof TextRun) }));
        break;
      }
      case 'text': {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inlineRuns(tt.tokens, o));
        else out.push(run(decode(tt.text), o));
        break;
      }
      case 'escape':
        out.push(run(decode((t as Tokens.Escape).text), o));
        break;
      default:
        if ('text' in t && typeof (t as any).text === 'string') out.push(run(decode((t as any).text), o));
    }
  }
  return out;
}

function run(text: string, o: RunOpts) {
  return new TextRun({
    text,
    bold: o.bold,
    italics: o.italics,
    strike: o.strike,
    font: o.font,
    size: o.size,
    ...(o.link ? { color: '1D4ED8', underline: {} } : {}),
  });
}

function decode(s: string) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export async function memoToDocx(content: MemoContent, title: string): Promise<Buffer> {
  const legal = content.style === 'legal';
  const font = legal ? 'Times New Roman' : 'Calibri';
  const size = legal ? 24 : 22; // half-points
  const base: RunOpts = { font, size };
  const blocks: (Paragraph | Table)[] = [];
  const spacing = legal ? { after: 200, line: 276 } : { after: 160, line: 288 };

  if (legal) {
    blocks.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: 'MEMORANDUM', bold: true, font, size: 28 })] }));
    const h = content.header ?? {};
    const rows: [string, string | undefined][] = [
      ['TO:', h.to],
      ['FROM:', h.from],
      ['CC:', h.cc],
      ['DATE:', h.date],
      ['RE:', h.re ?? title],
    ];
    for (const [k, v] of rows) {
      if (!v) continue;
      blocks.push(
        new Paragraph({
          spacing: { after: 80 },
          tabStops: [{ type: 'left' as any, position: 1440 }],
          children: [new TextRun({ text: k, bold: true, font, size }), new TextRun({ text: `\t${v}`, font, size, bold: k === 'RE:' })],
        }),
      );
    }
    blocks.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: '000000', space: 4 } }, spacing: { after: 240 }, children: [] }));
  }

  const listItems = (list: Tokens.List, level: number) => {
    for (const item of list.items) {
      const [first, ...rest] = item.tokens;
      const runs = first && (first.type === 'text' || first.type === 'paragraph') ? inlineRuns((first as any).tokens ?? [first], base) : [];
      blocks.push(
        new Paragraph({
          spacing: { after: 80 },
          ...(list.ordered ? { numbering: { reference: 'ordered', level: Math.min(level, 2) } } : { bullet: { level: Math.min(level, 2) } }),
          children: item.task ? [new TextRun({ text: item.checked ? '☑ ' : '☐ ', font, size }), ...runs] : runs,
        }),
      );
      for (const r of rest) if (r.type === 'list') listItems(r as Tokens.List, level + 1);
    }
  };

  const walk = (tokens: Token[], quote = false) => {
    for (const t of tokens) {
      switch (t.type) {
        case 'heading': {
          const h = t as Tokens.Heading;
          const lvl = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][Math.min(h.depth, 4) - 1];
          blocks.push(
            new Paragraph({
              heading: lvl,
              spacing: { before: 240, after: 120 },
              children: inlineRuns(h.tokens, { ...base, bold: true, size: legal ? (h.depth === 1 ? 26 : 24) : [32, 28, 24, 22][Math.min(h.depth, 4) - 1] }),
            }),
          );
          break;
        }
        case 'paragraph':
          blocks.push(new Paragraph({ spacing, indent: quote ? { left: 720, right: 720 } : undefined, children: inlineRuns((t as Tokens.Paragraph).tokens, { ...base, italics: quote || undefined }) }));
          break;
        case 'list':
          listItems(t as Tokens.List, 0);
          break;
        case 'blockquote':
          walk((t as Tokens.Blockquote).tokens, true);
          break;
        case 'code':
          for (const line of (t as Tokens.Code).text.split('\n'))
            blocks.push(new Paragraph({ spacing: { after: 0 }, shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F4F4F5' }, children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 19 })] }));
          blocks.push(new Paragraph({ children: [] }));
          break;
        case 'hr':
          blocks.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 4 } }, children: [] }));
          break;
        case 'table': {
          const tb = t as Tokens.Table;
          const cell = (c: Tokens.TableCell, header: boolean) =>
            new TableCell({
              shading: header ? { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF0F4' } : undefined,
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
              children: [new Paragraph({ children: inlineRuns(c.tokens, { ...base, bold: header || undefined, size: size - 2 }) })],
            });
          blocks.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [new TableRow({ tableHeader: true, children: tb.header.map((h) => cell(h, true)) }), ...tb.rows.map((r) => new TableRow({ children: r.map((c) => cell(c, false)) }))],
            }),
          );
          blocks.push(new Paragraph({ children: [] }));
          break;
        }
        case 'space':
          break;
        case 'html':
          break;
        default:
          if ('text' in t) blocks.push(new Paragraph({ spacing, children: [run(decode(String((t as any).text)), base)] }));
      }
    }
  };
  walk(marked.lexer(content.markdown));

  const doc = new Document({
    creator: 'Atlas Studio',
    title,
    styles: { default: { document: { run: { font, size } } } },
    numbering: {
      config: [
        {
          reference: 'ordered',
          levels: [0, 1, 2].map((level) => ({
            level,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level],
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: blocks }],
  });
  return Packer.toBuffer(doc);
}

// ════════════════════════ Memo → HTML / print ════════════════════════

export function memoToHtml(content: MemoContent, title: string, opts: { print?: boolean } = {}): string {
  const legal = content.style === 'legal';
  const body = marked.parse(content.markdown, { async: false }) as string;
  const h = content.header ?? {};
  const header = legal
    ? `<div class="memo-head"><div class="memo-title">MEMORANDUM</div><table>${(
        [
          ['TO', h.to],
          ['FROM', h.from],
          ['CC', h.cc],
          ['DATE', h.date],
          ['RE', h.re ?? title],
        ] as const
      )
        .filter(([, v]) => v)
        .map(([k, v]) => `<tr><th>${k}:</th><td${k === 'RE' ? ' class="re"' : ''}>${escHtml(v!)}</td></tr>`)
        .join('')}</table></div>`
    : '';
  const css = legal
    ? `body{font-family:"Times New Roman",Times,serif;font-size:12pt;line-height:1.5;color:#000;max-width:6.5in;margin:0 auto;padding:1in 0}
       .memo-title{text-align:center;font-weight:bold;font-size:14pt;letter-spacing:.08em;margin-bottom:18pt}
       .memo-head table{border-collapse:collapse;margin-bottom:6pt}.memo-head th{text-align:left;padding:2pt 18pt 2pt 0;vertical-align:top}
       .memo-head td.re{font-weight:bold}.memo-head{border-bottom:1.5pt solid #000;padding-bottom:8pt;margin-bottom:18pt}
       h1,h2,h3{font-size:12pt;font-weight:bold;margin:14pt 0 6pt}h1{text-transform:uppercase}
       p{margin:0 0 10pt;text-align:justify}`
    : `body{font-family:Inter,-apple-system,"Segoe UI",Calibri,sans-serif;font-size:11pt;line-height:1.6;color:#15171c;max-width:7in;margin:0 auto;padding:.8in .5in}
       h1{font-size:22pt;margin:0 0 12pt;letter-spacing:-.01em}h2{font-size:15pt;margin:20pt 0 6pt}h3{font-size:12.5pt;margin:16pt 0 4pt}p{margin:0 0 9pt}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>
${css}
ul,ol{padding-left:22pt;margin:0 0 9pt}li{margin:2pt 0}
table{border-collapse:collapse;width:100%;margin:8pt 0 12pt;font-size:.95em}th,td{border:1px solid #bbb;padding:4pt 6pt;text-align:left}thead th{background:#f0f1f4}
blockquote{margin:8pt 24pt;font-style:italic;color:#333}code{font-family:Consolas,monospace;font-size:.9em;background:#f3f3f3;padding:0 3px;border-radius:3px}
pre{background:#f4f4f5;padding:8pt;border-radius:4px;overflow-x:auto}a{color:#1d4ed8}
@page{size:letter;margin:${legal ? '1in' : '.6in'}}@media print{body{padding:0;max-width:none}}
</style></head><body>${header}${body}${opts.print ? '<script>addEventListener("load",()=>setTimeout(()=>print(),300))</script>' : ''}</body></html>`;
}

// ════════════════════════ Slides → HTML (print/PDF) ════════════════════════

export function slideHtml(s: Slide, themeId: string, index: number, total: number): string {
  const t = theme(themeId);
  const bullets = (b?: string[]) => (b?.length ? `<ul>${b.map((x) => `<li>${escHtml(x)}</li>`).join('')}</ul>` : '');
  let inner = '';
  switch (s.layout) {
    case 'title':
      inner = `<div class="center"><h1 class="big">${escHtml(s.title)}</h1>${s.subtitle ? `<p class="sub">${escHtml(s.subtitle)}</p>` : ''}<div class="bar"></div></div>`;
      break;
    case 'section':
      inner = `<div class="center left"><div class="kicker">Section</div><h1 class="big">${escHtml(s.title)}</h1>${s.subtitle ? `<p class="sub">${escHtml(s.subtitle)}</p>` : ''}</div>`;
      break;
    case 'quote':
      inner = `<div class="center"><blockquote>“${escHtml(s.quote ?? s.title)}”</blockquote>${s.attribution ? `<p class="sub">— ${escHtml(s.attribution)}</p>` : ''}</div>`;
      break;
    case 'two-column':
      inner = `<h2>${escHtml(s.title)}</h2><div class="cols"><div>${s.leftTitle ? `<h3>${escHtml(s.leftTitle)}</h3>` : ''}${bullets(s.left)}</div><div>${s.rightTitle ? `<h3>${escHtml(s.rightTitle)}</h3>` : ''}${bullets(s.right)}</div></div>`;
      break;
    case 'chart':
      inner = `<h2>${escHtml(s.title)}</h2><div class="chart">${s.chart ? chartSvg(s.chart, { colors: t.chart, ink: t.ink, mute: t.mute, grid: t.grid, font: t.bodyFont, width: 1100, height: 470 }) : ''}</div>${bullets(s.bullets)}`;
      break;
    case 'image':
      inner = `<h2>${escHtml(s.title)}</h2><div class="img">${s.image ? `<img src="${escHtml(s.image)}" alt="">` : ''}</div>`;
      break;
    default:
      inner = `<h2>${escHtml(s.title)}</h2>${s.subtitle ? `<p class="sub">${escHtml(s.subtitle)}</p>` : ''}${bullets(s.bullets)}`;
  }
  return `<section class="slide">${inner}<div class="num">${index + 1} / ${total}</div></section>`;
}

export function slidesToHtml(content: SlidesContent, title: string, opts: { print?: boolean } = {}): string {
  const t = theme(content.theme);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>
@page{size:13.333in 7.5in;margin:0}*{box-sizing:border-box}body{margin:0;background:#222}
.slide{width:13.333in;height:7.5in;background:${t.bg};color:${t.ink};padding:.7in .85in;position:relative;overflow:hidden;page-break-after:always;font-family:${t.bodyFont};margin:0 auto 12px}
h1,h2,h3{font-family:${t.titleFont};margin:0;color:${t.ink}}h1.big{font-size:54pt;line-height:1.05;letter-spacing:-.02em}h2{font-size:32pt;margin-bottom:.35in;letter-spacing:-.01em}
h3{font-size:18pt;color:${t.accent};margin-bottom:.12in}.sub{font-size:20pt;color:${t.mute};margin:.2in 0 0}.kicker{color:${t.accent};text-transform:uppercase;letter-spacing:.15em;font-size:13pt;margin-bottom:.15in}
ul{margin:0;padding-left:.35in;font-size:21pt;line-height:1.45}li{margin:.06in 0}li::marker{color:${t.accent}}
.center{height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}.center.left{align-items:flex-start;text-align:left}
.bar{width:1.2in;height:6px;border-radius:3px;margin-top:.35in;background:linear-gradient(90deg,${t.accent},${t.accent2})}
blockquote{font-family:${t.titleFont};font-size:34pt;line-height:1.3;margin:0;max-width:10in}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:.6in}.chart{height:4.9in}.img{height:5.2in;display:flex;justify-content:center}.img img{max-height:100%;max-width:100%;object-fit:contain;border-radius:8px}
.num{position:absolute;right:.5in;bottom:.35in;font-size:11pt;color:${t.mute}}
@media print{body{background:none}.slide{margin:0}}
</style></head><body>${content.slides.map((s, i) => slideHtml(s, content.theme, i, content.slides.length)).join('')}${opts.print ? '<script>addEventListener("load",()=>setTimeout(()=>print(),400))</script>' : ''}</body></html>`;
}

// ════════════════════════ Slides → PPTX ════════════════════════

const hex = (c: string) => c.replace('#', '').toUpperCase();

export async function slidesToPptx(content: SlidesContent, title: string): Promise<Buffer> {
  const t = theme(content.theme);
  const pptx = new (PptxGenJS as any)();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.title = title;
  pptx.company = 'Atlas Studio';
  const W = 13.333;
  const titleOpts = { fontFace: t.pptTitleFont, color: hex(t.ink), bold: true };
  const bodyOpts = { fontFace: t.pptBodyFont, color: hex(t.ink) };
  const bulletsText = (items: string[] = [], size = 22) =>
    items.map((b) => ({ text: b, options: { bullet: { code: '25CF' }, fontSize: size, color: hex(t.ink), paraSpaceAfter: 8, breakLine: true } }));

  content.slides.forEach((s, i) => {
    const slide = pptx.addSlide();
    slide.background = { color: hex(t.bg) };
    slide.addText(`${i + 1}`, { x: W - 1, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: hex(t.mute), align: 'right', fontFace: t.pptBodyFont });
    switch (s.layout) {
      case 'title':
      case 'section':
        slide.addText(s.layout === 'section' ? 'SECTION' : '', { x: 0.9, y: 2.1, w: 6, h: 0.4, fontSize: 13, color: hex(t.accent), charSpacing: 4, fontFace: t.pptBodyFont });
        slide.addText(s.title, { x: 0.9, y: 2.5, w: W - 1.8, h: 1.6, fontSize: 48, ...titleOpts, valign: 'bottom', align: s.layout === 'title' ? 'center' : 'left' });
        if (s.subtitle) slide.addText(s.subtitle, { x: 0.9, y: 4.2, w: W - 1.8, h: 0.8, fontSize: 22, color: hex(t.mute), fontFace: t.pptBodyFont, align: s.layout === 'title' ? 'center' : 'left' });
        slide.addShape('rect', { x: s.layout === 'title' ? W / 2 - 0.6 : 0.9, y: 5.15, w: 1.2, h: 0.08, fill: { color: hex(t.accent) }, line: { color: hex(t.accent) } });
        break;
      case 'quote':
        slide.addText(`“${s.quote ?? s.title}”`, { x: 1.2, y: 1.6, w: W - 2.4, h: 3.2, fontSize: 34, fontFace: t.pptTitleFont, color: hex(t.ink), italic: true, align: 'center', valign: 'middle' });
        if (s.attribution) slide.addText(`— ${s.attribution}`, { x: 1.2, y: 5.0, w: W - 2.4, h: 0.6, fontSize: 18, color: hex(t.mute), align: 'center', fontFace: t.pptBodyFont });
        break;
      case 'two-column':
        slide.addText(s.title, { x: 0.8, y: 0.5, w: W - 1.6, h: 0.9, fontSize: 32, ...titleOpts });
        [
          [s.leftTitle, s.left, 0.8],
          [s.rightTitle, s.right, W / 2 + 0.2],
        ].forEach(([head, items, x]) => {
          let y = 1.6;
          if (head) {
            slide.addText(head as string, { x: x as number, y, w: W / 2 - 1, h: 0.5, fontSize: 18, bold: true, color: hex(t.accent), fontFace: t.pptTitleFont });
            y += 0.6;
          }
          slide.addText(bulletsText(items as string[], 20), { x: x as number, y, w: W / 2 - 1, h: 7.5 - y - 0.8, valign: 'top', ...bodyOpts });
        });
        break;
      case 'chart': {
        slide.addText(s.title, { x: 0.8, y: 0.5, w: W - 1.6, h: 0.9, fontSize: 32, ...titleOpts });
        if (s.chart) {
          const type = s.chart.type === 'pie' ? pptx.ChartType.pie : s.chart.type === 'line' ? pptx.ChartType.line : pptx.ChartType.bar;
          const data = s.chart.series.map((se) => ({ name: se.name, labels: s.chart!.labels, values: se.values }));
          const hasBullets = !!s.bullets?.length;
          slide.addChart(type, data, {
            x: 0.8,
            y: 1.5,
            w: hasBullets ? 7.6 : W - 1.6,
            h: 5.3,
            chartColors: t.chart.map(hex),
            showLegend: s.chart.series.length > 1 || s.chart.type === 'pie',
            legendPos: 'b',
            legendColor: hex(t.ink),
            catAxisLabelColor: hex(t.mute),
            valAxisLabelColor: hex(t.mute),
            valGridLine: { color: hex(t.grid), style: 'solid', size: 1 },
            catGridLine: { style: 'none' },
            showPercent: s.chart.type === 'pie',
            dataLabelColor: 'FFFFFF',
            lineSize: 3,
            barGapWidthPct: 60,
          });
          if (hasBullets) slide.addText(bulletsText(s.bullets, 18), { x: 8.8, y: 1.6, w: W - 9.6, h: 5, valign: 'top', ...bodyOpts });
        }
        break;
      }
      case 'image':
        slide.addText(s.title, { x: 0.8, y: 0.5, w: W - 1.6, h: 0.9, fontSize: 32, ...titleOpts });
        if (s.image) {
          try {
            slide.addImage({ path: s.image, x: 1.5, y: 1.6, w: W - 3, h: 5.2, sizing: { type: 'contain', w: W - 3, h: 5.2 } });
          } catch {
            slide.addText(s.image, { x: 1.5, y: 3, w: W - 3, h: 1, fontSize: 14, color: hex(t.mute) });
          }
        }
        break;
      default:
        slide.addText(s.title, { x: 0.8, y: 0.5, w: W - 1.6, h: 0.9, fontSize: 32, ...titleOpts });
        if (s.subtitle) slide.addText(s.subtitle, { x: 0.8, y: 1.35, w: W - 1.6, h: 0.5, fontSize: 18, color: hex(t.mute), fontFace: t.pptBodyFont });
        if (s.bullets?.length) slide.addText(bulletsText(s.bullets), { x: 0.8, y: s.subtitle ? 2.0 : 1.6, w: W - 1.6, h: 5.2, valign: 'top', ...bodyOpts });
    }
    if (s.notes) slide.addNotes(s.notes);
  });
  const out = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.from(out as any);
}

// ════════════════════════ Sheet → XLSX / CSV ════════════════════════

export async function sheetToXlsx(content: SheetContent, title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Atlas Studio';
  wb.title = title;
  const calc = createWorkbook(content.sheets);
  for (const sh of content.sheets) {
    const ws = wb.addWorksheet(sh.name);
    let maxCol = 1;
    for (const [a, cell] of Object.entries(sh.cells)) {
      const p = parseAddr(a);
      if (!p) continue;
      maxCol = Math.max(maxCol, p.col);
      const c = ws.getCell(a);
      if (typeof cell.v === 'string' && cell.v.startsWith('=') && cell.v.length > 1) {
        const result = calc.value(sh.name, a);
        c.value = { formula: cell.v.slice(1), result: isErr(result) ? ({ error: result.code } as any) : (result ?? undefined) } as any;
      } else {
        const v = calc.value(sh.name, a); // coerces numeric text to numbers
        c.value = isErr(v) ? String(cell.v) : (v as any);
      }
      const nf = excelNumFmt(cell.fmt);
      if (nf) c.numFmt = nf;
      if (cell.bold) c.font = { bold: true };
      if (cell.align || cell.wrap) c.alignment = { horizontal: cell.align, ...(cell.wrap ? { wrapText: true, vertical: 'top' } : {}) };
      if (cell.input) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
    }
    for (let i = 1; i <= maxCol; i++) {
      const w = sh.colWidths?.[numToCol(i)];
      ws.getColumn(i).width = w ? Math.round(w / 7) : 14;
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}

export function sheetToCsv(content: SheetContent, sheetName?: string): string {
  const sh: SheetData = content.sheets.find((s) => s.name === sheetName) ?? content.sheets[0];
  const calc = createWorkbook(content.sheets);
  let maxR = 0;
  let maxC = 0;
  for (const a of Object.keys(sh.cells)) {
    const p = parseAddr(a);
    if (!p) continue;
    maxR = Math.max(maxR, p.row);
    maxC = Math.max(maxC, p.col);
  }
  const lines: string[] = [];
  for (let r = 1; r <= maxR; r++) {
    const row: string[] = [];
    for (let c = 1; c <= maxC; c++) {
      const a = `${numToCol(c)}${r}`;
      const s = formatValue(calc.value(sh.name, a), sh.cells[a]?.fmt === 'text' ? 'text' : undefined);
      row.push(/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    }
    lines.push(row.join(','));
  }
  return lines.join('\n') + '\n';
}

// ════════════════════════ Animation → standalone HTML ════════════════════════

export function animationToHtml(content: AnimationContent): string {
  return content.html;
}
