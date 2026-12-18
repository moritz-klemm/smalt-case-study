// Lexical candidate retrieval (BM25) over the catalogue. Narrows 7,500 articles to a
// short list per position, which the LLM then judges.
import type { Article, Position } from "./types";

const STOP = new Set(
  "und oder mit ohne für fuer der die das den dem des ein eine einer eines inkl einschl liefern montieren anschließen anschliessen sowie wie vor gem nach bis von zu zum zur auf in im an als aus bei je st stk m psch".split(" "),
);

export function tokenize(s: string): string[] {
  const norm = s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/²/g, "2")
    .replace(/(\d),(\d)/g, "$1.$2") // 1,5 -> 1.5
    .replace(/(\d)\s*x\s*(\d)/g, "$1x$2") // 3 x 1,5 -> 3x1.5
    .replace(/(\d)\s*-?\s*pol(ig)?\b/g, "$1p") // 4-polig, 1-pol -> 4p, 1p
    .replace(/\b(\d+(?:\.\d+)?)\s+(ma|a|kw|w|v|mm2|mm|bar)\b/g, "$1$2"); // 40 A -> 40a
  const out: string[] = [];
  for (const t of norm.split(/[^a-z0-9.x]+/)) {
    const w = t.replace(/^\.+|\.+$/g, "");
    if (w.length < 2 || STOP.has(w)) continue;
    out.push(w);
    // Breaker characteristics: catalogue "B10A" vs tender "B10"
    const ch = /^([bcd]\d{1,2})a$/.exec(w);
    if (ch) out.push(ch[1]);
    // split compound-ish tokens: "nym-j" -> "nym","j" handled above; prefixes help German compounds
    if (w.length > 7 && /^[a-z]+$/.test(w)) out.push(w.slice(0, 6) + "*");
  }
  return out;
}

export function articleText(a: Article) {
  return `${a.text1} ${a.text2} ${a.manufacturer} ${a.matchCode} ${a.manufacturerNo}`;
}

export class CatalogIndex {
  private docs: { a: Article; tf: Map<string, number>; len: number }[] = [];
  private df = new Map<string, number>();
  private avgLen = 1;

  constructor(public articles: Article[]) {
    for (const a of articles) {
      const toks = tokenize(articleText(a));
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.docs.push({ a, tf, len: toks.length });
    }
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
  }

  search(query: string, k = 15, suppliers?: string[]): { article: Article; score: number }[] {
    const q = [...new Set(tokenize(query))];
    const N = this.docs.length;
    const k1 = 1.2, b = 0.75;
    const scored: { article: Article; score: number }[] = [];
    for (const d of this.docs) {
      if (suppliers && !suppliers.includes(d.a.supplier)) continue;
      let s = 0;
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const df = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / this.avgLen)));
      }
      if (s > 0) scored.push({ article: d.a, score: s });
    }
    return scored.sort((x, y) => y.score - x.score).slice(0, k);
  }
}

/** Electrical lot -> electrical wholesaler; heating/plumbing -> G.U.T. Falls back to all. */
export function suppliersForLot(lotLabel: string): string[] | undefined {
  const l = lotLabel.toLowerCase();
  if (l.includes("elektro")) return ["UNI_ELEKTRO"];
  if (l.includes("heiz") || l.includes("sanit")) return ["GUT"];
  return undefined;
}

export function positionQuery(p: Position) {
  // Short text weighs double; drop the bidder-field placeholders.
  return `${p.shortText} ${p.shortText} ${p.longText.replace(/\S+:\s*___/g, "")}`;
}
