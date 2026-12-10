---
name: xcover-claim
description: Dient een verzekeringsclaim in bij XCover voor een pakketmelding uit de webshop (PM-XXXXXX), via de browser van Youri. Gebruik dit ALTIJD als Youri "/xcover-claim PM-..." typt, vraagt om een claim bij XCover in te dienen, of wil weten hoe een XCover-claim ervoor staat.
---

# Claim indienen bij XCover

**TERMIJN (belangrijkst):** bij "bezorgd maar niet ontvangen" moet de claim binnen **10 dagen na de bezorgscan** bij XCover binnen zijn, anders wijst XCover hem af (claim DR48D-D86CF-INS, nov 2026: bezorgd 28 okt, ingediend 9 nov, afgewezen). Dien een verzekerde claim dus meteen in, niet pas na onze 10 werkdagen wachttijd voor de klant. Het admin panel toont de uiterste datum.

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
4. **XCover openen.** Nieuw tabblad: https://www.xcover.com/account (wordt `/nl/account`; laden duurt 5 à 10 s, wacht tot de titel "Uw account" is). Niet ingelogd: vraag Youri in te loggen. **Polis vinden: zet de PostNL-trackingcode in de zoekbalk "Traceer- of referentienummer"** rechtsboven (tip van Youri). In de lijst heet een polis "Verzend Bescherming" met een nummer `XXXXX-XXXXX-INS`; uitgeklapt staat er "Bestelling #<trackingcode>", gedekt bedrag en de knop **Een claim indienen**.
5. **Claim invullen** (Nederlandstalig formulier). "Een claim indienen" opent `/nl/claims/?bookingID=<polis>`, dan **Begin met het indienen van een nieuwe claim**, dan "Hoe kunnen we helpen?" = **Ik wil graag een claim indienen** + Volgende. De vragen, met wat Youri eerder antwoordde (claim 7RZ78-7SEHU-INS, 7 dec 2026, niet ontvangen brievenbuspakket):
   - Categorie van het item: **Gaming en kaarten**
   - Geeft de status van de vervoerder aan dat het pakket is afgeleverd? Ja/Nee (volgens de tracking in `claim.json`)
   - Waarom werd het pakket niet ontvangen? (keuze; toen: "De trackinginformatie lijkt onjuist en het pakket is nooit bezorgd.")
   - Akkoord met de fraudeverklaring (aanvinken alleen na akkoord Youri bij stap 6)
   - Aanvrager: voornaam **Cards**, achternaam **Center**, e-mail = het winkeladres dat XCover al kent (laten staan)
   - Vertel ons wat er gebeurd is: de Nederlandse tekst uit `claimtekst.txt` (kort is ook goed)
   - Hoeveel pakketten: Eén pakket; valuta EUR
   - Wanneer vond het plaats? de bezorgdatum uit de tracking, anders de datum van de melding
   - Onderzoek gestart met PostNL of Sendcloud? Nee (brievenbuspakje)
   - Andere vervoerder dan PostNL? Nee
   - "Welke valuta?" met een bedrag = **de verzendkosten** van de zending (bevestigd door Youri; toen €4,00): neem ze uit het orderoverzicht
   - Betaald voor terugsturen/opnieuw verzenden? Nee
   - Hoe verkocht? **Mijn eigen online winkel**; betaalmethode van de bestelling (Shopify); link: **cards-center.nl**
   - Bedrag van de schade: `value.claimed` (anders `value.contents`), zonder verzendkosten, als XCover erom vraagt
   **Bewijsstukken die XCover vraagt** (bij niet ontvangen): "Factuur van de bestelling of samenvatting" = `02-orderoverzicht-*.pdf`; "Correspondentie met de klant ter bevestiging van de problemen met de pakketten" = `01-ontvangersverklaring-*.pdf`; bij schade de foto's. Bij een gewoon pakket kan XCover ook "documentatie van de vervoerder over het onderzoek" vragen.
   **Uploaden:** zoek het `input[type=file]` met `find`/`read_page` en gebruik `file_upload` (niet op de knop klikken, dat opent een venster). De tool accepteert alleen bestanden die met de sessie gedeeld zijn; weigert hij het pad, zeg Youri dan precies welk bestand in welk veld moet (met het volledige pad) en wacht tot hij het gekozen heeft.
6. **Controle en akkoord.** Maak een overzicht (velden + bestanden), toon dat aan Youri en wacht op "ja". Pas daarna versturen.
7. **Vastleggen in de admin.** Noteer het claimnummer van XCover. In het admin-tabblad, blok Verzekering en claim: Stand = **Claim ingediend**, Claimnummer XCover invullen, **Claim opslaan**. Meld Youri het resultaat (gelukt of niet, met de reden).
8. **Stand bijwerken** (bij `status` of later): kijk de claim na in XCover en zet in de admin Goedgekeurd, Uitbetaald (met het bedrag), Afgewezen of Ingetrokken.
9. **Leren.** Schrijf na elke claim onder "Wat we weten van XCover" hieronder wat je echt tegenkwam: de knoppen en schermen in volgorde, veldnamen, wat er verplicht is, of uploaden met de browsertool werkte, en wat misging. Kort, met datum, zonder klantgegevens. Pas zo nodig de stappen hierboven aan.

## Wat we weten van XCover
- 2026-12-11 (verkenning met Youri, niets ingediend): Youri heeft al ~25 claims gedaan (meeste afgerekend). Claimnummer heeft de vorm `XXXXX-XXXXX-CLA`, de polis `XXXXX-XXXXX-INS`; zet in het admin panel het CLA-nummer. Een claim zien: Uw claims > pijltje > "Ingediende claim bekijken" opent een tweede tabblad met alle antwoorden (handig als voorbeeld). Na indienen kan XCover per mail om ontbrekende documenten vragen ("Action Required"); die staan onder Correspondentie en je voegt ze toe met "Bestand bijwerken". Pagina's laden traag (wachten op de titel). Een claim kan na afwijzing opnieuw beoordeeld worden met nieuw bewijs.
- Polisvoorwaarden (IPID): zo snel mogelijk melden, claims binnen 7 dagen krijgen voorrang, dekking stopt bij aflevering (na levering gestolen valt erbuiten). Bezorgd maar niet ontvangen: binnen 10 dagen na de bezorgscan.
