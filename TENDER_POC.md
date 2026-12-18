# Angebot aus Ausschreibung (POC)

GAEB-Leistungsverzeichnis (X83) rein, bepreistes Angebot als PDF, CSV und GAEB X84 raus.

## Starten

```bash
npm install          # neu: fast-xml-parser, pdf-lib
npm run dev          # http://localhost:3000
```

`ANTHROPIC_API_KEY` in `.env.local` (oder `ant auth login`). Ohne Key läuft das Matching
im Fallback (bester Texttreffer, alles als "Unsichere Zuordnung" markiert).

## Ablauf

1. **Ausschreibung laden**: Beispiel (grundschule-am-park.X83 aus dem Smalt-Bucket) oder eigene .X83.
2. **Kalkulationsgrundlagen**: Stundensatz, Materialaufschlag, Kupfer-DEL, angebotene Lose.
3. **Matching** in Blöcken à 8 Positionen: BM25 grenzt 7.561 Datanorm-Artikel auf 20 Kandidaten
   je Position ein, Claude wählt Artikel + Menge je Einheit, schätzt Montagezeit, füllt Fabrikat/Typ.
4. **Prüfen**: Tabelle mit Flags (unsicher, geschätzt, Bieterangabe fehlt), Artikel tauschen,
   Mengen/Zeiten ändern, "geprüft" markieren. Preise rechnen live neu.
5. **Export**: PDF (Angebotsschreiben), CSV (Excel, deutsches Format), X84 (Original-X83 mit UP/UPComp/IT
   und ausgefüllten Bieterangaben).

## Kalkulation

- Stoffe = Σ (Netto-EK aus DATPREIS × Menge je Einheit) inkl. Kupferzuschlag × (1 + Aufschlag)
- Lohn = Montagezeit / 60 × Stundensatz; Stundenlohnpositionen: Satz (Meister +25 %, Helfer −20 %)
- EP = Lohn + Stoffe (je auf 2 Nachkommastellen), GP = EP × Menge
- Bedarfspositionen werden bepreist, zählen aber nicht zur Summe (Vorbemerkung)
- Kein passender Artikel: Claude schätzt den Material-EK, Position wird markiert

## Code

- `src/lib/tender/gaeb.ts` – X83-Parser (Lose, Gruppen, Positionsarten, Bieterangaben)
- `src/lib/tender/datanorm.ts` – Datanorm 5 (A/Z/P-Sätze, CP850, Preiseinheit, Kupfer)
- `src/lib/tender/search.ts` – BM25-Kandidatensuche
- `src/lib/tender/match.ts` – Claude-Zuordnung (structured output) + Fallback
- `src/lib/tender/pricing.ts` – Preise, Flags, Summen
- `src/lib/tender/{pdf,csv,x84}.ts` – Exporte
- `src/app/api/tender/{parse,match,export}` – API-Routen, `src/components/TenderOffer.tsx` – UI
