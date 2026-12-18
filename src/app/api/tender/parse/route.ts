import { loadSampleTender } from "@/lib/tender/catalog";
import { parseGaeb } from "@/lib/tender/gaeb";

/** POST multipart with "file" (an .X83), or no file to load the sample tender. */
export async function POST(request: Request) {
  try {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const xml = file instanceof File ? await file.text() : await loadSampleTender();
    const tender = parseGaeb(xml);
    if (!tender.positions.length) return Response.json({ error: "Keine Positionen im Leistungsverzeichnis gefunden." }, { status: 422 });
    return Response.json({ tender, xml });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Datei konnte nicht gelesen werden." }, { status: 400 });
  }
}
