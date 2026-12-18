"use client";

import { useRef, useState } from "react";
import { Chat } from "./Chat";
import { OneShot } from "./OneShot";

const TABS = [
  { id: "chat", label: "Chat" },
  { id: "oneshot", label: "Single prompt" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function ClaudePlayground() {
  const [tab, setTab] = useState<TabId>("chat");
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({ chat: null, oneshot: null });

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div
        role="tablist"
        aria-label="Mode"
        onKeyDown={onKeyDown}
        className="inline-flex self-start rounded-xl bg-surface p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            className={`min-h-10 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
              tab === t.id
                ? "bg-background shadow-[0_1px_3px_rgb(0_0_0/0.12)]"
                : "text-muted hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Both panels stay mounted so switching keeps their state. */}
      {TABS.map((t) => (
        <div
          key={t.id}
          id={`panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`tab-${t.id}`}
          hidden={tab !== t.id}
          className="min-h-0 flex-1 flex-col data-[on=true]:flex"
          data-on={tab === t.id}
        >
          {t.id === "chat" ? <Chat /> : <OneShot />}
        </div>
      ))}
    </div>
  );
}
