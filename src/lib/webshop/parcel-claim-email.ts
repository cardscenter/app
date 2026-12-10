import "server-only";
import { escapeHtml as esc, getAppUrl } from "@/lib/email/layout";
import { ANTON, C, SANS, card, h2, head, p, row } from "./mail-style";
import { claimDeadlines, isInsured, xcoverClaimBefore, mayStillArrive, refundAfter, INSURED_FROM_EUR, type AddressField, type TrackState } from "./parcel-claim-core";
import type { ClaimView } from "./parcel-claim";
import { CLAIM_TEXT, mayStillArriveText, type ClaimLocale } from "./parcel-claim-text";
import { shopifyDomain } from "./shopify-admin";

/**
 * Mails bij een pakketmelding van de webshop: bevestiging en bericht aan de klant (nl, en, de), melding aan de winkel
 * (Nederlands, met de adresvergelijking bovenaan) en de pagina achter de knop "Toch ontvangen".
 * De teksten beloven of ontkennen geen vergoeding.
 */

const SHOP_EMAIL = "info@cards-center.nl";
const INTL: Record<ClaimLocale, string> = { nl: "nl-NL", en: "en-GB", de: "de-DE" };
const day = (d: Date, l: ClaimLocale = "nl") => new Intl.DateTimeFormat(INTL[l], { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long" }).format(d);
const stamp = (d: Date | string) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(d));
const mailLink = `<a href="mailto:${SHOP_EMAIL}" style="color:${C.ink}; text-decoration:underline;">${SHOP_EMAIL}</a>`;
const BLUE = "#b8d4ff", PINK = "#ffc4ce", PINK_INK = "#7a0f1e", PALE_INK = "#3f2a08";

const T = {
  nl: {
    subject: (r: string) => `We hebben je melding ontvangen (${r})`, badge: "Hulp", hi: "Hoi", title: "Je melding is binnen",
    intro: "Bedankt voor je melding. Wij gaan ermee aan de slag en mailen je zodra we meer weten.",
    ref: "Jouw kenmerk", order: "Bestelling", track: "Trackingcode", what: "Melding", items: "Artikelen",
    still: "Je pakket kan nog komen", stillText: "Is het er toch? Laat het ons dan weten met deze knop, dan sluiten we je melding.", button: "Toch ontvangen",
    next: "Zo gaat het verder",
    mailbox: (until: string, carrier: string) => `Een brievenbuspakje duikt soms pas later op, bijvoorbeeld bij de buren of na een vertraging bij ${carrier}. Daarom wachten we tot en met ${until}. Is je pakket er dan nog niet, dan maken we het bedrag aan je over en mailen we je.`,
    parcel: "We bekijken je melding en de trackinggegevens. Als afzender kunnen wij de vervoerder een onderzoek laten starten.",
    contents: "We bekijken je melding, je foto's en je verklaring.",
    missing: "We controleren aan de hand van onze voorraad of het artikel niet is meegestuurd.",
    keep: "Bewaar de verpakking, het verzendlabel en alle inhoud tot we klaar zijn. De vervoerder kan erom vragen.",
    wrong: "We kijken wat er bij het inpakken is misgegaan en mailen je hoe we het oplossen. Bewaar het verkeerde artikel zoals je het kreeg.",
    attached: "Je ondertekende verklaring zit als PDF bij deze mail.",
    questions: (m: string) => `Vragen of iets aan te vullen? Beantwoord deze mail of mail naar ${m}.`, foot: "Je krijgt deze mail omdat je een pakketprobleem hebt gemeld bij Cards Center.",
    updateSubject: (r: string) => `Bericht over je melding ${r}`, updateTitle: "Nieuws over je melding",
    pageTitle: "Is je pakket toch aangekomen?", pageText: (r: string) => `Dan sluiten we je melding ${r}. Je hoeft verder niets te doen.`, pageButton: "Ja, ik heb het ontvangen",
    doneTitle: "Fijn dat het er is", doneText: "We hebben genoteerd dat je pakket is aangekomen. Klopt er iets niet met de inhoud? Maak dan een nieuwe melding.",
    invalid: `Deze link werkt niet meer. Mail ons gerust als je hulp nodig hebt: ${SHOP_EMAIL}.`, back: "Naar de webshop",
  },
  en: {
    subject: (r: string) => `We have received your report (${r})`, badge: "Help", hi: "Hi", title: "We have your report",
    intro: "Thank you for your report. We will look into it and email you as soon as we know more.",
    ref: "Your reference", order: "Order", track: "Tracking code", what: "Report", items: "Items",
    still: "Your parcel may still arrive", stillText: "Has it arrived after all? Let us know with this button and we will close your report.", button: "I received it",
    next: "What happens next",
    mailbox: (until: string, carrier: string) => `A letterbox parcel sometimes turns up later, for example at the neighbours or after a delay at ${carrier}. That is why we wait until ${until} inclusive. If your parcel has still not arrived by then, we will transfer the amount to you and email you.`,
    parcel: "We will look at your report and the tracking details. As the sender, we can ask the carrier to start an investigation.",
    contents: "We will look at your report, your photos and your statement.",
    missing: "We will check our stock to see whether the item was left out.",
    keep: "Please keep the packaging, the shipping label and all contents until we are done. The carrier may ask for them.",
    wrong: "We will find out what went wrong when packing your order and email you how we will solve it. Please keep the wrong item as you received it.",
    attached: "Your signed statement is attached to this email as a PDF.",
    questions: (m: string) => `Questions or something to add? Reply to this email or write to ${m}.`, foot: "You receive this email because you reported a parcel problem to Cards Center.",
    updateSubject: (r: string) => `Message about your report ${r}`, updateTitle: "News about your report",
    pageTitle: "Has your parcel arrived after all?", pageText: (r: string) => `Then we will close your report ${r}. There is nothing else you need to do.`, pageButton: "Yes, I received it",
    doneTitle: "Good to hear it arrived", doneText: "We have noted that your parcel has arrived. Is something wrong with the contents? Then please make a new report.",
    invalid: `This link no longer works. Feel free to email us if you need help: ${SHOP_EMAIL}.`, back: "To the webshop",
  },
  de: {
    subject: (r: string) => `Wir haben deine Meldung erhalten (${r})`, badge: "Hilfe", hi: "Hallo", title: "Deine Meldung ist da",
    intro: "Danke für deine Meldung. Wir kümmern uns darum und schreiben dir, sobald wir mehr wissen.",
    ref: "Deine Meldungsnummer", order: "Bestellung", track: "Sendungsnummer", what: "Meldung", items: "Artikel",
    still: "Dein Paket kann noch ankommen", stillText: "Ist es doch da? Sag uns mit diesem Button Bescheid, dann schließen wir deine Meldung.", button: "Doch erhalten",
    next: "So geht es weiter",
    mailbox: (until: string, carrier: string) => `Ein Briefkastenpäckchen taucht manchmal erst später auf, zum Beispiel bei den Nachbarn oder nach einer Verzögerung bei ${carrier}. Deshalb warten wir bis einschließlich ${until}. Ist dein Paket dann noch nicht da, überweisen wir dir den Betrag und schicken dir eine E-Mail.`,
    parcel: "Wir prüfen deine Meldung und die Sendungsdaten. Als Absender können wir beim Versanddienst eine Nachforschung starten lassen.",
    contents: "Wir prüfen deine Meldung, deine Fotos und deine Erklärung.",
    missing: "Wir prüfen anhand unseres Lagerbestands, ob der Artikel nicht mitgeschickt wurde.",
    keep: "Bewahre die Verpackung, das Versandetikett und den gesamten Inhalt auf, bis wir fertig sind. Der Versanddienst kann danach fragen.",
    wrong: "Wir schauen, was beim Packen schiefgelaufen ist, und schreiben dir, wie wir es lösen. Bewahre den falschen Artikel so auf, wie du ihn bekommen hast.",
    attached: "Deine unterschriebene Erklärung hängt als PDF an dieser E-Mail.",
    questions: (m: string) => `Fragen oder etwas zu ergänzen? Antworte auf diese E-Mail oder schreib an ${m}.`, foot: "Du bekommst diese E-Mail, weil du Cards Center ein Paketproblem gemeldet hast.",
    updateSubject: (r: string) => `Nachricht zu deiner Meldung ${r}`, updateTitle: "Neues zu deiner Meldung",
    pageTitle: "Ist dein Paket doch angekommen?", pageText: (r: string) => `Dann schließen wir deine Meldung ${r}. Du musst sonst nichts tun.`, pageButton: "Ja, ich habe es erhalten",
    doneTitle: "Schön, dass es da ist", doneText: "Wir haben notiert, dass dein Paket angekommen ist. Stimmt etwas mit dem Inhalt nicht? Dann mach bitte eine neue Meldung.",
    invalid: `Dieser Link funktioniert nicht mehr. Schreib uns gern, wenn du Hilfe brauchst: ${SHOP_EMAIL}.`, back: "Zum Webshop",
  },
};

const page = (lang: ClaimLocale, title: string, preview: string, rows: string) => `${head(lang, title)}
<body style="margin:0; padding:0; background:${C.bg};">
  <div style="display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; font-size:1px; line-height:1px; color:${C.bg}; mso-hide:all;">${esc(preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};"><tr><td class="cc-wrap" align="center" style="padding:14px 0 24px;">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:640px;">${rows}</table>
  </td></tr></table>
</body>
</html>`;

const panel = (bg: string, inner: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${bg}" style="background:${bg}; border-radius:20px;"><tr><td class="cc-pad" style="padding:28px;">${inner}</td></tr></table>`;
const h1 = (s: string) => `<h1 class="cc-h1" style="margin:0 0 12px; font-family:${ANTON}; font-size:38px; line-height:1.05; font-weight:700; text-transform:uppercase; color:${C.ink};">${s}</h1>`;
/** Waarden zijn al HTML. */
const rowsTable = (rows: [string, string][]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows.map(([k, v]) => `<tr>
  <td valign="top" style="padding:8px 14px 8px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:14px; line-height:1.45; color:${C.ink2};">${k}</td>
  <td valign="top" style="padding:8px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:14px; line-height:1.45; font-weight:700; color:${C.ink};">${v}</td></tr>`).join("")}</table>`;
const lines = (s: string) => esc(s).replace(/\r?\n/g, "<br>");

// ── klant ──

function customerShell(c: ClaimView, title: string, preview: string, body: string) {
  const t = T[c.locale], img = `${getAppUrl()}/images/mail`;
  const top = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff; border-radius:100px;"><tr>
    <td style="padding:12px 14px 12px 26px;"><a href="${esc(c.shopBase)}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo.png" width="126" height="38" alt="Cards Center" style="display:block; width:126px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:${C.ink};"></a></td>
    <td align="right" style="padding:10px 12px 10px 0;"><span style="display:inline-block; padding:11px 22px; border-radius:100px; background-color:#b8192a; background-image:linear-gradient(135deg, #8c1420 0%, #b8192a 55%, #e2232f 100%); font-family:${ANTON}; font-size:20px; line-height:1; font-weight:700; text-transform:uppercase; color:#ffffff;">${t.badge}</span></td>
  </tr></table>`;
  const foot = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.black}" style="background:${C.black}; border-radius:20px;"><tr>
    <td class="cc-pad cc-foot" align="center" style="padding:30px 28px 28px; font-family:${SANS}; font-size:13px; line-height:1.6; color:#b4b4b4;">
      <a href="${esc(c.shopBase)}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo-wit.png" width="168" alt="Cards Center" style="display:block; width:168px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:#ffffff;"></a>
      <p style="margin:14px 0 0;">${t.foot}</p>
    </td></tr></table>`;
  return page(c.locale, title, preview, `${row(top, 0)}${body}<tr><td class="cc-pad" style="padding:18px 28px 6px;">${p(t.questions(mailLink), C.ink, 13)}</td></tr>${row(foot, 14)}`);
}
const hello = (c: ClaimView) => `<p style="margin:0 0 10px; font-family:${SANS}; font-size:15px; line-height:1.4; font-weight:700; color:${C.blueInk};">${T[c.locale].hi} ${esc(c.fullName)},</p>`;

function nextSteps(c: ClaimView): string[] {
  const t = T[c.locale];
  if (c.kind === "WRONG_ITEM") return [t.wrong];
  if (c.kind === "MISSING") return [t.missing, t.attached];
  if (!mayStillArrive(c.kind)) return [t.contents, t.keep, t.attached];
  const until = refundAfter({ kind: c.kind, type: c.parcelType, createdAt: c.createdAt });
  return [until ? t.mailbox(day(until, c.locale), c.carrierName) : t.parcel, t.attached];
}

/** `receivedUrl` alleen bij een pakket dat nog kan aankomen; dan staat die melding ook altijd in de mail (wens Youri). */
export function renderClaimCustomerEmail(c: ClaimView, receivedUrl: string | null) {
  const t = T[c.locale], still = receivedUrl ? mayStillArriveText(c.locale, c.carrier) : "", next = nextSteps(c);
  const info: [string, string][] = [
    [t.ref, c.reference], [t.order, c.orderName], ...(c.trackingNumber ? [[t.track, c.trackingNumber] as [string, string]] : []), [t.what, CLAIM_TEXT[c.locale].kind[c.kind]],
    ...(c.items.length ? [[t.items, c.items.map((i) => `${i.qty} x ${i.title}`).join("\n")] as [string, string]] : []),
  ];
  const body = [
    row(panel(BLUE, `${hello(c)}${h1(t.title)}${p(t.intro, C.blueInk, 16)}`)),
    receivedUrl ? row(panel(C.pale, `${h2(t.still, 10)}${p(`${still} ${t.stillText}`, PALE_INK, 15, 18)}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td class="cc-btn" bgcolor="${C.black}" style="background:${C.black}; border-radius:100px;"><a href="${esc(receivedUrl)}" target="_blank" style="display:inline-block; padding:15px 28px; font-family:${SANS}; font-size:15px; font-weight:700; color:#ffffff;">${t.button}</a></td></tr></table>`)) : "",
    row(card(rowsTable(info.map(([k, v]) => [k, lines(v)])))),
    row(card(`${h2(t.next)}${next.map((s, i) => p(s, C.ink2, 15, i < next.length - 1 ? 10 : 0)).join("")}`)),
  ].join("");
  return {
    subject: t.subject(c.reference), html: customerShell(c, t.title, still || t.intro, body),
    text: [`${t.hi} ${c.fullName},`, "", t.title, t.intro, "", ...(receivedUrl ? [t.still, `${still} ${t.stillText}`, receivedUrl, ""] : []), ...info.map(([k, v]) => `${k}: ${v}`), "", t.next, ...next, "", t.questions(SHOP_EMAIL), "", "Cards Center"].join("\n"),
  };
}

/** Bericht dat de winkel zelf typt in het admin panel. */
export function renderClaimUpdateEmail(c: ClaimView, message: string) {
  const t = T[c.locale];
  const body = `${row(panel(BLUE, `${hello(c)}${h1(t.updateTitle)}${p(`${t.ref}: <strong>${c.reference}</strong><br>${t.order}: <strong>${esc(c.orderName)}</strong>`, C.blueInk, 15)}`))}${row(card(p(lines(message), C.ink, 16)))}`;
  return {
    subject: t.updateSubject(c.reference), html: customerShell(c, t.updateTitle, message.slice(0, 120), body),
    text: [`${t.hi} ${c.fullName},`, "", message, "", `${t.ref}: ${c.reference}`, `${t.order}: ${c.orderName}`, "", t.questions(SHOP_EMAIL), "", "Cards Center"].join("\n"),
  };
}

// ── winkel (ook gebruikt door het admin panel) ──

const TRACK_LABEL: Record<TrackState, string> = {
  NOT_SHIPPED: "Nog niet verzonden", ANNOUNCED: "Aangemeld bij de vervoerder", IN_TRANSIT: "Onderweg", OUT_FOR_DELIVERY: "Bezorger is onderweg", AT_POINT: "Ligt bij een afhaalpunt",
  DELIVERED: "Bezorgd", RETURNING: "Gaat terug naar ons", PROBLEM: "Probleem bij de vervoerder", UNKNOWN: "Geen status bekend",
};
const DELIVERED_TO = { mailbox: "in de brievenbus", neighbour: "bij de buren", point: "opgehaald bij een afhaalpunt" };
const FIELD: Record<AddressField, string> = { country: "Land", postalCode: "Postcode", houseNumber: "Huisnummer", addition: "Toevoeging", street: "Straat", city: "Plaats", name: "Naam" };

export const trackStep = (s: { state: TrackState; at: string }) => ({ label: TRACK_LABEL[s.state], at: stamp(s.at) });
export const trackLine = (t: ClaimView["track"]) => [TRACK_LABEL[t.state], t.deliveredTo && DELIVERED_TO[t.deliveredTo], t.at && stamp(t.at)].filter(Boolean).join(", ");

export function addressSummary(a: ClaimView["addressCheck"]): { ok: boolean; title: string; lines: string[] } {
  const show = (v: string) => (v === "(leeg)" ? "niets" : `"${v}"`);
  const diff = a.fields.map((f) => `${FIELD[f.field]}: ingevuld ${show(f.given)}, in de bestelling ${show(f.order)}`);
  if (a.verdict === "MATCH") return { ok: true, title: "Het ingevulde adres is gelijk aan de bestelling", lines: [] };
  if (a.verdict === "MINOR") return { ok: true, title: "Zelfde adres, met een klein verschil", lines: diff };
  if (a.verdict === "NO_ADDRESS") return { ok: false, title: "De bestelling heeft geen verzendadres om mee te vergelijken", lines: [] };
  return { ok: false, title: "Let op: het ingevulde adres is anders dan in de bestelling", lines: [...diff, ...(a.billingMatches ? ["Het ingevulde adres is wel het factuuradres van de bestelling."] : [])] };
}

/** Wat er bij de vervoerder kan en tot wanneer. */
export function deadlineText(c: Pick<ClaimView, "kind" | "parcelType" | "shippedAt" | "deliveredAt" | "createdAt">): string | null {
  const d = claimDeadlines({ kind: c.kind, type: c.parcelType, shippedAt: c.shippedAt, deliveredAt: c.deliveredAt }), until = refundAfter({ kind: c.kind, type: c.parcelType, createdAt: c.createdAt });
  if (until) return `Brievenbuspakje: de klant heeft gelezen dat we tot en met ${day(until)} wachten. Is het pakje er dan niet, dan maak je het bedrag over.`;
  if (d.noInvestigation) return "Brievenbuspakje: de vervoerder doet geen onderzoek.";
  if (d.investigationFrom) return `Onderzoek aanvragen bij de vervoerder kan vanaf ${day(d.investigationFrom)}.`;
  if (d.reportBefore) return `Meld dit uiterlijk ${day(d.reportBefore)} bij de vervoerder.`;
  return c.kind === "DAMAGED" || c.kind === "MISSING" ? "Meld dit binnen 7 dagen na bezorging bij de vervoerder. De bezorgdatum is niet bekend." : null;
}

const euro = (n: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);
/** Alleen voor de winkel: de klant hoeft niet te weten of een zending verzekerd is. */
export function insuranceText(value: number | null | undefined, c?: Pick<ClaimView, "kind" | "deliveredAt" | "track">, now = new Date()): { insured: boolean; text: string; claimBefore: Date | null; late: boolean } {
  const delivered = c ? c.deliveredAt ?? (c.track.deliveredAt ? new Date(c.track.deliveredAt) : null) : null;
  const claimBefore = c ? xcoverClaimBefore({ kind: c.kind, deliveredAt: delivered }) : null, late = Boolean(claimBefore && claimBefore < now);
  const base = insuranceBase(value);
  if (!base.insured || !claimBefore) return { ...base, claimBefore: null, late: false };
  return { ...base, claimBefore, late, text: `${base.text} ${late ? `Let op: de termijn bij XCover (10 dagen na de bezorgscan) liep af op ${stamp(claimBefore)}; XCover wijst een latere claim af.` : `Uiterlijk indienen: ${stamp(claimBefore)} (10 dagen na de bezorgscan). Wacht daarvoor niet op onze 10 werkdagen voor de klant.`}` };
}
function insuranceBase(value: number | null | undefined): { insured: boolean; text: string } {
  if (value == null) return { insured: false, text: "Waarde van de inhoud niet bekend: kijk in Shopify of de zending verzekerd is." };
  if (!isInsured(value)) return { insured: false, text: `Inhoud ${euro(value)}: niet verzekerd (pas vanaf ${euro(INSURED_FROM_EUR)}).` };
  return { insured: true, text: `Inhoud ${euro(value)}: verzekerd bij XCover. Dien de claim zo snel mogelijk in, rechtstreeks bij XCover en niet via Sendcloud. Duikt het pakket toch op, trek de claim dan in.` };
}

export const shopifyOrderUrl = (orderId: string) => `https://admin.shopify.com/store/${shopifyDomain().replace(".myshopify.com", "")}/orders/${orderId}`;
const claimAdminUrl = (id: string) => `${getAppUrl()}/nl/dashboard/admin/pakketmeldingen/${id}`;
export const claimAddress = (c: Pick<ClaimView, "street" | "houseNumber" | "addition" | "postalCode" | "city" | "country">) => `${c.street} ${c.houseNumber}${c.addition ? ` ${c.addition}` : ""}, ${c.postalCode} ${c.city}, ${c.country}`;

const link = (url: string, s: string) => `<a href="${esc(url)}" target="_blank" style="color:${C.ink}; text-decoration:underline;">${esc(s)}</a>`;
const shopPage = (title: string, preview: string, inner: string) =>
  page("nl", title, preview, row(card(`<h1 style="margin:0 0 6px; font-family:${ANTON}; font-size:28px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">${esc(title)}</h1>${inner}`), 0));
const note = (good: boolean | null, s: string) =>
  `<p style="margin:0 0 12px; background:${good === null ? C.blueLight : good ? C.green : PINK}; color:${good === null ? C.blueInk : good ? C.greenInk : PINK_INK}; border-radius:10px; padding:12px 14px; font-family:${SANS}; font-size:14px; line-height:1.5;">${s}</p>`;

export function renderClaimShopEmail(c: ClaimView, photoCount: number) {
  const nl = CLAIM_TEXT.nl, a = addressSummary(c.addressCheck), deadline = deadlineText(c), title = nl.kind[c.kind], ins = c.kind === "WRONG_ITEM" ? null : insuranceText(c.contentValue, c);
  const info: [string, string | null | undefined, string?][] = [
    ["Kenmerk", c.reference], ["Bestelling", c.orderName, shopifyOrderUrl(c.orderId)], ["Besteld op", stamp(c.orderedAt)], ["Verzonden op", c.shippedAt && stamp(c.shippedAt)],
    ["Vervoerder", c.carrierName], ["Trackingcode", c.trackingNumber ?? "Niet bekend", c.trackingUrl ?? undefined], ["Soort zending", nl.type[c.parcelType]], ["Status", trackLine(c.track)],
    ["Naam", c.fullName], ["Ingevuld adres", claimAddress(c)], ["E-mail", c.email], ["Telefoon", c.phone],
    ["Artikelen", c.items.map((i) => `${i.qty} x ${i.title}`).join("\n")], ["Kreeg in plaats daarvan", c.receivedInstead], ["Verklaart", c.statements.map((s) => nl.statement[s]).join("\n")],
    ["Open of opnieuw dichtgeplakt", c.wasOpened && nl.opened[c.wasOpened as keyof typeof nl.opened]], ["Toelichting", c.explanation], ["Foto's", photoCount ? String(photoCount) : null], ["Taal", c.locale.toUpperCase()],
  ];
  const filled = info.filter((x): x is [string, string, string?] => Boolean(x[1]));
  const warn = c.customerMailedAt ? "" : "De bevestiging aan de klant kon NIET verstuurd worden. Verstuur hem opnieuw vanuit het admin panel.";
  const inner = `${p(`${esc(c.fullName)}, bestelling ${esc(c.orderName)}. Beantwoorden gaat rechtstreeks naar de klant.`, C.ink2, 13, 14)}
${warn ? note(false, warn) : ""}${note(a.ok, `<strong>${esc(a.title)}</strong>${a.lines.map((l) => `<br>${esc(l)}`).join("")}`)}${deadline ? note(null, esc(deadline)) : ""}${ins ? note(ins.insured ? null : false, esc(ins.text)) : ""}
${rowsTable(filled.map(([k, v, url]) => [k, url ? link(url, v) : lines(v)]))}
<p style="margin:20px 0 0;"><a href="${esc(claimAdminUrl(c.id))}" target="_blank" style="display:inline-block; padding:13px 24px; border-radius:100px; background:${C.black}; font-family:${SANS}; font-size:14px; font-weight:700; color:#ffffff;">Open in het admin panel</a></p>`;
  return {
    subject: `${a.ok ? "" : "Let op, adres: "}${title} · ${c.orderName} · ${c.reference}`, html: shopPage(title, `${c.fullName}, ${c.orderName}`, inner),
    text: [title, warn, a.title, ...a.lines, deadline ?? "", ins?.text ?? "", "", ...filled.map(([k, v]) => `${k}: ${v}`), "", claimAdminUrl(c.id)].join("\n"),
  };
}

export function renderClaimReceivedShopEmail(c: ClaimView, closedNow: boolean) {
  const s = closedNow ? "De klant meldt dat het pakket toch is aangekomen. De melding is gesloten." : "De klant meldt dat het pakket toch is aangekomen. De melding was al gesloten: kijk of je al iets hebt terugbetaald of opnieuw verstuurd.";
  const who = p(`${esc(c.fullName)}, bestelling ${link(shopifyOrderUrl(c.orderId), c.orderName)}, kenmerk ${link(claimAdminUrl(c.id), c.reference)}`, C.ink2, 14, 14);
  return { subject: `Toch ontvangen: ${c.orderName} · ${c.reference}`, html: shopPage("Toch ontvangen", s, who + note(closedNow, s)), text: [s, "", `Klant: ${c.fullName}`, claimAdminUrl(c.id)].join("\n") };
}

// ── pagina "Toch ontvangen" ──

/** Openen verandert niets: mailscanners openen links vanzelf, dus pas de knop telt. */
export function renderReceivedPage(state: "ask" | "done" | "invalid", x: { locale: ClaimLocale; reference?: string; token?: string; shopBase: string }) {
  const t = T[x.locale], title = state === "ask" ? t.pageTitle : state === "done" ? t.doneTitle : "Cards Center", body = state === "ask" ? t.pageText(x.reference ?? "") : state === "done" ? t.doneText : t.invalid;
  const btn = `display:inline-block; padding:13px 24px; border:0; border-radius:100px; font-family:${SANS}; font-size:15px; font-weight:700; text-decoration:none; cursor:pointer;`;
  return `<!DOCTYPE html><html lang="${x.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0; background:${C.bg}; font-family:${SANS}; color:${C.ink};">
  <div style="max-width:520px; margin:48px auto; padding:0 16px;">
    <div style="background:#ffffff; border-radius:12px; box-shadow:0 2px 8px rgba(32,32,32,0.08); padding:28px 24px;">
      <img src="${getAppUrl()}/images/mail/cc-mail-logo.png" width="126" alt="Cards Center" style="display:block; margin:0 0 20px;">
      <h1 style="margin:0 0 10px; font-family:${ANTON}; font-size:28px; line-height:1.1; text-transform:uppercase;">${esc(title)}</h1>
      <p style="margin:0 0 20px; font-size:15px; line-height:1.55; color:${C.ink2};">${esc(body)}</p>
      ${state === "ask" ? `<form method="post" action="?t=${encodeURIComponent(x.token ?? "")}"><button type="submit" style="${btn} background:${C.black}; color:#ffffff;">${esc(t.pageButton)}</button></form>` : `<a href="${esc(x.shopBase)}/" style="${btn} background:${C.yellow}; color:${C.ink};">${esc(t.back)}</a>`}
    </div>
  </div>
</body></html>`;
}
