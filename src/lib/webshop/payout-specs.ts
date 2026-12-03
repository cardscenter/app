import "server-only";
import { prisma } from "@/lib/prisma";
import { shopifyGraphql, shopifyRest } from "@/lib/webshop/shopify-admin";
import { isMarginLine, round2 } from "@/lib/webshop/margin-config";

/**
 * Webshop-margeregeling (2026-12-04): per Shopify Payments-uitbetaling uitrekenen welk deel omzet margekaarten,
 * 21%-producten, verzending, terugbetalingen en kosten is. Elke betaling of terugbetaling in de uitbetaling hoort
 * bij één bestelling; dat bedrag wordt naar verhouding verdeeld over de regels van die bestelling (marge / 21% /
 * verzending). Shopify-kosten komen per transactie uit de balans. De afrondingscent gaat naar de kosten, zodat de
 * som exact het bedrag op de bank is. Alleen lezen in Shopify; opslag in ShopifyPayoutSpec.
 */

export const PAYOUT_SINCE = "2026-01-01";

type RestPayout = { id: number; status: string; date: string; amount: string };
type RestTx = { type: string; amount: string; fee: string; source_order_id: number | null };

type OrderSplit = { marge: number; normaal: number; ship: number };

const LINE_FIELDS = `title discountedTotalSet { shopMoney { amount } } product { productType vendor tags }`;
const ORDER_FIELDS = `id legacyResourceId
  totalShippingPriceSet { shopMoney { amount } }
  lineItems(first: 100) { pageInfo { hasNextPage endCursor } nodes { ${LINE_FIELDS} } }`;

type LineNode = { title: string; discountedTotalSet: { shopMoney: { amount: string } }; product: { productType: string; vendor: string; tags: string[] } | null };
type LineConn = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: LineNode[] };
type OrderNode = {
  id: string;
  legacyResourceId: string;
  totalShippingPriceSet: { shopMoney: { amount: string } };
  lineItems: LineConn;
} | null;

/** Bestellingen met meer dan 100 regels (setbouwers): de rest van de regels ophalen. */
async function remainingLines(orderGid: string, after: string): Promise<LineNode[]> {
  const out: LineNode[] = [];
  let cursor: string | null = after;
  while (cursor) {
    const d: { order: { lineItems: LineConn } } = await shopifyGraphql(
      `query($id: ID!, $after: String) { order(id: $id) { lineItems(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${LINE_FIELDS} } } } }`,
      { id: orderGid, after: cursor },
    );
    out.push(...d.order.lineItems.nodes);
    cursor = d.order.lineItems.pageInfo.hasNextPage ? d.order.lineItems.pageInfo.endCursor : null;
  }
  return out;
}

async function fetchOrderSplits(ids: string[], cache: Map<string, OrderSplit>) {
  const todo = [...new Set(ids)].filter((id) => !cache.has(id));
  for (let i = 0; i < todo.length; i += 8) {
    const chunk = todo.slice(i, i + 8);
    const data = await shopifyGraphql<{ nodes: OrderNode[] }>(
      `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Order { ${ORDER_FIELDS} } } }`,
      { ids: chunk.map((id) => `gid://shopify/Order/${id}`) },
    );
    for (const o of data.nodes) {
      if (!o) continue;
      let marge = 0, normaal = 0;
      const lines = o.lineItems.pageInfo.hasNextPage && o.lineItems.pageInfo.endCursor
        ? [...o.lineItems.nodes, ...(await remainingLines(o.id, o.lineItems.pageInfo.endCursor))]
        : o.lineItems.nodes;
      for (const l of lines) {
        const amt = Number(l.discountedTotalSet.shopMoney.amount);
        if (isMarginLine({ productType: l.product?.productType, vendor: l.product?.vendor, title: l.title, tags: l.product?.tags })) marge += amt;
        else normaal += amt;
      }
      cache.set(String(o.legacyResourceId), { marge, normaal, ship: Number(o.totalShippingPriceSet.shopMoney.amount) });
    }
  }
}

async function computeSpec(p: RestPayout, cache: Map<string, OrderSplit>) {
  const txs: RestTx[] = [];
  let page: string | null = `/shopify_payments/balance/transactions.json?payout_id=${p.id}&limit=250`;
  while (page) {
    const r: { data: { transactions: RestTx[] }; next: string | null } = await shopifyRest<{ transactions: RestTx[] }>(page);
    txs.push(...r.data.transactions.filter((t) => t.type !== "payout"));
    page = r.next;
  }
  await fetchOrderSplits(txs.filter((t) => t.source_order_id).map((t) => String(t.source_order_id)), cache);

  const s = { marge: 0, normaal: 0, ship: 0, refundMarge: 0, refundNormaal: 0, refundShip: 0, fees: 0, adjust: 0, other: 0 };
  let partialOrders = 0;
  for (const t of txs) {
    const amount = Number(t.amount);
    s.fees -= Number(t.fee);
    const o = t.source_order_id ? cache.get(String(t.source_order_id)) : undefined;
    if ((t.type === "charge" || t.type === "refund") && o) {
      const base = o.marge + o.normaal + o.ship;
      if (base <= 0) { s.other += amount; continue; }
      const k = amount / base;
      if (t.type === "charge") {
        s.marge += o.marge * k; s.normaal += o.normaal * k; s.ship += o.ship * k;
        if (Math.abs(amount - base) > 0.05) partialOrders++;
      } else {
        s.refundMarge += o.marge * k; s.refundNormaal += o.normaal * k; s.refundShip += o.ship * k;
      }
    } else if (["adjustment", "chargeback", "dispute", "reserve"].includes(t.type)) s.adjust += amount;
    else s.other += amount;
  }
  const r = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, round2(v)])) as typeof s;
  const total = round2(Object.values(r).reduce((a, b) => a + b, 0));
  r.fees = round2(r.fees + (Number(p.amount) - total)); // afrondingscent
  return { ...r, txCount: txs.length, partialOrders };
}

/**
 * Nieuwe of gewijzigde uitbetalingen sinds PAYOUT_SINCE bijwerken, binnen een tijdsbudget (een server-actie mag
 * niet eindeloos duren). Geeft terug hoeveel er nog openstaan; dan nogmaals aanroepen.
 */
export async function syncPayoutSpecs({ budgetMs = 45_000, force = false }: { budgetMs?: number; force?: boolean } = {}) {
  const started = Date.now();
  const payouts: RestPayout[] = [];
  let page: string | null = `/shopify_payments/payouts.json?limit=250&date_min=${PAYOUT_SINCE}`;
  while (page) {
    const r: { data: { payouts: RestPayout[] }; next: string | null } = await shopifyRest<{ payouts: RestPayout[] }>(page);
    payouts.push(...r.data.payouts);
    page = r.next;
  }
  const existing = new Map(
    (await prisma.shopifyPayoutSpec.findMany({ select: { id: true, status: true, computedAt: true } })).map((e) => [e.id, e]),
  );
  // nieuw of status gewijzigd; met force alles wat niet in de laatste 10 minuten al berekend is (herhaald klikken loopt door)
  const recent = Date.now() - 10 * 60_000;
  const todo = payouts
    .filter((p) => {
      const e = existing.get(String(p.id));
      return force ? (e?.computedAt?.getTime() ?? 0) < recent : e?.status !== p.status;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const cache = new Map<string, OrderSplit>();
  let done = 0;
  for (const p of todo) {
    if (Date.now() - started > budgetMs) break;
    const spec = await computeSpec(p, cache);
    const data = { date: p.date, status: p.status, amount: Number(p.amount), ...spec, computedAt: new Date() };
    await prisma.shopifyPayoutSpec.upsert({ where: { id: String(p.id) }, create: { id: String(p.id), ...data }, update: data });
    done++;
  }
  return { total: payouts.length, updated: done, remaining: todo.length - done };
}
