import "server-only";
import { escapeHtml, getAppUrl } from "@/lib/email/layout";
import { formatIbanForDisplay } from "@/lib/validations/iban";
import { BULK_SHOP_EMAIL, type BulkCalc, type BulkId, type BulkLocale, type BulkRequestInput } from "./bulk-request";

/**
 * De twee mails van een bulkaanvraag via de webshop (zie bulk-request.ts):
 *  - renderBulkCustomerEmail: bevestiging + akkoord aan de klant (nl/en/de) in de mailstijl van de webshop
 *    (zelfde blokken als de Black Friday-mails in cards-center-website/mail/black-friday-2026: witte pil met logo,
 *    Anton-koppen, pastelpanelen, witte kaarten, zwarte bolletjes met gele cijfers, donkere voet; 640 px).
 *    Teksten volgen de bedankpagina (cc.bulkthanks.* in het thema).
 *  - renderBulkShopEmail: compacte melding voor de winkel (nl) met alle gegevens, ook het volledige IBAN.
 * Beelden: public/images/mail/ (logo uit de mailkop van de webshop).
 */

const ADDRESS = ["Cards Center – Bulk", "Oude Drydijck 41", "4564 CT Sint Jansteen"];
const COUNTRY: Record<BulkLocale, string> = { nl: "Nederland", en: "The Netherlands", de: "Niederlande" };
const SHOP = "https://cards-center.nl";

const CATS: Record<BulkLocale, Record<BulkId, string>> = {
  nl: { common: "Common en Uncommon", rare: "Rare", holo: "Holo", reverse: "Reverse Holo", ultra: "Ultra Rare en hoger", pokeball: "Poké Ball Reverse Holo", masterball: "Master Ball Reverse Holo", oversized: "Oversized kaarten", codes: "TCG Live-codekaarten", coins: "Pokémon-munten", sleeves: "Sleeves", playmats: "Playmats", energy: "Basic Energy" },
  en: { common: "Common and Uncommon", rare: "Rare", holo: "Holo", reverse: "Reverse Holo", ultra: "Ultra Rare and higher", pokeball: "Poké Ball Reverse Holo", masterball: "Master Ball Reverse Holo", oversized: "Oversized cards", codes: "TCG Live code cards", coins: "Pokémon coins", sleeves: "Sleeves", playmats: "Playmats", energy: "Basic Energy" },
  de: { common: "Common und Uncommon", rare: "Rare", holo: "Holo", reverse: "Reverse Holo", ultra: "Ultra Rare und höher", pokeball: "Poké Ball Reverse Holo", masterball: "Master Ball Reverse Holo", oversized: "Oversized-Karten", codes: "TCG-Live-Codekarten", coins: "Pokémon-Münzen", sleeves: "Sleeves", playmats: "Playmats", energy: "Basic Energy" },
};

type Step = readonly [string, string];
const T = {
  nl: {
    subject: (a: string) => `Je bulkverkoop is bevestigd: ${a}`,
    preview: (a: string) => `We gaan akkoord met ${a}. Je kunt je pakket nu versturen.`,
    badge: "Bulkverkoop",
    hi: (n: string) => `Hoi ${n},`,
    title: "Je bulkverkoop is bevestigd",
    intro: "Bedankt voor je aanvraag. We gaan akkoord met het berekende bedrag op basis van jouw opgave. Je kunt je pakket nu versturen.",
    amountLabel: "Akkoord op",
    cta: "Bekijk het verpakkingsplan",
    overview: "Jouw opgave", colCat: "Categorie", colQty: "Aantal", colAmount: "Bedrag",
    bonus: (p: number) => `Tegoedbon-bonus (+${p}%)`, total: "Totaal",
    payout: "Uitbetaling",
    payBank: (h: string, i: string) => `Op de rekening van ${h} (${i})`,
    payCredit: (p: number) => `Als tegoedbon voor de webshop, met ${p}% extra`,
    payCheck: "Klopt dit niet? Neem dan contact met ons op via {email}, dan passen we het aan voordat we uitbetalen.",
    addressLabel: "Stuur je pakket naar",
    addressNote: "Dit is een postadres, geen bezoek- of afleveradres. Verzekerd en aangetekend versturen is het veiligst.",
    noteTitle: "Vergeet het briefje niet",
    noteText: "Stop een briefje met je naam en e-mailadres in het pakket. Zonder naam kunnen we de zending niet aan je aanvraag koppelen en dus niet uitbetalen.",
    noteLabel: "Schrijf op het briefje",
    stepsTitle: "Zo gaat het verder",
    steps: [
      ["Sorteer en bundel", "Doe Rares, Holo's, Reverse Holo's en hoger per soort in stapels van maximaal 100 in plastic zakjes en schrijf op elk zakje wat erin zit, bijvoorbeeld 100x H. Common en Uncommon hoeven niet per 100 in een zakje. Geen elastiekjes, die beschadigen de kaarten."],
      ["Pak in en verstuur", "Gebruik een stevige doos en vul lege ruimte op. Vul bij het verzendlabel {email} in, dan krijgen wij de Track & Trace-code ook."],
      ["Wij tellen na en betalen uit", "Binnen 48 uur na ontvangst staat het geld op je rekening of krijg je je tegoedbon per mail."],
    ] as Step[],
    fine: "<strong>Goed om te weten.</strong> Het akkoord geldt voor de aantallen die je hebt opgegeven. Wijkt wat we ontvangen af, dan passen we het bedrag aan en mailen we je de definitieve berekening. Het pakket is jouw verantwoordelijkheid tot het bij ons is bezorgd.",
    questions: "Vragen? Beantwoord deze mail of mail naar {email}.",
    links: [["Bulk verkopen", "/pages/bulk-verkopen"], ["Verzending", "/pages/verzendinformatie"], ["Veelgestelde vragen", "/pages/faqs"]] as const,
    foot: "Je krijgt deze mail omdat je een bulkverkoop hebt aangevraagd op cards-center.nl.",
  },
  en: {
    subject: (a: string) => `Your bulk sale is confirmed: ${a}`,
    preview: (a: string) => `We approve ${a}. You can ship your package now.`,
    badge: "Bulk sale",
    hi: (n: string) => `Hi ${n},`,
    title: "Your bulk sale is confirmed",
    intro: "Thank you for your request. We approve the calculated amount based on what you entered. You can ship your package now.",
    amountLabel: "Approved",
    cta: "View the packing guide",
    overview: "Your request", colCat: "Category", colQty: "Quantity", colAmount: "Amount",
    bonus: (p: number) => `Store credit bonus (+${p}%)`, total: "Total",
    payout: "Payout",
    payBank: (h: string, i: string) => `To the account of ${h} (${i})`,
    payCredit: (p: number) => `As store credit for the webshop, with ${p}% extra`,
    payCheck: "Is this not correct? Please contact us at {email} and we will change it before we pay out.",
    addressLabel: "Ship your package to",
    addressNote: "This is a postal address, not a visiting or delivery address. Insured and tracked shipping is the safest option.",
    noteTitle: "Don't forget the note",
    noteText: "Put a note with your name and email address in the package. Without a name we cannot link the shipment to your request, so we cannot pay out.",
    noteLabel: "Write on the note",
    stepsTitle: "What happens next",
    steps: [
      ["Sort and bundle", "Put Rares, Holos, Reverse Holos and higher per type in stacks of at most 100 in plastic bags and write on each bag what is inside, for example 100x H. Common and Uncommon do not need to be bagged per 100. No rubber bands, they damage the cards."],
      ["Pack and ship", "Use a sturdy box and fill empty space. Enter {email} on the shipping label, so we receive the Track & Trace code too."],
      ["We count and pay out", "Within 48 hours after arrival the money is in your account or you receive your store credit by email."],
    ] as Step[],
    fine: "<strong>Good to know.</strong> The approval applies to the quantities you entered. If what we receive differs, we adjust the amount and email you the final calculation. The package is your responsibility until it is delivered to us.",
    questions: "Questions? Reply to this email or write to {email}.",
    links: [["Sell bulk", "/pages/bulk-verkopen"], ["Shipping", "/pages/verzendinformatie"], ["FAQ", "/pages/faqs"]] as const,
    foot: "You receive this email because you requested a bulk sale on cards-center.nl.",
  },
  de: {
    subject: (a: string) => `Dein Bulk-Verkauf ist bestätigt: ${a}`,
    preview: (a: string) => `Wir stimmen ${a} zu. Du kannst dein Paket jetzt verschicken.`,
    badge: "Bulk-Verkauf",
    hi: (n: string) => `Hallo ${n},`,
    title: "Dein Bulk-Verkauf ist bestätigt",
    intro: "Danke für deine Anfrage. Wir stimmen dem berechneten Betrag auf Grundlage deiner Angaben zu. Du kannst dein Paket jetzt verschicken.",
    amountLabel: "Zugestimmt",
    cta: "Zur Verpackungsanleitung",
    overview: "Deine Angaben", colCat: "Kategorie", colQty: "Anzahl", colAmount: "Betrag",
    bonus: (p: number) => `Gutschein-Bonus (+${p}%)`, total: "Gesamt",
    payout: "Auszahlung",
    payBank: (h: string, i: string) => `Auf das Konto von ${h} (${i})`,
    payCredit: (p: number) => `Als Gutschein für den Webshop, mit ${p}% extra`,
    payCheck: "Stimmt das nicht? Dann melde dich bei uns unter {email}, wir ändern es vor der Auszahlung.",
    addressLabel: "Schick dein Paket an",
    addressNote: "Das ist eine Postanschrift, keine Besuchs- oder Lieferadresse. Versichert und mit Sendungsverfolgung ist am sichersten.",
    noteTitle: "Vergiss den Zettel nicht",
    noteText: "Leg einen Zettel mit deinem Namen und deiner E-Mail-Adresse ins Paket. Ohne Namen können wir die Sendung nicht deiner Anfrage zuordnen und also nicht auszahlen.",
    noteLabel: "Schreib auf den Zettel",
    stepsTitle: "So geht es weiter",
    steps: [
      ["Sortieren und bündeln", "Pack Rares, Holos, Reverse Holos und höher nach Sorte in Stapeln von höchstens 100 in Plastiktüten und schreib auf jede Tüte, was drin ist, zum Beispiel 100x H. Common und Uncommon müssen nicht in 100er-Tüten. Keine Gummibänder, die beschädigen die Karten."],
      ["Einpacken und verschicken", "Nimm einen stabilen Karton und füll leere Stellen auf. Gib beim Versandetikett {email} an, dann bekommen wir die Sendungsnummer auch."],
      ["Wir zählen nach und zahlen aus", "Innerhalb von 48 Stunden nach Eingang ist das Geld auf deinem Konto oder du bekommst deinen Gutschein per Mail."],
    ] as Step[],
    fine: "<strong>Gut zu wissen.</strong> Die Zustimmung gilt für die Mengen, die du angegeben hast. Weicht ab, was wir erhalten, passen wir den Betrag an und mailen dir die endgültige Berechnung. Das Paket liegt in deiner Verantwortung, bis es bei uns zugestellt ist.",
    questions: "Fragen? Antworte auf diese Mail oder schreib an {email}.",
    links: [["Bulk verkaufen", "/pages/bulk-verkopen"], ["Versand", "/pages/verzendinformatie"], ["FAQ", "/pages/faqs"]] as const,
    foot: "Du bekommst diese Mail, weil du auf cards-center.nl einen Bulk-Verkauf angefragt hast.",
  },
};

const INTL: Record<BulkLocale, string> = { nl: "nl-NL", en: "en-GB", de: "de-DE" };
export function bulkMoney(n: number, locale: BulkLocale = "nl") {
  return new Intl.NumberFormat(INTL[locale], { style: "currency", currency: "EUR" }).format(n);
}
const num = (n: number, locale: BulkLocale) => new Intl.NumberFormat(INTL[locale]).format(n);

// ── huisstijl (gelijk aan de webshopmails) ─────────────────────────────────
const SANS = "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const ANTON = "'Anton', 'Arial Narrow', Arial, sans-serif";
const C = { bg: "#f4f4f4", ink: "#202020", ink2: "#555555", black: "#0a0a0a", yellow: "#ffdd00", green: "#d4f58f", greenInk: "#253611", pale: "#fff26b", blueLight: "#e9f1ff", blueInk: "#0d1b3f", line: "#ebebeb" };

function head(lang: string, title: string) {
  return `<!DOCTYPE html>
<html lang="${lang}" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light only">
  <title>${escapeHtml(title)}</title>
  <style>
    @font-face { font-family: "Anton"; src: url("https://cards-center.nl/cdn/shop/t/155/assets/cc-font-anton-400.woff2") format("woff2"); font-weight: 400; font-style: normal; }
    @font-face { font-family: "Anton"; src: url("https://cards-center.nl/cdn/shop/t/155/assets/cc-font-anton-400.woff2") format("woff2"); font-weight: 700; font-style: normal; }
    :root { color-scheme: light only; }
    body { margin: 0; padding: 0; width: 100%; background: ${C.bg}; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table { border-collapse: separate; mso-table-lspace: 0; mso-table-rspace: 0; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
    a { text-decoration: none; }
    .cc-foot a { color: #ffffff !important; text-decoration: underline !important; }
    @media only screen and (max-width: 620px) {
      .cc-wrap { padding: 10px 0 20px !important; }
      .cc-pad { padding-left: 18px !important; padding-right: 18px !important; }
      .cc-h1 { font-size: 30px !important; }
      .cc-amount { font-size: 40px !important; }
      .cc-col { display: block !important; width: 100% !important; box-sizing: border-box !important; }
      .cc-gap { display: none !important; }
      .cc-btn a { padding: 16px 26px !important; }
    }
  </style>
</head>`;
}

const row = (inner: string, top = 12) => `<tr><td style="padding:${top}px 0 0;">${inner}</td></tr>`;
const card = (inner: string, bg = "#ffffff", radius = 12, shadow = true) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${bg}" style="background:${bg}; border-radius:${radius}px;${shadow ? " box-shadow:0 2px 8px 0 rgba(32,32,32,0.08);" : ""}"><tr><td class="cc-pad" style="padding:26px 24px 24px;">${inner}</td></tr></table>`;
const h2 = (s: string, mb = 16) => `<h2 style="margin:0 0 ${mb}px; font-family:${ANTON}; font-size:26px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">${s}</h2>`;
const label = (s: string, color = C.ink2) => `<p style="margin:0 0 8px; font-family:${SANS}; font-size:12px; line-height:1.3; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:${color};">${s}</p>`;
const p = (s: string, color = C.ink2, size = 15, mb = 0) => `<p style="margin:0 0 ${mb}px; font-family:${SANS}; font-size:${size}px; line-height:1.55; color:${color};">${s}</p>`;

export function renderBulkCustomerEmail(d: BulkRequestInput, calc: BulkCalc, locale: BulkLocale, base: string = SHOP) {
  const t = T[locale];
  const thanksUrl = `${base}/pages/bulk-aanvraag-ontvangen`;
  const img = `${getAppUrl()}/images/mail`;
  const amount = bulkMoney(calc.total, locale);
  const mail = (color: string) => `<a href="mailto:${BULK_SHOP_EMAIL}" style="color:${color}; text-decoration:underline;">${BULK_SHOP_EMAIL}</a>`;
  const ibanShown = formatIbanForDisplay(d.iban);
  const payout = d.pay === "bank" ? t.payBank(d.holder, ibanShown) : t.payCredit(calc.bonusPct);
  const cats = CATS[locale];
  const address = [...ADDRESS, COUNTRY[locale]];

  // 1. kop: witte pil met logo + zwarte pil
  const kop = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff; border-radius:100px;"><tr>
    <td style="padding:12px 14px 12px 26px;"><a href="${base}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo.png" width="126" height="38" alt="Cards Center" style="display:block; width:126px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:${C.ink};"></a></td>
    <td align="right" style="padding:10px 12px 10px 0;"><span style="display:inline-block; padding:11px 22px; border-radius:100px; background-color:#b8192a; background-image:linear-gradient(135deg, #8c1420 0%, #b8192a 55%, #e2232f 100%); font-family:${ANTON}; font-size:20px; line-height:1; font-weight:700; text-transform:uppercase; color:#ffffff;">${t.badge}</span></td>
  </tr></table>`;

  // 2. groen paneel: bevestiging + bedrag + knop
  const hero = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.green}" style="background:${C.green}; border-radius:20px;"><tr><td class="cc-pad" style="padding:30px 30px 32px;">
    <p style="margin:0 0 10px; font-family:${SANS}; font-size:15px; line-height:1.4; font-weight:700; color:${C.greenInk};">${escapeHtml(t.hi(d.name))}</p>
    <h1 class="cc-h1" style="margin:0 0 12px; font-family:${ANTON}; font-size:38px; line-height:1.05; font-weight:700; text-transform:uppercase; color:${C.ink};">${t.title}</h1>
    ${p(t.intro, C.greenInk, 16, 22)}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff; border-radius:12px; margin:0 0 24px;"><tr><td style="padding:16px 22px 18px;">
      ${label(t.amountLabel, C.ink2)}
      <p class="cc-amount" style="margin:0; font-family:${ANTON}; font-size:48px; line-height:1; font-weight:700; color:${C.ink};">${amount}</p>
    </td></tr></table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td class="cc-btn" bgcolor="${C.yellow}" style="background:${C.yellow}; border-radius:100px; mso-padding-alt:17px 32px;">
      <a href="${escapeHtml(thanksUrl)}" target="_blank" style="display:inline-block; padding:17px 32px; font-family:${SANS}; font-size:16px; line-height:1; font-weight:700; color:${C.ink};">${t.cta} &rarr;</a>
    </td></tr></table>
  </td></tr></table>`;

  // 3. witte kaart: opgave + uitbetaling
  const th = (s: string, align = "left") => `<td align="${align}" style="padding:0 0 8px; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:12px; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:${C.ink2};">${s}</td>`;
  const td = (s: string, align = "left", strong = false) => `<td align="${align}" style="padding:10px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:15px; line-height:1.35; color:${strong ? C.ink : C.ink2};${strong ? " font-weight:700;" : ""}">${s}</td>`;
  const lines = calc.lines.map((l) => `<tr>${td(escapeHtml(cats[l.id]), "left", true)}${td(num(l.qty, locale), "right")}${td(bulkMoney(l.value, locale), "right", true)}</tr>`).join("");
  const bonus = calc.bonusAmount > 0 ? `<tr>${td(escapeHtml(t.bonus(calc.bonusPct)), "left", true)}${td("", "right")}${td(bulkMoney(calc.bonusAmount, locale), "right", true)}</tr>` : "";
  const overview = card(`${h2(t.overview)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
      <tr>${th(t.colCat)}${th(t.colQty, "right")}${th(t.colAmount, "right")}</tr>
      ${lines}${bonus}
      <tr><td colspan="2" style="padding:14px 0 0; font-family:${ANTON}; font-size:22px; font-weight:700; text-transform:uppercase; color:${C.ink};">${t.total}</td><td align="right" style="padding:14px 0 0; font-family:${ANTON}; font-size:22px; font-weight:700; color:${C.ink};">${amount}</td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.blueLight}" style="background:${C.blueLight}; border-radius:12px; margin-top:18px;"><tr><td style="padding:14px 18px;">
      ${label(t.payout, C.blueInk)}${p(d.pay === "bank" ? escapeHtml(payout).replace(ibanShown, `<span style="white-space:nowrap;">${ibanShown}</span>`) : escapeHtml(payout), C.blueInk, 15)}${d.pay === "bank" ? `<p style="margin:8px 0 0; font-family:${SANS}; font-size:13px; line-height:1.5; color:${C.blueInk};">${t.payCheck.replace("{email}", mail(C.blueInk))}</p>` : ""}
    </td></tr></table>`);

  // 4. geel paneel: postadres + briefje naast elkaar (mobiel onder elkaar)
  const yellow = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.pale}" style="background:${C.pale}; border-radius:20px;"><tr><td class="cc-pad" style="padding:26px 24px 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td class="cc-col" width="49%" valign="top" style="padding:0 0 14px;">
        ${label(t.addressLabel, "#3f2a08")}
        <p style="margin:0 0 10px; font-family:${SANS}; font-size:17px; line-height:1.45; color:${C.ink};"><strong>${escapeHtml(address[0])}</strong><br>${address.slice(1).map(escapeHtml).join("<br>")}</p>
        ${p(t.addressNote, "#3f2a08", 13)}
      </td>
      <td class="cc-gap" width="4%" style="font-size:0; line-height:0;">&nbsp;</td>
      <td class="cc-col" width="47%" valign="top" bgcolor="#ffffff" style="background:#ffffff; border-radius:12px; padding:16px 18px;">
        <p style="margin:0 0 6px; font-family:${SANS}; font-size:16px; line-height:1.3; font-weight:700; color:${C.ink};">${t.noteTitle}</p>
        ${p(t.noteText, C.ink2, 13, 12)}
        ${label(t.noteLabel)}
        <p style="margin:0; font-family:${ANTON}; font-size:22px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">${escapeHtml(d.name)}</p>
        <p style="margin:4px 0 0; font-family:${SANS}; font-size:14px; font-style:italic; color:${C.ink2};">${escapeHtml(d.email)}</p>
      </td>
    </tr></table>
  </td></tr></table>`;

  // 5. witte kaart: stappen met zwarte bolletjes
  const steps = card(`${h2(t.stepsTitle)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${t.steps.map(([title, text], i) => `<tr>
        <td width="52" valign="top" style="padding:0 0 ${i < t.steps.length - 1 ? 14 : 0}px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="38" height="38" align="center" valign="middle" bgcolor="${C.black}" style="width:38px; height:38px; background:${C.black}; border-radius:100px; font-family:${ANTON}; font-size:18px; font-weight:700; line-height:38px; color:${C.yellow};">${i + 1}</td></tr></table></td>
        <td valign="top" style="padding:0 0 ${i < t.steps.length - 1 ? 14 : 0}px; font-family:${SANS}; font-size:15px; line-height:1.45; color:${C.ink2};"><strong style="display:block; font-size:16px; font-weight:700; color:${C.ink};">${title}</strong>${escapeHtml(text).replace("{email}", mail(C.ink))}</td>
      </tr>`).join("")}
    </table>`);

  // 6. kleine lettertjes + vragen
  const fine = `<p style="margin:0 0 10px; font-family:${SANS}; font-size:12px; line-height:1.55; color:${C.ink2};">${t.fine}</p>
    <p style="margin:0; font-family:${SANS}; font-size:13px; line-height:1.55; color:${C.ink};">${t.questions.replace("{email}", mail(C.ink))}</p>`;

  // 7. donkere voet
  const foot = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.black}" style="background:${C.black}; border-radius:20px;"><tr>
    <td class="cc-pad cc-foot" align="center" style="padding:30px 28px 28px; font-family:${SANS}; font-size:13px; line-height:1.6; color:#b4b4b4;">
      <a href="${base}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo-wit.png" width="168" alt="Cards Center" style="display:block; width:168px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:#ffffff;"></a>
      <p style="margin:16px 0 0; font-size:14px; line-height:1.6;">${t.links.map(([txt, path]) => `<a href="${base}${path}" target="_blank" style="color:#ffffff; text-decoration:underline;">${txt}</a>`).join("&nbsp;&middot;&nbsp;")}</p>
      <p style="margin:14px 0 0;">${t.foot}</p>
    </td>
  </tr></table>`;

  const html = `${head(locale, t.title)}
<body style="margin:0; padding:0; background:${C.bg};">
  <div style="display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; font-size:1px; line-height:1px; color:${C.bg}; mso-hide:all;">${escapeHtml(t.preview(amount))}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};"><tr><td class="cc-wrap" align="center" style="padding:14px 0 24px;">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:640px;">
      ${row(kop, 0)}${row(hero)}${row(overview)}${row(yellow)}${row(steps)}
      <tr><td class="cc-pad" style="padding:18px 28px 6px;">${fine}</td></tr>
      ${row(foot, 14)}
    </table>
  </td></tr></table>
</body>
</html>`;

  const text = [
    t.hi(d.name), "", t.title, "", t.intro, "", `${t.amountLabel}: ${amount}`, "", `${t.overview}:`,
    ...calc.lines.map((l) => `- ${cats[l.id]}: ${num(l.qty, locale)} = ${bulkMoney(l.value, locale)}`),
    ...(calc.bonusAmount > 0 ? [`- ${t.bonus(calc.bonusPct)}: ${bulkMoney(calc.bonusAmount, locale)}`] : []),
    `${t.total}: ${amount}`, "", `${t.payout}: ${payout}`, ...(d.pay === "bank" ? [t.payCheck.replace("{email}", BULK_SHOP_EMAIL)] : []), "",
    `${t.addressLabel}:`, ...address, t.addressNote, "",
    `${t.noteTitle}: ${t.noteText}`, `${t.noteLabel}: ${d.name}, ${d.email}`, "",
    `${t.stepsTitle}:`, ...t.steps.map(([title, text], i) => `${i + 1}. ${title}. ${text.replace("{email}", BULK_SHOP_EMAIL)}`), "",
    `${t.cta}: ${thanksUrl}`, "", t.fine.replace(/<[^>]+>/g, ""), t.questions.replace("{email}", BULK_SHOP_EMAIL), "", "Cards Center",
  ].join("\n");

  return { subject: t.subject(amount), html, text };
}

// ── interne melding voor de winkel (compact, nl) ───────────────────────────

export function renderBulkShopEmail(d: BulkRequestInput, calc: BulkCalc, locale: BulkLocale, meta: { customerMailed: boolean; clientTotal?: number; market: string }) {
  const amount = bulkMoney(calc.total);
  const payLabel = d.pay === "bank" ? "Bank" : `Tegoedbon (+${calc.bonusPct}%)`;
  const when = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "short", timeStyle: "short" }).format(new Date());
  const info: [string, string][] = [
    ["Naam", escapeHtml(d.name)],
    ["E-mail", `<a href="mailto:${escapeHtml(d.email)}" style="color:${C.ink};">${escapeHtml(d.email)}</a>`],
    ["Uitbetaling", payLabel],
    ...(d.pay === "bank" ? ([["Rekeninghouder", escapeHtml(d.holder)], ["IBAN", `<span style="font-family:Consolas, monospace;">${escapeHtml(formatIbanForDisplay(d.iban))}</span>`]] as [string, string][]) : []),
    ["Taal / markt", `${locale.toUpperCase()} · ${escapeHtml(meta.market)}`],
    ["Near Mint · origineel · Engels", "ja · ja · ja"],
    ["Ontvangen", when],
  ];
  const warn: string[] = [];
  if (!meta.customerMailed) warn.push("De bevestiging aan de klant kon NIET verstuurd worden. Mail de klant zelf.");
  if (meta.clientTotal != null && Math.abs(meta.clientTotal - calc.total) > 0.01) warn.push(`De pagina toonde ${bulkMoney(meta.clientTotal)}; met de huidige prijzen is het ${amount}. De klant kreeg ${amount}.`);
  const cell = (s: string, align = "left", strong = false) => `<td align="${align}" style="padding:7px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:14px; color:${strong ? C.ink : C.ink2};${strong ? " font-weight:700;" : ""}">${s}</td>`;
  const inner = `<h1 style="margin:0 0 4px; font-family:${ANTON}; font-size:28px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">Bulkaanvraag ${amount}</h1>
${p(`${meta.customerMailed ? "De klant heeft de bevestiging (akkoord) automatisch ontvangen. " : ""}Beantwoorden gaat rechtstreeks naar de klant.`, C.ink2, 13, 14)}
${warn.map((w) => `<p style="margin:0 0 12px; background:#ffc4ce; color:#7a0f1e; border-radius:10px; padding:10px 14px; font-family:${SANS}; font-size:14px;">${escapeHtml(w)}</p>`).join("")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse; margin:0 0 18px;">
${info.map(([k, v]) => `<tr>${cell(k)}${cell(v, "left", true)}</tr>`).join("")}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
${calc.lines.map((l) => `<tr>${cell(escapeHtml(CATS.nl[l.id]), "left", true)}${cell(num(l.qty, "nl"), "right")}${cell(bulkMoney(l.value), "right", true)}</tr>`).join("")}
${calc.bonusAmount > 0 ? `<tr>${cell(`Tegoedbon-bonus (+${calc.bonusPct}%)`, "left", true)}${cell("")}${cell(bulkMoney(calc.bonusAmount), "right", true)}</tr>` : ""}
<tr><td colspan="2" style="padding:12px 0 0; font-family:${ANTON}; font-size:20px; font-weight:700; text-transform:uppercase; color:${C.ink};">Totaal</td><td align="right" style="padding:12px 0 0; font-family:${ANTON}; font-size:20px; font-weight:700; color:${C.ink};">${amount}</td></tr>
</table>
${d.notes.trim() ? `<p style="margin:18px 0 6px; font-family:${SANS}; font-size:13px; font-weight:700; color:${C.ink};">Opmerkingen</p><p style="margin:0; white-space:pre-wrap; background:${C.bg}; border-radius:10px; padding:10px 14px; font-family:${SANS}; font-size:14px; color:${C.ink};">${escapeHtml(d.notes.trim())}</p>` : ""}`;
  const html = `${head("nl", `Bulkaanvraag ${amount}`)}
<body style="margin:0; padding:0; background:${C.bg};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};"><tr><td class="cc-wrap" align="center" style="padding:14px 0 24px;">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:640px;">${row(card(inner), 0)}</table>
  </td></tr></table>
</body>
</html>`;
  const text = [
    `Bulkaanvraag ${amount}`, ...warn, "",
    `Naam: ${d.name}`, `E-mail: ${d.email}`, `Uitbetaling: ${payLabel}`,
    ...(d.pay === "bank" ? [`Rekeninghouder: ${d.holder}`, `IBAN: ${formatIbanForDisplay(d.iban)}`] : []),
    `Taal / markt: ${locale.toUpperCase()} · ${meta.market}`, `Ontvangen: ${when}`, "",
    ...calc.lines.map((l) => `${CATS.nl[l.id]}: ${l.qty} = ${bulkMoney(l.value)}`),
    ...(calc.bonusAmount > 0 ? [`Tegoedbon-bonus: ${bulkMoney(calc.bonusAmount)}`] : []),
    `Totaal: ${amount}`,
    ...(d.notes.trim() ? ["", "Opmerkingen:", d.notes.trim()] : []),
  ].join("\n");
  return {
    subject: `Bulkaanvraag ${amount} · ${d.name} · ${d.pay === "bank" ? "Bank" : "Tegoedbon"}`,
    html,
    text,
  };
}
