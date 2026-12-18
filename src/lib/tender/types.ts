// Shared types for the tender pricing pipeline (GAEB X83 in -> priced offer out).

export type PositionKind = "normal" | "lumpSum" | "hourly" | "provisional";

export type BidderField = {
  /** MarkLbl from the GAEB TextComplement, e.g. "1" */
  mark: string;
  /** Caption, e.g. "Fabrikat" or "Typ" */
  caption: string;
};

export type Position = {
  /** GAEB item ID (IT-00058) */
  id: string;
  /** Ordinal number, e.g. "1.05.0010" */
  oz: string;
  lot: string;
  lotLabel: string;
  group: string;
  shortText: string;
  longText: string;
  qty: number;
  unit: string;
  kind: PositionKind;
  bidderFields: BidderField[];
};

export type TenderInfo = {
  projectName: string;
  projectId: string;
  client: string;
  submissionDate?: string;
  submissionPlace?: string;
  constructionStart?: string;
  constructionEnd?: string;
  currency: string;
  /** Labels of unit price components, e.g. ["Lohn", "Stoffe"] */
  upComponents: string[];
  preliminaryRemarks: string[];
};

export type Tender = { info: TenderInfo; lots: { id: string; label: string }[]; positions: Position[] };

export type Article = {
  supplier: string;
  articleNo: string;
  text1: string;
  text2: string;
  unit: string;
  /** Quantity the Datanorm prices refer to (1 or 100) */
  priceUnit: number;
  /** EUR per 1 unit */
  listPrice: number;
  /** EUR per 1 unit; the partner's own net purchase price (DATPREIS type 2) */
  netPrice: number;
  discountGroup: string;
  productGroup: string;
  matchCode: string;
  manufacturerNo: string;
  manufacturer: string;
  ean: string;
  /** kg copper per 1 unit (cables only) */
  copperKg: number;
  /** EUR/kg copper already contained in the price */
  copperBase: number;
};

/** One article used in a position, with how many article units per position unit. */
export type Component = { supplier: string; articleNo: string; qtyPerUnit: number };

export type Confidence = "high" | "medium" | "low";

export type MatchResult = {
  positionId: string;
  components: Component[];
  /** Labour minutes per position unit */
  laborMinutes: number;
  /** Only used when no catalogue article fits: estimated net material cost per unit, EUR */
  estimatedMaterial: number | null;
  manufacturer: string;
  type: string;
  confidence: Confidence;
  note: string;
  source: "llm" | "heuristic" | "manual";
};

export type PricingSettings = {
  hourlyRate: number;
  materialMarkupPct: number;
  copperEurPerKg: number;
  selectedLots: string[];
  company: { name: string; street: string; city: string; phone: string; email: string };
  validityDays: number;
};

export type PricedPosition = Position & {
  match: MatchResult;
  /** Unit price components, EUR, rounded to 2 decimals */
  upLabor: number;
  upMaterial: number;
  unitPrice: number;
  totalPrice: number;
  /** Bedarfspositionen are priced but not part of the total */
  inTotal: boolean;
  materialNetCost: number;
  flags: string[];
  /** Human-in-the-loop state, set by the review step */
  review?: "open" | "approved" | "edited";
};

export type Offer = {
  tender: TenderInfo;
  settings: PricingSettings;
  positions: PricedPosition[];
  lotTotals: { lot: string; label: string; net: number }[];
  net: number;
  vat: number;
  gross: number;
  createdAt: string;
  /** True while not every position is approved: PDF gets an ENTWURF watermark */
  draft?: boolean;
};
