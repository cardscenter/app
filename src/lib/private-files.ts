import "server-only";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";
import { isR2Configured, r2DeleteObject, r2GetObject, r2PutObject } from "@/lib/r2";

/**
 * Opslag voor bestanden die niet openbaar mogen zijn (pakketmeldingen: foto's, verklaring met handtekening).
 * Bewust los van upload.ts: alles daar is via /api/uploads voor iedereen leesbaar. Sleutels staan onder `private/` en
 * bevatten een schuine streep, en die weigert /api/uploads. Lezen kan alleen via een route met requireAdmin().
 */

const ROOT = path.join(process.cwd(), ".private-files");
const KEY = /^private\/[a-z0-9-]+\/[A-Za-z0-9-]+\/[A-Za-z0-9-]+\.(jpg|pdf)$/;

function local(key: string) {
  if (!KEY.test(key)) throw new Error("Ongeldig pad voor een privé-bestand");
  return path.join(/* turbopackIgnore: true */ ROOT, ...key.split("/"));
}

export async function putPrivateFile(key: string, data: Uint8Array, contentType: string): Promise<void> {
  const file = local(key);
  if (isR2Configured()) return r2PutObject(key, Buffer.from(data), contentType);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
}

export async function getPrivateFile(key: string): Promise<Buffer | null> {
  const file = local(key);
  if (isR2Configured()) return (await r2GetObject(key))?.body ?? null;
  return readFile(file).catch(() => null);
}

/** Geeft een fout als het bestand er nog staat: persoonsgegevens mogen niet stilletjes achterblijven. */
export async function deletePrivateFile(key: string): Promise<void> {
  const file = local(key);
  if (isR2Configured()) return r2DeleteObject(key, { strict: true });
  await unlink(file).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
}
