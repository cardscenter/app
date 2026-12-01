import { NextResponse } from "next/server";
import { withCronLogging } from "@/lib/cron-logging";
import { resolveCronTrigger } from "@/lib/cron-auth";
import { CRON_JOBS } from "@/lib/cron-jobs";

// GET /api/cron/webshop-restock-digest
// Voorraadmeldingen van de webshop (2026-12-02). Draait primair in-process om
// 19:30 winkeltijd via de webshop-restock-scheduler; deze route is safety-net + "Run nu".
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const trigger = await resolveCronTrigger(request);
  if (!trigger) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await withCronLogging("webshop-restock-digest", async (run) => {
    const r = await CRON_JOBS["webshop-restock-digest"]();
    run.setItemsProcessed(r.itemsProcessed);
    return r.result;
  }, trigger);

  return NextResponse.json(result);
}
