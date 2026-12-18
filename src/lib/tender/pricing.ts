// Turns matches into unit prices split into Lohn and Stoffe, plus offer totals.
import { netWithCopper } from "./datanorm";
import type { Article, MatchResult, Offer, Position, PricedPosition, PricingSettings, TenderInfo } from "./types";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const VAT_RATE = 0.19;

export const DEFAULT_SETTINGS: PricingSettings = {
  hourlyRate: 65,
  materialMarkupPct: 20,
  copperEurPerKg: 9.5,
  selectedLots: [],
  company: {
    name: "Musterbetrieb Elektro & SHK GmbH",
    street: "Handwerkerstraße 1",
    city: "10115 Berlin",
    phone: "030 123456-0",
    email: "angebote@musterbetrieb.de",
  },
  validityDays: 60,
};

/** Hourly positions: Meister costs more, Helfer less than the base (Facharbeiter) rate. */
function hourlyRateFor(p: Position, base: number) {
  const t = `${p.shortText} ${p.longText}`.toLowerCase();
  if (t.includes("meister")) return base * 1.25;
  if (t.includes("helfer")) return base * 0.8;
  return base;
}

export function pricePosition(
  p: Position,
  m: MatchResult,
  s: PricingSettings,
  articles: Map<string, Article>,
): PricedPosition {
  const flags: string[] = [];
  let materialNet = 0;
  for (const c of m.components) {
    const a = articles.get(`${c.supplier}:${c.articleNo}`);
    if (!a) {
      flags.push(`Artikel ${c.articleNo} nicht im Katalog`);
      continue;
    }
    materialNet += netWithCopper(a, s.copperEurPerKg) * c.qtyPerUnit;
  }
  if (!m.components.length) materialNet = m.estimatedMaterial ?? 0;

  let upLabor: number;
  if (p.kind === "hourly") {
    upLabor = r2(hourlyRateFor(p, s.hourlyRate));
    materialNet = 0;
  } else {
    upLabor = r2((m.laborMinutes / 60) * s.hourlyRate);
  }
  const upMaterial = r2(materialNet * (1 + s.materialMarkupPct / 100));
  const unitPrice = r2(upLabor + upMaterial);

  if (!m.components.length && p.kind === "normal" && (m.estimatedMaterial ?? 0) > 0) flags.push("Materialpreis geschätzt");
  if (m.confidence === "low") flags.push("Unsichere Zuordnung");
  if (p.bidderFields.length && (!m.manufacturer || !m.type)) flags.push("Bieterangabe fehlt");
  if (unitPrice === 0) flags.push("Preis 0");
  if (p.kind === "provisional") flags.push("Bedarfsposition");

  return {
    ...p,
    match: m,
    upLabor,
    upMaterial,
    unitPrice,
    totalPrice: r2(unitPrice * p.qty),
    inTotal: p.kind !== "provisional",
    materialNetCost: r2(materialNet),
    flags,
  };
}

export function buildOffer(
  tender: TenderInfo,
  lots: { id: string; label: string }[],
  positions: PricedPosition[],
  settings: PricingSettings,
): Offer {
  const selected = positions.filter((p) => !settings.selectedLots.length || settings.selectedLots.includes(p.lot));
  const lotTotals = lots
    .filter((l) => selected.some((p) => p.lot === l.id))
    .map((l) => ({
      lot: l.id,
      label: l.label,
      net: r2(selected.filter((p) => p.lot === l.id && p.inTotal).reduce((s, p) => s + p.totalPrice, 0)),
    }));
  const net = r2(lotTotals.reduce((s, l) => s + l.net, 0));
  const vat = r2(net * VAT_RATE);
  return { tender, settings, positions: selected, lotTotals, net, vat, gross: r2(net + vat), createdAt: new Date().toISOString() };
}
