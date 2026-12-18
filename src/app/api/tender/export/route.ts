import { offerToCsv } from "@/lib/tender/csv";
import { offerToPdf } from "@/lib/tender/pdf";
import { offerToX84 } from "@/lib/tender/x84";
import type { Offer } from "@/lib/tender/types";

type Body = { format: "pdf" | "csv" | "x84"; offer: Offer; xml?: string };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body?.offer) return Response.json({ error: "offer is required" }, { status: 400 });
  const base = `Angebot_${(body.offer.tender.projectId || "LV").replace(/[^\w.-]+/g, "_")}`;
  const file = (data: BodyInit, type: string, ext: string) =>
    new Response(data, {
      headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${base}.${ext}"`, "Cache-Control": "no-store" },
    });

  switch (body.format) {
    case "csv":
      return file(offerToCsv(body.offer), "text/csv; charset=utf-8", "csv");
    case "pdf":
      return file(Buffer.from(await offerToPdf(body.offer)), "application/pdf", "pdf");
    case "x84":
      if (!body.xml) return Response.json({ error: "xml (original X83) is required for X84" }, { status: 400 });
      return file(offerToX84(body.xml, body.offer), "application/xml; charset=utf-8", "X84");
    default:
      return Response.json({ error: "format must be pdf, csv or x84" }, { status: 400 });
  }
}
