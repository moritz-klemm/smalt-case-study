"use client";

// Human-in-the-loop approval step between analysis and offer generation.
// Three granularities, one shared state:
//   - "Gesamt": risk summary, bulk approve with explicit acknowledgement of flagged items
//   - "Abschnitte": approve per lot / group, inline confirmation when a group has flags
//   - "Einzeln": focused queue, side by side LV text vs. proposal, keyboard shortcuts
// Every bulk action can be undone from the toast; edits are diffed against the AI proposal.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { netWithCopper } from "@/lib/tender/datanorm";
import type { Article, MatchResult, PricedPosition, PricingSettings } from "@/lib/tender/types";
import { field, primaryButton, secondaryButton } from "./ui";
import { ChevronIcon } from "./icons";

export type ReviewState = Record<string, "approved">;
type Mode = "all" | "section" | "single";
type QueueFilter = "open" | "flagged" | "all";

const MODES: { id: Mode; label: string; text: string }[] = [
  { id: "all", label: "Überblick", text: "Summen je Los und alle Hinweise auf einen Blick. Gibt alle offenen Positionen gemeinsam frei." },
  { id: "section", label: "Nach Abschnitten", text: "Gruppen des Leistungsverzeichnisses einzeln aufklappen und abschnittsweise freigeben." },
  { id: "single", label: "Einzeln", text: "Position für Position mit Ausschreibungstext, Preisherleitung und Bearbeitung. Tasten: A annehmen, J weiter, K zurück." },
];
const compact = "min-h-11 px-3"; // keeps 44px touch height, tighter sides for dense rows

const eur = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const qty = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 3 });
const key = (a: { supplier: string; articleNo: string }) => `${a.supplier}:${a.articleNo}`;
export const warnings = (p: PricedPosition) => p.flags.filter((f) => f !== "Bedarfsposition");

type Props = {
  positions: PricedPosition[];
  originals: Record<string, MatchResult>;
  approved: ReviewState;
  setApproved: (next: ReviewState) => void;
  articles: Map<string, Article>;
  candidates: Record<string, Article[]>;
  settings: PricingSettings;
  onEdit: (id: string, patch: Partial<MatchResult>) => void;
  onReset: (id: string) => void;
};

export function isEdited(m: MatchResult, o: MatchResult | undefined) {
  if (!o) return false;
  return (
    JSON.stringify(m.components) !== JSON.stringify(o.components) ||
    m.laborMinutes !== o.laborMinutes ||
    (m.estimatedMaterial ?? 0) !== (o.estimatedMaterial ?? 0) ||
    m.manufacturer !== o.manufacturer ||
    m.type !== o.type
  );
}

export function Review(props: Props) {
  const { positions, approved, setApproved } = props;
  const [mode, setMode] = useState<Mode>("all");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo: ReviewState } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const total = positions.length;
  const done = positions.filter((p) => approved[p.id]).length;
  const flaggedOpen = positions.filter((p) => !approved[p.id] && warnings(p).length).length;
  const edited = positions.filter((p) => isEdited(p.match, props.originals[p.id])).length;

  const approve = useCallback(
    (ids: string[], label: string) => {
      const before = approved;
      const next = { ...approved };
      for (const id of ids) next[id] = "approved";
      setApproved(next);
      if (ids.length > 1) {
        clearTimeout(toastTimer.current);
        setToast({ text: label, undo: before });
        toastTimer.current = setTimeout(() => setToast(null), 8000);
      }
    },
    [approved, setApproved],
  );
  const unapprove = (id: string) => {
    const next = { ...approved };
    delete next[id];
    setApproved(next);
  };

  const openSingle = (id: string) => {
    setFocusId(id);
    setMode("single");
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3 text-sm">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-border"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            aria-label="Freigegebene Positionen"
          >
            <div className="h-full bg-foreground transition-[width] duration-300" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          <span className="font-medium whitespace-nowrap tabular-nums">
            {done} von {total} freigegeben
          </span>
        </div>
        <p className="text-sm text-muted">
          {flaggedOpen > 0 ? (
            <span className="text-warning">{flaggedOpen} offene Positionen mit Hinweis</span>
          ) : (
            "Keine offenen Hinweise"
          )}
          {" · "}
          {edited} manuell bearbeitet
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div
          role="tablist"
          aria-label="Prüfansicht"
          className="inline-flex self-start overflow-x-auto rounded-lg border border-border-strong p-0.5 text-sm"
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            const i = MODES.findIndex((m) => m.id === mode);
            const next = MODES[(i + (e.key === "ArrowRight" ? 1 : MODES.length - 1)) % MODES.length];
            setMode(next.id);
            document.getElementById(`review-tab-${next.id}`)?.focus();
          }}
        >
          {MODES.map((m) => (
            <button
              key={m.id}
              id={`review-tab-${m.id}`}
              role="tab"
              aria-selected={mode === m.id}
              aria-controls="review-panel"
              tabIndex={mode === m.id ? 0 : -1}
              onClick={() => setMode(m.id)}
              className={`min-h-10 rounded-md px-3.5 font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${mode === m.id ? "bg-foreground text-background" : "hover:bg-surface"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">{MODES.find((m) => m.id === mode)!.text}</p>
      </div>

      <div id="review-panel" role="tabpanel" aria-labelledby={`review-tab-${mode}`}>
      {mode === "all" && <AllMode {...props} approve={approve} openSingle={openSingle} />}
      {mode === "section" && <SectionMode {...props} approve={approve} unapprove={unapprove} openSingle={openSingle} />}
      {mode === "single" && (
        <SingleMode {...props} focusId={focusId} setFocusId={setFocusId} approve={approve} unapprove={unapprove} />
      )}
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-lg bg-foreground px-4 py-3 text-sm text-background shadow-lg"
        >
          {toast.text}
          <button
            className="font-semibold underline underline-offset-4"
            onClick={() => {
              setApproved(toast.undo);
              setToast(null);
            }}
          >
            Rückgängig
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Gesamt ---------- */

function AllMode(props: Props & { approve: (ids: string[], label: string) => void; openSingle: (id: string) => void }) {
  const { positions, approved } = props;
  const [ack, setAck] = useState(false);
  const open = positions.filter((p) => !approved[p.id]);
  const flagged = open.filter((p) => warnings(p).length);
  const lots = useMemo(() => {
    const m = new Map<string, PricedPosition[]>();
    for (const p of positions) m.set(p.lotLabel, [...(m.get(p.lotLabel) ?? []), p]);
    return [...m];
  }, [positions]);
  const byFlag = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of flagged) for (const f of warnings(p)) m.set(f, (m.get(f) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [flagged]);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {lots.map(([label, ps]) => {
          const net = ps.filter((p) => p.inTotal).reduce((s, p) => s + p.totalPrice, 0);
          const ok = ps.filter((p) => approved[p.id]).length;
          const fl = ps.filter((p) => !approved[p.id] && warnings(p).length).length;
          return (
            <div key={label} className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">{label}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">{eur(net)}</p>
              <p className="text-xs text-muted">
                {ok}/{ps.length} freigegeben{fl ? ` · ${fl} mit Hinweis` : ""}
              </p>
            </div>
          );
        })}
      </div>

      {flagged.length > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium">{flagged.length} offene Positionen sollten Sie sich ansehen</p>
            <button className={`${secondaryButton} ${compact}`} onClick={() => props.openSingle(flagged[0].id)}>
              Einzeln durchgehen
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {byFlag.map(([f, n]) => (
              <Badge key={f} tone="warn">
                {f}: {n}
              </Badge>
            ))}
          </div>
          <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border bg-background text-sm">
            {flagged.map((p) => (
              <li key={p.id}>
                <button
                  className="flex min-h-11 w-full items-baseline gap-3 px-3 py-2.5 text-left hover:bg-surface"
                  onClick={() => props.openSingle(p.id)}
                >
                  <span className="font-mono text-xs text-muted">{p.oz}</span>
                  <span className="min-w-0 flex-1">{p.shortText}</span>
                  <span className="hidden text-xs text-warning sm:inline">{warnings(p).join(", ")}</span>
                  <span className="tabular-nums">{eur(p.unitPrice)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {flagged.length > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-foreground" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>Ich habe die {flagged.length} markierten Positionen gesehen und übernehme sie unverändert ins Angebot.</span>
          </label>
        )}
        <div>
          <button
            className={primaryButton}
            disabled={!open.length || (flagged.length > 0 && !ack)}
            onClick={() => {
              props.approve(
                open.map((p) => p.id),
                `${open.length} Positionen freigegeben`,
              );
              setAck(false);
            }}
          >
            {open.length ? `Alle ${open.length} offenen Positionen freigeben` : "Alles freigegeben"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Abschnitte ---------- */

function SectionMode(
  props: Props & {
    approve: (ids: string[], label: string) => void;
    unapprove: (id: string) => void;
    openSingle: (id: string) => void;
  },
) {
  const { positions, approved } = props;
  const sections = useMemo(() => {
    const m = new Map<string, { lot: string; group: string; ps: PricedPosition[] }>();
    for (const p of positions) {
      const k = `${p.lot}|${p.group}`;
      if (!m.has(k)) m.set(k, { lot: p.lotLabel, group: p.group, ps: [] });
      m.get(k)!.ps.push(p);
    }
    return [...m.values()];
  }, [positions]);
  const [openSec, setOpenSec] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  let lastLot = "";
  return (
    <div className="flex flex-col gap-2">
      {sections.map((s) => {
        const id = `${s.lot}|${s.group}`;
        const ok = s.ps.filter((p) => approved[p.id]).length;
        const all = ok === s.ps.length;
        const fl = s.ps.filter((p) => !approved[p.id] && warnings(p).length).length;
        const net = s.ps.filter((p) => p.inTotal).reduce((x, p) => x + p.totalPrice, 0);
        const isOpen = openSec === id;
        const header = s.lot !== lastLot;
        lastLot = s.lot;
        const openIds = s.ps.filter((p) => !approved[p.id]).map((p) => p.id);
        return (
          <Fragment key={id}>
            {header && <h3 className="mt-3 text-sm font-semibold first:mt-0">{s.lot}</h3>}
            <div className={`rounded-lg border ${all ? "border-border" : "border-border-strong"}`}>
              <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <button
                  className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-2 text-left text-sm"
                  aria-expanded={isOpen}
                  onClick={() => setOpenSec(isOpen ? null : id)}
                >
                  <ChevronIcon className={`size-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-90" : ""}`} />
                  <span className="font-medium">{s.group || "Ohne Abschnitt"}</span>
                  <span className="text-xs text-muted tabular-nums">
                    {ok}/{s.ps.length}
                  </span>
                  {fl > 0 && <Badge tone="warn">{fl} mit Hinweis</Badge>}
                  {all && <Badge tone="ok">freigegeben</Badge>}
                </button>
                <span className="text-sm tabular-nums">{eur(net)}</span>
                {!all &&
                  (confirm === id ? (
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-warning">Inklusive {fl} markierter Positionen freigeben?</span>
                      <button
                        className={`${primaryButton} ${compact}`}
                        onClick={() => {
                          props.approve(openIds, `${s.group}: ${openIds.length} Positionen freigegeben`);
                          setConfirm(null);
                        }}
                      >
                        Ja, freigeben
                      </button>
                      <button className={`${secondaryButton} ${compact}`} onClick={() => setConfirm(null)}>
                        Abbrechen
                      </button>
                    </span>
                  ) : (
                    <button
                      className={`${secondaryButton} ${compact}`}
                      onClick={() =>
                        fl ? setConfirm(id) : props.approve(openIds, `${s.group}: ${openIds.length} Positionen freigegeben`)
                      }
                    >
                      Abschnitt freigeben
                    </button>
                  ))}
              </div>
              {isOpen && (
                <div className="overflow-x-auto border-t border-border">
                <table className="w-full min-w-[36rem] text-sm tabular-nums">
                  <tbody>
                    {s.ps.map((p) => (
                      <tr key={p.id} className="border-b border-border last:border-0 hover:bg-surface">
                        <td className="w-10 py-2 pl-3">
                          <input
                            type="checkbox"
                            className="size-4 accent-foreground"
                            aria-label={`${p.oz} freigeben`}
                            checked={!!approved[p.id]}
                            onChange={(e) => (e.target.checked ? props.approve([p.id], "") : props.unapprove(p.id))}
                          />
                        </td>
                        <td className="py-2 pr-2 font-mono text-xs text-muted">{p.oz}</td>
                        <td className="py-2 pr-2">
                          <button className="text-left hover:underline" onClick={() => props.openSingle(p.id)}>
                            {p.shortText}
                          </button>
                          <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
                            <StatusBadges p={p} original={props.originals[p.id]} />
                          </span>
                        </td>
                        <td className="py-2 pr-2 text-right whitespace-nowrap">
                          {qty(p.qty)} {p.unit}
                        </td>
                        <td className="py-2 pr-2 text-right">{eur(p.unitPrice)}</td>
                        <td className="py-2 pr-3 text-right">{p.inTotal ? eur(p.totalPrice) : `(${eur(p.totalPrice)})`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/* ---------- Einzeln ---------- */

function SingleMode(
  props: Props & {
    focusId: string | null;
    setFocusId: (id: string) => void;
    approve: (ids: string[], label: string) => void;
    unapprove: (id: string) => void;
  },
) {
  const { positions, approved, focusId, setFocusId } = props;
  const buildQueue = (f: QueueFilter) => {
    const ids = positions
      .filter((p) => (f === "all" ? true : f === "open" ? !approved[p.id] : !approved[p.id] && warnings(p).length))
      .map((p) => p.id);
    if (focusId && !ids.includes(focusId)) ids.unshift(focusId);
    return ids;
  };
  const initialFilter: QueueFilter = positions.some((p) => !approved[p.id] && warnings(p).length) ? "flagged" : "open";
  const [filter, setFilter] = useState<QueueFilter>(initialFilter);
  // Freeze queue membership while working through it, so approving doesn't make items jump.
  const [queueIds, setQueueIds] = useState<string[]>(() => buildQueue(initialFilter));
  const changeFilter = (f: QueueFilter) => {
    const ids = buildQueue(f);
    setFilter(f);
    setQueueIds(ids);
    if (ids[0] && !ids.includes(focusId ?? "")) setFocusId(ids[0]);
  };

  const byId = useMemo(() => new Map(positions.map((p) => [p.id, p])), [positions]);
  const idx = Math.max(0, queueIds.indexOf(focusId ?? ""));
  const p = byId.get(queueIds.includes(focusId ?? "") ? focusId! : (queueIds[0] ?? ""));
  const go = useCallback(
    (d: number) => {
      const n = queueIds[Math.min(queueIds.length - 1, Math.max(0, idx + d))];
      if (n) setFocusId(n);
    },
    [queueIds, idx, setFocusId],
  );
  const acceptNext = useCallback(() => {
    if (!p) return;
    props.approve([p.id], "");
    const next = queueIds.slice(idx + 1).find((id) => !approved[id]);
    if (next) setFocusId(next);
  }, [p, props, queueIds, idx, approved, setFocusId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "a" || e.key === "Enter") {
        e.preventDefault();
        acceptNext();
      } else if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        go(1);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        go(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [acceptNext, go]);

  const remaining = queueIds.filter((id) => !approved[id]).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      {/* Queue */}
      <div className="flex flex-col gap-2">
        <select className={`${field} py-2 text-sm`} value={filter} onChange={(e) => changeFilter(e.target.value as QueueFilter)} aria-label="Warteschlange">
          <option value="flagged">Mit Hinweis (offen)</option>
          <option value="open">Alle offenen</option>
          <option value="all">Alle Positionen</option>
        </select>
        <p className="text-xs text-muted">
          {remaining} von {queueIds.length} in dieser Liste offen
        </p>
        <ol className="max-h-64 overflow-y-auto lg:max-h-[560px] rounded-lg border border-border text-sm">
          {queueIds.map((id) => {
            const q = byId.get(id);
            if (!q) return null;
            return (
              <li key={id}>
                <button
                  onClick={() => setFocusId(id)}
                  aria-current={id === p?.id}
                  className={`flex w-full items-start gap-2 border-b border-border px-3 py-2 text-left last:border-0 ${id === p?.id ? "bg-surface" : "hover:bg-surface"}`}
                >
                  <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${approved[id] ? "bg-foreground" : warnings(q).length ? "bg-warning" : "border border-border-strong"}`} />
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-muted">{q.oz}</span>
                    <span className="block truncate">{q.shortText}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {!queueIds.length && <li className="px-3 py-6 text-center text-muted">Nichts mehr offen.</li>}
        </ol>
      </div>

      {/* Focus card */}
      {p ? (
        <div className="flex flex-col gap-4 rounded-lg border border-border-strong p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs text-muted">
                {p.oz} · {p.lotLabel} · {p.group}
              </p>
              <h3 className="mt-1 text-lg font-semibold">{p.shortText}</h3>
              <div className="mt-1 flex flex-wrap gap-1">
                <StatusBadges p={p} original={props.originals[p.id]} />
              </div>
            </div>
            <div className="text-right tabular-nums">
              <p className="text-xs text-muted">
                {qty(p.qty)} {p.unit} × {eur(p.unitPrice)}
              </p>
              <p className="text-xl font-semibold">{p.inTotal ? eur(p.totalPrice) : `(${eur(p.totalPrice)})`}</p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="flex flex-col gap-3 text-sm">
              <h4 className="text-xs font-semibold tracking-wide text-muted uppercase">Ausschreibung</h4>
              <p className="whitespace-pre-line">{p.longText}</p>
              <h4 className="mt-2 text-xs font-semibold tracking-wide text-muted uppercase">Vorschlag</h4>
              {p.match.note && <p className="text-muted">{p.match.note}</p>}
              <PriceBreakdown p={p} settings={props.settings} />
            </div>
            <Editor
              p={p}
              original={props.originals[p.id]}
              candidates={props.candidates[p.id] ?? []}
              articles={props.articles}
              copper={props.settings.copperEurPerKg}
              onEdit={(patch) => props.onEdit(p.id, patch)}
              onReset={() => props.onReset(p.id)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            {approved[p.id] ? (
              <button className={secondaryButton} onClick={() => props.unapprove(p.id)}>
                Freigabe zurücknehmen
              </button>
            ) : (
              <button className={primaryButton} onClick={acceptNext}>
                Annehmen und weiter <Kbd>A</Kbd>
              </button>
            )}
            <button className={secondaryButton} onClick={() => go(1)} disabled={idx >= queueIds.length - 1}>
              Überspringen <Kbd>J</Kbd>
            </button>
            <button className={secondaryButton} onClick={() => go(-1)} disabled={idx === 0}>
              Zurück <Kbd>K</Kbd>
            </button>
            <span className="ml-auto text-xs text-muted tabular-nums">
              {idx + 1} / {queueIds.length}
            </span>
          </div>
        </div>
      ) : (
        <div className="grid place-items-center rounded-lg border border-dashed border-border p-10 text-sm text-muted">
          Keine Position in dieser Liste.
        </div>
      )}
    </div>
  );
}

function PriceBreakdown({ p, settings }: { p: PricedPosition; settings: PricingSettings }) {
  const rows: [string, string][] =
    p.kind === "hourly"
      ? [["Stundensatz", eur(p.upLabor)]]
      : [
          [`Material-EK netto${p.match.components.length ? "" : " (geschätzt)"}`, eur(p.materialNetCost)],
          [`+ ${settings.materialMarkupPct} % Aufschlag = Stoffe`, eur(p.upMaterial)],
          [`Montage ${qty(p.match.laborMinutes)} min × ${eur(settings.hourlyRate)}/h = Lohn`, eur(p.upLabor)],
        ];
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-md bg-surface px-3 py-2 tabular-nums">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <dt className="text-muted">{k}</dt>
          <dd className="text-right">{v}</dd>
        </Fragment>
      ))}
      <dt className="font-medium">Einheitspreis</dt>
      <dd className="text-right font-medium">{eur(p.unitPrice)}</dd>
    </dl>
  );
}

function Editor(props: {
  p: PricedPosition;
  original?: MatchResult;
  candidates: Article[];
  articles: Map<string, Article>;
  copper: number;
  onEdit: (patch: Partial<MatchResult>) => void;
  onReset: () => void;
}) {
  const { p, original: o, candidates, articles, copper, onEdit } = props;
  const m = p.match;
  const first = m.components[0];
  const options = [...candidates];
  for (const c of m.components) {
    const a = articles.get(key(c));
    if (a && !options.some((x) => key(x) === key(a))) options.unshift(a);
  }
  const was = (changed: boolean, text: string) => (changed ? <span className="text-xs text-muted line-through">KI: {text}</span> : null);
  const oFirst = o?.components[0];

  return (
    <div className="flex flex-col gap-3 text-sm">
      <h4 className="text-xs font-semibold tracking-wide text-muted uppercase">Bearbeiten</h4>
      {p.kind !== "hourly" && (
        <label className="flex flex-col gap-1">
          <span className="font-medium">Hauptartikel</span>
          <select
            className={field}
            value={first ? key(first) : ""}
            onChange={(e) => {
              const a = options.find((x) => key(x) === e.target.value);
              onEdit({
                components: a ? [{ supplier: a.supplier, articleNo: a.articleNo, qtyPerUnit: first?.qtyPerUnit ?? 1 }, ...m.components.slice(1)] : [],
                estimatedMaterial: a ? null : m.estimatedMaterial ?? 0,
              });
            }}
          >
            <option value="">– kein Katalogartikel (Materialpreis schätzen) –</option>
            {options.map((a) => (
              <option key={key(a)} value={key(a)}>
                {a.text1} · {a.text2} · {netWithCopper(a, copper).toFixed(2)} €/{a.unit}
              </option>
            ))}
          </select>
          {was(
            !!o && (oFirst ? key(oFirst) : "") !== (first ? key(first) : ""),
            oFirst ? articles.get(key(oFirst))?.text1 ?? oFirst.articleNo : "kein Artikel",
          )}
          {m.components.slice(1).map((c) => {
            const a = articles.get(key(c));
            return (
              <span key={key(c)} className="text-xs text-muted">
                + {qty(c.qtyPerUnit)} × {a?.text1 ?? c.articleNo} ({a ? netWithCopper(a, copper).toFixed(2) : "?"} €/{a?.unit})
              </span>
            );
          })}
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {first && (
          <NumField
            label="Artikelmenge je Einheit"
            value={first.qtyPerUnit}
            step={0.01}
            onChange={(v) => onEdit({ components: [{ ...first, qtyPerUnit: v }, ...m.components.slice(1)] })}
            hint={was(!!oFirst && oFirst.qtyPerUnit !== first.qtyPerUnit, qty(oFirst?.qtyPerUnit ?? 0))}
          />
        )}
        {!first && p.kind !== "hourly" && (
          <NumField
            label="Material-EK geschätzt (€)"
            value={m.estimatedMaterial ?? 0}
            step={0.5}
            onChange={(v) => onEdit({ estimatedMaterial: v })}
            hint={was(!!o && (o.estimatedMaterial ?? 0) !== (m.estimatedMaterial ?? 0), eur(o?.estimatedMaterial ?? 0))}
          />
        )}
        {p.kind !== "hourly" && (
          <NumField
            label="Montagezeit je Einheit (min)"
            value={m.laborMinutes}
            onChange={(v) => onEdit({ laborMinutes: v })}
            hint={was(!!o && o.laborMinutes !== m.laborMinutes, `${qty(o?.laborMinutes ?? 0)} min`)}
          />
        )}
      </div>
      {p.bidderFields.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Fabrikat (Bieterangabe)</span>
            <input className={field} value={m.manufacturer} onChange={(e) => onEdit({ manufacturer: e.target.value })} />
            {was(!!o && o.manufacturer !== m.manufacturer, o?.manufacturer || "leer")}
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Typ (Bieterangabe)</span>
            <input className={field} value={m.type} onChange={(e) => onEdit({ type: e.target.value })} />
            {was(!!o && o.type !== m.type, o?.type || "leer")}
          </label>
        </div>
      )}
      {isEdited(m, o) && (
        <button className="self-start text-xs text-muted underline underline-offset-4" onClick={props.onReset}>
          Auf KI-Vorschlag zurücksetzen
        </button>
      )}
    </div>
  );
}

function StatusBadges({ p, original }: { p: PricedPosition; original?: MatchResult }) {
  return (
    <>
      {p.kind === "provisional" && <Badge>Bedarf</Badge>}
      {p.kind === "hourly" && <Badge>Stundenlohn</Badge>}
      {p.kind === "lumpSum" && <Badge>Pauschal</Badge>}
      {warnings(p).map((f) => (
        <Badge key={f} tone="warn">
          {f}
        </Badge>
      ))}
      {isEdited(p.match, original) && <Badge tone="ok">bearbeitet</Badge>}
    </>
  );
}

function NumField(props: { label: string; value: number; step?: number; onChange: (v: number) => void; hint?: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{props.label}</span>
      <input
        type="number"
        className={field}
        value={Number.isFinite(props.value) ? props.value : 0}
        step={props.step ?? 1}
        min={0}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      {props.hint}
    </label>
  );
}

export function Badge({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "warn" | "ok" }) {
  const cls =
    tone === "warn"
      ? "bg-warning-surface text-warning"
      : tone === "ok"
        ? "border border-border-strong bg-background text-foreground"
        : "border border-border bg-surface text-muted";
  return <span className={`rounded px-1.5 py-0.5 text-xs leading-tight whitespace-nowrap ${cls}`}>{children}</span>;
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-current/30 px-1 font-mono text-[11px] opacity-80">{children}</kbd>;
}
