"use client";

import { useRef, useState } from "react";
import { streamClaude } from "@/lib/claude-client";

export function OneShot() {
  const [prompt, setPrompt] = useState("");
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || busy) return;
    setOutput("");
    setBusy(true);
    abortRef.current = new AbortController();
    try {
      await streamClaude(
        [{ role: "user", content: prompt.trim() }],
        (chunk) => setOutput((o) => o + chunk),
        abortRef.current.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") setOutput(`[Error] ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 min-h-0">
      <form onSubmit={run} className="flex flex-col gap-2">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={6}
          placeholder="Enter a single prompt. No conversation history is kept."
          className="resize-y rounded-lg border border-black/15 dark:border-white/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-foreground"
        />
        <div className="flex gap-2">
          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-lg border px-4 py-2 text-sm">
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!prompt.trim()} className="rounded-lg bg-foreground px-4 py-2 text-sm text-background disabled:opacity-40">
              Run
            </button>
          )}
        </div>
      </form>
      <div className="flex-1 overflow-y-auto whitespace-pre-wrap rounded-lg border border-black/10 dark:border-white/15 p-4 text-sm">
        {output || <span className="opacity-60">{busy ? "…" : "Output appears here."}</span>}
      </div>
    </div>
  );
}
