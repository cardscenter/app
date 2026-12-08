/**
 * Verkoopvoorwaarden losse kaarten (webshop). Enige bron: de kaartenlijst geeft ze mee aan de pagina en de
 * bevestigingsmail bevat de volledige tekst, zodat de klant ze kan bewaren (art. 6:234 BW).
 *
 * Opzet: de aanvraag is een aanbod van de klant, er is pas een koop als WIJ na controle goedkeuren. Daardoor zijn we
 * nooit gebonden aan een foute prijs of een ander pakket dan beloofd. Bewust geen bepalingen die een consument kan
 * laten vernietigen (art. 6:233, 6:236 en 6:237 BW), zoals omgekeerde bewijslast, kaarten verbeurd verklaren of een
 * korte vervaltermijn: zo'n bepaling telt bij de rechter helemaal niet mee.
 *
 * Tekst gewijzigd = TERMS_VERSION (en TERMS_LABEL) ophogen en de vertalingen card-buyback-terms-en.ts en -de.ts
 * meenemen. De aanvraag stuurt de versie mee die de klant zag en beide mails noemen hem.
 */
import { CARD_BUYBACK_TERMS_DE } from "./card-buyback-terms-de";
import { CARD_BUYBACK_TERMS_EN } from "./card-buyback-terms-en";

export type BuybackLocale = "nl" | "en" | "de";
/** taal van de webshop ("de", "en", "nl", ook "de-DE"); onbekend = Nederlands */
export const buybackLocale = (v?: string | null): BuybackLocale => {
  const l = (v ?? "").slice(0, 2).toLowerCase();
  return l === "en" || l === "de" ? l : "nl";
};

/** in elke taal gelijk: hiermee controleert de app of de klant de geldende versie zag */
export const TERMS_VERSION = "7 december 2026";
/** dezelfde datum zoals de klant hem leest */
export const TERMS_LABEL: Record<BuybackLocale, string> = { nl: TERMS_VERSION, en: "7 December 2026", de: "7. Dezember 2026" };
export const RETURN_FEE = "€10,95";

/** [kop, bepalingen] */
export const CARD_BUYBACK_TERMS: [string, string[]][] = [
  ["Voor wie", [
    "Deze voorwaarden gelden voor iedereen die via cards-center.nl losse kaarten aan Cards Center verkoopt, en voor alle afspraken die daaruit volgen. Met 'wij' bedoelen we Cards Center, Oude Drydijck 41, 4564 CT Sint Jansteen, info@cards-center.nl. Met 'jij' bedoelen we de verkoper.",
    "Je bent 18 jaar of ouder en verkoopt als particulier, onder je eigen naam. Ben je jonger, dan doet een ouder of voogd de aanvraag en staat de bankrekening op die naam.",
    "Van bedrijven kopen we alleen in als we dat vooraf per e-mail hebben afgesproken.",
  ]],
  ["Wanneer is er een koop", [
    "Met je aanvraag bied je ons kaarten te koop aan. Het bedrag op de pagina en in de bevestigingsmail is een voorlopige berekening en nog geen koop.",
    "De koop ontstaat pas als wij je kaarten hebben ontvangen, gecontroleerd en goedgekeurd. Dat laten we weten per e-mail of door het geld over te maken. Moet het bedrag omlaag, dan is ook jouw akkoord nodig.",
    "Tot dat moment mag jij je bedenken en mogen wij een aanvraag, een pakket of een kaart weigeren.",
  ]],
  ["De prijs", [
    "Je krijgt 80% van de marktwaarde op de dag van je aanvraag. De marktwaarde stellen wij vast aan de hand van marktprijzen en kan afwijken van prijzen op andere websites.",
    "De prijs geldt als je het pakket binnen 5 dagen na je aanvraag verstuurt en het binnen 14 dagen na je aanvraag bij ons is. Komt het later, dan mogen we rekenen met de marktwaarde op de dag waarop we het ontvangen.",
    "Prijzen komen uit een automatisch systeem en daar kan een fout in zitten. We zijn niet gebonden aan een prijs die door een fout van het systeem, een verkeerde kaart of een tikfout duidelijk afwijkt van de echte waarde, ook niet als die prijs in je bevestigingsmail staat. Je krijgt dan een nieuw voorstel.",
    "We kopen maximaal 4 exemplaren van dezelfde kaart per persoon per 30 dagen. Aanvragen vanaf hetzelfde adres, met dezelfde bankrekening of onder verschillende namen tellen we bij elkaar op.",
  ]],
  ["Je kaarten", [
    "Je stuurt precies de kaarten uit je aanvraag: dezelfde kaart, uit dezelfde set en met hetzelfde nummer. De prijzen gelden voor de gewone uitvoering, niet voor een reverse holo.",
    "Elke kaart is Near Mint, Engelstalig, niet gegradeerd en heeft een acceptabele centering. Krassen, vouwen, deuken, vlekken, witte randen, printstippen of een duidelijk scheve rand zijn niet toegestaan.",
    "Elke kaart is echt en niet bewerkt, bijgewerkt, schoongemaakt of bijgesneden.",
    "De kaarten zijn van jou, je mag ze verkopen en ze zijn niet gestolen of verkregen door oplichting.",
    "Wij beoordelen of een kaart hieraan voldoet. Ben je het niet eens met onze beoordeling, dan verkoop je de kaart niet en krijg je hem terug.",
    "Kaarten die niet in je aanvraag staan, betalen we niet uit. Je krijgt ze terug als je daarom vraagt. Zit er verder niets in het pakket dat terug moet, dan betaal jij de retourkosten.",
  ]],
  ["Inpakken en opsturen", [
    "Je verstuurt het pakket op eigen kosten, met track en trace, naar het adres in de bevestigingsmail. We raden aan om het te verzekeren voor het hele bedrag.",
    "Tot het pakket aan ons is afgeleverd, is het risico op verlies, diefstal en schade voor jou. Dat geldt ook voor schade doordat de kaarten niet goed waren ingepakt.",
    "Leg een briefje met je naam en e-mailadres in het pakket en zet je eigen adres als afzender op de buitenkant. Zonder die gegevens kunnen we niet uitbetalen of terugsturen.",
    "Een verzendbewijs laat zien dat je een pakket hebt verstuurd, niet wat erin zat. Maak daarom foto's of een video van je kaarten en van het inpakken.",
    "Pakketten waarvoor we moeten bijbetalen, mogen we weigeren.",
  ]],
  ["De controle", [
    "Binnen 24 uur nadat je pakket bij ons is, controleren we de kaarten en maken we het geld over voor de kaarten die we goedkeuren. In het weekend, op feestdagen, in drukke weken, bij grote zendingen of als we iets moeten uitzoeken, kan het langer duren.",
    "We mogen het openen en controleren van je pakket filmen en foto's maken van de kaarten. Die beelden gebruiken we alleen om vast te leggen wat we hebben ontvangen.",
    "Ontbreken er kaarten, zitten er andere kaarten in of is het pakket beschadigd, dan laten we je dat per e-mail weten. We betalen alleen voor kaarten die we echt hebben ontvangen en goedgekeurd.",
  ]],
  ["Als er iets niet klopt", [
    "Keuren we een kaart af of klopt een prijs niet, dan mailen we je het nieuwe bedrag. Je kiest dan: akkoord, of de kaart terug. Kaarten die wel in orde zijn, kunnen we gewoon kopen.",
    `Terugsturen kost ${RETURN_FEE} per pakket. Die kosten zijn voor jou. We trekken ze af van je uitbetaling of je betaalt ze voordat we versturen. Was alleen onze prijs fout, dan betalen wij het terugsturen, behalve als je had moeten zien dat die prijs niet kon kloppen.`,
    "Reageer je niet binnen 14 dagen, dan krijg je een herinnering. Horen we 14 dagen daarna nog niets, dan kopen we de goedgekeurde kaarten waarvan de prijs gelijk is gebleven en sturen we de rest op jouw kosten terug.",
    "Lukt terugsturen niet, bijvoorbeeld omdat je adres niet klopt, je de kosten niet betaalt of het pakket niet aanneemt, dan bewaren we de kaarten nog 6 maanden. Daarna mogen we ze verkopen. De opbrengst maken we naar je over, min onze kosten.",
    "Het risico tijdens het terugsturen is voor ons tot de vervoerder het pakket op jouw adres aanbiedt.",
  ]],
  ["Valse kaarten en misbruik", [
    "Misbruik is bijvoorbeeld: bewust valse, bewerkte of andere kaarten sturen, een leeg pakket sturen, onware dingen zeggen over de inhoud, valse gegevens of andermans bankrekening gebruiken, het maximum omzeilen met meer namen, of bewust een duidelijke prijsfout gebruiken.",
    "Vermoeden we misbruik of gestolen kaarten, dan mogen we de hele aanvraag stilleggen, dus ook de uitbetaling van de andere kaarten. We mailen je waarom en je krijgt de kans om te reageren. We houden de kaarten niet langer vast dan nodig is voor het onderzoek.",
    "Voor valse kaarten betalen we niet. We mogen ze bewaren als bewijs en aan de politie geven. We brengen valse kaarten niet terug in de handel en sturen ze daarom niet terug, tenzij je binnen 30 dagen na onze e-mail laat zien dat ze echt zijn.",
    "Bij misbruik mogen we de koop weigeren of ongedaan maken, aangifte doen, nieuwe aanvragen weigeren en de schade en kosten die we daardoor hebben op jou verhalen.",
    "Blijkt na de uitbetaling dat een kaart vals, bewerkt of gestolen was, of dat je hem niet mocht verkopen, dan betaal je het bedrag van die kaart binnen 14 dagen na ons verzoek terug. Is de kaart echt en mogen we hem teruggeven, dan krijg je hem terug.",
  ]],
  ["Uitbetaling", [
    "We betalen alleen uit op een bankrekening die op jouw naam staat, na goedkeuring van de kaarten. Je bank bepaalt wanneer het geld op je rekening staat. We betalen niet contant en niet aan iemand anders.",
    "We mogen je vragen te laten zien wie je bent, dat de bankrekening van jou is of hoe je aan de kaarten komt. Tot we dat hebben, mogen we wachten met uitbetalen. Laat je het niet zien, dan gaat de koop niet door en krijg je de kaarten op jouw kosten terug.",
    "Je zorgt dat je IBAN klopt. Hebben we betaald op het IBAN dat jij opgaf, dan hebben we aan onze verplichting voldaan. Was het nummer fout, dan helpen we je om het geld terug te vragen.",
    "Wat je ons nog moet betalen, mogen we aftrekken van je uitbetaling.",
    "Met de uitbetaling worden de kaarten van ons. De koop is dan definitief. De bedenktijd van 14 dagen geldt als je iets koopt bij een webwinkel, niet als je iets aan ons verkoopt.",
  ]],
  ["Belasting en administratie", [
    "Je verkoopt als particulier en rekent geen btw.",
    "Voor onze administratie bewaren we je gegevens en de lijst met kaarten zo lang als de wet dat vraagt. Bij €500 of meer vragen we je adres en een ondertekende inkoopverklaring. Zonder die verklaring betalen we niet uit.",
  ]],
  ["Aansprakelijkheid", [
    "We gaan zorgvuldig met je kaarten om. Raakt een kaart door onze schuld kwijt of beschadigd nadat we hem hebben ontvangen, dan vergoeden we de waarde, tot maximaal het bedrag van die kaart in je aanvraag.",
    "Voor andere schade zijn we niet aansprakelijk, behalve bij opzet of grove schuld van ons of als de wet iets anders bepaalt.",
  ]],
  ["Vragen, klachten en recht", [
    "Heb je een klacht of klopt onze berekening niet? Mail naar info@cards-center.nl, liefst binnen 14 dagen, met foto's of uitleg. Je krijgt binnen 14 dagen antwoord.",
    "De versie van deze voorwaarden op het moment van je aanvraag geldt. Je krijgt die versie in je bevestigingsmail.",
    "Is een bepaling niet geldig, dan blijven de andere bepalingen gelden.",
    "Op deze voorwaarden is het Nederlands recht van toepassing. Woon je in een ander land van de EU, dan houd je de bescherming die de wet daar aan consumenten geeft.",
  ]],
];

export const TERMS_TEXT: Record<BuybackLocale, [string, string[]][]> = { nl: CARD_BUYBACK_TERMS, en: CARD_BUYBACK_TERMS_EN, de: CARD_BUYBACK_TERMS_DE };
