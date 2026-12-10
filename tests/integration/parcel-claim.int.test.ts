import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Shopify, Sendcloud, R2 en mail nabootsen: de test raakt de echte winkel, opslag en Resend nooit.
type Mail = { to: string; subject: string; html: string; text: string; attachments?: { filename: string; content: Buffer }[] };
const shop = vi.hoisted(() => ({ down: false, orders: [] as Record<string, unknown>[], lines: {} as Record<string, unknown[]> }));
const sent = vi.hoisted(() => ({ mails: [] as unknown[], fail: (() => false) as (to: string) => boolean }));
const admin = vi.hoisted(() => ({ ok: true }));

vi.mock("@/lib/r2", () => ({ isR2Configured: () => false, r2PutObject: vi.fn(), r2GetObject: vi.fn(), r2DeleteObject: vi.fn() }));
vi.mock("@/lib/admin", () => ({ requireAdmin: async () => { if (!admin.ok) throw new Error("Forbidden"); return { adminId: "system" }; } }));
vi.mock("@/lib/webshop/shopify-admin", () => ({
  shopifyDomain: () => "test.myshopify.com",
  shopifyGraphql: async (q: string, v: Record<string, string>) => {
    if (shop.down) throw new Error("shopify down");
    if (q.includes("ClaimOrderById")) return { order: shop.orders.find((o) => o.id === v.id) ?? null };
    if (q.includes("ClaimOrder(")) return { orders: { nodes: shop.orders.filter((o) => v.q === `name:"${o.name}"`) } };
    return { fulfillment: { fulfillmentLineItems: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: shop.lines[v.id] ?? [] } } };
  },
}));
vi.mock("@/lib/email/send-email", () => ({ sendEmail: async (a: Mail) => { if (sent.fail(a.to)) throw new Error("resend down"); sent.mails.push(a); return { mocked: true }; } }));

import { prisma } from "@/lib/prisma";
import { GET as fileGet } from "@/app/api/admin/parcel-claims/files/[fileId]/route";
import { POST as lookupPost } from "@/app/api/webshop/parcel-claim/lookup/route";
import { GET as receivedGet, POST as receivedPost } from "@/app/api/webshop/parcel-claim/received/route";
import { POST as submitPost } from "@/app/api/webshop/parcel-claim/submit/route";
import { getPrivateFile } from "@/lib/private-files";
import { cleanupParcelClaims, refreshClaimTracking } from "@/lib/webshop/parcel-claim";
import { CHECK_KEYS } from "@/lib/webshop/parcel-claim-core";
import { STATEMENT_VERSION } from "@/lib/webshop/parcel-claim-text";
import { SIGNATURE } from "../fixtures/parcel-signature";

process.env.AUTH_SECRET ??= "test-secret-pakketmeldingen";
process.env.SENDCLOUD_PUBLIC_KEY = "test"; process.env.SENDCLOUD_SECRET_KEY = "test";

const EMAIL = "pakkettest@example.com", SHOP = "info@cards-center.nl", base = Number(String(Date.now()).slice(-7)) * 10, ids: string[] = [];
const mails = () => sent.mails as Mail[];
let n = 0, sendcloud: { status: number; body: unknown };
vi.stubGlobal("fetch", async () => new Response(JSON.stringify(sendcloud.body), { status: sendcloud.status }));

/** Order met één pakket; geeft het ordernummer terug. */
function order(x: { code?: string; url?: string; lines?: object[]; extra?: Record<string, unknown> } = {}) {
  const id = String(base + ++n), name = `#CC${String(base).slice(0, 5)}${String(n).padStart(2, "0")}`, f = `gid://shopify/Fulfillment/${id}1`;
  ids.push(id);
  const address = { name: "J. de Vries", address1: "Dorpsstraat 12a", address2: null, zip: "1234ab", city: "Hulst", countryCode: "NL" };
  shop.orders.push({
    id: `gid://shopify/Order/${id}`, name, createdAt: "2026-12-04T09:00:00Z", cancelledAt: null, email: "PakketTest@example.com", requiresShipping: true, displayFulfillmentStatus: "FULFILLED",
    shippingAddress: address, billingAddress: address, shippingLines: { nodes: [{ title: "Standaard Pakket PostNL" }] },
    fulfillments: [{ id: f, status: "SUCCESS", createdAt: "2026-12-05T09:00:00Z", deliveredAt: null, events: { nodes: [] }, trackingInfo: [{ company: "PostNL", number: x.code ?? `3STEST${id}`, url: x.url ?? "https://tracking.example/forward?verification=1234AB&shipping_product_code=postnl%3Abrievenbus" }] }],
    ...x.extra,
  });
  shop.lines[f] = x.lines ?? [
    { quantity: 2, lineItem: { id: "gid://shopify/LineItem/11", title: "Pikachu", variantTitle: "Near Mint", requiresShipping: true, image: null } },
    { quantity: 1, lineItem: { id: "gid://shopify/LineItem/12", title: "Booster Box", variantTitle: "Default Title", requiresShipping: true, image: null } },
  ];
  return name;
}

const H = { origin: "https://cards-center.nl", "content-type": "application/json" };
const ip = () => `10.1.${n}.${Math.floor(Math.random() * 250)}`;
const lookup = async (o: string, email = EMAIL) => {
  const r = await lookupPost(new NextRequest("http://x/api", { method: "POST", headers: { ...H, "x-forwarded-for": ip() }, body: JSON.stringify({ v: 1, order: o, email, locale: "nl" }) }));
  return { status: r.status, body: await r.json() };
};
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]); // echt genoeg voor de typecontrole, te kapot voor de PDF
async function submit(token: string, over: object = {}, photos: [string, Uint8Array][] = []) {
  const form = new FormData();
  form.set("data", JSON.stringify({
    v: 1, token, kind: "NOT_RECEIVED", locale: "nl", root: "/", elapsed: 60000, fullName: "Jan de Vries", street: "Dorpsstraat", houseNumber: "12", addition: "A", postalCode: "1234 AB", city: "Hulst", country: "NL",
    checks: [...CHECK_KEYS], statements: ["notReceived"], statementVersion: STATEMENT_VERSION, truthful: true, place: "Hulst", signature: SIGNATURE, ...over,
  }));
  for (const [k, d] of photos) form.append(`photo_${k}`, new Blob([new Uint8Array(d)], { type: "image/jpeg" }), "f.jpg");
  const packed = new Response(form), body = Buffer.from(await packed.arrayBuffer());
  const r = await submitPost(new NextRequest("http://x/api", { method: "POST", headers: { origin: H.origin, "x-forwarded-for": ip(), "content-type": packed.headers.get("content-type")!, "content-length": String(body.length) }, body }));
  return { status: r.status, body: await r.json() };
}
const tokenFor = async (o: string) => (await lookup(o)).body.order.parcels[0].token as string;
const claim = (reference: string) => prisma.parcelClaim.findUniqueOrThrow({ where: { reference }, include: { files: true } });
const receivedToken = (url: string) => new URL(url).searchParams.get("t")!;
const received = (url: string) => new NextRequest(`http://x/api?t=${receivedToken(url)}`);

describe("pakketmelding webshop", () => {
  beforeEach(() => {
    shop.down = false; admin.ok = true; sent.mails.length = 0; sent.fail = () => false;
    sendcloud = { status: 200, body: { details: { is_mail_box: true, is_to_service_point: false }, events: [
      { event_at: "2026-12-08T12:00:00Z", event_type: "carrier", phase: "delivered", exception: "none", sub_status: "mailbox" },
      { event_at: "2026-12-06T12:00:00Z", event_type: "carrier", phase: "sorted", exception: "none" },
    ] } };
  });
  afterAll(async () => {
    // personen en bestanden van de test opruimen via de echte opruimjob-weg: eerst bestanden, dan rijen
    const { deletePrivateFile } = await import("@/lib/private-files");
    for (const f of await prisma.parcelClaimFile.findMany({ where: { claim: { orderId: { in: ids } } } })) await deletePrivateFile(f.key);
    await prisma.parcelClaim.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.$disconnect();
  });

  it("zoekt de order op zonder adres, postcode of trackinglink te tonen", async () => {
    const o = order(), r = await lookup(o.slice(1).toLowerCase(), " PAKKETTEST@example.com ");
    expect(r.status).toBe(200);
    const p = r.body.order.parcels[0];
    expect(p).toMatchObject({ type: "MAILBOX", carrierName: "PostNL", track: { state: "DELIVERED", deliveredTo: "mailbox" }, open: null });
    expect(p.items).toHaveLength(2);
    expect(p.statements.NOT_RECEIVED).toEqual(["notReceived"]);
    expect(p.mayStillArrive).toContain("PostNL");
    expect(r.body.rules.version).toBe(STATEMENT_VERSION);
    expect(JSON.stringify(r.body)).not.toMatch(/Dorpsstraat|1234|Vries|tracking\.example|@/i);
  });

  it("geeft dezelfde fout bij een verkeerd e-mailadres en een onbekende order", async () => {
    const o = order(), a = await lookup(o, "ander@example.com"), b = await lookup("#CC9999999");
    expect(a).toEqual(b);
    expect(a.status).toBe(404);
    shop.down = true;
    expect((await lookup(o)).status).toBe(503);
  });

  it("weigert andere websites en te veel pogingen", async () => {
    const o = order(), req = (origin: string) => lookupPost(new NextRequest("http://x/api", { method: "POST", headers: { origin, "x-forwarded-for": "10.9.9.9" }, body: JSON.stringify({ v: 1, order: o, email: "fout@example.com" }) }));
    expect((await req("https://kwaad.example")).headers.get("access-control-allow-origin")).toBeNull();
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await req(H.origin)).status;
    expect(last).toBe(429);
  });

  it("telt goede opzoekingen en storingen niet als foute poging", async () => {
    const o = order(), find = async (email: string) => (await lookupPost(new NextRequest("http://x/api", { method: "POST", headers: { origin: H.origin, "x-forwarded-for": "10.9.9.10" }, body: JSON.stringify({ v: 1, order: o, email }) }))).status;
    const good = new Set<number>();
    for (let i = 0; i < 45; i++) good.add(await find("pakkettest@example.com"));
    expect([...good]).toEqual([200]);
    shop.down = true;
    for (let i = 0; i < 25; i++) await find("pakkettest@example.com");
    shop.down = false;
    const bad: number[] = [];
    for (let i = 0; i < 21; i++) bad.push(await find("fout@example.com"));
    expect(bad).toEqual([...Array(20).fill(404), 429]);
  });

  it("niet verzonden, digitaal, en zonder Sendcloud", async () => {
    expect((await lookup(order({ extra: { fulfillments: [] } }))).body.order.state).toBe("NOT_SHIPPED");
    expect((await lookup(order({ extra: { requiresShipping: false }, lines: [{ quantity: 1, lineItem: { id: "gid://shopify/LineItem/1", title: "Code", variantTitle: null, requiresShipping: false, image: null } }] }))).body.order.state).toBe("DIGITAL");
    sendcloud = { status: 500, body: {} };
    const r = await lookup(order());
    expect(r.body.order.parcels[0]).toMatchObject({ type: "MAILBOX", track: { state: "UNKNOWN" } });
  });

  it("niet ontvangen: bewaart, mailt klant en winkel met PDF, en kan dan niet dubbel", async () => {
    const o = order(), token = await tokenFor(o), r = await submit(token);
    expect(r).toMatchObject({ status: 200, body: { ok: true, mailed: true } });
    const c = await claim(r.body.reference);
    expect(c).toMatchObject({ status: "NEW", email: EMAIL, parcelType: "MAILBOX", orderName: o, closedAt: null });
    expect(JSON.parse(c.addressCheck).verdict).toBe("MATCH");
    expect(c.customerMailedAt && c.shopMailedAt).toBeTruthy();
    expect((await getPrivateFile(c.files[0].key))?.subarray(0, 5).toString()).toBe("%PDF-");

    const [toCustomer, toShop] = mails();
    expect(toCustomer.to).toBe(EMAIL);
    expect(toCustomer.attachments?.[0].filename).toBe(`ontvangersverklaring-${c.reference}.pdf`);
    expect(toCustomer.text).toContain("nog wordt bezorgd"); // altijd melden dat het nog kan komen
    expect(toCustomer.text).toContain("/received?t=");
    expect(toCustomer.html).not.toMatch(/adres is|factuuradres/); // de uitslag van de vergelijking is niet voor de klant
    expect(toShop.to).toBe(SHOP);
    expect(toShop.text).toContain("gelijk aan de bestelling");
    expect(toShop.text).toContain("tot en met"); // brievenbuspakje: 10 werkdagen wachten, daarna vergoeden
    expect(toCustomer.text).toContain("wachten we tot en met");
    expect(toShop.text).not.toContain("geen onderzoek");

    expect(await submit(token)).toMatchObject({ status: 409, body: { error: "exists", reference: c.reference } });
    expect((await lookup(o)).body.order.parcels[0].open.reference).toBe(c.reference);
  });

  it("twee keer tegelijk versturen geeft één melding en laat geen bestanden achter", async () => {
    const o = order(), token = await tokenFor(o), rs = await Promise.all([submit(token), submit(token)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.parcelClaim.count({ where: { orderName: o } })).toBe(1);
  });

  it("ander adres staat bovenaan bij de winkel", async () => {
    const r = await submit(await tokenFor(order()), { houseNumber: "21" });
    const m = mails().find((x) => x.to === SHOP)!;
    expect(JSON.parse((await claim(r.body.reference)).addressCheck).verdict).toBe("DIFFERENT");
    expect(m.subject).toMatch(/^Let op, adres/);
    expect(m.text).toContain('Huisnummer: ingevuld "21", in de bestelling "12"');
  });

  it("schade: verplichte foto's, alleen artikelen uit het pakket, en een kapotte foto houdt niets tegen", async () => {
    const token = await tokenFor(order()), d = { kind: "DAMAGED", statements: ["damaged"], checks: [], items: [{ id: "11", qty: 2 }], explanation: "Hoek gescheurd" };
    const all: [string, Uint8Array][] = [["OUTSIDE", JPEG], ["LABEL", JPEG], ["INSIDE", JPEG], ["DAMAGE", JPEG]];
    expect((await submit(token, d, all.slice(1))).body.error).toBe("photos");
    expect((await submit(token, d, [...all, ["DAMAGE", new TextEncoder().encode("<svg onload=alert(1)>")]])).body.error).toBe("photos");
    expect((await submit(token, { ...d, items: [{ id: "99", qty: 1 }] }, all)).body.error).toBe("items");
    expect((await submit(token, { ...d, items: [{ id: "11", qty: 3 }] }, all)).body.error).toBe("items");
    const r = await submit(token, d, all), c = await claim(r.body.reference);
    expect(r.body.receivedUrl).toBeNull();
    expect(c.files.map((f) => f.kind).sort()).toEqual(["DAMAGE", "INSIDE", "LABEL", "OUTSIDE", "PDF"]);
    expect(mails().find((m) => m.to === SHOP)?.attachments).toHaveLength(5);
    expect(mails()[0].text).not.toContain("nog wordt bezorgd");
  });

  it("zoekgeraakt, ontbrekend en verkeerd artikel", async () => {
    expect((await submit(await tokenFor(order()), { kind: "LOST", checks: [] })).body.receivedUrl).toContain("/received?t=");
    const foto: [string, Uint8Array][] = [["CONTENT", JPEG]];
    expect((await submit(await tokenFor(order()), { kind: "MISSING", checks: [], statements: ["missing"], items: [{ id: "12", qty: 1 }], wasOpened: "no" })).status).toBe(200); // zonder foto's
    const mail = mails().filter((m) => m.to !== SHOP).at(-1)!.text;
    expect(mail).toContain("onze voorraad");
    expect(mail).not.toMatch(/foto|verpakking/i);
    const w = await submit(await tokenFor(order()), { kind: "WRONG_ITEM", checks: [], statements: [], signature: [], truthful: false, place: undefined, items: [{ id: "12", qty: 1 }], receivedInstead: "Elite Trainer Box" }, foto);
    const c = await claim(w.body.reference);
    expect(c.files.map((f) => f.kind)).toEqual(["CONTENT"]); // geen verklaring: dit is onze fout
    expect(c.signedAt).toBeNull();
  });

  it("verlopen of vervalst token, oude verklaringstekst, en bots", async () => {
    const token = await tokenFor(order());
    expect((await submit(`${token}x`)).status).toBe(401);
    expect(await submit(token, { statementVersion: "oud" })).toMatchObject({ status: 409, body: { error: "outdated", rules: { version: STATEMENT_VERSION } } });
    expect((await submit(token, { website: "spam" })).status).toBe(200);
    expect(mails()).toHaveLength(0);
    shop.down = true;
    expect((await submit(token)).status).toBe(503);
  });

  it("mislukte klantmail: de melding blijft staan en de winkel weet het", async () => {
    sent.fail = (to) => to === EMAIL;
    const r = await submit(await tokenFor(order())), c = await claim(r.body.reference);
    expect(r.body.mailed).toBe(false);
    expect(c.customerMailedAt).toBeNull();
    expect(mails()[0].text).toContain("NIET verstuurd");
  });

  it("toch ontvangen: openen verandert niets, de knop sluit en een nieuwe melding kan daarna", async () => {
    const o = order(), r = await submit(await tokenFor(o)), url = r.body.receivedUrl as string;
    sent.mails.length = 0;
    expect(await (await receivedGet(received(url))).text()).toContain(r.body.reference);
    expect((await claim(r.body.reference)).closedAt).toBeNull();
    for (let i = 0; i < 2; i++) expect((await receivedPost(received(url))).status).toBe(200);
    expect(await claim(r.body.reference)).toMatchObject({ status: "RESOLVED", openKey: null });
    expect(mails().map((m) => m.subject)).toEqual([`Toch ontvangen: ${o} · ${r.body.reference}`]);
    expect((await receivedPost(new NextRequest("http://x/api?t=nep"))).status).toBe(400);
    expect((await submit(await tokenFor(o))).status).toBe(200);
  });

  it("toch ontvangen na sluiten: uitkomst blijft, winkel krijgt een waarschuwing", async () => {
    const r = await submit(await tokenFor(order()));
    await prisma.parcelClaim.update({ where: { reference: r.body.reference }, data: { status: "REJECTED", closedAt: new Date(), openKey: null } });
    sent.mails.length = 0;
    await receivedPost(received(r.body.receivedUrl));
    expect((await claim(r.body.reference)).status).toBe("REJECTED");
    expect(mails()[0].text).toContain("al gesloten");
  });

  it("bestanden alleen voor admins", async () => {
    const r = await submit(await tokenFor(order())), f = (await claim(r.body.reference)).files[0];
    const get = () => fileGet(new NextRequest("http://x/api"), { params: Promise.resolve({ fileId: f.id }) });
    const ok = await get();
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.headers.get("cache-control")).toContain("no-store");
    admin.ok = false;
    expect((await get()).status).toBe(404);
  });

  it("tracking verversen overschrijft niets als Sendcloud niets weet", async () => {
    const r = await submit(await tokenFor(order())), c = await claim(r.body.reference);
    sendcloud = { status: 404, body: {} };
    expect(await refreshClaimTracking(c.id)).toBe(false);
    expect((await claim(c.reference)).track).toBe(c.track);
    sendcloud = { status: 200, body: { events: [{ event_at: "2026-12-09T10:00:00Z", phase: "in_transit" }] } };
    expect(await refreshClaimTracking(c.id)).toBe(true);
    expect(JSON.parse((await claim(c.reference)).track).state).toBe("IN_TRANSIT");
  });

  it("opruimen 12 maanden na sluiten, niet eerder", async () => {
    const a = (await submit(await tokenFor(order()))).body.reference, b = (await submit(await tokenFor(order()))).body.reference, days = (d: number) => new Date(Date.now() - d * 86_400_000);
    await prisma.parcelClaim.update({ where: { reference: a }, data: { status: "RESOLVED", closedAt: days(366), openKey: null } });
    await prisma.parcelClaim.update({ where: { reference: b }, data: { status: "RESOLVED", closedAt: days(300), openKey: null } });
    const key = (await claim(a)).files[0].key;
    await cleanupParcelClaims();
    const gone = await claim(a);
    expect(gone).toMatchObject({ email: "", fullName: "", street: "", postalCode: "", trackingUrl: null, status: "RESOLVED", files: [] });
    expect(JSON.stringify(gone)).not.toMatch(/Vries|Dorpsstraat|example/);
    expect(await getPrivateFile(key)).toBeNull();
    expect((await claim(b)).fullName).toBe("Jan de Vries");
  });
});
