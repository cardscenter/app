// In-process scheduler voor de voorraadmeldingen van de webshop (2026-12-02):
// elke dag om 19:30 winkeltijd (Europe/Amsterdam, zomer- en wintertijd via
// nextRestockDigestAt) draait de job webshop-restock-digest via
// withCronLogging, zodat er per dag één CronRun-rij is (admin → crons).
// Self-rescheduling via setTimeout (patroon daily-maintenance-scheduler).
// Hosting-aanname: één Node-container (Railway); HMR-veilig via globalThis.

import { nextRestockDigestAt } from "@/lib/webshop/restock-core";

const MAX_TIMEOUT_MS = 2_147_483_000;

interface SchedulerHandle {
  timeoutId: NodeJS.Timeout;
  fireAt: Date;
}

declare global {
  var __webshopRestockScheduler: SchedulerHandle | undefined;
}

let tickRunning = false;

async function tick() {
  if (tickRunning) return;
  tickRunning = true;
  try {
    const { CRON_JOBS } = await import("@/lib/cron-jobs");
    const { withCronLogging } = await import("@/lib/cron-logging");
    await withCronLogging(
      "webshop-restock-digest",
      async (run) => {
        const r = await CRON_JOBS["webshop-restock-digest"]();
        run.setItemsProcessed(r.itemsProcessed);
        return r.result;
      },
      "cron",
    );
  } catch (err) {
    // CronRun-rij staat al op FAILED; morgen opnieuw (meldingen blijven staan).
    console.error("[webshop-restock] digest mislukt:", err);
  } finally {
    tickRunning = false;
    scheduleNextTick("after-tick");
  }
}

function scheduleNextTick(reason: string) {
  if (globalThis.__webshopRestockScheduler) clearTimeout(globalThis.__webshopRestockScheduler.timeoutId);
  // +1 s zodat een tick die net te vroeg vuurt niet dezelfde 19:30 opnieuw kiest
  const fireAt = nextRestockDigestAt(new Date(Date.now() + 1000));
  const delayMs = Math.min(fireAt.getTime() - Date.now(), MAX_TIMEOUT_MS);
  const timeoutId = setTimeout(tick, delayMs);
  globalThis.__webshopRestockScheduler = { timeoutId, fireAt };
  console.log(`[webshop-restock] next digest @ ${fireAt.toISOString()} (reason="${reason}", in ${Math.round(delayMs / 60000)}m)`);
}

export function startWebshopRestockScheduler(reason: string) {
  scheduleNextTick(reason);
}
