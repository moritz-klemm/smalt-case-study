"use client";

import { useRef, useState } from "react";
import { streamClaude, StreamError } from "@/lib/claude-client";
import { Markdown, Typing } from "./Markdown";
import { field, primaryButton, secondaryButton } from "./ui";

export function OneShot() {
  const [prompt, setPrompt] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function run() {
    if (!prompt.trim() || busy) return;
    setOutput("");
    setError(null);
    setCopied(false);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamClaude(
        [{ role: "user", content: prompt.trim() }],
        (chunk) => setOutput((o) => o + chunk),
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof StreamError ? err.message : "Couldn’t reach the server. Check your connection and try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const hasResult = busy || output || error;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="flex flex-col gap-2"
      >
        <label htmlFor="oneshot-input" className="text-sm font-medium">
          Prompt
        </label>
        <textarea
          id="oneshot-input"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              run();
            }
          }}
          rows={5}
          placeholder="Ask anything. Each run starts fresh, with no memory of earlier prompts."
          className={`${field} resize-y`}
        />
        <div className="flex items-center gap-3">
          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className={secondaryButton}>
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!prompt.trim()} className={primaryButton}>
              Run
            </button>
          )}
          <span className="text-xs text-muted max-sm:hidden">⌘ / Ctrl + Enter</span>
        </div>
      </form>

      {hasResult && (
        <section aria-labelledby="oneshot-result" className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 id="oneshot-result" className="text-sm font-medium">
              Response
            </h2>
            {output && !busy && (
              <button type="button" onClick={copy} className={`${secondaryButton} min-h-9 px-3 text-xs`}>
                {copied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
          <div
            aria-live="polite"
            className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-border px-4 py-4 text-[15px] sm:px-6"
          >
            {error ? (
              <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger">
                {error}
              </p>
            ) : output ? (
              <div className="max-w-[65ch]">
                <Markdown>{output}</Markdown>
              </div>
            ) : (
              <Typing />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
