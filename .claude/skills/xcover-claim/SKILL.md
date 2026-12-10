---
name: xcover-claim
description: Dient een verzekeringsclaim in bij XCover voor een pakketmelding uit de webshop (PM-XXXXXX), via de browser van Youri. Gebruik dit ALTIJD als Youri "/xcover-claim PM-..." typt, vraagt om een claim bij XCover in te dienen, of wil weten hoe een XCover-claim ervoor staat.
---

# Claim indienen bij XCover

**Waarom rechtstreeks bij XCover:** zendingen met een inhoud vanaf €30 zijn verzekerd via Sendcloud Shipment Protection, en dat is XCover (Cover Genius). Via Sendcloud kan het niet voor brievenbuspakjes ("de vervoerder doet geen onderzoek"), dus we dienen in op https://www.xcover.com/account. De klant hoort niet of een zending verzekerd is; hij krijgt na de wachttijd (10 werkdagen bij een brievenbuspakje) het bedrag van ons. De claim is voor de winkel zelf. Duikt het pakket alsnog op, dan trekken we de claim in.

**Invoer:** een kenmerk zoals `PM-HNYHTY`. Met `status` erachter (`/xcover-claim PM-HNYHTY status`): alleen de stand bij XCover nakijken en in het admin panel bijwerken (stap 8).

## Regels
- **Nooit versturen zonder akkoord.** Vlak vóór de verstuurknop: laat Youri zien wat er ingevuld is en welke bestanden erbij zitten, en wacht op "ja". Een claim is een uitgaande verklaring namens de winkel.
- Nooit wachtwoorden typen: moet Youri inloggen (admin of XCover), vraag hem dat zelf te doen in het geopende tabblad.
- Bankgegevens of persoonlijke gegevens van Youri alleen invullen na zijn bevestiging in dit gesprek; het rekeningnummer van de winkel staat in `src/lib/platform-config.ts`.
- Klantgegevens alleen naar XCover, nergens anders heen. Zet geen klantgegevens in deze skill of in git.
- Werk in nieuwe tabbladen; laat de tabbladen van Youri met rust.

## Stappen
1. **Browser.** Laad de skill `anthropic-skills:chrome-browser` (Claude in Chrome: Youri is daar al ingelogd). Is die niet beschikbaar, gebruik dan `anthropic-skills:built-in-browser`; daar moet Youri zelf inloggen.
2. **Admin openen.** Nieuw tabblad: `https://cardscenter.up.railway.app/nl/dashboard/admin/pakketmeldingen`, open de melding met het kenmerk. Lees het blok **Verzekering en claim**:
   - "niet verzekerd" en nog geen claim: stop en meld dat aan Youri (geen claim nodig, hij vergoedt na de wachttijd zelf);
   - staat er al een claimnummer: niet nog eens indienen, ga naar stap 8.
3. **Dossier.** Klik **Claimdossier**: `claimdossier-PM-XXXXXX.zip` komt in `C:\Users\youri\Downloads`. Pak hem uit naar `C:\Users\youri\Documents\xcover-claims\PM-XXXXXX\` (buiten git; bevat persoonsgegevens). Inhoud:
   - `01-ontvangersverklaring-*.pdf` ondertekende verklaring van de klant;
   - `02-orderoverzicht-*.pdf` bewijs van waarde (artikelen met prijzen na korting, zonder verzendkosten);
   - `03-foto-*.jpg` foto's (alleen bij schade of ontbrekende inhoud);
   - `claim.json` alle gegevens (zending, tracking, waarde, ontvanger, wat er gebeurd is);
   - `claimtekst.txt` de omschrijving in het Nederlands en Engels.
   Lees `claim.json` en `claimtekst.txt` voordat je verder gaat.
4. **XCover openen.** Nieuw tabblad: https://www.xcover.com/account. Niet ingelogd: vraag Youri in te loggen. Zoek de polis van deze zending (op trackingcode, ordernummer of datum; de polis is via Sendcloud aangemaakt bij het label).
5. **Claim invullen** met de gegevens uit `claim.json`:
   - soort schade: niet ontvangen / zoekgeraakt / beschadigd / ontbrekende inhoud (`kind`);
   - datum van het voorval: de bezorgdatum uit de tracking, anders de datum van de melding;
   - bedrag: `value.claimed` (anders `value.contents`), in euro, zonder verzendkosten;
   - omschrijving: de Engelse tekst uit `claimtekst.txt` (de Nederlandse als het formulier Nederlands is);
   - bijlagen: eerst de verklaring, dan het orderoverzicht, dan de foto's.
   **Uploaden:** probeer het bestand met de browsertool in het uploadveld te zetten. Lukt dat niet, zeg Youri precies welk bestand in welk veld moet (met het volledige pad) en wacht tot hij het gekozen heeft.
6. **Controle en akkoord.** Maak een overzicht (velden + bestanden), toon dat aan Youri en wacht op "ja". Pas daarna versturen.
7. **Vastleggen in de admin.** Noteer het claimnummer van XCover. In het admin-tabblad, blok Verzekering en claim: Stand = **Claim ingediend**, Claimnummer XCover invullen, **Claim opslaan**. Meld Youri het resultaat (gelukt of niet, met de reden).
8. **Stand bijwerken** (bij `status` of later): kijk de claim na in XCover en zet in de admin Goedgekeurd, Uitbetaald (met het bedrag), Afgewezen of Ingetrokken.
9. **Leren.** Schrijf na elke claim onder "Wat we weten van XCover" hieronder wat je echt tegenkwam: de knoppen en schermen in volgorde, veldnamen, wat er verplicht is, of uploaden met de browsertool werkte, en wat misging. Kort, met datum, zonder klantgegevens. Pas zo nodig de stappen hierboven aan.

## Wat we weten van XCover
- 2026-12-11: nog geen claim ingediend; de stappen 4 en 5 zijn een eerste inschatting. De polisvoorwaarden (IPID) noemen: zo snel mogelijk melden, claims binnen 7 dagen krijgen voorrang, dekking stopt bij aflevering (na levering gestolen valt erbuiten).
