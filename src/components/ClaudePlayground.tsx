"use client";

import { useState } from "react";
import { Chat } from "./Chat";
import { OneShot } from "./OneShot";

const TABS = { chat: "Chat", oneshot: "Single prompt" } as const;

export function ClaudePlayground() {
  const [tab, setTab] = useState<keyof typeof TABS>("chat");
  return (
    <div className="flex flex-1 flex-col gap-4 min-h-0">
      <div className="flex gap-1 rounded-lg bg-black/5 dark:bg-white/10 p-1 self-start">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((key) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-md px-3 py-1.5 text-sm ${
              tab === key ? "bg-background shadow-sm" : "opacity-70 hover:opacity-100"
            }`}
          >
            {TABS[key]}
          </button>
        ))}
      </div>
      {/* Both stay mounted so switching tabs doesn't lose state */}
      <div className={tab === "chat" ? "flex flex-1 min-h-0" : "hidden"}><Chat /></div>
      <div className={tab === "oneshot" ? "flex flex-1 min-h-0" : "hidden"}><OneShot /></div>
    </div>
  );
}
