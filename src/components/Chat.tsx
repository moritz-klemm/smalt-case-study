"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { streamClaude, StreamError, type ChatMessage } from "@/lib/claude-client";
import { Markdown, Typing } from "./Markdown";
import { field, primaryButton, secondaryButton } from "./ui";

type UiMessage = ChatMessage & { error?: boolean };

export function Chat() {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  // Follow the stream unless the reader has scrolled up.
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Grow the composer with its content, up to ~8 lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  function updateLast(fn: (m: UiMessage) => UiMessage) {
    setMessages((prev) => [...prev.slice(0, -1), fn(prev[prev.length - 1])]);
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;

    // Failed replies are shown but never sent back to the model.
    const history: ChatMessage[] = [...messages, { role: "user" as const, content: text }]
      .filter((m) => !("error" in m && m.error))
      .map(({ role, content }) => ({ role, content }));

    setMessages((prev) => [...prev, { role: "user", content: text }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    stickToBottom.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamClaude(
        history,
        (chunk) => updateLast((m) => ({ ...m, content: m.content + chunk })),
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        updateLast((m) => (m.content ? m : { ...m, content: "_Stopped._" }));
      } else {
        const msg = err instanceof StreamError ? err.message : "Couldn’t reach the server. Check your connection and try again.";
        updateLast((m) => ({ ...m, content: msg, error: true }));
      }
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function newChat() {
    setMessages([]);
    inputRef.current?.focus();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        ref={logRef}
        role="log"
        aria-label="Conversation"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-border px-4 py-5 sm:px-6"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <p className="font-medium">Start a conversation</p>
            <p className="max-w-xs text-sm text-muted">
              Claude remembers earlier messages until you start a new chat.
            </p>
          </div>
        ) : (
          <ol className="flex flex-col gap-6">
            {messages.map((m, i) => {
              const pending = busy && i === messages.length - 1 && !m.content;
              if (m.role === "user") {
                return (
                  <li key={i} className="flex justify-end">
                    <span className="sr-only">You said:</span>
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-foreground px-4 py-2.5 text-[15px] leading-relaxed text-background">
                      {m.content}
                    </div>
                  </li>
                );
              }
              return (
                <li key={i} className="max-w-[65ch] text-[15px]">
                  <span className="sr-only">Claude said:</span>
                  {pending ? (
                    <Typing />
                  ) : m.error ? (
                    <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger">
                      {m.content}
                    </p>
                  ) : (
                    <Markdown>{m.content}</Markdown>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex items-end gap-2"
      >
        <label htmlFor="chat-input" className="sr-only">
          Message Claude
        </label>
        <textarea
          id="chat-input"
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          placeholder="Message Claude…"
          aria-describedby="chat-hint"
          className={`${field} min-h-11 resize-none`}
        />
        {busy ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className={secondaryButton}>
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim()} className={primaryButton}>
            Send
          </button>
        )}
        <button
          type="button"
          onClick={newChat}
          disabled={busy || messages.length === 0}
          className={`${secondaryButton} max-sm:px-3`}
        >
          New chat
        </button>
      </form>
      <p id="chat-hint" className="-mt-1 text-xs text-muted max-sm:hidden">
        Enter to send · Shift + Enter for a new line
      </p>
    </div>
  );
}
