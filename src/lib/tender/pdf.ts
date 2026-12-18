// Offer as PDF (A4, German "Angebot" layout) built with pdf-lib.
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Offer, PricedPosition } from "./types";

const A4: [number, number] = [595.28, 841.89];
const M = 50; // margin
const eur = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const qty = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 3 });
const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("de-DE") : "");
const GREY = rgb(0.4, 0.4, 0.42);
const LINE = rgb(0.82, 0.82, 0.85);

// Standard fonts use WinAnsi; replace what it cannot encode.
const safe = (s: string) =>
  s.replace(/[\u2264]/g, "<=").replace(/[\u2265]/g, ">=").replace(/[\u2009\u202F]/g, " ").replace(/[^\x20-\x7E\xA0-\xFF€–—‘’“”„•…²³]/g, "?");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export async function offerToPdf(o: Offer): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(`Angebot ${o.tender.projectName}`);
  doc.setAuthor(o.settings.company.name);

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - M;
  const W = A4[0] - 2 * M;
  const t = (s: string, x: number, yy: number, size = 9, f = font, color = rgb(0, 0, 0)) =>
    page.drawText(safe(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 9, f = font) => t(s, xr - f.widthOfTextAtSize(safe(s), size), yy, size, f);

  // Columns: OZ | Text | Menge | EH | EP | GP
  const col = { oz: M, text: M + 62, qty: M + 330, unit: M + 336, ep: M + 425, gp: M + W };
  const textW = 260;

  const tableHeader = () => {
    t("OZ", col.oz, y, 8, bold);
    t("Leistung", col.text, y, 8, bold);
    right("Menge", col.qty, y, 8, bold);
    t("EH", col.unit, y, 8, bold);
    right("EP (Lohn / Stoffe)", col.ep, y, 8, bold);
    right("Gesamtpreis", col.gp, y, 8, bold);
    y -= 5;
    page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 0.6, color: LINE });
    y -= 12;
  };
  const ensure = (h: number, header = true) => {
    if (y - h > M + 20) return;
    page = doc.addPage(A4);
    y = A4[1] - M;
    if (header) tableHeader();
  };

  // Letterhead
  const c = o.settings.company;
  t(c.name, M, y, 14, bold);
  right(`${c.street} · ${c.city}`, M + W, y + 2, 8);
  right(`${c.phone} · ${c.email}`, M + W, y - 9, 8);
  y -= 50;
  t(`${c.name} · ${c.street} · ${c.city}`, M, y, 6.5, font, GREY);
  y -= 14;
  for (const l of wrap(o.tender.client, font, 10, 250)) {
    t(l, M, y, 10);
    y -= 13;
  }
  y -= 24;

  t("Angebot", M, y, 18, bold);
  y -= 22;
  const meta: [string, string][] = [
    ["Bauvorhaben", o.tender.projectName],
    ["Vergabenummer", o.tender.projectId],
    ["Angebotsdatum", date(o.createdAt)],
    ["Bindefrist", `${o.settings.validityDays} Tage ab Submission`],
    ["Submission", [date(o.tender.submissionDate), o.tender.submissionPlace].filter(Boolean).join(", ")],
    ["Ausführung", [date(o.tender.constructionStart), date(o.tender.constructionEnd)].filter(Boolean).join(" bis ")],
    ["Angebotene Lose", o.lotTotals.map((l) => l.label).join("; ")],
  ];
  for (const [k, v] of meta) {
    if (!v) continue;
    t(k, M, y, 9, bold);
    const lines = wrap(v, font, 9, W - 110);
    lines.forEach((l, i) => t(l, M + 110, y - i * 11, 9));
    y -= 11 * lines.length + 2;
  }
  y -= 10;
  for (const l of wrap(
    "Sehr geehrte Damen und Herren, auf Grundlage Ihres Leistungsverzeichnisses bieten wir die nachstehenden Leistungen zu den genannten Einheitspreisen an. Die Einheitspreise sind gemäß Vorbemerkung in Lohn- und Stoffanteil aufgegliedert. Bedarfspositionen sind bepreist, aber nicht in der Angebotssumme enthalten.",
    font, 9, W,
  )) {
    t(l, M, y, 9);
    y -= 12;
  }
  y -= 12;

  // Positions, grouped by lot
  tableHeader();
  for (const lot of o.lotTotals) {
    ensure(40);
    t(lot.label, M, y, 10, bold);
    y -= 16;
    let group = "";
    for (const p of o.positions.filter((x) => x.lot === lot.lot)) {
      if (p.group !== group) {
        group = p.group;
        ensure(30);
        t(group, col.text, y, 8.5, bold, GREY);
        y -= 13;
      }
      drawPosition(p);
    }
    ensure(24);
    page.drawLine({ start: { x: col.text, y: y + 6 }, end: { x: M + W, y: y + 6 }, thickness: 0.4, color: LINE });
    t(`Summe ${lot.label}`, col.text, y - 4, 9, bold);
    right(eur(lot.net), col.gp, y - 4, 9, bold);
    y -= 26;
  }

  function drawPosition(p: PricedPosition) {
    const textLines = wrap(p.shortText, bold, 8.5, textW);
    const detail = [
      ...(p.bidderFields.length ? [`Fabrikat: ${p.match.manufacturer || "-"}   Typ: ${p.match.type || "-"}`] : []),
      ...(p.kind === "provisional" ? ["Bedarfsposition – nicht in der Summe"] : []),
      ...(p.kind === "hourly" ? ["Stundenlohnarbeiten"] : []),
    ].flatMap((d) => wrap(d, font, 7.5, textW));
    const h = textLines.length * 11 + detail.length * 9.5 + 6;
    ensure(h);
    t(p.oz, col.oz, y, 8.5);
    textLines.forEach((l, i) => t(l, col.text, y - i * 11, 8.5, bold));
    right(qty(p.qty), col.qty, y, 8.5);
    t(p.unit, col.unit, y, 8.5);
    right(eur(p.unitPrice), col.ep, y, 8.5);
    right(`${eur(p.upLabor)} / ${eur(p.upMaterial)}`, col.ep, y - 10, 6.5, font);
    const gp = p.inTotal ? eur(p.totalPrice) : `(${eur(p.totalPrice)})`;
    right(gp, col.gp, y, 8.5);
    let yy = y - textLines.length * 11;
    for (const d of detail) {
      t(d, col.text, yy + 1, 7.5, font, GREY);
      yy -= 9.5;
    }
    y -= h;
  }

  // Summary
  ensure(120, false);
  y -= 6;
  page.drawLine({ start: { x: M + W - 220, y: y + 10 }, end: { x: M + W, y: y + 10 }, thickness: 0.8, color: rgb(0, 0, 0) });
  const sumRow = (k: string, v: number, f = font) => {
    t(k, M + W - 220, y, 10, f);
    right(eur(v), M + W, y, 10, f);
    y -= 15;
  };
  for (const l of o.lotTotals) sumRow(l.label.replace(/\s*\(.*\)$/, ""), l.net);
  sumRow("Angebotssumme netto", o.net, bold);
  sumRow("zzgl. 19 % USt.", o.vat);
  sumRow("Angebotssumme brutto", o.gross, bold);
  y -= 20;
  ensure(60, false);
  for (const l of wrap(
    `Wir erkennen die Vorbemerkungen des Leistungsverzeichnisses an. Mit freundlichen Grüßen\n\n${c.name}`,
    font, 9, W,
  )) {
    t(l, M, y, 9);
    y -= 12;
  }

  // Page numbers (+ draft watermark while not every position is approved)
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    if (o.draft) {
      pg.drawText("ENTWURF", { x: 120, y: 260, size: 110, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.12, rotate: degrees(40) });
      pg.drawText("ENTWURF – nicht alle Positionen freigegeben", { x: M, y: 25, size: 7, font: bold, color: rgb(0.7, 0.1, 0.1) });
    }
    const label = `${o.tender.projectId} · Seite ${i + 1} von ${pages.length}`;
    pg.drawText(label, { x: A4[0] - M - font.widthOfTextAtSize(label, 7), y: 25, size: 7, font, color: GREY });
  });
  return doc.save();
}
