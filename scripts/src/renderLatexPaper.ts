/**
 * Render a constrained subset of LaTeX to a BioEval-style academic PDF.
 *
 * This is NOT a TeX engine. It parses the specific subset used by the attached
 * "Higher Order Entropy Across Computational Lifeforms" source — title,
 * abstract, \section / \subsection, itemize lists, a single display equation,
 * \textbf / \emph inline markup, \parencite citations, and a filecontents*
 * references.bib block — and lays it out with pdfkit in the same sober,
 * single-column preprint style as scripts/src/paper.ts (Times serif, centered
 * title block, boxed abstract, APA-ish citations + reference list).
 *
 * Exported so the Zenodo deposition script can render the PDF in-process.
 */
import PDFDocument from "pdfkit";

// ---- Typography (mirrors scripts/src/paper.ts) ------------------------------

const INK = "#111418";
const MUTED = "#5b6470";
const RULE = "#c8ced6";
const HEAD = "#1a2230";
const MARGIN = 64;

const SERIF = "Times-Roman";
const SERIF_B = "Times-Bold";
const SERIF_I = "Times-Italic";
const SANS = "Helvetica";

// ---- Bibliography model -----------------------------------------------------

interface BibEntry {
  key: string;
  author: string;
  year: string;
  title: string;
  journal?: string;
  volume?: string;
  number?: string;
  pages?: string;
  doi?: string;
  publisher?: string;
}

function parseBib(src: string): Map<string, BibEntry> {
  const map = new Map<string, BibEntry>();
  const block = src.match(
    /\\begin\{filecontents\*?\}\{references\.bib\}([\s\S]*?)\\end\{filecontents\*?\}/,
  );
  const bibText = block ? block[1] : src;

  const entryRe = /@\w+\s*\{\s*([^,]+),([\s\S]*?)\n\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(bibText)) !== null) {
    const key = m[1].trim();
    const fieldsRaw = m[2];
    const fields: Record<string, string> = {};
    const fieldRe = /(\w+)\s*=\s*\{([\s\S]*?)\}\s*,?/g;
    let f: RegExpExecArray | null;
    while ((f = fieldRe.exec(fieldsRaw)) !== null) {
      fields[f[1].toLowerCase()] = f[2].replace(/\s+/g, " ").trim();
    }
    map.set(key, {
      key,
      author: fields.author ?? "",
      year: fields.date ?? fields.year ?? "",
      title: fields.title ?? "",
      journal: fields.journaltitle ?? fields.journal,
      volume: fields.volume,
      number: fields.number,
      pages: fields.pages,
      doi: fields.doi,
      publisher: fields.publisher,
    });
  }
  return map;
}

/** "Shannon, Claude E. and Davies, Paul" -> ["Shannon", "Davies"] */
function surnames(author: string): string[] {
  return author
    .split(/\s+and\s+/)
    .map((a) => a.split(",")[0].trim())
    .filter(Boolean);
}

/** APA-ish initials: "Claude E." -> "C. E." */
function initials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => (p.endsWith(".") ? p : `${p[0]}.`))
    .join(" ");
}

function citeLabel(entry: BibEntry): string {
  const sn = surnames(entry.author);
  const year = entry.year || "n.d.";
  if (sn.length === 0) return year;
  if (sn.length === 1) return `${sn[0]}, ${year}`;
  if (sn.length === 2) return `${sn[0]} & ${sn[1]}, ${year}`;
  return `${sn[0]} et al., ${year}`;
}

function formatReference(entry: BibEntry): string {
  const people = entry.author
    .split(/\s+and\s+/)
    .map((a) => {
      const [last, given] = a.split(",").map((s) => s.trim());
      return given ? `${last}, ${initials(given)}` : last;
    })
    .join(", & ");
  let out = `${people} (${entry.year || "n.d."}). ${entry.title}.`;
  if (entry.journal) {
    out += ` ${entry.journal}`;
    if (entry.volume) out += `, ${entry.volume}`;
    if (entry.number) out += `(${entry.number})`;
    if (entry.pages) out += `, ${entry.pages.replace(/--/g, "–")}`;
    out += ".";
  } else if (entry.publisher) {
    out += ` ${entry.publisher}.`;
  }
  if (entry.doi) out += ` https://doi.org/${entry.doi}`;
  return out;
}

// ---- Inline text -> styled runs ---------------------------------------------

interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

function cleanInline(s: string): string {
  return s
    .replace(/\\%/g, "%")
    .replace(/\\&/g, "&")
    .replace(/\\_/g, "_")
    .replace(/\\\$/g, "$")
    .replace(/\\#/g, "#")
    .replace(/```/g, "“")
    .replace(/``/g, "“")
    .replace(/''/g, "”")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/\\,/g, " ")
    .replace(/~/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, " ")
    .replace(/[ \t]{2,}/g, " ");
}

function replaceCitations(text: string, bib: Map<string, BibEntry>): string {
  return text.replace(
    /\\parencite\{([^}]*)\}/g,
    (_all, keys: string) => {
      const labels = keys
        .split(",")
        .map((k) => k.trim())
        .map((k) => {
          const e = bib.get(k);
          return e ? citeLabel(e) : k;
        });
      return `(${labels.join("; ")})`;
    },
  ).replace(/\\textcite\{([^}]*)\}/g, (_all, keys: string) => {
    const labels = keys
      .split(",")
      .map((k) => k.trim())
      .map((k) => {
        const e = bib.get(k);
        return e ? citeLabel(e) : k;
      });
    return labels.join("; ");
  });
}

function inlineToRuns(raw: string, bib: Map<string, BibEntry>): Run[] {
  const text = replaceCitations(raw, bib);
  const runs: Run[] = [];
  const re = /\\(textbf|textit|emph)\{([^}]*)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      runs.push({ text: cleanInline(text.slice(last, m.index)) });
    }
    const styled = cleanInline(m[2]);
    if (m[1] === "textbf") runs.push({ text: styled, bold: true });
    else runs.push({ text: styled, italic: true });
    last = re.lastIndex;
  }
  if (last < text.length) {
    runs.push({ text: cleanInline(text.slice(last)) });
  }
  return runs.filter((r) => r.text.length > 0);
}

// ---- Math (display equation) ------------------------------------------------

function renderMath(latex: string): string {
  return latex
    .replace(/\\sum/g, "Σ")
    .replace(/\\prod/g, "Π")
    .replace(/\\int/g, "∫")
    .replace(/\\in/g, "∈")
    .replace(/\\mathcal\{([^}]*)\}/g, "$1")
    .replace(/\\mathbb\{([^}]*)\}/g, "$1")
    .replace(/\\log_2/g, "log₂")
    .replace(/\\log/g, "log")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\le/g, "≤")
    .replace(/\\ge/g, "≥")
    .replace(/\\approx/g, "≈")
    .replace(/\\infty/g, "∞")
    .replace(/_\{([^}]*)\}/g, "$1")
    .replace(/\^\{([^}]*)\}/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\\\\/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---- Document model ---------------------------------------------------------

type Block =
  | { type: "section"; num: string; title: string }
  | { type: "subsection"; title: string }
  | { type: "para"; text: string }
  | { type: "itemize"; items: string[] }
  | { type: "equation"; text: string };

export interface ParsedPaper {
  title: string;
  abstract: string;
  blocks: Block[];
  bib: Map<string, BibEntry>;
}

export function parseLatex(src: string): ParsedPaper {
  const bib = parseBib(src);

  const titleMatch = src.match(/\\title\{([\s\S]*?)\}/);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "Untitled";

  const absMatch = src.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/);
  const abstract = absMatch ? absMatch[1].trim() : "";

  // Body = from \maketitle (or after abstract) up to \printbibliography / \end{document}.
  let body = src;
  const startIdx = src.indexOf("\\end{abstract}");
  if (startIdx !== -1) body = src.slice(startIdx + "\\end{abstract}".length);
  const stop = body.search(/\\printbibliography|\\end\{document\}/);
  if (stop !== -1) body = body.slice(0, stop);

  // Pull environments out into placeholders so document order is preserved.
  const equations: string[] = [];
  body = body.replace(
    /\\begin\{equation\}([\s\S]*?)\\end\{equation\}/g,
    (_all, c: string) => {
      equations.push(c.trim());
      return `\n@@EQ${equations.length - 1}@@\n`;
    },
  );
  const lists: string[][] = [];
  body = body.replace(
    /\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g,
    (_all, c: string) => {
      const items = c
        .split(/\\item/)
        .map((s) => s.trim())
        .filter(Boolean);
      lists.push(items);
      return `\n@@IT${lists.length - 1}@@\n`;
    },
  );

  const blocks: Block[] = [];
  let sectionNum = 0;
  let subNum = 0;

  const marker = /\\section\{([^}]*)\}|\\subsection\{([^}]*)\}|@@EQ(\d+)@@|@@IT(\d+)@@/g;
  let last = 0;
  let m: RegExpExecArray | null;

  const flushParas = (chunk: string) => {
    const paras = chunk
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && !/^%/.test(p));
    for (const p of paras) blocks.push({ type: "para", text: p });
  };

  while ((m = marker.exec(body)) !== null) {
    if (m.index > last) flushParas(body.slice(last, m.index));
    if (m[1] !== undefined) {
      sectionNum += 1;
      subNum = 0;
      blocks.push({
        type: "section",
        num: String(sectionNum),
        title: m[1].replace(/\s+/g, " ").trim(),
      });
    } else if (m[2] !== undefined) {
      subNum += 1;
      blocks.push({ type: "subsection", title: m[2].replace(/\s+/g, " ").trim() });
    } else if (m[3] !== undefined) {
      blocks.push({ type: "equation", text: equations[Number(m[3])] });
    } else if (m[4] !== undefined) {
      blocks.push({ type: "itemize", items: lists[Number(m[4])] });
    }
    last = marker.lastIndex;
  }
  if (last < body.length) flushParas(body.slice(last));

  return { title, abstract, blocks, bib };
}

// ---- Layout helpers ---------------------------------------------------------

function contentWidth(doc: PDFKit.PDFDocument): number {
  return doc.page.width - MARGIN * 2;
}

function ensureSpace(doc: PDFKit.PDFDocument, needed: number): void {
  if (doc.y + needed > doc.page.height - MARGIN - 24) doc.addPage();
}

function writeRuns(
  doc: PDFKit.PDFDocument,
  runs: Run[],
  opts: { x?: number; width: number; align?: "left" | "justify"; lineGap?: number },
): void {
  if (runs.length === 0) return;
  runs.forEach((r, i) => {
    const font = r.bold ? SERIF_B : r.italic ? SERIF_I : SERIF;
    const continued = i < runs.length - 1;
    doc.font(font).fontSize(10.5).fillColor(INK);
    if (i === 0) {
      doc.text(r.text, opts.x ?? MARGIN, doc.y, {
        width: opts.width,
        align: opts.align ?? "left",
        lineGap: opts.lineGap ?? 2.2,
        continued,
      });
    } else {
      doc.text(r.text, {
        width: opts.width,
        align: opts.align ?? "left",
        lineGap: opts.lineGap ?? 2.2,
        continued,
      });
    }
  });
}

// ---- Public render ----------------------------------------------------------

export interface RenderOptions {
  author?: string;
  orcid?: string;
  affiliation?: string;
  dateStr?: string;
  banner?: string;
}

export function renderLatexPaperPdf(
  src: string,
  options: RenderOptions = {},
): Promise<Buffer> {
  const parsed = parseLatex(src);
  const doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));

  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  const cw = contentWidth(doc);
  const dateStr =
    options.dateStr ??
    new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  const author = options.author ?? "";
  const banner = options.banner ?? "PREPRINT";

  // Title block
  doc
    .font(SANS)
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(banner, MARGIN, MARGIN, {
      width: cw,
      align: "center",
      characterSpacing: 1.2,
    });
  doc.moveDown(0.9);
  doc
    .font(SERIF_B)
    .fontSize(19)
    .fillColor(INK)
    .text(parsed.title, MARGIN, doc.y, { width: cw, align: "center", lineGap: 1 });
  doc.moveDown(0.6);
  if (author) {
    doc
      .font(SERIF)
      .fontSize(11.5)
      .fillColor(INK)
      .text(author + (options.orcid ? `  (ORCID ${options.orcid})` : ""), MARGIN, doc.y, {
        width: cw,
        align: "center",
      });
  }
  if (options.affiliation) {
    doc.moveDown(0.15);
    doc
      .font(SERIF_I)
      .fontSize(10)
      .fillColor(MUTED)
      .text(options.affiliation, MARGIN, doc.y, { width: cw, align: "center" });
  }
  doc.moveDown(0.2);
  doc
    .font(SERIF)
    .fontSize(9.5)
    .fillColor(MUTED)
    .text(dateStr, MARGIN, doc.y, { width: cw, align: "center" });
  doc.moveDown(0.9);
  doc.rect(MARGIN, doc.y, cw, 0.8).fillColor(RULE).fill();
  doc.moveDown(0.7);

  // Abstract
  if (parsed.abstract) {
    const inset = 26;
    const w = cw - inset * 2;
    doc.font(SERIF_B).fontSize(10).fillColor(HEAD).text("Abstract", MARGIN + inset, doc.y, { width: w });
    doc.moveDown(0.2);
    writeRuns(doc, inlineToRuns(parsed.abstract, parsed.bib), {
      x: MARGIN + inset,
      width: w,
      align: "justify",
    });
    doc.moveDown(0.6);
    doc.rect(MARGIN, doc.y, cw, 0.8).fillColor(RULE).fill();
    doc.moveDown(0.7);
  }

  // Body blocks
  for (const block of parsed.blocks) {
    if (block.type === "section") {
      ensureSpace(doc, 40);
      doc.moveDown(0.6);
      doc
        .font(SERIF_B)
        .fontSize(12.5)
        .fillColor(HEAD)
        .text(`${block.num}  ${block.title}`, MARGIN, doc.y);
      doc.moveDown(0.25);
    } else if (block.type === "subsection") {
      ensureSpace(doc, 28);
      doc.moveDown(0.25);
      doc.font(SERIF_I).fontSize(11).fillColor(HEAD).text(block.title, MARGIN, doc.y);
      doc.moveDown(0.1);
    } else if (block.type === "para") {
      ensureSpace(doc, 32);
      writeRuns(doc, inlineToRuns(block.text, parsed.bib), {
        width: cw,
        align: "justify",
      });
      doc.moveDown(0.45);
    } else if (block.type === "itemize") {
      doc.moveDown(0.1);
      for (const item of block.items) {
        ensureSpace(doc, 22);
        const bulletX = MARGIN + 12;
        const textW = cw - 24;
        doc.font(SERIF).fontSize(10.5).fillColor(INK).text("•", MARGIN, doc.y, {
          width: 12,
          continued: false,
        });
        doc.moveUp(1);
        // Render the item text indented next to the bullet.
        const runs = inlineToRuns(item, parsed.bib);
        runs.forEach((r, i) => {
          const font = r.bold ? SERIF_B : r.italic ? SERIF_I : SERIF;
          const continued = i < runs.length - 1;
          doc.font(font).fontSize(10.5).fillColor(INK);
          if (i === 0) {
            doc.text(r.text, bulletX, doc.y, {
              width: textW,
              align: "left",
              lineGap: 2,
              continued,
            });
          } else {
            doc.text(r.text, { width: textW, align: "left", lineGap: 2, continued });
          }
        });
        doc.moveDown(0.2);
      }
      doc.moveDown(0.3);
    } else if (block.type === "equation") {
      ensureSpace(doc, 30);
      doc.moveDown(0.2);
      doc
        .font(SERIF_I)
        .fontSize(11.5)
        .fillColor(INK)
        .text(renderMath(block.text), MARGIN, doc.y, { width: cw, align: "center" });
      doc.moveDown(0.4);
    }
  }

  // References
  if (parsed.bib.size > 0) {
    ensureSpace(doc, 60);
    doc.moveDown(0.6);
    doc.font(SERIF_B).fontSize(12.5).fillColor(HEAD).text("References", MARGIN, doc.y);
    doc.moveDown(0.3);
    const entries = Array.from(parsed.bib.values()).sort((a, b) => {
      const sa = surnames(a.author)[0] ?? "";
      const sb = surnames(b.author)[0] ?? "";
      return sa.localeCompare(sb);
    });
    for (const e of entries) {
      ensureSpace(doc, 26);
      doc
        .font(SERIF)
        .fontSize(9.5)
        .fillColor(INK)
        .text(formatReference(e), MARGIN + 18, doc.y, {
          width: cw - 18,
          align: "left",
          lineGap: 1.5,
          indent: -18,
        });
      doc.moveDown(0.3);
    }
  }

  doc.end();
  return done;
}
