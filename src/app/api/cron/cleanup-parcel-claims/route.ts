import { NextResponse } from "next/server";
import { withCronLogging } from "@/lib/cron-logging";
import { resolveCronTrigger } from "@/lib/cron-auth";
import { CRON_JOBS } from "@/lib/cron-jobs";

// GET /api/cron/cleanup-parcel-claims
// Pakketmeldingen van de webshop (2026-12-09): bestanden en persoonsgegevens weg 12 maanden na sluiten.
// Draait primair elke nacht in-process via de daily-maintenance-scheduler; deze route is safety-net + "Run nu".
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const trigger = await resolveCronTrigger(request);
  if (!trigger) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await withCronLogging("cleanup-parcel-claims", async (run) => {
    const r = await CRON_JOBS["cleanup-parcel-claims"]();
    run.setItemsProcessed(r.itemsProcessed);
    return r.result;
  }, trigger);

  return NextResponse.json(result);
}
