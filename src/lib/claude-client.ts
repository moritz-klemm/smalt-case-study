export type ChatMessage = { role: "user" | "assistant"; content: string };

/** Separator the API route uses to signal an error after streaming has begun. */
export const ERROR_MARKER = "\u001eERROR:";

export class StreamError extends Error {}

/**
 * POSTs to /api/claude and calls onText with each streamed chunk.
 * Throws StreamError if the server reports an error (before or mid-stream).
 */
export async function streamClaude(
  messages: ChatMessage[],
  onText: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/claude", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new StreamError(err.error ?? "Request failed");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let errored = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    if (errored) {
      buffer += chunk;
      continue;
    }
    const idx = chunk.indexOf(ERROR_MARKER);
    if (idx === -1) {
      onText(chunk);
    } else {
      if (idx > 0) onText(chunk.slice(0, idx));
      errored = true;
      buffer = chunk.slice(idx + ERROR_MARKER.length);
    }
  }
  if (errored) throw new StreamError(buffer.trim() || "Something went wrong");
}
