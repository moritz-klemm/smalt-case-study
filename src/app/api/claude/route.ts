import Anthropic from "@anthropic-ai/sdk";
import { ERROR_MARKER } from "@/lib/claude-client";

// Server-only: the key is read from ANTHROPIC_API_KEY (.env.local locally,
// a Secret Manager secret on Firebase App Hosting). Never shipped to the browser.
const client = new Anthropic();

const MODEL = "claude-opus-5-5";

type Body = {
  messages?: Anthropic.Beta.BetaMessageParam[];
  system?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  const messages = body?.messages;

  if (!Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "messages is required" }, { status: 400 });
  }

  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    output_config: { effort: "medium" },
    // Server-side refusal fallback: if Opus 5.5 declines, the API retries
    // on a suitable fallback model within the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    ...(body?.system ? { system: body.system } : {}),
    messages,
  });

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(encoder.encode("\n\n_Claude declined this request._"));
        } else if (final.stop_reason === "max_tokens") {
          controller.enqueue(encoder.encode("\n\n_Response cut off at the length limit._"));
        }
      } catch (err) {
        let message = "Something went wrong. Try again.";
        if (err instanceof Anthropic.AuthenticationError) {
          message = "Authentication failed. Check that ANTHROPIC_API_KEY is set and valid.";
        } else if (err instanceof Anthropic.RateLimitError) {
          message = "Rate limited. Wait a moment and try again.";
        } else if (err instanceof Anthropic.APIError) {
          message = `API error ${err.status ?? ""}: ${err.message}`;
        } else if (err instanceof Error) {
          message = err.message;
        }
        controller.enqueue(encoder.encode(`${ERROR_MARKER}${message}`));
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
