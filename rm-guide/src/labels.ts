export const labels = {
  en: {
    address: "BattleLog address",
    intro: "Open the event log in the browser where you installed your Deploy App certificate.",
    open: "Open BattleLog",
    unavailable: "The BattleLog address is unavailable.",
    features: "Feature guides",
    help: "Getting started with BattleLog",
    start:
      "Select Open BattleLog. If your browser asks for a certificate, choose the one you enrolled with. BattleLog opens in a new tab. Return here for the next step.",
    step: "Step",
    back: "Back",
    next: "Next",
    finish: "Finish",
    close: "Close",
    enlarge: "Enlarge screenshot",
    disable: "Do not show me guides automatically",
  },
  fi: {
    address: "BattleLogin osoite",
    intro: "Avaa tapahtumaloki selaimessa, johon olet asentanut Deploy Appin käyttäjävarmenteesi.",
    open: "Avaa BattleLog",
    unavailable: "BattleLogin osoite ei ole saatavilla.",
    features: "Toiminto-ohjeet",
    help: "BattleLogin käytön aloittaminen",
    start:
      "Valitse Avaa BattleLog. Jos selain pyytää varmennetta, valitse rekisteröityessäsi saamasi käyttäjävarmenne. BattleLog avautuu uuteen välilehteen. Palaa tähän ohjeeseen, kun haluat jatkaa seuraavaan vaiheeseen.",
    step: "Vaihe",
    back: "Takaisin",
    next: "Seuraava",
    finish: "Valmis",
    close: "Sulje",
    enlarge: "Suurenna kuvakaappaus",
    disable: "Älä näytä ohjeita automaattisesti",
  },
  sv: {
    address: "Adress till BattleLog",
    intro:
      "Öppna händelseloggen i den webbläsare där du installerade ditt klientcertifikat för Deploy App.",
    open: "Öppna BattleLog",
    unavailable: "Adressen till BattleLog är inte tillgänglig.",
    features: "Funktionsguider",
    help: "Kom igång med BattleLog",
    start:
      "Välj Öppna BattleLog. Om webbläsaren frågar efter ett certifikat väljer du det du fick vid registreringen. BattleLog öppnas i en ny flik. Gå tillbaka hit för nästa steg.",
    step: "Steg",
    back: "Tillbaka",
    next: "Nästa",
    finish: "Slutför",
    close: "Stäng",
    enlarge: "Förstora skärmbilden",
    disable: "Visa inte guider automatiskt",
  },
};

export type Language = keyof typeof labels;
export type Labels = (typeof labels)[Language];
