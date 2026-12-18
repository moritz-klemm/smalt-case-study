"use client";

// Guided four-step flow: load the GAEB tender, set the pricing basis and let Claude match
// articles, review and approve (human in the loop), then export. Later steps unlock as soon
// as their input exists; every step can be revisited and prices recalculate live.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Review, isEdited, warnings, type ReviewState } from "./Review";
import { buildOffer, DEFAULT_SETTINGS, pricePosition } from "@/lib/tender/pricing";
import type { Article, MatchResult, PricedPosition, PricingSettings, Tender } from "@/lib/tender/types";
import { field, primaryButton, secondaryButton } from "./ui";
import { AlertIcon, ArrowLeftIcon, ArrowRightIcon, CheckIcon, CloseIcon, DownloadIcon, UploadIcon } from "./icons";

const BATCH = 8;
const PARALLEL = 3;

const eur = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const key = (a: { supplier: string; articleNo: string }) => `${a.supplier}:${a.articleNo}`;

type Step = 1 | 2 | 3 | 4;
type Format = "pdf" | "csv" | "x84";

const STEPS: { n: Step; title: string }[] = [
  { n: 1, title: "Ausschreibung laden" },
  { n: 2, title: "Kalkulieren" },
  { n: 3, title: "Prüfen und freigeben" },
  { n: 4, title: "Angebot exportieren" },
];

const EXPORTS: { format: Format; title: string; text: string }[] = [
  {
    format: "pdf",
    title: "Angebotsschreiben (PDF)",
    text: "Zum Versand an den Auftraggeber, mit Positionen, Lossummen und Gesamtsumme.",
  },
  {
    format: "csv",
    title: "Positionsliste (CSV)",
    text: "Zur Weiterbearbeitung in Excel, im deutschen Zahlenformat.",
  },
  {
    format: "x84",
    title: "Angebotsabgabe (GAEB X84)",
    text: "Das Original-LV mit Einheitspreisen und ausgefüllten Bieterangaben, zum Einlesen beim Auftraggeber.",
  },
];

export function TenderOffer() {
  const [step, setStep] = useState<Step>(1);
  const [tender, setTender] = useState<Tender | null>(null);
  const [xml, setXml] = useState("");
  const [settings, setSettings] = useState<PricingSettings>(DEFAULT_SETTINGS);
  const [matches, setMatches] = useState<Record<string, MatchResult>>({});
  const [candidates, setCandidates] = useState<Record<string, Article[]>>({});
  const [originals, setOriginals] = useState<Record<string, MatchResult>>({});
  const [approved, setApproved] = useState<ReviewState>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"load" | "match" | Format | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);

  const articles = useMemo(() => {
    const m = new Map<string, Article>();
    for (const list of Object.values(candidates)) for (const a of list) m.set(key(a), a);
    return m;
  }, [candidates]);

  const priced: PricedPosition[] = useMemo(() => {
    if (!tender) return [];
    return tender.positions
      .filter((p) => settings.selectedLots.includes(p.lot) && matches[p.id])
      .map((p) => ({
        ...pricePosition(p, matches[p.id], settings, articles),
        review: approved[p.id] ? (isEdited(matches[p.id], originals[p.id]) ? ("edited" as const) : ("approved" as const)) : ("open" as const),
      }));
  }, [tender, matches, settings, articles, approved, originals]);

  const offer = useMemo(() => {
    if (!tender || !priced.length) return null;
    const o = buildOffer(tender.info, tender.lots, priced, settings);
    return { ...o, draft: o.positions.some((p) => p.review === "open") };
  }, [tender, priced, settings]);

  const selectedCount = tender?.positions.filter((p) => settings.selectedLots.includes(p.lot)).length ?? 0;
  const pending = selectedCount - priced.length;
  const openCount = priced.filter((p) => p.review === "open").length;
  const flaggedOpen = priced.filter((p) => p.review === "open" && warnings(p).length).length;
  // Missing Fabrikat/Typ can exclude the bid (Vorbemerkung): warn, but never block the download.
  const missingBidder = priced.filter((p) => p.flags.includes("Bieterangabe fehlt"));
  const hasProvisional = priced.some((p) => !p.inTotal);

  const unlocked: Record<Step, boolean> = { 1: true, 2: !!tender, 3: priced.length > 0, 4: priced.length > 0 };
  const complete: Record<Step, boolean> = {
    1: !!tender,
    2: selectedCount > 0 && pending === 0,
    3: priced.length > 0 && pending === 0 && openCount === 0,
    4: false,
  };
  const stepHint: Record<Step, string> = {
    1: tender ? `${tender.positions.length} Positionen` : "GAEB X83",
    2: priced.length ? `${priced.length} von ${selectedCount} kalkuliert` : "Preise und Lose",
    3: priced.length ? `${priced.length - openCount} von ${priced.length} freigegeben` : "Vorschläge prüfen",
    4: offer ? `${eur(offer.net)} netto` : "PDF, CSV, X84",
  };

  // Move focus to the new step's heading so keyboard and screen reader users land in context.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    headingRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  function goTo(n: Step) {
    if (!unlocked[n] || busy === "match") return;
    setError(null);
    setStep(n);
  }

  async function load(file?: File) {
    setBusy("load");
    setError(null);
    try {
      const form = new FormData();
      if (file) form.set("file", file);
      const res = await fetch("/api/tender/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setTender(data.tender);
      setXml(data.xml);
      setMatches({});
      setCandidates({});
      setOriginals({});
      setApproved({});
      setProgress(null);
      setSettings((s) => ({ ...s, selectedLots: (data.tender as Tender).lots.map((l) => l.id) }));
    } catch (e) {
      setError(
        `Die Datei konnte nicht gelesen werden${e instanceof Error && e.message ? ` (${e.message})` : ""}. Bitte eine GAEB-Datei im Format X83 wählen.`,
      );
    } finally {
      setBusy(null);
    }
  }

  async function runMatching() {
    if (!tender) return;
    const todo = tender.positions.filter((p) => settings.selectedLots.includes(p.lot) && !matches[p.id]);
    if (!todo.length) return;
    setBusy("match");
    setError(null);
    const batches: (typeof todo)[] = [];
    for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
    let done = 0;
    setProgress({ done, total: todo.length });
    const failures: string[] = [];

    async function worker() {
      for (let b = batches.shift(); b; b = batches.shift()) {
        try {
          const res = await fetch("/api/tender/match", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ positions: b, copperEurPerKg: settings.copperEurPerKg }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          const got = Object.fromEntries((data.matches as MatchResult[]).map((x) => [x.positionId, x]));
          setMatches((m) => ({ ...m, ...got }));
          setOriginals((o) => ({ ...got, ...o }));
          setCandidates((c) => ({ ...c, ...data.candidates }));
        } catch (e) {
          failures.push(e instanceof Error ? e.message : "unbekannter Fehler");
        }
        done += b.length;
        setProgress({ done, total: todo.length });
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (failures.length)
      setError(
        `${failures.length} von ${Math.ceil(todo.length / BATCH)} Blöcken konnten nicht kalkuliert werden (${failures[0]}). Ein erneuter Start kalkuliert nur die fehlenden Positionen.`,
      );
    setBusy(null);
  }

  function edit(id: string, patch: Partial<MatchResult>) {
    setMatches((m) => ({ ...m, [id]: { ...m[id], ...patch, source: "manual" } }));
  }

  async function exportAs(format: Format) {
    if (!offer) return;
    setBusy(format);
    setError(null);
    try {
      const res = await fetch("/api/tender/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, offer, xml }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `Angebot.${format}`;
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(`Export fehlgeschlagen${e instanceof Error && e.message ? ` (${e.message})` : ""}. Bitte erneut versuchen.`);
    } finally {
      setBusy(null);
    }
  }

  const setNum = (k: "hourlyRate" | "materialMarkupPct" | "copperEurPerKg") => (v: number) => setSettings((s) => ({ ...s, [k]: v }));

  /* ---------- Step bodies ---------- */

  const step1 = (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) load(f);
        }}
        className={`grid gap-4 rounded-lg border border-dashed p-4 transition-colors sm:grid-cols-2 sm:p-5 ${dragging ? "border-foreground bg-surface" : "border-border-strong"}`}
      >
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm font-medium">Beispiel verwenden</p>
          <p className="text-sm text-muted">Sanierung TGA der Grundschule am Park mit Elektro-, Heizungs- und Sanitärlos.</p>
          <button className={`${primaryButton} mt-auto`} disabled={busy !== null} onClick={() => load()}>
            Beispiel laden
          </button>
        </div>
        <div className="flex flex-col items-start gap-2 border-t border-border pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
          <p className="text-sm font-medium">Eigene Ausschreibung</p>
          <p className="text-sm text-muted">GAEB-Datei im Format X83 auswählen oder in dieses Feld ziehen.</p>
          <button className={`${secondaryButton} mt-auto`} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
            <UploadIcon /> Datei wählen
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".x83,.X83,.xml"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ""; // allow picking the same file again
              if (f) load(f);
            }}
          />
        </div>
      </div>
      <p role="status" className="text-sm text-muted empty:hidden">
        {busy === "load" ? "Leistungsverzeichnis wird gelesen …" : ""}
      </p>

      {tender && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Geladen</h3>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            <Info label="Projekt">
              {tender.info.projectName} <span className="text-muted">({tender.info.projectId})</span>
            </Info>
            <Info label="Auftraggeber">{tender.info.client}</Info>
            <Info label="Submission">
              {tender.info.submissionDate ? new Date(tender.info.submissionDate).toLocaleDateString("de-DE") : "nicht angegeben"}
            </Info>
            <Info label="Umfang">
              {tender.positions.length} Positionen in {tender.lots.length} {tender.lots.length === 1 ? "Los" : "Losen"}
            </Info>
          </dl>
          {tender.info.preliminaryRemarks.length > 0 && (
            <details className="group rounded-lg border border-border text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center px-3 font-medium">Vorbemerkungen des Auftraggebers lesen</summary>
              <p className="max-h-80 overflow-y-auto border-t border-border px-3 py-3 whitespace-pre-line text-muted">
                {tender.info.preliminaryRemarks.join("\n\n")}
              </p>
            </details>
          )}
          {priced.length > 0 && (
            <p className="text-sm text-muted">Hinweis: Eine neue Datei ersetzt die bisherige Kalkulation und alle Freigaben.</p>
          )}
        </div>
      )}
    </>
  );

  const step2 = tender && (
    <>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-semibold">Preisgrundlagen</legend>
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <NumberField
            label="Stundensatz"
            unit="€/h"
            value={settings.hourlyRate}
            onChange={setNum("hourlyRate")}
            hint="Verrechnungssatz Monteur. Meister +25 %, Helfer −20 %."
          />
          <NumberField
            label="Materialaufschlag"
            unit="%"
            value={settings.materialMarkupPct}
            onChange={setNum("materialMarkupPct")}
            hint="Wird auf den Netto-Einkaufspreis aus Datanorm aufgeschlagen."
          />
          <NumberField
            label="Kupfernotiz (DEL)"
            unit="€/kg"
            step={0.1}
            value={settings.copperEurPerKg}
            onChange={setNum("copperEurPerKg")}
            hint="Kabelpreise werden auf diese Notierung umgerechnet."
          />
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Bieter</span>
            <input
              className={field}
              value={settings.company.name}
              autoComplete="organization"
              onChange={(e) => setSettings((s) => ({ ...s, company: { ...s.company, name: e.target.value } }))}
            />
            <span className="text-xs text-muted">Firmenname im Angebotsschreiben.</span>
          </label>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Angebotene Lose</legend>
        <p className="mb-1 text-sm text-muted">Nur ausgewählte Lose werden kalkuliert und exportiert.</p>
        <div className="divide-y divide-border rounded-lg border border-border">
          {tender.lots.map((l) => {
            const n = tender.positions.filter((p) => p.lot === l.id).length;
            return (
              <label key={l.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 text-sm hover:bg-surface">
                <input
                  type="checkbox"
                  className="size-4 accent-foreground"
                  checked={settings.selectedLots.includes(l.id)}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      selectedLots: e.target.checked ? [...s.selectedLots, l.id] : s.selectedLots.filter((x) => x !== l.id),
                    }))
                  }
                />
                <span className="flex-1">{l.label}</span>
                <span className="text-muted tabular-nums">{n} Pos.</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-3 rounded-lg bg-surface p-4">
        <h3 className="text-sm font-semibold">Artikel zuordnen</h3>
        <p className="max-w-[68ch] text-sm text-muted">
          Für jede Position sucht die Katalogsuche passende Artikel aus den Datanorm-Katalogen (UNI ELEKTRO, G.U.T.). Claude wählt daraus
          Artikel und Menge je Einheit, schätzt die Montagezeit und füllt Fabrikat und Typ. Die Preisgrundlagen oben lassen sich danach
          jederzeit ändern, alle Preise rechnen sofort neu.
        </p>
        {busy === "match" && progress ? (
          <div className="flex flex-col gap-1.5">
            <div
              className="h-2 overflow-hidden rounded-full bg-border"
              role="progressbar"
              aria-label="Fortschritt der Zuordnung"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
            >
              <div className="h-full bg-foreground transition-[width] duration-300" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <p role="status" className="text-sm tabular-nums">
              {progress.done} von {progress.total} Positionen zugeordnet …
            </p>
          </div>
        ) : pending > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <button className={primaryButton} disabled={busy !== null} onClick={runMatching}>
              {priced.length ? `Fehlende ${pending} Positionen kalkulieren` : `${selectedCount} Positionen kalkulieren`}
            </button>
            {priced.length > 0 && <span className="text-sm text-muted">{priced.length} bereits kalkuliert.</span>}
          </div>
        ) : selectedCount === 0 ? (
          <p className="text-sm text-warning">Bitte mindestens ein Los auswählen.</p>
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm text-success">
            <CheckIcon /> Alle {selectedCount} Positionen sind kalkuliert. Weiter mit der Prüfung.
          </p>
        )}
      </div>
    </>
  );

  const step3 = offer && (
    <Review
      positions={priced}
      originals={originals}
      approved={approved}
      setApproved={setApproved}
      articles={articles}
      candidates={candidates}
      settings={settings}
      onEdit={edit}
      onReset={(id) => originals[id] && setMatches((m) => ({ ...m, [id]: originals[id] }))}
    />
  );

  const checks: { ok: boolean; title: string; detail: string; fix?: Step }[] = [
    {
      ok: pending === 0,
      title: pending === 0 ? "Alle Positionen kalkuliert" : "Noch nicht alle Positionen kalkuliert",
      detail: `${pending} Positionen der angebotenen Lose haben noch keinen Preis.`,
      fix: 2,
    },
    {
      ok: openCount === 0,
      title: openCount === 0 ? "Alle Positionen freigegeben" : "Noch nicht alle Positionen freigegeben",
      detail: `${openCount} Positionen sind noch offen${flaggedOpen ? `, davon ${flaggedOpen} mit Hinweis` : ""}.`,
      fix: 3,
    },
    {
      ok: missingBidder.length === 0,
      title: missingBidder.length === 0 ? "Bieterangaben vollständig" : "Bieterangaben unvollständig",
      detail: `Fabrikat oder Typ fehlt bei ${missingBidder.length} Positionen (${listOz(missingBidder)}). Fehlende Bieterangaben können zum Ausschluss führen.`,
      fix: 3,
    },
  ];
  const ready = checks.every((c) => c.ok);

  const step4 = offer && (
    <>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Vor der Abgabe</h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {checks.map((c) => (
              <li key={c.title} className="flex items-start gap-3 px-3 py-3 text-sm">
                <span className={`mt-0.5 ${c.ok ? "text-success" : "text-warning"}`}>{c.ok ? <CheckIcon /> : <AlertIcon />}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium">{c.title}</span>
                  {!c.ok && <span className="text-muted">{c.detail}</span>}
                </span>
                {!c.ok && c.fix && (
                  <button className="min-h-11 shrink-0 px-1 text-sm font-medium underline underline-offset-4 -my-3" onClick={() => goTo(c.fix!)}>
                    {c.fix === 2 ? "Zur Kalkulation" : "Zur Prüfung"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            {ready
              ? "Das Angebot ist vollständig geprüft und bereit zur Abgabe."
              : "Herunterladen ist trotzdem möglich. Solange Positionen offen sind, trägt das PDF einen Entwurf-Vermerk."}
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Angebotssumme</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 rounded-lg border border-border p-4 text-sm tabular-nums">
            {offer.lotTotals.map((l) => (
              <Fragment key={l.lot}>
                <dt className="text-muted">{l.label}</dt>
                <dd className="pl-6 text-right">{eur(l.net)}</dd>
              </Fragment>
            ))}
            <dt className="mt-2 border-t border-border pt-2 font-medium">Summe netto</dt>
            <dd className="mt-2 border-t border-border pt-2 pl-6 text-right font-medium">{eur(offer.net)}</dd>
            <dt className="text-muted">zzgl. 19 % USt.</dt>
            <dd className="pl-6 text-right">{eur(offer.vat)}</dd>
            <dt className="mt-2 border-t border-border-strong pt-2 text-base font-semibold">Summe brutto</dt>
            <dd className="mt-2 border-t border-border-strong pt-2 pl-6 text-right text-base font-semibold">{eur(offer.gross)}</dd>
          </dl>
          {hasProvisional && <p className="text-xs text-muted">Bedarfspositionen sind bepreist, zählen aber nicht zur Summe.</p>}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">Dateien herunterladen</h3>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {EXPORTS.map((x) => (
            <li key={x.format} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="flex min-w-56 flex-1 flex-col gap-0.5 text-sm">
                <span className="font-medium">
                  {x.title}
                  {x.format === "pdf" && offer.draft && <span className="ml-2 font-normal text-warning">als Entwurf</span>}
                </span>
                <span className="text-muted">{x.text}</span>
              </div>
              <button
                className={x.format === "pdf" ? primaryButton : secondaryButton}
                disabled={busy !== null || (x.format === "x84" && !xml)}
                onClick={() => exportAs(x.format)}
              >
                <DownloadIcon /> {busy === x.format ? "Wird erstellt …" : "Herunterladen"}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );

  /* ---------- Step chrome ---------- */

  const panels: Record<Step, { intro: string; body: ReactNode; next?: { label: string; to: Step; enabled: boolean } }> = {
    1: {
      intro: "Laden Sie das Leistungsverzeichnis, für das ein Angebot erstellt werden soll. Projekt, Lose und Positionen werden automatisch erkannt.",
      body: step1,
      next: { label: "Weiter zur Kalkulation", to: 2, enabled: !!tender },
    },
    2: {
      intro: "Legen Sie Stundensatz, Aufschlag und Kupfernotiz fest und wählen Sie die Lose, die Sie anbieten. Anschließend ordnet Claude jeder Position Katalogartikel und Montagezeiten zu.",
      body: step2,
      next: { label: "Weiter zur Prüfung", to: 3, enabled: priced.length > 0 && busy !== "match" },
    },
    3: {
      intro: "Kontrollieren Sie die Vorschläge, bevor sie ins Angebot gehen. Markierte Positionen sind unsicher oder unvollständig. Artikel, Mengen und Zeiten lassen sich direkt anpassen.",
      body: step3,
      next: { label: "Weiter zum Angebot", to: 4, enabled: true },
    },
    4: {
      intro: "Prüfen Sie die Summen und laden Sie das Angebot in den benötigten Formaten herunter.",
      body: step4,
    },
  };
  const panel = panels[step];
  const current = STEPS[step - 1];

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Arbeitsschritte">
        <ol className="grid grid-cols-4 gap-2 sm:gap-4">
          {STEPS.map((s) => {
            const isCurrent = s.n === step;
            const isDone = complete[s.n] && !isCurrent;
            const locked = !unlocked[s.n] || (busy === "match" && !isCurrent);
            return (
              <li key={s.n}>
                <button
                  type="button"
                  disabled={locked}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`Schritt ${s.n}: ${s.title}${isDone ? ", erledigt" : ""}${!unlocked[s.n] ? ", noch nicht verfügbar" : ""}`}
                  onClick={() => goTo(s.n)}
                  className="group flex min-h-11 w-full flex-col gap-2.5 rounded-md pb-1 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground disabled:cursor-not-allowed"
                >
                  <span className={`h-1 w-full rounded-full transition-colors ${isCurrent || isDone ? "bg-foreground" : "bg-border"}`} />
                  <span className="flex items-center gap-2.5">
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors ${
                        isCurrent
                          ? "bg-foreground text-background"
                          : isDone
                            ? "border border-foreground"
                            : "border border-border-strong text-muted"
                      }`}
                    >
                      {isDone ? <CheckIcon className="size-3.5" /> : s.n}
                    </span>
                    <span className="hidden min-w-0 flex-col md:flex">
                      <span className={`truncate text-sm font-medium ${!unlocked[s.n] ? "text-muted" : "group-enabled:group-hover:underline underline-offset-4"}`}>
                        {s.title}
                      </span>
                      <span className="truncate text-xs text-muted tabular-nums">{stepHint[s.n]}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="step-title" className="rounded-xl border border-border">
        <header className="flex flex-col gap-1.5 border-b border-border px-4 py-5 sm:px-6">
          <h2 id="step-title" ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
            {current.title}
          </h2>
          <p className="max-w-[72ch] text-sm text-pretty text-muted">{panel.intro}</p>
        </header>

        <div className="flex flex-col gap-6 px-4 py-5 sm:px-6 sm:py-6">
          {panel.body}
          {error && (
            <div role="alert" className="flex items-start gap-3 rounded-lg bg-danger-surface px-3 py-2.5 text-sm text-danger">
              <AlertIcon className="mt-0.5 size-4 shrink-0" />
              <p className="flex-1">{error}</p>
              <button aria-label="Meldung schließen" className="-m-2 grid size-9 shrink-0 place-items-center rounded-md hover:bg-background/50" onClick={() => setError(null)}>
                <CloseIcon />
              </button>
            </div>
          )}
        </div>

        {(step > 1 || panel.next) && (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-4 sm:px-6">
            {step > 1 ? (
              <button className={secondaryButton} disabled={busy === "match"} onClick={() => goTo((step - 1) as Step)}>
                <ArrowLeftIcon /> Zurück
              </button>
            ) : (
              <span />
            )}
            {panel.next && (
              <button className={primaryButton} disabled={!panel.next.enabled} onClick={() => goTo(panel.next!.to)}>
                {panel.next.label} <ArrowRightIcon />
              </button>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}

function listOz(ps: PricedPosition[]) {
  const shown = ps.slice(0, 5).map((p) => p.oz).join(", ");
  return ps.length > 5 ? `${shown} und ${ps.length - 5} weitere` : shown;
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Keeps the typed text locally so the field can be cleared or hold "9," mid-edit,
// and only commits valid numbers upward.
function NumberField(props: { label: string; unit: string; hint: string; value: number; step?: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(props.value));
  const [prev, setPrev] = useState(props.value);
  if (props.value !== prev) {
    setPrev(props.value);
    setText(String(props.value));
  }
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">
        {props.label} <span className="sr-only">in {props.unit}</span>
      </span>
      <span className="relative">
        <input
          type="number"
          inputMode="decimal"
          className={`${field} pr-14 tabular-nums`}
          value={text}
          step={props.step ?? 1}
          min={0}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== "" && Number.isFinite(n) && n >= 0) {
              setPrev(n);
              props.onChange(n);
            }
          }}
        />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted">
          {props.unit}
        </span>
      </span>
      <span className="text-xs text-muted">{props.hint}</span>
    </label>
  );
}
