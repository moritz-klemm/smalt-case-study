// Bid file (GAEB DA XML X84): the original X83 with unit prices, price components and
// bidder fields filled in. Editing the source XML keeps every text byte-identical.
import type { Offer } from "./types";

const num = (n: number, d: number) => n.toFixed(d);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function offerToX84(x83: string, o: Offer): string {
  const byId = new Map(o.positions.map((p) => [p.id, p]));
  let xml = x83
    .replace(/http:\/\/www\.gaeb\.de\/GAEB_DA_XML\/DA83\/(\d\.\d)/g, "http://www.gaeb.de/GAEB_DA_XML/DA84/$1")
    .replace(/<DP>83<\/DP>/, "<DP>84</DP>");

  xml = xml.replace(/<Item\b[^>]*\bID="([^"]+)"[^>]*>[\s\S]*?<\/Item>/g, (item, id: string) => {
    const p = byId.get(id);
    if (!p) return item; // lot not offered: leave unpriced
    const indent = (item.match(/\n(\s*)<Description>/) ?? [, "        "])[1];
    const prices =
      `<UP>${num(p.unitPrice, 2)}</UP>\n${indent}<UPComp1>${num(p.upLabor, 2)}</UPComp1>\n${indent}<UPComp2>${num(p.upMaterial, 2)}</UPComp2>\n` +
      (p.inTotal ? `${indent}<IT>${num(p.totalPrice, 2)}</IT>\n` : "") +
      `${indent}<Description>`;
    let out = item.replace(/<Description>/, prices);
    // Bidder fields: Fabrikat/Hersteller -> manufacturer, Typ -> type
    out = out.replace(
      /(<TextComplement[^>]*Kind="Bidder"[^>]*>\s*<ComplCaption>([^<]*)<\/ComplCaption>\s*<ComplBody>\s*<span>)(<\/span>)/g,
      (_m, open: string, caption: string, close: string) => {
        const c = caption.toLowerCase();
        const v = c.startsWith("typ") ? p.match.type : c.startsWith("fabrikat") || c.startsWith("hersteller") ? p.match.manufacturer : "";
        return open + esc(v) + close;
      },
    );
    return out;
  });
  return xml;
}
