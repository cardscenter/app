import "server-only";
import { escapeHtml, getAppUrl } from "@/lib/email/layout";
import { ANTON, C, SANS, card, head, p, row } from "./mail-style";
import type { RestockLocale } from "./restock-core";

/**
 * Voorraadmail van de webshop (2026-12-02): één mail per e-mailadres met alle artikelen uit zijn meldingen
 * die weer op voorraad zijn. Zelfde huisstijl als de bulkmail (mail-style.ts). Teksten nl/en/de.
 */

export interface RestockMailItem {
  title: string;
  handle: string;
  price: string | null; // Shopify-prijs als tekst, bv. "1.49"
  imageUrl: string | null;
}

const T = {
  nl: {
    subject: (first: string, more: number) => more > 0 ? `Weer op voorraad: ${first} en ${more} ${more === 1 ? "ander artikel" : "andere artikelen"}` : `Weer op voorraad: ${first}`,
    preview: "Je vroeg om een melding. Wees er snel bij, de voorraad is vaak beperkt.",
    badge: "Weer op voorraad",
    title: (n: number) => (n === 1 ? "Het is er weer" : "Ze zijn er weer"),
    intro: (n: number) => `Je vroeg ons je te laten weten wanneer ${n === 1 ? "dit artikel" : "deze artikelen"} weer op voorraad ${n === 1 ? "is" : "zijn"}. Goed nieuws: ${n === 1 ? "het ligt" : "ze liggen"} weer klaar. De voorraad is vaak beperkt, dus wees er snel bij.`,
    view: "Bekijk",
    shop: "Naar de webshop",
    done: "Je meldingen voor deze artikelen zijn hiermee afgerond. Raakt een artikel opnieuw uitverkocht, dan kun je op de productpagina opnieuw op Melding klikken.",
    unsub: "Geen voorraadmails meer? <a href=\"{url}\" style=\"color:#202020; text-decoration:underline;\">Zet al je meldingen uit</a>.",
    links: [["Nieuwste kaarten", "/collections/nieuwste-kaarten"], ["Verzending", "/pages/verzendinformatie"], ["Veelgestelde vragen", "/pages/faqs"]] as const,
    foot: "Je krijgt deze mail omdat je op cards-center.nl een voorraadmelding hebt aangezet.",
    unsubText: "Alle meldingen uitzetten",
  },
  en: {
    subject: (first: string, more: number) => more > 0 ? `Back in stock: ${first} and ${more} other ${more === 1 ? "item" : "items"}` : `Back in stock: ${first}`,
    preview: "You asked us to let you know. Be quick, stock is often limited.",
    badge: "Back in stock",
    title: (n: number) => (n === 1 ? "It's back" : "They're back"),
    intro: (n: number) => `You asked us to let you know when ${n === 1 ? "this item is" : "these items are"} back in stock. Good news: ${n === 1 ? "it is" : "they are"} available again. Stock is often limited, so be quick.`,
    view: "View",
    shop: "Go to the webshop",
    done: "Your alerts for these items are now complete. If an item sells out again, you can click Notify me on the product page again.",
    unsub: "No more stock emails? <a href=\"{url}\" style=\"color:#202020; text-decoration:underline;\">Turn off all your alerts</a>.",
    links: [["New cards", "/collections/nieuwste-kaarten"], ["Shipping", "/pages/verzendinformatie"], ["FAQ", "/pages/faqs"]] as const,
    foot: "You receive this email because you turned on a stock alert on cards-center.",
    unsubText: "Turn off all alerts",
  },
  de: {
    subject: (first: string, more: number) => more > 0 ? `Wieder auf Lager: ${first} und ${more} ${more === 1 ? "weiterer Artikel" : "weitere Artikel"}` : `Wieder auf Lager: ${first}`,
    preview: "Du wolltest benachrichtigt werden. Sei schnell, der Bestand ist oft begrenzt.",
    badge: "Wieder auf Lager",
    title: (n: number) => (n === 1 ? "Er ist wieder da" : "Sie sind wieder da"),
    intro: (n: number) => `Du wolltest wissen, wann ${n === 1 ? "dieser Artikel" : "diese Artikel"} wieder auf Lager ${n === 1 ? "ist" : "sind"}. Gute Nachricht: ${n === 1 ? "er ist" : "sie sind"} wieder verfügbar. Der Bestand ist oft begrenzt, sei also schnell.`,
    view: "Ansehen",
    shop: "Zum Webshop",
    done: "Deine Benachrichtigungen für diese Artikel sind damit abgeschlossen. Ist ein Artikel wieder ausverkauft, kannst du auf der Produktseite erneut auf Benachrichtigen klicken.",
    unsub: "Keine Lager-Mails mehr? <a href=\"{url}\" style=\"color:#202020; text-decoration:underline;\">Alle Benachrichtigungen ausschalten</a>.",
    links: [["Neueste Karten", "/collections/nieuwste-kaarten"], ["Versand", "/pages/verzendinformatie"], ["FAQ", "/pages/faqs"]] as const,
    foot: "Du bekommst diese Mail, weil du auf cards-center eine Lager-Benachrichtigung eingeschaltet hast.",
    unsubText: "Alle Benachrichtigungen ausschalten",
  },
};

const INTL: Record<RestockLocale, string> = { nl: "nl-NL", en: "en-GB", de: "de-DE" };

export function restockMoney(price: string | null, locale: RestockLocale) {
  const n = price == null ? NaN : Number(price);
  if (!Number.isFinite(n)) return "";
  return new Intl.NumberFormat(INTL[locale], { style: "currency", currency: "EUR" }).format(n);
}

const UTM = "utm_source=voorraadmelding&utm_medium=email";
export const restockProductUrl = (shopBase: string, handle: string) => `${shopBase}/products/${encodeURIComponent(handle)}?${UTM}`;

export function renderRestockEmail(args: { locale: RestockLocale; shopBase: string; items: RestockMailItem[]; unsubscribeUrl: string }) {
  const { locale, shopBase, items, unsubscribeUrl } = args;
  const t = T[locale];
  const n = items.length;
  const img = `${getAppUrl()}/images/mail`;
  const subject = t.subject(items[0]?.title ?? "", n - 1);

  const kop = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff; border-radius:100px;"><tr>
    <td style="padding:12px 14px 12px 26px;"><a href="${shopBase}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo.png" width="126" height="38" alt="Cards Center" style="display:block; width:126px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:${C.ink};"></a></td>
    <td align="right" style="padding:10px 12px 10px 0;"><span style="display:inline-block; padding:11px 22px; border-radius:100px; background-color:#b8192a; background-image:linear-gradient(135deg, #8c1420 0%, #b8192a 55%, #e2232f 100%); font-family:${ANTON}; font-size:20px; line-height:1; font-weight:700; text-transform:uppercase; color:#ffffff;">${t.badge}</span></td>
  </tr></table>`;

  const hero = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.green}" style="background:${C.green}; border-radius:20px;"><tr><td class="cc-pad" style="padding:30px 30px 30px;">
    <h1 class="cc-h1" style="margin:0 0 12px; font-family:${ANTON}; font-size:38px; line-height:1.05; font-weight:700; text-transform:uppercase; color:${C.ink};">${t.title(n)}</h1>
    ${p(t.intro(n), C.greenInk, 16, 0)}
  </td></tr></table>`;

  const itemRows = items.map((it, i) => {
    const url = escapeHtml(restockProductUrl(shopBase, it.handle));
    const price = restockMoney(it.price, locale);
    const last = i === items.length - 1;
    const pic = it.imageUrl
      ? `<a href="${url}" target="_blank"><img src="${escapeHtml(it.imageUrl)}" width="72" alt="" style="display:block; width:72px; height:auto; border-radius:6px;"></a>`
      : "";
    return `<tr>
      <td width="84" valign="middle" style="padding:${i ? 14 : 0}px 12px ${last ? 0 : 14}px 0; border-bottom:${last ? "0" : `1px solid ${C.line}`};">${pic}</td>
      <td valign="middle" style="padding:${i ? 14 : 0}px 0 ${last ? 0 : 14}px; border-bottom:${last ? "0" : `1px solid ${C.line}`}; font-family:${SANS};">
        <a href="${url}" target="_blank" style="display:block; font-size:16px; line-height:1.35; font-weight:700; color:${C.ink};">${escapeHtml(it.title)}</a>
        ${price ? `<p style="margin:4px 0 10px; font-size:15px; line-height:1.3; color:${C.ink2};">${price}</p>` : `<p style="margin:0 0 10px;"></p>`}
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${C.yellow}" style="background:${C.yellow}; border-radius:100px;">
          <a href="${url}" target="_blank" style="display:inline-block; padding:10px 20px; font-family:${SANS}; font-size:14px; line-height:1; font-weight:700; color:${C.ink};">${t.view} &rarr;</a>
        </td></tr></table>
      </td>
    </tr>`;
  }).join("");

  const list = card(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${itemRows}</table>`);

  const done = `${p(t.done, C.ink2, 13, 10)}<p style="margin:0; font-family:${SANS}; font-size:13px; line-height:1.55; color:${C.ink};">${t.unsub.replace("{url}", escapeHtml(unsubscribeUrl))}</p>`;

  const foot = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.black}" style="background:${C.black}; border-radius:20px;"><tr>
    <td class="cc-pad cc-foot" align="center" style="padding:30px 28px 28px; font-family:${SANS}; font-size:13px; line-height:1.6; color:#b4b4b4;">
      <a href="${shopBase}/" target="_blank" style="display:inline-block;"><img src="${img}/cc-mail-logo-wit.png" width="168" alt="Cards Center" style="display:block; width:168px; height:auto; font-family:Arial, sans-serif; font-size:18px; font-weight:bold; color:#ffffff;"></a>
      <p style="margin:16px 0 0; font-size:14px; line-height:1.6;">${t.links.map(([txt, path]) => `<a href="${shopBase}${path}" target="_blank" style="color:#ffffff; text-decoration:underline;">${txt}</a>`).join("&nbsp;&middot;&nbsp;")}</p>
      <p style="margin:14px 0 0;">${t.foot}</p>
    </td>
  </tr></table>`;

  const html = `${head(locale, subject)}
<body style="margin:0; padding:0; background:${C.bg};">
  <div style="display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; font-size:1px; line-height:1px; color:${C.bg}; mso-hide:all;">${escapeHtml(t.preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};"><tr><td class="cc-wrap" align="center" style="padding:14px 0 24px;">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:640px;">
      ${row(kop, 0)}${row(hero)}${row(list)}
      <tr><td class="cc-pad" style="padding:18px 28px 6px;">${done}</td></tr>
      ${row(foot, 14)}
    </table>
  </td></tr></table>
</body>
</html>`;

  const text = [
    t.title(n), "", t.intro(n), "",
    ...items.map((it) => `- ${it.title}${it.price ? ` (${restockMoney(it.price, locale)})` : ""}: ${restockProductUrl(shopBase, it.handle)}`),
    "", t.done, "", `${t.unsubText}: ${unsubscribeUrl}`, "", "Cards Center",
  ].join("\n");

  return { subject, html, text };
}

// ── afmeldpagina (GET op de afmeldlink) ───────────────────────────────────

const U = {
  nl: { title: "Meldingen uitgezet", body: "Je ontvangt geen voorraadmails meer. Wil je later toch weer een melding? Klik dan op de productpagina op Melding.", invalid: "Deze afmeldlink klopt niet of is beschadigd. Mail ons op info@cards-center.nl, dan zetten we je meldingen uit.", back: "Terug naar de webshop" },
  en: { title: "Alerts turned off", body: "You will no longer receive stock emails. Want an alert again later? Click Notify me on the product page.", invalid: "This unsubscribe link is not valid. Email us at info@cards-center.nl and we will turn off your alerts.", back: "Back to the webshop" },
  de: { title: "Benachrichtigungen ausgeschaltet", body: "Du bekommst keine Lager-Mails mehr. Möchtest du später wieder benachrichtigt werden? Klick auf der Produktseite auf Benachrichtigen.", invalid: "Dieser Abmeldelink ist ungültig. Schreib uns an info@cards-center.nl, dann schalten wir deine Benachrichtigungen aus.", back: "Zurück zum Webshop" },
};

export function renderRestockUnsubscribePage(locale: RestockLocale, ok: boolean, shopBase: string) {
  const u = U[locale];
  const title = ok ? u.title : "Cards Center";
  return `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head>
<body style="margin:0; background:${C.bg}; font-family:${SANS}; color:${C.ink};">
  <div style="max-width:520px; margin:48px auto; padding:0 16px;">
    <div style="background:#ffffff; border-radius:12px; box-shadow:0 2px 8px rgba(32,32,32,0.08); padding:28px 24px;">
      <img src="${getAppUrl()}/images/mail/cc-mail-logo.png" width="126" alt="Cards Center" style="display:block; margin:0 0 20px;">
      ${ok ? `<h1 style="margin:0 0 10px; font-family:${ANTON}; font-size:28px; line-height:1.1; text-transform:uppercase;">${escapeHtml(u.title)}</h1>` : ""}
      <p style="margin:0 0 20px; font-size:15px; line-height:1.55; color:${C.ink2};">${escapeHtml(ok ? u.body : u.invalid)}</p>
      <a href="${escapeHtml(shopBase)}/" style="display:inline-block; padding:12px 22px; border-radius:100px; background:${C.yellow}; color:${C.ink}; font-weight:700; text-decoration:none;">${escapeHtml(u.back)}</a>
    </div>
  </div>
</body></html>`;
}
