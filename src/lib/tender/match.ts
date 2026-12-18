// Matching: for each tender position, pick catalogue article(s), estimate labour time and
// fill the bidder fields (Fabrikat/Typ). BM25 narrows the catalogue; Claude decides.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { loadCatalog } from "./catalog";
import { netWithCopper } from "./datanorm";
import { positionQuery, suppliersForLot, type CatalogIndex } from "./search";
import type { Article, MatchResult, Position } from "./types";

const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const MODEL = "claude-opus-5-5";
const CANDIDATES = 30;

// Step 1: Claude rewrites each LV text into short wholesale-catalogue search queries
// (abbreviations like "LS-Schalter B10 1P", "FI 4P 40A 30mA"), which BM25 then runs.
const QuerySchema = z.object({
  queries: z.array(
    z.object({
      positionId: z.string(),
      searches: z.array(z.string()).describe("2 bis 4 kurze Katalog-Suchanfragen"),
    }),
  ),
});

const QUERY_SYSTEM = `Du formulierst Suchanfragen für einen deutschen Elektro- und SHK-Großhandelskatalog (Datanorm-Kurztexte).
Katalogtexte sind kurz und abgekürzt, z.B. "LS-Schalter 1-pol B10A", "FI-SCHALTER 4P 40A 30MA", "NYM-J 3X1,5 grau Ring 100 m",
"Kunststoffrohr M25", "Pressfitting Bogen 90° 22 mm", "Ventilheizkörper Typ 33 600x1200", "SCHUKO-Steckdose reinweiss".
Gib je Position 2 bis 4 Suchanfragen mit den gängigen Katalogbegriffen, Synonymen und Abkürzungen und den entscheidenden Kennwerten
(Nennstrom, Polzahl, Querschnitt, DN, Maße, Leistung). Nenne Hersteller nur, wenn der LV-Text sie nennt. Für reine Leistungen
(Baustelleneinrichtung, Demontage, Dokumentation, Stundenlohn) gib eine leere Liste zurück.`;

const ResultSchema = z.object({
  results: z.array(
    z.object({
      positionId: z.string(),
      components: z.array(
        z.object({
          candidate: z.string().describe("Kandidaten-Kürzel aus der Liste, z.B. C3"),
          qtyPerUnit: z.number().describe("Artikel-Einheiten je 1 LV-Einheit (z.B. 1 Steckdose + 1 Rahmen; 1.05 m Rohr je m mit Verschnitt)"),
        }),
      ),
      laborMinutes: z.number().describe("Montagezeit in Minuten je 1 LV-Einheit (bei psch: gesamt)"),
      estimatedMaterial: z.number().nullable().describe("Nur wenn kein Kandidat passt: geschätzter Netto-EK Material je Einheit in EUR, sonst null"),
      manufacturer: z.string().describe("Fabrikat für die Bieterangabe, leer wenn keine gefordert"),
      type: z.string().describe("Typ/Artikelbezeichnung für die Bieterangabe"),
      confidence: z.enum(["high", "medium", "low"]),
      note: z.string().describe("Kurze Begründung auf Deutsch, v.a. Abweichungen (Leitfabrikat, Einheit, Teilmenge)"),
    }),
  ),
});

const SYSTEM = `Du bist erfahrener Kalkulator in einem deutschen Elektro- und SHK-Betrieb und bepreist ein öffentliches Leistungsverzeichnis (GAEB).
Für jede Position bekommst du den LV-Text und eine Kandidatenliste aus dem Großhandelskatalog (Datanorm) des Betriebs.

Regeln:
- Wähle nur Kandidaten, die fachlich passen (Dimension, Querschnitt, Leistung, Schutzart, DN). Lieber keine Komponente als eine falsche.
- Eine Position kann mehrere Artikel brauchen (z.B. Steckdoseneinsatz + Abdeckung + Rahmen). qtyPerUnit rechnet von der LV-Einheit auf die Artikeleinheit um; Preise in der Liste sind bereits je 1 Artikeleinheit (MTR = Meter, STCK = Stück). Ring- oder Trommelangaben im Text ändern das nicht.
- "Leitfabrikat X oder gleichwertig": ein gleichwertiges Fabrikat aus dem Katalog ist erlaubt. Nenne es in manufacturer/type und erwähne die Abweichung in note.
- Passt kein Kandidat, lass components leer, setze estimatedMaterial auf einen realistischen Netto-EK und confidence "low".
- Reine Leistungen (Demontage, Baustelleneinrichtung, Dokumentation, Spülung, Prüfung) haben meist kein Material: components leer, estimatedMaterial 0 oder kleiner Betrag für Kleinmaterial/Entsorgung.
- laborMinutes: realistische Montagezeit je LV-Einheit für einen Facharbeiter (inkl. Anschließen, ohne Anfahrt). Bei Pauschalen die Gesamtzeit.
- manufacturer/type nur ausfüllen, wenn der LV-Text Bieterangaben (___) enthält; sonst leer lassen.
- Antworte für jede positionId genau einmal.`;

type Cand = { key: string; article: Article };

function candidatesFor(index: CatalogIndex, p: Position, extra: string[] = []): Cand[] {
  const suppliers = suppliersForLot(p.lotLabel);
  const seen = new Map<string, Article>();
  // Round-robin over the query lists so each query contributes its best hits first.
  const lists = [...extra, p.shortText, positionQuery(p)].map((q) => index.search(q, 12, suppliers));
  for (let rank = 0; rank < 12 && seen.size < CANDIDATES; rank++) {
    for (const l of lists) {
      const h = l[rank];
      if (!h) continue;
      const k = `${h.article.supplier}:${h.article.articleNo}`;
      if (!seen.has(k) && seen.size < CANDIDATES) seen.set(k, h.article);
    }
  }
  return [...seen.values()].map((article, i) => ({ key: `C${i + 1}`, article }));
}

async function expandQueries(positions: Position[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const goods = positions.filter((p) => p.kind !== "hourly");
  if (!client || !goods.length) return out;
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      output_config: { effort: "low", format: betaZodOutputFormat(QuerySchema) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: QUERY_SYSTEM,
      messages: [
        {
          role: "user",
          content: goods.map((p) => `### ${p.id}\n${p.shortText}\n${p.longText}`).join("\n\n"),
        },
      ],
    });
    for (const q of res.parsed_output?.queries ?? []) out.set(q.positionId, q.searches.slice(0, 4));
  } catch (e) {
    // Query expansion only improves recall; matching still works with the plain LV text.
    console.warn("Query expansion failed:", e instanceof Error ? e.message : e);
  }
  return out;
}

function describe(p: Position, cands: Cand[], copper: number) {
  const lines = cands.map(
    ({ key, article: a }) =>
      `  ${key}: ${a.text1} | ${a.text2} | Hersteller ${a.manufacturer || "-"} | Herst.-Nr. ${a.manufacturerNo || "-"} | ${netWithCopper(a, copper).toFixed(2)} EUR/${a.unit}`,
  );
  return `### Position ${p.id} (OZ ${p.oz}, ${p.group})
Menge: ${p.qty} ${p.unit}${p.kind !== "normal" ? ` (Art: ${p.kind})` : ""}
Text: ${p.longText}
Kandidaten:
${lines.join("\n") || "  (keine)"}`;
}

/** Without an API key: take the best lexical hit and a unit-based labour guess. */
function heuristic(p: Position, cands: Cand[]): MatchResult {
  const top = cands[0];
  const lumpOrService = p.kind === "lumpSum" || p.kind === "hourly";
  return {
    positionId: p.id,
    components: top && !lumpOrService ? [{ supplier: top.article.supplier, articleNo: top.article.articleNo, qtyPerUnit: 1 }] : [],
    laborMinutes: p.kind === "lumpSum" ? 8 * 60 : p.unit === "m" ? 6 : 20,
    estimatedMaterial: top && !lumpOrService ? null : 0,
    manufacturer: p.bidderFields.length && top ? top.article.manufacturer : "",
    type: p.bidderFields.length && top ? top.article.text1 : "",
    confidence: "low",
    note: "Ohne KI zugeordnet (bester Texttreffer). Bitte prüfen.",
    source: "heuristic",
  };
}

export type MatchResponse = {
  matches: MatchResult[];
  /** Candidate articles per position (for manual override in the review table) */
  candidates: Record<string, Article[]>;
};

export async function matchPositions(positions: Position[], copperEurPerKg: number): Promise<MatchResponse> {
  const { index } = await loadCatalog();
  const queries = await expandQueries(positions);
  const candMap = new Map(positions.map((p) => [p.id, candidatesFor(index, p, queries.get(p.id))]));
  const candidates = Object.fromEntries([...candMap].map(([id, cs]) => [id, cs.map((c) => c.article)]));
  return { matches: await decide(positions, candMap, copperEurPerKg), candidates };
}

async function decide(positions: Position[], candMap: Map<string, Cand[]>, copperEurPerKg: number): Promise<MatchResult[]> {
  if (!client) return positions.map((p) => heuristic(p, candMap.get(p.id)!));

  const prompt = positions.map((p) => describe(p, candMap.get(p.id)!, copperEurPerKg)).join("\n\n");
  const res = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaZodOutputFormat(ResultSchema) },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    messages: [{ role: "user", content: `Bepreise diese ${positions.length} Positionen:\n\n${prompt}` }],
  });
  if (res.stop_reason === "refusal") throw new Error("Claude hat die Anfrage abgelehnt.");
  const parsed = res.parsed_output;
  if (!parsed) throw new Error(`Keine gültige Antwort von Claude (stop_reason: ${res.stop_reason}).`);

  const byId = new Map(parsed.results.map((r) => [r.positionId, r]));
  return positions.map((p) => {
    const r = byId.get(p.id);
    const cands = candMap.get(p.id)!;
    if (!r) return { ...heuristic(p, cands), note: "Keine KI-Antwort für diese Position. Bitte prüfen." };
    const components = r.components.flatMap((c) => {
      const cand = cands.find((x) => x.key === c.candidate);
      return cand && c.qtyPerUnit > 0
        ? [{ supplier: cand.article.supplier, articleNo: cand.article.articleNo, qtyPerUnit: c.qtyPerUnit }]
        : [];
    });
    return {
      positionId: p.id,
      components,
      laborMinutes: Math.max(0, r.laborMinutes),
      estimatedMaterial: components.length ? null : Math.max(0, r.estimatedMaterial ?? 0),
      manufacturer: r.manufacturer,
      type: r.type,
      confidence: r.confidence,
      note: r.note,
      source: "llm" as const,
    };
  });
}
