import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Shopify en mail nabootsen: de test raakt de echte webshop en Resend nooit.
const shop = vi.hoisted(() => ({
  configured: true,
  variants: new Map<string, { available: boolean; status?: string; title?: string }>(),
}));
const sent = vi.hoisted(() => ({ mails: [] as { to: string; subject: string; html: string; headers?: Record<string, string> }[], fail: new Set<string>() }));

vi.mock("@/lib/webshop/shopify-admin", () => ({
  isShopifyConfigured: () => shop.configured,
  shopifyImageSized: (u: string | null) => u,
  getShopifyVariants: async (ids: string[]) => {
    const m = new Map();
    for (const id of ids) {
      const v = shop.variants.get(id);
      if (!v) continue;
      m.set(id, {
        variantId: id, productId: `p${id}`, available: v.available, price: "2.49",
        title: v.title ?? `Kaart ${id}`, handle: `kaart-${id}`, status: v.status ?? "ACTIVE", imageUrl: null,
      });
    }
    return m;
  },
}));
vi.mock("@/lib/email/send-email", () => ({
  sendEmail: async (a: { to: string; subject: string; html: string; headers?: Record<string, string> }) => {
    if (sent.fail.has(a.to)) throw new Error("resend down");
    sent.mails.push(a);
    return { ok: true };
  },
}));

import { prisma } from "@/lib/prisma";
import { cancelRestockForEmail, listRestockForEmail, runRestockDigest, subscribeRestock, unsubscribeRestock } from "@/lib/webshop/restock";

process.env.AUTH_SECRET ??= "test-secret-voor-restock";

const TAG = `rs${Date.now().toString(36)}`;
const mail = (n: string) => `${TAG}-${n}@test.local`;
// variant-id's uniek per run (cijfers)
const base = Number(String(Date.now()).slice(-9)) * 10;
const V1 = String(base + 1), V2 = String(base + 2), V3 = String(base + 3);
const input = (email: string, variantId: string, extra: Record<string, unknown> = {}) =>
  ({ v: 1 as const, email, variantId, handle: `kaart-${variantId}`, locale: "nl", root: "/", action: "on" as const, ...extra });

async function rows(email: string) {
  return prisma.webshopRestockRequest.findMany({ where: { email }, orderBy: { variantId: "asc" } });
}

describe("voorraadmeldingen webshop", () => {
  beforeEach(() => {
    shop.configured = true;
    shop.variants.clear();
    shop.variants.set(V1, { available: false });
    shop.variants.set(V2, { available: false });
    shop.variants.set(V3, { available: false });
    sent.mails.length = 0;
    sent.fail.clear();
  });

  afterAll(async () => {
    await prisma.webshopRestockRequest.deleteMany({ where: { email: { startsWith: TAG } } });
    await prisma.$disconnect();
  });

  it("aanmelden: bewaart, dubbele klik = already, geen mail", async () => {
    const r1 = await subscribeRestock(input(mail("a"), V1), "https://cards-center.nl");
    expect(r1).toEqual({ ok: true, already: false });
    const r2 = await subscribeRestock(input(mail("a"), V1), "https://cards-center.nl");
    expect(r2).toEqual({ ok: true, already: true });
    const list = await rows(mail("a"));
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe(`Kaart ${V1}`);
    expect(list[0].shopBase).toBe("https://cards-center.nl");
    expect(sent.mails).toHaveLength(0);
  });

  it("weigert onbekende of al leverbare varianten", async () => {
    expect(await subscribeRestock(input(mail("b"), "999999999999"), "https://cards-center.nl")).toEqual({ ok: false, error: "unknown" });
    shop.variants.set(V2, { available: true });
    expect(await subscribeRestock(input(mail("b"), V2), "https://cards-center.nl")).toEqual({ ok: false, error: "available" });
  });

  it("zonder Shopify-koppeling toch bewaard met titel uit de handle; markt uit de prefix", async () => {
    shop.configured = false;
    const r = await subscribeRestock(input(mail("c"), V3, { root: "/de-de/", locale: "de" }), "https://cards-center.nl");
    expect(r.ok).toBe(true);
    const [row] = await rows(mail("c"));
    expect(row.shopBase).toBe("https://cards-center.nl/de-de");
    expect(row.locale).toBe("de");
    expect(row.title).toBe(`Kaart ${V3}`); // "kaart-<id>" → "Kaart <id>"
  });

  it("digest: één mail per adres met alles wat op voorraad is, daarna afgerond; heraanmelden kan weer", async () => {
    await subscribeRestock(input(mail("d"), V1), "https://cards-center.nl");
    await subscribeRestock(input(mail("d"), V2), "https://cards-center.nl");
    await subscribeRestock(input(mail("d"), V3), "https://cards-center.nl");
    shop.variants.set(V1, { available: true });
    shop.variants.set(V2, { available: true });
    // V3 blijft uitverkocht

    const res = await runRestockDigest({ pauseMs: 0 });
    const mine = sent.mails.filter((m) => m.to === mail("d"));
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toContain("Weer op voorraad");
    expect(mine[0].subject).toContain("1 ander artikel");
    expect(mine[0].html).toContain(`kaart-${V1}`);
    expect(mine[0].html).not.toContain(`kaart-${V3}`);
    expect(mine[0].headers?.["List-Unsubscribe"]).toContain("/api/webshop/restock/unsubscribe?t=");
    expect(res.emailsSent).toBeGreaterThanOrEqual(1);

    const after = await rows(mail("d"));
    expect(after.find((r) => r.variantId === V1)!.notifiedAt).not.toBeNull();
    expect(after.find((r) => r.variantId === V2)!.notifiedAt).not.toBeNull();
    expect(after.find((r) => r.variantId === V3)!.notifiedAt).toBeNull();

    // tweede run: niets opnieuw
    sent.mails.length = 0;
    await runRestockDigest({ pauseMs: 0 });
    expect(sent.mails.filter((m) => m.to === mail("d"))).toHaveLength(0);

    // opnieuw uitverkocht → opnieuw aanmelden zet de melding weer aan
    shop.variants.set(V1, { available: false });
    expect(await subscribeRestock(input(mail("d"), V1), "https://cards-center.nl")).toEqual({ ok: true, already: false });
    expect((await rows(mail("d"))).find((r) => r.variantId === V1)!.notifiedAt).toBeNull();
  });

  it("mislukte mail: melding blijft staan voor de volgende avond", async () => {
    await subscribeRestock(input(mail("e"), V1), "https://cards-center.nl");
    shop.variants.set(V1, { available: true });
    sent.fail.add(mail("e"));
    const res = await runRestockDigest({ pauseMs: 0 });
    expect(res.emailsFailed).toBeGreaterThanOrEqual(1);
    expect((await rows(mail("e")))[0].notifiedAt).toBeNull();
  });

  it("afmelden zet alle actieve meldingen uit; de digest slaat ze over", async () => {
    await subscribeRestock(input(mail("f"), V1), "https://cards-center.nl");
    await subscribeRestock(input(mail("f"), V2), "https://cards-center.nl");
    expect(await cancelRestockForEmail(mail("f").toUpperCase())).toBe(2);
    shop.variants.set(V1, { available: true });
    await runRestockDigest({ pauseMs: 0 });
    expect(sent.mails.filter((m) => m.to === mail("f"))).toHaveLength(0);
  });

  it("nogmaals klikken zet alleen die ene melding uit; opnieuw aanzetten kan", async () => {
    await subscribeRestock(input(mail("h"), V1), "https://cards-center.nl");
    await subscribeRestock(input(mail("h"), V2), "https://cards-center.nl");
    expect(await unsubscribeRestock(mail("h"), V1)).toBe(1);
    expect(await unsubscribeRestock(mail("h"), V1)).toBe(0); // al uit
    const list = await rows(mail("h"));
    expect(list.find((r) => r.variantId === V1)!.cancelledAt).not.toBeNull();
    expect(list.find((r) => r.variantId === V2)!.cancelledAt).toBeNull();
    // "Ongedaan maken" in de toast = opnieuw aanzetten
    expect(await subscribeRestock(input(mail("h"), V1), "https://cards-center.nl")).toEqual({ ok: true, already: false });
    expect((await rows(mail("h"))).find((r) => r.variantId === V1)!.cancelledAt).toBeNull();
  });

  it("lijst voor de tab Meldingen: alleen openstaande meldingen van dat adres", async () => {
    await subscribeRestock(input(mail("i"), V1), "https://cards-center.nl");
    await subscribeRestock(input(mail("i"), V2), "https://cards-center.nl");
    await subscribeRestock(input(mail("j"), V3), "https://cards-center.nl");
    await unsubscribeRestock(mail("i"), V2);
    const list = await listRestockForEmail(mail("i").toUpperCase());
    expect(list.map((r) => r.variantId)).toEqual([V1]);
    expect(list[0].title).toBe(`Kaart ${V1}`);
    expect(typeof list[0].createdAt).toBe("string");
  });

  it("niet-actieve producten (concept/gearchiveerd) worden niet gemaild", async () => {
    await subscribeRestock(input(mail("g"), V2), "https://cards-center.nl");
    shop.variants.set(V2, { available: true, status: "DRAFT" });
    await runRestockDigest({ pauseMs: 0 });
    expect(sent.mails.filter((m) => m.to === mail("g"))).toHaveLength(0);
  });
});
