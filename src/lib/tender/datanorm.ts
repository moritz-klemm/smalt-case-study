// Datanorm 5 parser: DATANORM.001 (A + Z records) and DATPREIS.001 (P records).
import { decodeCp850 } from "./cp850";
import type { Article } from "./types";

const lines = (s: string) => s.split(/\r?\n/).filter(Boolean);
const cents = (s: string | undefined) => (s ? Number(s) / 100 : 0);

export function parseDatanorm(supplier: string, datanorm: Uint8Array, datpreis?: Uint8Array): Article[] {
  const byNo = new Map<string, Article>();
  // Raw cent prices are per price unit; keep them until we know the price unit.
  const rawList = new Map<string, number>();

  for (const line of lines(decodeCp850(datanorm))) {
    const f = line.split(";");
    if (f[0] === "A") {
      const priceUnit = Number(f[7]) || 1;
      const a: Article = {
        supplier,
        articleNo: f[2],
        text1: f[3] ?? "",
        text2: f[4] ?? "",
        unit: f[5] ?? "",
        priceUnit,
        listPrice: cents(f[8]) / priceUnit,
        netPrice: 0,
        discountGroup: f[9] ?? "",
        productGroup: f[10] ?? "",
        matchCode: f[12] ?? "",
        manufacturerNo: f[16] ?? "",
        manufacturer: f[17] ?? "",
        ean: f[18] ?? "",
        copperKg: 0,
        copperBase: 0,
      };
      byNo.set(a.articleNo, a);
      rawList.set(a.articleNo, Number(f[8]) || 0);
    } else if (f[0] === "Z" && f[5] === "CU") {
      // Z;N;<article>;<seq>;3;<metal>;2;<price unit>;<base>;<divisor>;<weight>;<reference>;
      const a = byNo.get(f[2]);
      if (!a) continue;
      const pu = Number(f[7]) || 1;
      const base = Number(f[8]) || 0; // cents per 100 kg
      const divisor = Number(f[9]) || 1;
      const weight = Number(f[10]) || 0;
      const reference = Number(f[11]) || 0;
      a.copperKg = (weight * reference) / (divisor * 10000 * pu);
      a.copperBase = base / 100 / 100; // EUR per kg
    }
  }

  if (datpreis) {
    for (const line of lines(decodeCp850(datpreis))) {
      const f = line.split(";");
      if (f[0] !== "P") continue;
      const a = byNo.get(f[1]);
      if (!a) continue;
      const eur = cents(f[4]) / a.priceUnit;
      if (f[2] === "2") a.netPrice = eur;
      else if (f[2] === "1") a.listPrice = eur;
    }
  }
  for (const a of byNo.values()) if (!a.netPrice) a.netPrice = a.listPrice; // no net price: fall back to list
  return [...byNo.values()];
}

/** Net purchase price per unit including the copper surcharge above the base. */
export function netWithCopper(a: Article, copperEurPerKg: number): number {
  if (!a.copperKg) return a.netPrice;
  return a.netPrice + a.copperKg * Math.max(0, copperEurPerKg - a.copperBase);
}
