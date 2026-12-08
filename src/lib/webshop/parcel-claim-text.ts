/**
 * Teksten van de ontvangersverklaring (webshop, 2026-12-09), één bron voor het scherm, de PDF en de mails.
 * Wijzigt er iets aan wat de klant ondertekent, verhoog dan STATEMENT_VERSION: een klant met de oude tekst op het scherm
 * krijgt dan eerst de nieuwe te zien. Pas altijd de drie talen tegelijk aan.
 */
import type { Carrier, CheckKey, ClaimKind, ParcelType, PhotoKind, StatementKey } from "./parcel-claim-core";

export const STATEMENT_VERSION = "2026-12-09";

export type ClaimLocale = "nl" | "en" | "de";
export function claimLocale(raw?: string | null): ClaimLocale {
  const l = (raw || "").toLowerCase().slice(0, 2);
  return l === "en" || l === "de" ? l : "nl";
}

interface ClaimTexts {
  title: string;
  kind: Record<ClaimKind, string>;
  type: Record<ParcelType, string>;
  statement: Record<StatementKey, string>;
  check: Record<CheckKey, string>;
  photo: Record<PhotoKind, string>;
  opened: Record<"yes" | "no" | "unknown", string>;
  truthful: string;
  /** Alleen bij een niet-ontvangen pakket: hoort bij wat de klant ondertekent. */
  arrives: string;
  /** Altijd tonen bij een niet-ontvangen pakket (wens Youri). */
  mayStillArrive: string;
}

export const CLAIM_TEXT: Record<ClaimLocale, ClaimTexts> = {
  nl: {
    title: "Ontvangersverklaring",
    kind: {
      NOT_RECEIVED: "Staat op bezorgd, maar niet ontvangen", LOST: "Niet aangekomen of zoekgeraakt", DAMAGED: "Pakket of inhoud beschadigd",
      MISSING: "Er ontbreekt iets in het pakket", WRONG_ITEM: "Verkeerd artikel ontvangen",
    },
    type: { MAILBOX: "Brievenbuspakje", PARCEL: "Pakket", PICKUP: "Pakket naar een afhaalpunt", REGISTERED: "Aangetekend pakket", UNKNOWN: "Niet bekend" },
    statement: {
      damaged: "Ik heb de zending beschadigd ontvangen", signed: "Ik heb getekend voor ontvangst", notReceived: "Ik heb de zending niet ontvangen",
      notSigned: "Ik heb niet getekend voor ontvangst", unknownHandwriting: "Ik ken het handschrift niet dat op de afleverlijst staat",
      missing: "Ik heb de zending ontvangen, maar er ontbreekt inhoud",
    },
    check: {
      mailbox: "In de brievenbus en rond het huis gekeken", household: "Nagevraagd bij huisgenoten", neighbours: "Nagevraagd bij de buren",
      pickupPoint: "In de Track & Trace gekeken of het bij een afhaalpunt ligt",
    },
    photo: { OUTSIDE: "Buitenkant van de verpakking", LABEL: "Verzendlabel", INSIDE: "Binnenkant en opvulling", DAMAGE: "Schade", CONTENT: "Ontvangen inhoud" },
    opened: { yes: "Ja", no: "Nee", unknown: "Niet op gelet" },
    truthful: "Ik verklaar dat ik deze gegevens volledig en naar waarheid heb ingevuld. Cards Center mag deze verklaring delen met de vervoerder om mijn melding te behandelen.",
    arrives: "Op het moment van ondertekenen heb ik de zending niet ontvangen. Komt de zending alsnog aan, dan meld ik dat direct aan Cards Center.",
    mayStillArrive: "De kans is aanwezig dat je pakket nog wordt bezorgd. Het gebeurt vaker dat PostNL een pakket op bezorgd scant terwijl het nog onderweg is.",
  },
  en: {
    title: "Recipient statement",
    kind: {
      NOT_RECEIVED: "Marked as delivered, but not received", LOST: "Not arrived or lost", DAMAGED: "Parcel or contents damaged",
      MISSING: "Something is missing from the parcel", WRONG_ITEM: "Received the wrong item",
    },
    type: { MAILBOX: "Letterbox parcel", PARCEL: "Parcel", PICKUP: "Parcel to a pick-up point", REGISTERED: "Registered parcel", UNKNOWN: "Not known" },
    statement: {
      damaged: "I received the shipment damaged", signed: "I signed for receipt", notReceived: "I did not receive the shipment",
      notSigned: "I did not sign for receipt", unknownHandwriting: "I do not recognise the handwriting on the delivery list",
      missing: "I received the shipment, but contents are missing",
    },
    check: {
      mailbox: "Looked in the letterbox and around the house", household: "Asked the people I live with", neighbours: "Asked the neighbours",
      pickupPoint: "Checked the tracking page for a pick-up point",
    },
    photo: { OUTSIDE: "Outside of the packaging", LABEL: "Shipping label", INSIDE: "Inside and filling", DAMAGE: "Damage", CONTENT: "Contents received" },
    opened: { yes: "Yes", no: "No", unknown: "Did not notice" },
    truthful: "I declare that I have completed these details fully and truthfully. Cards Center may share this statement with the carrier to handle my report.",
    arrives: "At the time of signing I have not received the shipment. If it still arrives, I will tell Cards Center straight away.",
    mayStillArrive: "Your parcel may still be delivered. It happens more often that PostNL scans a parcel as delivered while it is still on its way.",
  },
  de: {
    title: "Empfängererklärung",
    kind: {
      NOT_RECEIVED: "Als zugestellt markiert, aber nicht erhalten", LOST: "Nicht angekommen oder verloren", DAMAGED: "Paket oder Inhalt beschädigt",
      MISSING: "Im Paket fehlt etwas", WRONG_ITEM: "Falschen Artikel erhalten",
    },
    type: { MAILBOX: "Briefkastenpäckchen", PARCEL: "Paket", PICKUP: "Paket an eine Abholstelle", REGISTERED: "Einschreiben", UNKNOWN: "Nicht bekannt" },
    statement: {
      damaged: "Ich habe die Sendung beschädigt erhalten", signed: "Ich habe für den Empfang unterschrieben", notReceived: "Ich habe die Sendung nicht erhalten",
      notSigned: "Ich habe nicht für den Empfang unterschrieben", unknownHandwriting: "Ich kenne die Handschrift auf der Zustellliste nicht",
      missing: "Ich habe die Sendung erhalten, aber es fehlt Inhalt",
    },
    check: {
      mailbox: "Im Briefkasten und rund ums Haus nachgesehen", household: "Mitbewohner gefragt", neighbours: "Nachbarn gefragt",
      pickupPoint: "In der Sendungsverfolgung nach einer Abholstelle gesehen",
    },
    photo: { OUTSIDE: "Verpackung von außen", LABEL: "Versandetikett", INSIDE: "Innenseite und Füllmaterial", DAMAGE: "Schaden", CONTENT: "Erhaltener Inhalt" },
    opened: { yes: "Ja", no: "Nein", unknown: "Nicht darauf geachtet" },
    truthful: "Ich erkläre, dass ich diese Angaben vollständig und wahrheitsgemäß gemacht habe. Cards Center darf diese Erklärung an den Versanddienstleister weitergeben, um meine Meldung zu bearbeiten.",
    arrives: "Zum Zeitpunkt der Unterschrift habe ich die Sendung nicht erhalten. Kommt sie doch noch an, melde ich das sofort Cards Center.",
    mayStillArrive: "Es kann gut sein, dass dein Paket noch zugestellt wird. Es kommt öfter vor, dass PostNL ein Paket als zugestellt scannt, obwohl es noch unterwegs ist.",
  },
};

const GENERIC: Record<ClaimLocale, string> = { nl: "de vervoerder", en: "the carrier", de: "der Versanddienst" };
/** De melding dat het pakket nog kan komen, zonder PostNL te noemen als een ander het bezorgt. */
export const mayStillArriveText = (l: ClaimLocale, carrier: Carrier) => CLAIM_TEXT[l].mayStillArrive.replace("PostNL", carrier === "POSTNL" ? "PostNL" : carrier === "DPD" ? "DPD" : GENERIC[l]);
