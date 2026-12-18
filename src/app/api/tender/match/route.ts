import Anthropic from "@anthropic-ai/sdk";
import { matchPositions } from "@/lib/tender/match";
import type { Position } from "@/lib/tender/types";

export const maxDuration = 300;


export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { positions?: Position[]; copperEurPerKg?: number } | null;
  if (!body?.positions?.length) return Response.json({ error: "positions is required" }, { status: 400 });
  try {
    return Response.json(await matchPositions(body.positions, body.copperEurPerKg ?? 9.5));
  } catch (err) {
    let message = err instanceof Error ? err.message : "Zuordnung fehlgeschlagen.";
    if (err instanceof Anthropic.AuthenticationError) message = "ANTHROPIC_API_KEY ungültig.";
    else if (err instanceof Anthropic.RateLimitError) message = "Rate Limit erreicht. Gleich nochmal versuchen.";
    else if (err instanceof Anthropic.APIError) message = `API-Fehler ${err.status ?? ""}: ${err.message}`;
    return Response.json({ error: message }, { status: 502 });
  }
}
