import "server-only";
import { escapeHtml, getAppUrl } from "@/lib/email/layout";
import { formatIbanForDisplay } from "@/lib/validations/iban";
import type { BuybackCalc, CardBuybackInput } from "./card-buyback-config";
import { CARD_BUYBACK_TERMS, TERMS_VERSION } from "./card-buyback-terms";
import { ANTON, C, SANS, card, h2, head, label, p, row } from "./mail-style";

/**
 * Mails van een verkoopaanvraag losse kaarten via de webshop: bevestiging aan de klant (met het verzendadres, er zit
 * geen goedkeurstap tussen) en een compacte melding aan de winkel die dient als paklijst bij de controle.
 * Opmaak gelijk aan de bulkmail (bulk-request-email.ts). Voorlopig alleen Nederlands.
 */

export const BUYBACK_ADDRESS = ["Cards Center, losse kaarten", "Oude Drydijck 41", "4564 CT Sint Jansteen", "Nederland"];
export const SEND_WITHIN_DAYS = 5;
const SHOP_EMAIL = "info@cards-center.nl";
const eur = (cents: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(cents / 100);
const day = (d: Date) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long" }).format(d);
// duurste eerst, in beide mails gelijk: de klant pakt in op deze volgorde en bij de duurste zit het risico op een foute prijs
const ordered = (calc: BuybackCalc) => [...calc.lines].sort((a, b) => b.unitCents - a.unitCents);
const cards = (n: number) => (n === 1 ? "1 kaart" : `${n} kaarten`);
const mail = `<a href="mailto:${SHOP_EMAIL}" style="color:${C.ink}; text-decoration:underline;">${SHOP_EMAIL}</a>`;
const page = (title: string, preview: string, rows: string) => `${head("nl", title)}
<body style="margin:0; padding:0; background:${C.bg};">
  <div style="display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; font-size:1px; line-height:1px; color:${C.bg}; mso-hide:all;">${escapeHtml(preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};"><tr><td class="cc-wrap" align="center" style="padding:14px 0 24px;">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:640px;">${rows}</table>
  </td></tr></table>
</body>
</html>`;

const SORT = "Sorteer je kaarten als het kan op de volgorde hieronder. Dan zijn we het snelst klaar met controleren.";
const STEPS: [string, string][] = [
  ["Pak je kaarten veilig in", "Doe elke kaart in een sleeve en indien mogelijk in een toploader. Leg ze tussen stevig karton of in een doosje, in de volgorde van de lijst hierboven. Dan zijn we sneller klaar."],
  ["Verstuur met track en trace", `Verzekerd versturen is het veiligst. Vul bij het verzendlabel {email} in, dan krijgen wij de code ook.`],
  ["Wij controleren en betalen uit", "Binnen 24 uur nadat je pakket binnen is, controleren we je kaarten en maken we het geld over."],
];
const FINE = "De bedragen zijn berekend met de marktwaarde van vandaag. We controleren elke kaart als je pakket binnen is. Klopt een kaart of een prijs niet, dan mailen we je het nieuwe bedrag en kies jij: akkoord of de kaart terug. Het pakket is jouw verantwoordelijkheid tot het bij ons is bezorgd.";

export function renderCardBuybackCustomerEmail(d: CardBuybackInput, calc: BuybackCalc, base: string, now = new Date()) {
  const amount = eur(calc.totalCents), img = `${getAppUrl()}/images/mail`, iban = formatIbanForDisplay(d.iban), name = `${d.firstName} ${d.lastName}`;
  const until = day(new Date(now.getTime() + SEND_WITHIN_DAYS * 24 * 60 * 60 * 1000));
  const title = "Je kaarten zijn aangemeld", intro = `Bedankt! Stuur je kaarten uiterlijk ${until} op, dan houden we deze prijzen voor je vast.`;

  const kop = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff; border-radius:100px;"><tr>
    <td style="padding:12px 14px 12px 26px;"><a href="${base}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo.png" width="126" height="38" alt="Cards Center" style="display:block; width:126px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:${C.ink};"></a></td>
    <td align="right" style="padding:10px 12px 10px 0;"><span style="display:inline-block; padding:11px 22px; border-radius:100px; background-color:#b8192a; background-image:linear-gradient(135deg, #8c1420 0%, #b8192a 55%, #e2232f 100%); font-family:${ANTON}; font-size:20px; line-height:1; font-weight:700; text-transform:uppercase; color:#ffffff;">Verkopen</span></td>
  </tr></table>`;
  const hero = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.green}" style="background:${C.green}; border-radius:20px;"><tr><td class="cc-pad" style="padding:30px 30px 32px;">
    <p style="margin:0 0 10px; font-family:${SANS}; font-size:15px; line-height:1.4; font-weight:700; color:${C.greenInk};">Hoi ${escapeHtml(d.firstName)},</p>
    <h1 class="cc-h1" style="margin:0 0 12px; font-family:${ANTON}; font-size:38px; line-height:1.05; font-weight:700; text-transform:uppercase; color:${C.ink};">${title}</h1>
    ${p(intro, C.greenInk, 16, 22)}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff; border-radius:12px;"><tr><td style="padding:16px 22px 18px;">
      ${label(`Jij krijgt voor ${cards(calc.count)}`, C.ink2)}
      <p class="cc-amount" style="margin:0; font-family:${ANTON}; font-size:48px; line-height:1; font-weight:700; color:${C.ink};">${amount}</p>
    </td></tr></table>
  </td></tr></table>`;
  const address = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.pale}" style="background:${C.pale}; border-radius:20px;"><tr><td class="cc-pad" style="padding:26px 24px 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td class="cc-col" width="49%" valign="top" style="padding:0 0 14px;">
        ${label("Stuur je pakket naar", "#3f2a08")}
        <p style="margin:0 0 10px; font-family:${SANS}; font-size:17px; line-height:1.45; color:${C.ink};"><strong>${BUYBACK_ADDRESS[0]}</strong><br>${BUYBACK_ADDRESS.slice(1).join("<br>")}</p>
        ${p("Dit is een postadres. Je kunt hier niet langskomen.", "#3f2a08", 13)}
      </td>
      <td class="cc-gap" width="4%" style="font-size:0; line-height:0;">&nbsp;</td>
      <td class="cc-col" width="47%" valign="top" bgcolor="#ffffff" style="background:#ffffff; border-radius:12px; padding:16px 18px;">
        <p style="margin:0 0 6px; font-family:${SANS}; font-size:16px; line-height:1.3; font-weight:700; color:${C.ink};">Vergeet het briefje niet</p>
        ${p("Zonder naam weten we niet van wie het pakket is. Schrijf op het briefje:", C.ink2, 13, 12)}
        <p style="margin:0; font-family:${ANTON}; font-size:22px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">${escapeHtml(name)}</p>
        <p style="margin:4px 0 0; font-family:${SANS}; font-size:14px; color:${C.ink2};">${escapeHtml(d.email)}</p>
      </td>
    </tr></table>
  </td></tr></table>`;
  const lines = ordered(calc), line = lines.map((l) => `<tr>
      <td width="52" valign="top" style="padding:10px 12px 10px 0; border-bottom:1px solid ${C.line};">${l.img ? `<img src="${escapeHtml(l.img)}" width="44" alt="" style="display:block; width:44px; height:auto; border-radius:3px;">` : ""}</td>
      <td style="padding:10px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:15px; line-height:1.35; color:${C.ink2};"><strong style="color:${C.ink};">${l.qty > 1 ? `${l.qty} x ` : ""}${escapeHtml(l.name)}</strong><br><span style="font-size:13px;">${escapeHtml(l.set)} ${escapeHtml(l.label)}</span></td>
      <td align="right" style="padding:10px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:15px; font-weight:700; white-space:nowrap; color:${C.ink};">${eur(l.unitCents * l.qty)}</td>
    </tr>`).join("");
  const list = card(`${h2("Jouw kaarten")}${p(SORT, C.ink2, 13, 8)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${line}
      <tr><td colspan="2" style="padding:14px 0 0; font-family:${ANTON}; font-size:22px; font-weight:700; text-transform:uppercase; color:${C.ink};">Totaal</td><td align="right" style="padding:14px 0 0; font-family:${ANTON}; font-size:22px; font-weight:700; color:${C.ink};">${amount}</td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.blueLight}" style="background:${C.blueLight}; border-radius:12px; margin-top:18px;"><tr><td style="padding:14px 18px;">
      ${label("Uitbetaling", C.blueInk)}${p(`Op de rekening van ${escapeHtml(d.holder)} (<span style="white-space:nowrap;">${iban}</span>). Klopt dit niet? Beantwoord dan deze mail.`, C.blueInk, 15)}
    </td></tr></table>`);
  const steps = card(`${h2("Zo gaat het verder")}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${STEPS.map(([t, s], i) => `<tr>
      <td width="52" valign="top" style="padding:0 0 14px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="38" height="38" align="center" valign="middle" bgcolor="${C.black}" style="width:38px; height:38px; background:${C.black}; border-radius:100px; font-family:${ANTON}; font-size:18px; font-weight:700; line-height:38px; color:${C.yellow};">${i + 1}</td></tr></table></td>
      <td valign="top" style="padding:0 0 14px; font-family:${SANS}; font-size:15px; line-height:1.45; color:${C.ink2};"><strong style="display:block; font-size:16px; color:${C.ink};">${t}</strong>${s.replace("{email}", mail)}</td></tr>`).join("")}
    </table>`);
  const foot = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.black}" style="background:${C.black}; border-radius:20px;"><tr>
    <td class="cc-pad cc-foot" align="center" style="padding:30px 28px 28px; font-family:${SANS}; font-size:13px; line-height:1.6; color:#b4b4b4;">
      <a href="${base}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo-wit.png" width="168" alt="Cards Center" style="display:block; width:168px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:#ffffff;"></a>
      <p style="margin:14px 0 0;">Je krijgt deze mail omdat je kaarten hebt aangemeld op cards-center.nl.</p>
    </td></tr></table>`;
  // de hele tekst in de mail: zo heeft de klant de voorwaarden op papier en staat vast welke versie gold
  const terms = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="cc-pad" style="padding:10px 28px;">
    <p style="margin:0 0 4px; font-family:${SANS}; font-size:13px; font-weight:700; color:${C.ink2};">Verkoopvoorwaarden losse kaarten, versie ${TERMS_VERSION}</p>
    ${p("Hiermee ging je akkoord bij je aanvraag.", C.ink2, 12, 10)}
    ${CARD_BUYBACK_TERMS.map(([t, l], i) => `<p style="margin:12px 0 2px; font-family:${SANS}; font-size:12px; font-weight:700; color:${C.ink2};">${i + 1}. ${escapeHtml(t)}</p>${l.map((x, j) => p(`${i + 1}.${j + 1} ${escapeHtml(x)}`, C.ink2, 12, 4)).join("")}`).join("")}
  </td></tr></table>`;
  const html = page(title, `${amount} voor ${cards(calc.count)}. Stuur ze op voor ${until}.`, `${row(kop, 0)}${row(hero)}${row(address)}${row(list)}${row(steps)}
      <tr><td class="cc-pad" style="padding:18px 28px 6px;">${p(FINE, C.ink2, 13, 10)}${p(`Vragen? Beantwoord deze mail of mail naar ${mail}.`, C.ink, 13)}</td></tr>${row(foot, 14)}${row(terms, 14)}`);
  const text = [
    `Hoi ${d.firstName},`, "", title, intro, "", `Jij krijgt ${amount} voor ${cards(calc.count)}.`, "",
    "Stuur je pakket naar:", ...BUYBACK_ADDRESS, `Leg er een briefje bij met je naam en e-mailadres: ${name}, ${d.email}`, "",
    "Jouw kaarten:", SORT, ...lines.map((l) => `- ${l.qty} x ${l.name}, ${l.set} ${l.label}: ${eur(l.unitCents * l.qty)}`), `Totaal: ${amount}`, "",
    `Uitbetaling: op de rekening van ${d.holder} (${iban})`, "", ...STEPS.map(([t, s], i) => `${i + 1}. ${t}. ${s.replace("{email}", SHOP_EMAIL)}`), "", FINE, "", `Vragen? Mail naar ${SHOP_EMAIL}.`, "", "Cards Center", "",
    `Verkoopvoorwaarden losse kaarten, versie ${TERMS_VERSION}. Hiermee ging je akkoord bij je aanvraag.`,
    ...CARD_BUYBACK_TERMS.flatMap(([t, l], i) => ["", `${i + 1}. ${t}`, ...l.map((x, j) => `${i + 1}.${j + 1} ${x}`)]),
  ].join("\n");
  return { subject: `Je kaarten zijn aangemeld: ${amount}`, html, text };
}

export function renderCardBuybackShopEmail(d: CardBuybackInput, calc: BuybackCalc, meta: { customerMailed: boolean; market: string }) {
  const amount = eur(calc.totalCents), name = `${d.firstName} ${d.lastName}`;
  const info: [string, string][] = [
    ["Naam", name], ["E-mail", d.email], ...(d.phone ? ([["Telefoon", d.phone]] as [string, string][]) : []),
    ["Rekeninghouder", d.holder], ["IBAN", formatIbanForDisplay(d.iban)], ["Markt", meta.market],
    ["Near Mint, centering, Engels, echt", "ja, ja, ja, ja"], ["Akkoord voorwaarden", `versie ${d.termsVersion}`],
  ];
  const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
  const warn = [
    meta.customerMailed ? "" : "De bevestiging aan de klant kon NIET verstuurd worden. Mail de klant zelf het verzendadres.",
    plain(d.holder).includes(plain(d.lastName)) ? "" : "De naam op de bankrekening is anders dan de naam van de klant. Vraag dit na voordat je uitbetaalt.",
    calc.totalCents >= 50000 ? "€500 of meer: vraag het adres en een ondertekende inkoopverklaring." : "",
  ].filter(Boolean).join(" ");
  const lines = ordered(calc);
  const cell = (s: string, align = "left", strong = false) => `<td align="${align}" style="padding:7px 8px 7px 0; border-bottom:1px solid ${C.line}; font-family:${SANS}; font-size:14px; color:${strong ? C.ink : C.ink2};${strong ? " font-weight:700;" : ""}">${s}</td>`;
  const inner = `<h1 style="margin:0 0 4px; font-family:${ANTON}; font-size:28px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">Losse kaarten ${amount}</h1>
${p(`${cards(calc.count)}. ${meta.customerMailed ? "De klant heeft het verzendadres automatisch gekregen. " : ""}Beantwoorden gaat rechtstreeks naar de klant.`, C.ink2, 13, 14)}
${warn ? `<p style="margin:0 0 12px; background:#ffc4ce; color:#7a0f1e; border-radius:10px; padding:10px 14px; font-family:${SANS}; font-size:14px;">${warn}</p>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse; margin:0 0 18px;">${info.map(([k, v]) => `<tr>${cell(k)}${cell(escapeHtml(v), "left", true)}</tr>`).join("")}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
${lines.map((l) => `<tr>${cell(`${l.qty} x`, "left", true)}${cell(`<strong style="color:${C.ink};">${escapeHtml(l.name)}</strong><br>${escapeHtml(l.set)} ${escapeHtml(l.label)}`)}${cell(eur(l.unitCents), "right")}${cell(eur(l.unitCents * l.qty), "right", true)}</tr>`).join("")}
<tr><td colspan="3" style="padding:12px 0 0; font-family:${ANTON}; font-size:20px; font-weight:700; text-transform:uppercase; color:${C.ink};">Totaal</td><td align="right" style="padding:12px 8px 0 0; font-family:${ANTON}; font-size:20px; font-weight:700; color:${C.ink};">${amount}</td></tr></table>`;
  const text = [`Losse kaarten ${amount}`, warn, "", ...info.map(([k, v]) => `${k}: ${v}`), "", ...lines.map((l) => `${l.qty} x ${l.name}, ${l.set} ${l.label}: ${eur(l.unitCents)} per stuk`), `Totaal: ${amount}`].join("\n");
  return { subject: `Losse kaarten ${amount} · ${name} · ${cards(calc.count)}`, html: page(`Losse kaarten ${amount}`, `${name}, ${cards(calc.count)}`, row(card(inner), 0)), text };
}
