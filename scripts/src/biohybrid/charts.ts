// Vector charts for the BioHybridEval report, drawn directly with PDFKit
// (standard WinAnsi fonts: keep all labels ASCII).

type Doc = PDFKit.PDFDocument;

export const GROUP_COLOR = { A: "#1f4e99", B: "#b5651d" } as const;
const AXIS = "#8a929c", GRID = "#e3e7ec", TXT = "#111418", MUTED = "#5b6470";
const SANS = "Helvetica", SANS_B = "Helvetica-Bold";

export interface ChartRow {
  label: string;
  group: "A" | "B";
  overall: number;
  rep: number;
  func: number;
  dims: number[];
}

function caption(doc: Doc, x: number, w: number, title: string, text: string) {
  doc.font(SANS_B).fontSize(8.6).fillColor(TXT).text(title + " ", x, doc.y, { width: w, continued: true })
    .font(SANS).fillColor(MUTED).text(text, { width: w, lineGap: 1 });
  doc.fillColor(TXT);
  doc.moveDown(0.8);
}

/** Ranked dot-and-bar chart: bar = overall, circle = reproducibility, diamond = function. */
export function ratingsChart(doc: Doc, x: number, w: number, groups: { title: string; rows: ChartRow[] }[], figTitle: string, figText: string) {
  const labelW = 170, rowH = 12.5, headH = 15, axisH = 22;
  const plotX = x + labelW, plotW = w - labelW - 30;
  const total = groups.reduce((a, g) => a + headH + g.rows.length * rowH, 0) + axisH + 18;
  let y = doc.y;
  const sx = (v: number) => plotX + (v / 100) * plotW;

  // legend
  doc.font(SANS).fontSize(7.6);
  let lx = plotX;
  const legend = (draw: (cx: number, cy: number) => void, label: string) => {
    draw(lx + 5, y + 4); doc.fillColor(TXT).text(label, lx + 13, y, { lineBreak: false }); lx += 13 + doc.widthOfString(label) + 14;
  };
  legend((cx, cy) => doc.rect(cx - 5, cy - 3, 10, 6).fill("#9aa7b8"), "Overall");
  legend((cx, cy) => doc.circle(cx, cy, 2.8).lineWidth(1).fillAndStroke("#ffffff", TXT), "Reproducibility (dims 1-6)");
  legend((cx, cy) => doc.polygon([cx, cy - 3.4], [cx + 3.4, cy], [cx, cy + 3.4], [cx - 3.4, cy]).fill(TXT), "Function (dim 7)");
  y += 14;
  const top = y;

  // grid
  for (let t = 0; t <= 100; t += 20) {
    doc.moveTo(sx(t), top).lineTo(sx(t), top + total - axisH - 18).strokeColor(GRID).lineWidth(0.6).stroke();
  }
  // non-applicable band for function (45-55)
  doc.rect(sx(45), top, sx(55) - sx(45), total - axisH - 18).fillOpacity(0.35).fill("#f3e9c6").fillOpacity(1);

  for (const g of groups) {
    const color = GROUP_COLOR[g.rows[0]?.group ?? "A"];
    doc.font(SANS_B).fontSize(7.8).fillColor(color).text(g.title, x, y + 4, { width: w, lineBreak: false });
    y += headH;
    for (const r of g.rows) {
      const cy = y + rowH / 2;
      doc.font(SANS).fontSize(7.2).fillColor(TXT).text(r.label, x, cy - 3.6, { width: labelW - 6, height: 9, ellipsis: true, lineBreak: false });
      doc.rect(plotX, cy - 3.2, sx(r.overall) - plotX, 6.4).fillOpacity(0.55).fill(color).fillOpacity(1);
      doc.font(SANS_B).fontSize(6.8).fillColor(color).text(r.overall.toFixed(1), plotX + plotW + 2, cy - 3.4, { width: 22, align: "right", lineBreak: false });
      doc.circle(sx(r.rep), cy, 2.8).lineWidth(1).fillAndStroke("#ffffff", TXT);
      const fx = sx(r.func);
      doc.polygon([fx, cy - 3.4], [fx + 3.4, cy], [fx, cy + 3.4], [fx - 3.4, cy]).fill(TXT);
      y += rowH;
    }
  }
  // axis
  doc.moveTo(plotX, y + 2).lineTo(plotX + plotW, y + 2).strokeColor(AXIS).lineWidth(0.8).stroke();
  doc.font(SANS).fontSize(7).fillColor(MUTED);
  for (let t = 0; t <= 100; t += 20) doc.text(String(t), sx(t) - 8, y + 5, { width: 16, align: "center", lineBreak: false });
  doc.text("Rating (0-100); shaded band 45-55 = function non-applicable or unquantified", plotX, y + 15, { width: plotW, align: "center", lineBreak: false });
  doc.x = x; doc.y = y + 30;
  caption(doc, x, w, figTitle, figText);
}

function heatColor(v: number): string {
  // white (0) -> deep blue (100)
  const t = Math.max(0, Math.min(1, v / 100));
  const a = [247, 250, 253], b = [16, 58, 120];
  const c = a.map((ai, i) => Math.round(ai + (b[i] - ai) * t));
  return `#${c.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** Subjects x dimensions heatmap with the value printed in each cell. */
export function dimensionHeatmap(doc: Doc, x: number, w: number, rows: ChartRow[], cols: string[], figTitle: string, figText: string) {
  const labelW = 170, rowH = 12.5, headH = 24;
  const cellW = (w - labelW) / cols.length;
  let y = doc.y;
  doc.font(SANS_B).fontSize(7.2).fillColor(TXT);
  cols.forEach((c, i) => doc.text(c, x + labelW + i * cellW, y + 6, { width: cellW, align: "center", lineBreak: false }));
  y += headH - 6;
  let prev: "A" | "B" | null = null;
  for (const r of rows) {
    if (prev && prev !== r.group) {
      doc.moveTo(x, y + 1).lineTo(x + w, y + 1).strokeColor(TXT).lineWidth(1).stroke();
      y += 3;
    }
    prev = r.group;
    doc.rect(x, y + 2, 3, rowH - 4).fill(GROUP_COLOR[r.group]);
    doc.font(SANS).fontSize(7.2).fillColor(TXT).text(r.label, x + 7, y + 2.6, { width: labelW - 12, height: 9, ellipsis: true, lineBreak: false });
    r.dims.forEach((v, i) => {
      const cx = x + labelW + i * cellW;
      doc.rect(cx + 0.5, y + 0.5, cellW - 1, rowH - 1).fill(heatColor(v));
      doc.font(SANS).fontSize(7).fillColor(v >= 55 ? "#ffffff" : TXT).text(String(v), cx, y + 3, { width: cellW, align: "center", lineBreak: false });
    });
    y += rowH;
  }
  // colour scale
  y += 6;
  const sW = 160, sx0 = x + labelW;
  for (let i = 0; i < 40; i++) doc.rect(sx0 + (i * sW) / 40, y, sW / 40 + 0.3, 6).fill(heatColor((i / 39) * 100));
  doc.font(SANS).fontSize(6.8).fillColor(MUTED).text("0", sx0 - 8, y, { lineBreak: false }).text("100", sx0 + sW + 3, y, { lineBreak: false });
  doc.x = x; doc.y = y + 16;
  caption(doc, x, w, figTitle, figText);
}

/** Scatter of per-subject mean overall: production scorer (x) vs second-vendor model (y). */
export function crossModelScatter(
  doc: Doc, x: number, w: number,
  pts: { label: string; group: "A" | "B"; px: number; py: number }[],
  xLabel: string, yLabel: string, figTitle: string, figText: string,
) {
  const size = 230, padL = 34, padB = 28;
  const ox = x + (w - size - padL) / 2 + padL, oy = doc.y + 6;
  const lo = 20, hi = 90;
  const s = (v: number) => ((v - lo) / (hi - lo)) * size;
  const X = (v: number) => ox + s(v), Y = (v: number) => oy + size - s(v);
  doc.rect(ox, oy, size, size).lineWidth(0.6).strokeColor(AXIS).stroke();
  doc.font(SANS).fontSize(7).fillColor(MUTED);
  for (let t = lo; t <= hi; t += 10) {
    doc.moveTo(X(t), oy).lineTo(X(t), oy + size).moveTo(ox, Y(t)).lineTo(ox + size, Y(t)).strokeColor(GRID).lineWidth(0.5).stroke();
    doc.text(String(t), X(t) - 8, oy + size + 4, { width: 16, align: "center", lineBreak: false });
    doc.text(String(t), ox - 20, Y(t) - 3, { width: 16, align: "right", lineBreak: false });
  }
  doc.moveTo(X(lo), Y(lo)).lineTo(X(hi), Y(hi)).dash(3, { space: 3 }).strokeColor(AXIS).lineWidth(0.8).stroke().undash();
  doc.font(SANS).fontSize(6.8).fillColor(MUTED).text("equal ratings", X(72), Y(66), { lineBreak: false });
  for (const p of pts) {
    doc.circle(X(p.px), Y(p.py), 3.4).fill(GROUP_COLOR[p.group]);
    const crowded = pts.some((q) => q !== p && q.px < p.px && p.px - q.px < 8 && Math.abs(q.py - p.py) < 4);
    const hasRightNeighbour = pts.some((q) => q !== p && q.px > p.px && q.px - p.px < 8 && Math.abs(q.py - p.py) < 4);
    doc.font(SANS).fontSize(6.8).fillColor(TXT);
    if (hasRightNeighbour) doc.text(p.label, X(p.px) - 5 - 90, Y(p.py) - 3.5, { width: 90, align: "right", lineBreak: false });
    else doc.text(p.label, X(p.px) + 5, Y(p.py) + (crowded ? 4 : -3.5), { lineBreak: false });
  }
  doc.font(SANS).fontSize(7.6).fillColor(TXT).text(xLabel, ox, oy + size + 14, { width: size, align: "center", lineBreak: false });
  doc.save().rotate(-90, { origin: [ox - 28, oy + size / 2] })
    .text(yLabel, ox - 28 - size / 2, oy + size / 2 - 4, { width: size, align: "center", lineBreak: false }).restore();
  // group key
  doc.circle(ox + 8, oy + 8, 3).fill(GROUP_COLOR.A); doc.fillColor(TXT).text("Group A", ox + 14, oy + 5, { lineBreak: false });
  doc.circle(ox + 8, oy + 19, 3).fill(GROUP_COLOR.B); doc.fillColor(TXT).text("Group B", ox + 14, oy + 16, { lineBreak: false });
  doc.x = x; doc.y = oy + size + padB;
  caption(doc, x, w, figTitle, figText);
}
