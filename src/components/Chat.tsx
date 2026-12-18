"use client";

import { useRef, useState } from "react";
import { streamClaude, type ChatMessage } from "@/lib/claude-client";

export function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;

    const history: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    abortRef.current = new AbortController();

    try {
      await streamClaude(
        history,
        (chunk) =>
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            next[next.length - 1] = { ...last, content: last.content + chunk };
            return next;
          }),
        abortRef.current.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", content: `[Error] ${(err as Error).message}` };
          return next;
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 min-h-0">
      <div className="flex-1 overflow-y-auto space-y-3 rounded-lg border border-black/10 dark:border-white/15 p-4">
        {messages.length === 0 && (
          <p className="text-sm opacity-60">Start a conversation. Context is kept across turns.</p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
              m.role === "user"
                ? "ml-auto bg-foreground text-background"
                : "bg-black/5 dark:bg-white/10"
            }`}
          >
            {m.content || (busy && i === messages.length - 1 ? "…" : "")}
          </div>
        ))}
      </div>
      <form onSubmit={send} className="flex gap-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) send(e);
          }}
          rows={2}
          placeholder="Message Claude… (Enter to send, Shift+Enter for newline)"
          className="flex-1 resize-none rounded-lg border border-black/15 dark:border-white/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-foreground"
        />
        {busy ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-lg border px-4 text-sm">
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim()} className="rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-40">
            Send
          </button>
        )}
        <button
          type="button"
          onClick={() => setMessages([])}
          disabled={busy || messages.length === 0}
          className="rounded-lg border px-3 text-sm disabled:opacity-40"
        >
          Clear
        </button>
      </form>
    </div>
  );
}
