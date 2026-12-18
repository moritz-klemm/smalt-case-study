// Loads the two wholesaler catalogues from the public Smalt bucket (cached per server process).
import { parseDatanorm } from "./datanorm";
import { CatalogIndex } from "./search";
import type { Article } from "./types";

export const BUCKET = "https://storage.googleapis.com/smalt-interview-datanorm";
export const SUPPLIERS = [
  { code: "UNI_ELEKTRO", name: "UNI ELEKTRO Fachgroßhandel" },
  { code: "GUT", name: "G.U.T. (Heizung/Sanitär)" },
];

async function bytes(url: string) {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}): ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

let cached: Promise<{ index: CatalogIndex; byKey: Map<string, Article> }> | null = null;

export function loadCatalog() {
  cached ??= (async () => {
    const lists = await Promise.all(
      SUPPLIERS.map(async ({ code }) => {
        const [a, p] = await Promise.all([
          bytes(`${BUCKET}/datanorm/${code}/DATANORM.001`),
          bytes(`${BUCKET}/datanorm/${code}/DATPREIS.001`),
        ]);
        return parseDatanorm(code, a, p);
      }),
    );
    const all = lists.flat();
    return { index: new CatalogIndex(all), byKey: new Map(all.map((a) => [`${a.supplier}:${a.articleNo}`, a])) };
  })().catch((e) => {
    cached = null;
    throw e;
  });
  return cached;
}

export async function loadSampleTender() {
  const res = await fetch(`${BUCKET}/grundschule-am-park.X83`, { cache: "force-cache" });
  if (!res.ok) throw new Error(`Beispiel-Ausschreibung nicht ladbar (${res.status})`);
  return res.text();
}
