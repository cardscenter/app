import { NextResponse } from "next/server";
import { withCronLogging } from "@/lib/cron-logging";
import { resolveCronTrigger } from "@/lib/cron-auth";
import { CRON_JOBS } from "@/lib/cron-jobs";

// GET /api/cron/sync-payout-specs
// Webshop-margeregeling (2026-12-04): nieuwe Shopify-uitbetalingen uitsplitsen. Draait primair in-process
// elke nacht via de daily-maintenance-scheduler; deze route is safety-net + "Run nu".
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const trigger = await resolveCronTrigger(request);
  if (!trigger) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await withCronLogging("sync-payout-specs", async (run) => {
    const r = await CRON_JOBS["sync-payout-specs"]();
    run.setItemsProcessed(r.itemsProcessed);
    return r.result;
  }, trigger);

  return NextResponse.json(result);
}
