// Offer as CSV: semicolon separated, German number format, UTF-8 BOM so Excel opens it cleanly.
import type { Offer } from "./types";

const de = (n: number, d = 2) => n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });
const cell = (v: string | number) => {
  const s = typeof v === "number" ? de(v) : v;
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const KIND: Record<string, string> = { normal: "", lumpSum: "Pauschal", hourly: "Stundenlohn", provisional: "Bedarfsposition" };

export function offerToCsv(o: Offer): string {
  const head = [
    "OZ", "Los", "Kurztext", "Menge", "Einheit", "Art", "EP Lohn", "EP Stoffe", "Einheitspreis", "Gesamtpreis",
    "In Summe", "Fabrikat", "Typ", "Artikel (Lieferant:Nr x Menge)", "Material EK netto je Einheit", "Montage Min. je Einheit", "Konfidenz", "Freigabe", "Hinweise",
  ];
  const rows = o.positions.map((p) => [
    p.oz, p.lot, p.shortText, de(p.qty, 3), p.unit, KIND[p.kind], p.upLabor, p.upMaterial, p.unitPrice, p.totalPrice,
    p.inTotal ? "ja" : "nein", p.match.manufacturer, p.match.type,
    p.match.components.map((c) => `${c.supplier}:${c.articleNo} x ${de(c.qtyPerUnit, 3)}`).join(" + "),
    p.materialNetCost, de(p.match.laborMinutes, 0), p.match.confidence, { approved: "freigegeben", edited: "bearbeitet + freigegeben", open: "offen" }[p.review ?? "open"], [...p.flags, p.match.note].filter(Boolean).join(" | "),
  ]);
  const sum = [
    [],
    ...o.lotTotals.map((l) => ["", "", `Summe ${l.label}`, "", "", "", "", "", "", l.net]),
    ["", "", "Angebotssumme netto", "", "", "", "", "", "", o.net],
    ["", "", "zzgl. 19 % USt.", "", "", "", "", "", "", o.vat],
    ["", "", "Angebotssumme brutto", "", "", "", "", "", "", o.gross],
  ];
  return "\uFEFF" + [head, ...rows, ...sum].map((r) => r.map((v) => cell(v as string | number)).join(";")).join("\r\n") + "\r\n";
}
