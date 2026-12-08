import "server-only";

/**
 * Eenvoudige rem tegen misbruik van de publieke webshop-endpoints. Eén Railway-instantie, dus in het geheugen
 * (na een herstart begint de telling opnieuw; dat is voor deze doeleinden goed genoeg).
 * `hits` geeft true als de aanroep nog binnen de limiet valt en telt hem dan mee.
 */

const g = globalThis as unknown as { __bulkRate?: Map<string, number[]> };

export function hits(key: string, windowMs: number, max: number): boolean {
  const map = (g.__bulkRate ??= new Map<string, number[]>());
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { map.set(key, list); return false; }
  list.push(now);
  map.set(key, list);
  return true;
}

/** Neemt de laatst getelde aanroep terug, zodat alleen mislukte pogingen blijven staan. */
export function unhit(key: string) {
  g.__bulkRate?.get(key)?.pop();
}
