import "server-only";

/**
 * Shopify Admin API voor de webshop cards-center.nl (2026-12-02), gebruikt door de voorraadmeldingen.
 *
 * Inloggen met de app "Cards Center vertalingen" via de client credentials grant: het token is 24 uur geldig
 * en wordt hier in het geheugen bewaard tot vlak voor het verloopt. Client id en secret staan alleen als
 * Railway-variabelen (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET), nooit in de code.
 * Nodig: read_products (zit in de bestaande scope write_products).
 */

const API_VERSION = "2025-10";
const TIMEOUT_MS = 15_000;

export function shopifyDomain() {
  return process.env.SHOPIFY_SHOP_DOMAIN || "pokemon-plaza-nederland.myshopify.com";
}

export function isShopifyConfigured() {
  return Boolean(process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET);
}

const g = globalThis as unknown as { __shopifyToken?: { token: string; expiresAt: number } };

async function getToken(force = false): Promise<string> {
  const cached = g.__shopifyToken;
  if (!force && cached && Date.now() < cached.expiresAt) return cached.token;
  const id = process.env.SHOPIFY_CLIENT_ID;
  const secret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET ontbreken");
  const res = await fetch(`https://${shopifyDomain()}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !j.access_token) throw new Error(`Shopify-token mislukt (status ${res.status})`);
  // 5 minuten marge voor het verloopt (standaard 24 uur)
  const ttl = Math.max(60, (j.expires_in ?? 86_400) - 300) * 1000;
  g.__shopifyToken = { token: j.access_token, expiresAt: Date.now() + ttl };
  return j.access_token;
}

/** `attempts`: minder pogingen als er een klant op het antwoord wacht. */
export async function shopifyGraphql<T>(query: string, variables: Record<string, unknown> = {}, { attempts = 7 } = {}): Promise<T> {
  let renewed = false;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const token = await getToken();
    const res = await fetch(`https://${shopifyDomain()}/admin/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.status === 401 && !renewed) { renewed = true; g.__shopifyToken = undefined; continue; } // token verlopen: één keer vernieuwen
    const j = (await res.json().catch(() => null)) as
      | { data?: T; errors?: unknown; extensions?: { cost?: { throttleStatus?: { currentlyAvailable: number } } } }
      | null;
    // te veel aanvragen tegelijk: even wachten en opnieuw (Shopify vult de emmer met ~100 punten per seconde)
    if (res.status === 429 || JSON.stringify(j?.errors ?? "").includes("THROTTLED")) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    if (!res.ok || !j || j.errors) {
      throw new Error(`Shopify GraphQL mislukt (status ${res.status}): ${JSON.stringify(j?.errors ?? null).slice(0, 300)}`);
    }
    const left = j.extensions?.cost?.throttleStatus?.currentlyAvailable;
    if (left != null && left < 300) await new Promise((r) => setTimeout(r, 1000));
    return j.data as T;
  }
  throw new Error("Shopify GraphQL: te vaak afgeremd of niet geautoriseerd");
}

/**
 * REST-aanroep (alleen GET) met paginering via de Link-header. Nodig voor Shopify Payments-uitbetalingen: die
 * zijn via REST leesbaar met alleen `read_shopify_payments_payouts` (GraphQL eist een extra scope).
 */
export async function shopifyRest<T>(pathOrUrl: string): Promise<{ data: T; next: string | null }> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `https://${shopifyDomain()}/admin/api/${API_VERSION}${pathOrUrl}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getToken(attempt === 1);
    const res = await fetch(url, { headers: { "X-Shopify-Access-Token": token }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (res.status === 401 && attempt === 0) continue;
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(`Shopify REST mislukt (status ${res.status}) ${url.replace(/^https:\/\/[^/]+/, "")}`);
    const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get("link") || "")?.[1] ?? null;
    return { data: (await res.json()) as T, next };
  }
  throw new Error("Shopify REST: te vaak afgeremd");
}

export interface ShopifyVariantInfo {
  variantId: string;
  productId: string;
  available: boolean;
  price: string | null;
  title: string;
  handle: string;
  status: string; // ACTIVE | DRAFT | ARCHIVED | UNLISTED
  imageUrl: string | null;
}

const VARIANTS_QUERY = `query RestockVariants($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id
      availableForSale
      price
      image { url }
      product {
        id
        title
        handle
        status
        featuredMedia { preview { image { url } } }
      }
    }
  }
}`;

type VariantNode = {
  id: string;
  availableForSale: boolean;
  price: string | null;
  image: { url: string } | null;
  product: { id: string; title: string; handle: string; status: string; featuredMedia: { preview: { image: { url: string } | null } | null } | null } | null;
} | null;

const numericId = (gid: string) => gid.split("/").pop() || gid;

/** Kleiner formaat van een Shopify-CDN-plaatje voor in de mail. */
export function shopifyImageSized(url: string | null, width = 240) {
  if (!url) return null;
  if (!/cdn\.shopify\.com|\/cdn\/shop\//.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}width=${width}`;
}

/** Varianten op id (cijfers) opvragen, in porties van 100. Onbekende of verwijderde varianten ontbreken in de uitkomst. */
export async function getShopifyVariants(variantIds: string[]): Promise<Map<string, ShopifyVariantInfo>> {
  const out = new Map<string, ShopifyVariantInfo>();
  const ids = [...new Set(variantIds.filter((v) => /^\d+$/.test(v)))];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100).map((id) => `gid://shopify/ProductVariant/${id}`);
    const data = await shopifyGraphql<{ nodes: VariantNode[] }>(VARIANTS_QUERY, { ids: chunk });
    for (const n of data.nodes) {
      if (!n || !n.product) continue;
      out.set(numericId(n.id), {
        variantId: numericId(n.id),
        productId: numericId(n.product.id),
        available: n.availableForSale,
        price: n.price,
        title: n.product.title,
        handle: n.product.handle,
        status: n.product.status,
        imageUrl: n.image?.url ?? n.product.featuredMedia?.preview?.image?.url ?? null,
      });
    }
  }
  return out;
}
