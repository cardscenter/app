import "server-only";
import { readFile } from "fs/promises";
import path from "path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { PLATFORM } from "@/lib/platform-config";
import { CHECK_KEYS, mayStillArrive, printedStatements, sniffImage, type CheckKey, type ClaimKind, type ParcelType, type PhotoKind, type StatementKey, type Strokes } from "./parcel-claim-core";
import { CLAIM_TEXT, STATEMENT_VERSION, type ClaimLocale } from "./parcel-claim-text";

/**
 * Ontvangersverklaring als PDF (webshop, 2026-12-09). Het document is Nederlands, want het gaat naar de vervoerder; voor
 * Engelse en Duitse klanten staat de vertaling eronder, zodat ze weten wat ze tekenen. De handtekening wordt als lijnen
 * getekend. De uitslag van de adresvergelijking hoort hier niet in: de klant krijgt dezelfde PDF.
 * Eigen lettertypebestanden, want de standaardletters van PDF kennen geen namen als Şahin of Wałęsa.
 */

export interface ClaimPdfData {
  reference: string;
  locale: ClaimLocale;
  kind: ClaimKind;
  orderName: string;
  orderedAt: Date;
  shippedAt?: Date | null;
  trackingNumber?: string | null;
  carrierName: string;
  isPostnl: boolean;
  parcelType: ParcelType;
  fullName: string;
  street: string;
  houseNumber: string;
  addition?: string | null;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  phone?: string | null;
  statements: StatementKey[];
  checks: CheckKey[];
  items: { title: string; qty: number }[];
  wasOpened?: "yes" | "no" | "unknown" | null;
  hasPackaging: boolean;
  explanation?: string | null;
  place: string;
  signedAt: Date;
  signature: Strokes;
  photos: { kind: PhotoKind; data: Uint8Array }[];
}

const A4: [number, number] = [595.28, 841.89];
const M = 48, W = A4[0] - 2 * M, BOTTOM = 52;
const INK = rgb(0.125, 0.125, 0.125), GREY = rgb(0.4, 0.4, 0.4), LINE = rgb(0.85, 0.85, 0.85), RED = rgb(0.722, 0.098, 0.165);
const NL = CLAIM_TEXT.nl;

const DIR = path.join(process.cwd(), "src", "lib", "webshop", "parcel-assets");
let assets: Promise<Record<"regular" | "bold" | "anton" | "logo" | "postnl", Buffer>> | null = null;
function loadAssets() {
  return (assets ??= Promise.all(["Geist-Regular.ttf", "Geist-Bold.ttf", "Anton-Regular.ttf", "cc-logo.png", "postnl-logo.png"].map((f) => readFile(path.join(DIR, f))))
    .then(([regular, bold, anton, logo, postnl]) => ({ regular, bold, anton, logo, postnl }))
    .catch((e) => { assets = null; throw e; }));
}

const date = (d: Date) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" }).format(d);
const time = (d: Date) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(d);
const countryName = (code: string) => { try { return new Intl.DisplayNames(["nl"], { type: "region" }).of(code) ?? code; } catch { return code; } };

/** Tekens die het lettertype niet kent (emoji, Chinees) worden een vraagteken in plaats van een leeg blokje. */
const charsets = new WeakMap<PDFFont, Set<number>>();
function printable(font: PDFFont, s: string): string {
  let known = charsets.get(font);
  if (!known) charsets.set(font, (known = new Set(font.getCharacterSet())));
  return [...s.normalize("NFC")].map((ch) => (known!.has(ch.codePointAt(0)!) ? ch : /\s/.test(ch) ? " " : "?")).join("");
}

function wrap(font: PDFFont, s: string, size: number, width: number): string[] {
  const out: string[] = [], w = (t: string) => font.widthOfTextAtSize(t, size);
  for (const para of s.split(/\r?\n/)) {
    let line = "";
    for (let word of printable(font, para).split(/ +/)) {
      if (line && w(`${line} ${word}`) <= width) { line += ` ${word}`; continue; }
      if (line) out.push(line);
      while (word.length > 1 && w(word) > width) { // een woord zonder spaties dat breder is dan de regel: binair zoeken waar hij afbreekt
        let n = 1, hi = word.length - 1;
        while (n < hi) { const mid = Math.ceil((n + hi) / 2); if (w(word.slice(0, mid)) <= width) n = mid; else hi = mid - 1; }
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

/** Letters en logo voor andere PDF's bij een melding (orderoverzicht in het claimdossier). */
export async function embedClaimAssets(doc: PDFDocument) {
  const a = await loadAssets();
  doc.registerFontkit(fontkit);
  const [regular, bold, anton] = await Promise.all([a.regular, a.bold, a.anton].map((f) => doc.embedFont(f, { subset: true })));
  return { regular, bold, anton, logo: await doc.embedPng(a.logo) };
}
export { printable as printablePdfText, wrap as wrapPdfText };

export async function renderClaimPdf(d: ClaimPdfData): Promise<Uint8Array> {
  const a = await loadAssets(), doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regular, bold, anton] = await Promise.all([a.regular, a.bold, a.anton].map((f) => doc.embedFont(f, { subset: true })));
  const logo = await doc.embedPng(a.logo), postnl = d.isPostnl ? await doc.embedPng(a.postnl) : null;
  const t2 = d.locale === "nl" ? null : CLAIM_TEXT[d.locale];
  doc.setTitle(`${NL.title} ${d.reference}`); doc.setAuthor(PLATFORM.name); doc.setSubject(`Order ${d.orderName}`); doc.setLanguage("nl-NL"); doc.setCreationDate(d.signedAt);

  let page: PDFPage = doc.addPage(A4), y = A4[1] - 40;
  const newPage = () => { page = doc.addPage(A4); y = A4[1] - M; };
  const ensure = (h: number) => { if (y - h < BOTTOM) newPage(); };
  /** Tekst met regelafbreking; y schuift mee. */
  const write = (s: string, o: { font?: PDFFont; size?: number; color?: typeof INK; x?: number; width?: number; lead?: number } = {}) => {
    const { font = regular, size = 9.5, color = INK, x = M, width = W, lead = 1.38 } = o;
    for (const line of wrap(font, s, size, width)) { ensure(size * lead); y -= size * lead; page.drawText(line, { x, y: y + size * 0.3, size, font, color }); }
  };
  const heading = (s: string, keep = 40) => { ensure(keep); y -= 12; write(s, { font: bold, size: 10.5, color: RED }); y -= 3; };

  // ── kop ──
  const lh = 40, lw = (logo.width / logo.height) * lh;
  page.drawImage(logo, { x: M, y: y - lh - 8, width: lw, height: lh });
  if (postnl) page.drawImage(postnl, { x: A4[0] - M - 56, y: y - 56, width: 56, height: (postnl.height / postnl.width) * 56 });
  y -= 66;
  write(NL.title, { font: anton, size: 24, lead: 1.25 });
  write(NL.kind[d.kind], { size: 10.5, color: GREY });
  if (t2) write(`${t2.title}: ${t2.kind[d.kind]}`, { size: 8, color: GREY, lead: 1.25 });
  y -= 8;

  // ── twee kolommen: zending en ontvanger ──
  const address = `${d.street} ${d.houseNumber}${d.addition ? ` ${d.addition}` : ""}`;
  const cols: [string, [string, string][]][] = [
    ["Zending", [
      ["Kenmerk", d.reference], ["Ordernummer", d.orderName], ["Besteld op", date(d.orderedAt)], ...(d.shippedAt ? [["Verzonden op", date(d.shippedAt)] as [string, string]] : []),
      ["Vervoerder", d.carrierName], ["Trackingcode", d.trackingNumber || "Niet bekend"], ["Soort zending", NL.type[d.parcelType]],
    ]],
    ["Gegevens van de ontvanger", [
      ["Naam", d.fullName], ["Adres", address], ["Postcode", d.postalCode], ["Plaats", d.city], ["Land", countryName(d.country)], ["E-mail", d.email], ...(d.phone ? [["Telefoon", d.phone] as [string, string]] : []),
    ]],
  ];
  page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.75, color: LINE });
  const top = y, gap = 22, cw = (W - gap) / 2;
  let low = y;
  cols.forEach(([title, rows], i) => {
    y = top - 6;
    const x = M + i * (cw + gap);
    write(title, { font: bold, size: 10.5, color: RED, x, width: cw }); y -= 3;
    for (const [k, v] of rows) {
      const before = y;
      write(k, { size: 9, color: GREY, x, width: 74 });
      const after = y; y = before;
      write(v, { font: bold, size: 9.5, x: x + 78, width: cw - 78 });
      y = Math.min(y, after) - 1.5;
    }
    low = Math.min(low, y);
  });
  y = low - 8;
  page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.75, color: LINE });

  // ── verklaring ──
  const tick = (on: boolean, s: string, translated?: string) => {
    ensure(translated ? 27 : 16);
    const by = y - 12.5;
    page.drawRectangle({ x: M, y: by, width: 10, height: 10, borderWidth: 0.9, borderColor: on ? INK : GREY, color: on ? INK : undefined });
    if (on) { // wit vinkje
      const p = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: M + x1, y: by + y1 }, end: { x: M + x2, y: by + y2 }, thickness: 1.5, color: rgb(1, 1, 1) });
      p(2.2, 5, 4.3, 2.7); p(4.3, 2.7, 8, 7.6);
    }
    write(s, { font: on ? bold : regular, size: 10, color: on ? INK : GREY, x: M + 18, width: W - 18 });
    if (translated) write(translated, { size: 8, color: GREY, x: M + 18, width: W - 18, lead: 1.25 });
    y -= 2;
  };
  heading(d.trackingNumber ? `Ik verklaar over de zending met nummer ${d.trackingNumber}:` : "Ik verklaar over deze zending:");
  for (const k of printedStatements(d.parcelType)) tick(d.statements.includes(k), NL.statement[k], t2 && d.statements.includes(k) ? t2.statement[k] : undefined);

  if (d.checks.length) {
    heading("Nagekeken door de ontvanger");
    const done = CHECK_KEYS.filter((k) => d.checks.includes(k));
    for (let i = 0; i < done.length; i += 2) { // twee naast elkaar
      ensure(28);
      const before = y;
      const ends = done.slice(i, i + 2).map((k, c) => { y = before; write(`• ${NL.check[k]}`, { x: M + c * (cw + gap), width: cw }); return y; });
      y = Math.min(...ends);
    }
  }
  if (d.items.length) {
    heading(d.kind === "DAMAGED" ? "Beschadigde artikelen" : "Ontbrekende artikelen");
    for (const i of d.items) write(`• ${i.qty} x ${i.title}`, { size: 9.5 });
  }
  const extra = [
    ...(d.wasOpened ? [`Was het pakket open of opnieuw dichtgeplakt? ${NL.opened[d.wasOpened]}.`] : []),
    ...(d.kind === "DAMAGED" ? [d.hasPackaging ? "De ontvanger heeft de verpakking bewaard." : "De ontvanger heeft de verpakking niet meer."] : []),
    ...(d.explanation ? [d.explanation] : []),
  ];
  if (extra.length) { heading("Toelichting"); for (const s of extra) write(s, { size: 9.5 }); }

  // ── ondertekening: blijft altijd bij elkaar op één pagina ──
  const sentences = [...(mayStillArrive(d.kind) ? [[NL.arrives, t2?.arrives]] : []), [NL.truthful, t2?.truthful]] as [string, string | undefined][];
  const sh = sentences.reduce((n, [s, tr]) => n + wrap(regular, s, 9.5, W).length * 13.2 + (tr ? wrap(regular, tr, 8, W).length * 10 : 0) + 3, 0);
  const boxH = 92;
  ensure(sh + boxH + 38);
  y -= 10;
  for (const [s, tr] of sentences) { write(s, { size: 9.5 }); if (tr) write(tr, { size: 8, color: GREY, lead: 1.25 }); y -= 3; }
  y -= 8;
  const sy = y, sx = M + cw + gap;
  for (const [k, v] of [["Naam", d.fullName], ["Plaats", d.place], ["Datum", date(d.signedAt)], ["Tijd", `${time(d.signedAt)} uur (Nederlandse tijd)`]]) {
    const before = y; write(k, { size: 9, color: GREY, width: 50 }); const after = y; y = before;
    write(v, { font: bold, size: 9.5, x: M + 54, width: cw - 54 }); y = Math.min(y, after) - 4;
  }
  page.drawText("Handtekening", { x: sx, y: sy - 9, size: 9, font: regular, color: GREY });
  const box = { x: sx, y: sy - 14 - boxH, width: cw, height: boxH };
  page.drawRectangle({ ...box, borderWidth: 0.75, borderColor: LINE });
  drawSignature(page, d.signature, box);
  y = Math.min(y, box.y) - 6;

  // ── foto's ──
  const photos: { label: string; img: PDFImage }[] = [];
  for (const p of d.photos) {
    const type = sniffImage(p.data);
    if (!type) continue;
    // een kapotte foto mag de verklaring niet tegenhouden; het bestand zelf staat nog bij de melding
    const img = await (type === "image/png" ? doc.embedPng(p.data) : doc.embedJpg(p.data)).catch(() => null);
    if (img && img.width > 0 && img.height > 0) photos.push({ label: NL.photo[p.kind], img });
  }
  if (photos.length) {
    newPage();
    write("Foto's bij de verklaring", { font: anton, size: 18, lead: 1.3 }); y -= 8;
    const ph = 200; // zes foto's per pagina
    for (let i = 0; i < photos.length; i += 2) {
      ensure(ph + 24);
      const rowTop = y;
      photos.slice(i, i + 2).forEach(({ label, img }, c) => {
        const x = M + c * (cw + gap), k = Math.min(cw / img.width, ph / img.height), iw = img.width * k, ih = img.height * k;
        page.drawText(label, { x, y: rowTop - 10, size: 9.5, font: bold, color: INK });
        page.drawImage(img, { x, y: rowTop - 17 - ih, width: iw, height: ih });
      });
      y = rowTop - ph - 32;
    }
  }

  // ── voet op elke pagina ──
  const pages = doc.getPages(), foot = `${PLATFORM.name}  ·  ${d.reference}  ·  Online ondertekend via cards-center.nl  ·  Tekst versie ${STATEMENT_VERSION}`;
  pages.forEach((pg, i) => {
    pg.drawText(foot, { x: M, y: 28, size: 7.5, font: regular, color: GREY });
    const n = `Pagina ${i + 1} van ${pages.length}`;
    pg.drawText(n, { x: A4[0] - M - regular.widthOfTextAtSize(n, 7.5), y: 28, size: 7.5, font: regular, color: GREY });
  });
  return doc.save();
}

/** Getekende lijnen passend en met behoud van verhouding in het vak, vloeiend via het midden tussen twee punten. */
function drawSignature(page: PDFPage, strokes: Strokes, box: { x: number; y: number; width: number; height: number }) {
  const pts = strokes.flat();
  if (!pts.length) return;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0), pad = 9;
  const k = Math.min((box.width - 2 * pad) / w, (box.height - 2 * pad) / h);
  const ox = box.x + (box.width - w * k) / 2, oy = box.y + box.height - (box.height - h * k) / 2;
  const f = (n: number) => n.toFixed(2), P = (p: [number, number]) => [(p[0] - x0) * k, (p[1] - y0) * k] as const;
  for (const s of strokes) {
    if (!s.length) continue;
    const q = s.map(P);
    if (q.length === 1) { page.drawCircle({ x: ox + q[0][0], y: oy - q[0][1], size: 0.9, color: INK }); continue; }
    let path = `M ${f(q[0][0])} ${f(q[0][1])}`;
    for (let i = 1; i < q.length - 1; i++) path += ` Q ${f(q[i][0])} ${f(q[i][1])} ${f((q[i][0] + q[i + 1][0]) / 2)} ${f((q[i][1] + q[i + 1][1]) / 2)}`;
    const end = q[q.length - 1];
    page.drawSvgPath(`${path} L ${f(end[0])} ${f(end[1])}`, { x: ox, y: oy, borderColor: INK, borderWidth: 1.5, borderLineCap: 1 });
  }
}
