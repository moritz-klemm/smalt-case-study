// GAEB DA XML 3.x parser for tender files (X83). Keeps only what pricing needs.
import { XMLParser } from "fast-xml-parser";
import type { BidderField, Position, PositionKind, Tender, TenderInfo } from "./types";

type Node = Record<string, unknown> & { ":@"?: Record<string, string> };

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseTagValue: false,
  trimValues: false,
});

const tagOf = (n: Node) => Object.keys(n).find((k) => k !== ":@") ?? "";
const kids = (n: Node) => (n[tagOf(n)] as Node[]) ?? [];
const attr = (n: Node, a: string) => n[":@"]?.[a];
const child = (n: Node, tag: string) => kids(n).find((c) => tagOf(c) === tag);
const children = (n: Node, tag: string) => kids(n).filter((c) => tagOf(c) === tag);

/** Path lookup, e.g. path(node, "Description", "CompleteText") */
function path(n: Node | undefined, ...tags: string[]): Node | undefined {
  let cur = n;
  for (const t of tags) cur = cur ? child(cur, t) : undefined;
  return cur;
}

/** Plain text of a node; <p> become line breaks, bidder fields become "Caption ___". */
function text(n: Node | undefined): string {
  if (!n) return "";
  const t = tagOf(n);
  if (t === "#text") return String(n["#text"]);
  if (t === "TextComplement") {
    const cap = text(child(n, "ComplCaption")).trim();
    return ` ${cap} ___ `;
  }
  const inner = kids(n).map(text).join("");
  return t === "p" ? inner.trim() + "\n" : inner;
}

const clean = (s: string) =>
  s
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

function collect(n: Node, tag: string, out: Node[] = []): Node[] {
  if (tagOf(n) === tag) out.push(n);
  for (const c of kids(n)) if (typeof c === "object") collect(c, tag, out);
  return out;
}

const num = (s: string | undefined) => (s ? Number(String(s).replace(",", ".")) : 0);

export function parseGaeb(xml: string): Tender {
  const doc = parser.parse(xml) as Node[];
  const gaeb = doc.find((n) => tagOf(n) === "GAEB");
  if (!gaeb) throw new Error("Keine GAEB-Datei: <GAEB>-Element fehlt.");
  const award = child(gaeb, "Award");
  const prj = child(gaeb, "PrjInfo");
  const boq = award && child(award, "BoQ");
  if (!award || !boq) throw new Error("GAEB-Datei ohne Leistungsverzeichnis (Award/BoQ).");

  const dp = text(child(award, "DP")).trim();
  if (dp && dp !== "83") {
    // X81/X82/X84 etc. still parse, but say so: X83 is the tender with quantities.
    console.warn(`GAEB DP ${dp} – erwartet 83 (Angebotsaufforderung).`);
  }

  const awardInfo = child(award, "AwardInfo");
  const info = child(boq, "BoQInfo")!;
  const upComponents = kids(info)
    .filter((c) => /^LblUPComp\d$/.test(tagOf(c)))
    .map((c) => text(c).trim());

  const remarks = collect(boq, "Remark").map((r) => clean(text(path(r, "Description", "CompleteText", "DetailTxt"))));

  const tenderInfo: TenderInfo = {
    projectName: text(prj && child(prj, "NamePrj")).trim() || text(child(info, "LblBoQ")).trim(),
    projectId: text(prj && child(prj, "PrjID")).trim(),
    client: clean(text(path(award, "OWN", "Address", "Name1"))),
    submissionDate: text(awardInfo && child(awardInfo, "OpenDate")).trim() || undefined,
    submissionPlace: text(awardInfo && child(awardInfo, "SubmLoc")).trim() || undefined,
    constructionStart: text(awardInfo && child(awardInfo, "CnstStart")).trim() || undefined,
    constructionEnd: text(awardInfo && child(awardInfo, "CnstEnd")).trim() || undefined,
    currency: text(prj && child(prj, "Cur")).trim() || "EUR",
    upComponents,
    preliminaryRemarks: remarks,
  };

  const lots: { id: string; label: string }[] = [];
  const positions: Position[] = [];

  // Walk BoQCtgy recursively; the first level is the lot, deeper levels are groups.
  function walk(body: Node | undefined, rno: string[], labels: string[]) {
    if (!body) return;
    for (const c of kids(body)) {
      const t = tagOf(c);
      if (t === "BoQCtgy") {
        const part = attr(c, "RNoPart") ?? "";
        const label = clean(text(child(c, "LblTx")));
        if (rno.length === 0) lots.push({ id: part, label });
        walk(child(c, "BoQBody"), [...rno, part], [...labels, label]);
      } else if (t === "Itemlist") {
        for (const it of children(c, "Item")) positions.push(toPosition(it, rno, labels));
      }
    }
  }

  function toPosition(it: Node, rno: string[], labels: string[]): Position {
    const detail = path(it, "Description", "CompleteText", "DetailTxt");
    const outline = path(it, "Description", "CompleteText", "OutlineText");
    const provis = text(child(it, "Provis")).trim();
    let kind: PositionKind = "normal";
    if (provis) kind = "provisional";
    else if (text(child(it, "HourIt")).trim() === "Yes") kind = "hourly";
    else if (text(child(it, "LumpSumItem")).trim() === "Yes") kind = "lumpSum";

    const bidderFields: BidderField[] = collect(detail ?? it, "TextComplement")
      .filter((tc) => (attr(tc, "Kind") ?? "Bidder") === "Bidder")
      .map((tc) => ({
        mark: attr(tc, "MarkLbl") ?? "",
        caption: text(child(tc, "ComplCaption")).replace(/:\s*$/, "").trim(),
      }));

    return {
      id: attr(it, "ID") ?? "",
      oz: [...rno, attr(it, "RNoPart") ?? ""].join("."),
      lot: rno[0] ?? "",
      lotLabel: labels[0] ?? "",
      group: labels.slice(1).join(" / "),
      shortText: clean(text(outline)) || clean(text(detail)).split("\n")[0].slice(0, 80),
      longText: clean(text(detail)),
      qty: num(text(child(it, "Qty"))),
      unit: text(child(it, "QU")).trim(),
      kind,
      bidderFields,
    };
  }

  walk(child(boq, "BoQBody"), [], []);
  return { info: tenderInfo, lots, positions };
}
