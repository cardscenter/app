import "server-only";
import { escapeHtml } from "@/lib/email/layout";

/**
 * Huisstijl van de webshopmails (gelijk aan de Black Friday-mails in cards-center-website/mail/black-friday-2026):
 * witte pil met logo, Anton-koppen, pastelpanelen, witte kaarten, donkere voet; 640 px.
 * Gedeeld door de bulkmail (bulk-request-email.ts) en de voorraadmail (restock-email.ts).
 */

export const SANS = "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const ANTON = "'Anton', 'Arial Narrow', Arial, sans-serif";
export const C = { bg: "#f4f4f4", ink: "#202020", ink2: "#555555", black: "#0a0a0a", yellow: "#ffdd00", green: "#d4f58f", greenInk: "#253611", pale: "#fff26b", blueLight: "#e9f1ff", blueInk: "#0d1b3f", line: "#ebebeb" };

export function head(lang: string, title: string, extraCss = "") {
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
      .cc-btn a { padding: 16px 26px !important; }${extraCss}
    }
  </style>
</head>`;
}

export const row = (inner: string, top = 12) => `<tr><td style="padding:${top}px 0 0;">${inner}</td></tr>`;
export const card = (inner: string, bg = "#ffffff", radius = 12, shadow = true) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${bg}" style="background:${bg}; border-radius:${radius}px;${shadow ? " box-shadow:0 2px 8px 0 rgba(32,32,32,0.08);" : ""}"><tr><td class="cc-pad" style="padding:26px 24px 24px;">${inner}</td></tr></table>`;
export const h2 = (s: string, mb = 16) => `<h2 style="margin:0 0 ${mb}px; font-family:${ANTON}; font-size:26px; line-height:1.1; font-weight:700; text-transform:uppercase; color:${C.ink};">${s}</h2>`;
export const label = (s: string, color = C.ink2) => `<p style="margin:0 0 8px; font-family:${SANS}; font-size:12px; line-height:1.3; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:${color};">${s}</p>`;
export const p = (s: string, color = C.ink2, size = 15, mb = 0) => `<p style="margin:0 0 ${mb}px; font-family:${SANS}; font-size:${size}px; line-height:1.55; color:${color};">${s}</p>`;
