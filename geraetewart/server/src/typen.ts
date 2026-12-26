import type { Geltung, Ich, Rolle } from './domain/rechte';

/** Datumsangaben sind immer "JJJJ-MM-TT", Zeitpunkte ISO mit Uhrzeit. */

/** `schlauch` haben nur noch Bestände aus der Zeit bis Version 1.20.0, siehe domain/schlaeuche.ts. */
export type ArtikelArt = 'schlauch' | 'geraet';

export const STATUS = ['einsatzbereit', 'schmutzig', 'trocknet', 'defekt', 'ausgemustert'] as const;
/** schmutzig und trocknet stammen aus der Schlauchpflege, die es bis Version 1.20.0 gab. Neu vergeben werden sie nicht. */
export type Status = (typeof STATUS)[number];

export interface Pruefart {
  id: number;
  name: string;
  /** Abstand in Monaten. 0 = keine feste Frist. */
  intervallMonate: number;
  /** Punkte, die beim Prüfen einzeln abzuhaken sind. Leer = keine Checkliste. */
  checkliste: string[];
  /** Wonach geprüft wird, z.B. "DGUV Grundsatz 305-002". Steht danach in jeder Prüfung. */
  grundlage: string;
}

/** Vorlage für gleichartige Artikel – hier hängen die Prüffristen. */
export interface Kategorie {
  id: number;
  name: string;
  art: ArtikelArt;
  /** Vorschlag für neue Nummern, z.B. "C" → C-001. */
  praefix: string;
  /** Nach so vielen Jahren ab Baujahr auszumustern, null = unbegrenzt. */
  maxAlterJahre: number | null;
  /** Bis Version 1.20.0: Das prüfte nicht der Schlauchwart. Nur noch wichtig, um alte Bestände umzustellen, sonst immer aus. */
  pruefungGeraetewart: boolean;
  pruefarten: Pruefart[];
}

export interface Standort {
  id: number;
  name: string;
  art: 'fahrzeug' | 'lager';
  /** Funkrufname bzw. Zusatz. */
  info: string;
  kennzeichen: string;
}

export interface Artikel {
  id: number;
  kategorieId: number;
  nummer: string;
  bezeichnung: string;
  barcode: string;
  /** Für Artikel aus mehreren Stücken („2x …“). Leer, solange `barcode` leer ist. */
  weitereBarcodes: string[];
  /** Aus bei allem, worauf kein Aufkleber hält. Dann hat der Artikel auch keinen und fehlt beim Anlernen. */
  barcodeMoeglich: boolean;
  /** Nach einem Unfall: Zu diesem Artikel darf nichts gelöscht werden, bis ein Administrator die Sperre aufhebt. */
  sperre: { am: string; von: Konto; grund: string } | null;
  hersteller: string;
  seriennummer: string;
  baujahr: number | null;
  /** In Metern, etwa bei Saugschläuchen. */
  laenge: number | null;
  standortId: number | null;
  /** Gerätefach oder Regal, z.B. "G3". */
  fach: string;
  status: Status;
  /** Schlauch, der bis Version 1.20.0 in der Pflege war und seitdem „Defekt“ oder „Ausgemustert“ ist. Danach muss ihn erst jemand freigeben. */
  pflegeOffen: 'schmutzig' | 'trocknet' | null;
  bemerkung: string;
  /** Geplante Ausmusterung; geht dem Höchstalter der Kategorie vor. */
  ausmusternAm: string | null;
  /** An eine Person ausgegeben. Der Standort bleibt der Platz, an den es zurückkommt. */
  ausgabe: Ausgabe | null;
  /**
   * Beim Anlegen bekannte letzte Prüfungen (Pruefart-ID → Datum), also der
   * Stand vor Einführung des Programms.
   */
  startPruefungen: Record<string, string>;
  /** Zusätzliche Prüfungen, die es nur bei diesem Artikel gibt. */
  eigenePruefarten: Pruefart[];
  /** Abweichungen bei diesem Artikel (Pruefart-ID → Frist). */
  fristen: Record<string, Fristabweichung>;
}

export interface Fristabweichung {
  /** Diese Prüfung der Kategorie gibt es bei diesem Artikel nicht. */
  entfaellt?: true;
  /** null = wie in der Kategorie. */
  intervallMonate: number | null;
  /** Von Hand gesetzter Termin. Er gilt bis zur nächsten bestandenen Prüfung, also solange `letzte` noch die letzte ist. */
  termin: { am: string; letzte: string | null } | null;
}

export interface Ausgabe {
  an: string;
  seit: string;
  rueckgabeBis: string | null;
}

/** Wer etwas im Programm getan hat. `konto` ist leer ohne Anmeldung. */
export interface Konto { konto: string; name: string }

/** Wer wofür prüfen darf. Die Urkunde selbst bleibt beim Träger. */
export interface Befaehigung {
  id: number;
  /** Leer bei Personen ohne Konto, dann zählt der Name. */
  konto: string;
  name: string;
  /** z.B. "Gerätewart nach FwDV 2" */
  qualifikation: string;
  fuer: Geltung;
  seit: string;
  bis: string | null;
  beauftragtVon: string;
  /** Hat der Träger die Urkunde gesehen? */
  urkunde: boolean;
}

/** Stand an der Prüfung, so wie er am Prüftag war. */
export interface PruefungBefaehigung { art: 'gueltig' | 'ungueltig' | 'fehlt' | 'extern'; text: string }

/** Prüfbericht oder Bild als Datei. Dieselbe kann an vielen Prüfungen hängen. */
export interface Pruefbericht {
  datei: string;
  art: 'pdf' | 'jpg';
  /** Bild zur Prüfung, kein Prüfbericht einer Firma. */
  foto?: true;
  name: string;
  summe: string;
  am: string;
  von: Konto;
  /** Die Datei ist weg, der Vermerk bleibt. Das kann nur ein Administrator. */
  entfernt: { am: string; von: Konto; grund: string } | null;
}

/** Angaben vor einer Berichtigung. */
export interface Fassung {
  bis: string;
  von: Konto;
  grund: string;
  /** Feld → Wert davor. */
  alt: Record<string, string | number | null>;
}

export interface Pruefung {
  id: number;
  artikelId: number;
  pruefartId: number;
  /** Name zum Zeitpunkt der Prüfung – bleibt lesbar, auch wenn die Prüfart entfällt. */
  pruefart: string;
  datum: string;
  bestanden: boolean;
  pruefer: string;
  /** Prüfdruck in bar, siehe `brauchtDruck`. */
  druck: number | null;
  bemerkung: string;
  checkliste: { punkt: string; ok: boolean }[];
  /** Konto des Prüfers, leer bei Externen und bei nur eingetippten Namen. */
  prueferKonto: string;
  prueferFirma: string;
  grundlage: string;
  /** Wann und von wem ins Programm geschrieben – setzt immer das Programm. null = vor Version 1.14.0. */
  eingetragenAm: string | null;
  eingetragenVon: Konto | null;
  /** Warum erst so spät eingetragen. Leer, wenn zeitnah. */
  nachtragGrund: string;
  /** Falsch eingetragen: bleibt stehen, zählt aber nirgends mehr. */
  storniert: { am: string; von: Konto; grund: string } | null;
  fassungen: Fassung[];
  /** null = vor Version 1.16.0 oder importiert. */
  befaehigung: PruefungBefaehigung | null;
  /** Der Prüfer hat mit eigenem Konto gesagt: Ich habe diese Prüfung durchgeführt. */
  bestaetigt: { am: string; von: Konto } | null;
  berichte: Pruefbericht[];
}

export interface Mangel {
  id: number;
  artikelId: number;
  beschreibung: string;
  gemeldetVon: string;
  gemeldetAm: string;
  behobenAm: string | null;
  behobenVon: string;
  massnahme: string;
  /** IDs der Bilder, die Dateien liegen daneben. */
  bilder: string[];
  /** Bild-ID → Prüfsumme der Datei. */
  bildSummen: Record<string, string>;
  /** Nicht mehr angezeigt. `entfernt`: Auch die Datei ist weg, das kann nur ein Administrator. */
  ausgeblendet: { bild: string; am: string; von: Konto; grund: string; entfernt: boolean }[];
  /** null = vor Version 1.14.0. */
  eingetragenAm: string | null;
  eingetragenVon: Konto | null;
  behobenEingetragenVon: Konto | null;
  fassungen: Fassung[];
  /** Nicht bestandene Prüfung, aus der er entstanden ist. */
  pruefungId: number | null;
}

export interface Ereignis {
  id: number;
  artikelId: number;
  zeit: string;
  wer: string;
  text: string;
}

/** Verbrauchsmaterial: zählt nur die Menge, nicht das einzelne Stück. */
export interface Material {
  id: number;
  name: string;
  einheit: string;
  bestand: number;
  mindestbestand: number;
  standortId: number | null;
  /** Letzte Zu- und Abgänge, neueste zuerst. */
  buchungen: { zeit: string; wer: string; menge: number; grund: string }[];
}

/** Fahrzeug für einen Zeitraum vorgemerkt. Zeiten in Ortszeit, "JJJJ-MM-TTThh:mm". */
export interface Reservierung {
  id: number;
  standortId: number;
  von: string;
  bis: string;
  zweck: string;
  wer: string;
  /** Schlüssel der Person, die sie eingetragen hat – die darf sie auch wieder löschen. Leer bei älteren. */
  angelegtVon: string;
}

export type { Bereich, Geltung, Ich, Rolle, Stufen } from './domain/rechte';

export interface Person {
  /** "ha:<ID in Home Assistant>" oder "login:<Benutzername>" */
  schluessel: string;
  /** Zuletzt bekannter Name, nur zur Anzeige. */
  name: string;
  admin: boolean;
  rollenIds: number[];
}

export interface Rechte {
  /** Aus: Jeder, der hereinkommt, darf alles. */
  aktiv: boolean;
  rollen: Rolle[];
  personen: Person[];
  /** Gilt für alle ohne eigene Rolle. null = sie sehen nichts. */
  ohneRolle: number | null;
  befaehigungen: Befaehigung[];
}

export const THEMEN = ['ueberfaellig', 'bald', 'maengel', 'material', 'rueckgabe'] as const;
export type Thema = (typeof THEMEN)[number];

/** Wie lange etwas bleibt, in Jahren. Gelöscht wird nur, wenn ein Administrator es bestätigt. */
export interface Aufbewahrung {
  /** Prüfungen und Mängel: so lange nach dem Ausmustern. */
  nachweiseJahre: number;
  /** Nach der Rückgabe. */
  ausgabenJahre: number;
  sonstigesJahre: number;
  /** Zuletzt durchgesehen. */
  zuletzt: { am: string; von: Konto } | null;
}

/** Für die Seite „Aufbewahrung“. */
export interface AufbewahrungAnsicht {
  fristen: Aufbewahrung;
  geraete: { id: number; name: string; nummer: string; letztes: string; pruefungen: number; maengel: number }[];
  ausgaben: number;
  sonstiges: { reservierungen: number; buchungen: number; protokoll: number; dateien: number };
  gesperrt: { id: number; name: string; grund: string }[];
  /** Prüfwert dieser Liste: Gelöscht wird nur, was hier zu sehen war. */
  liste: string;
}

export interface Auskunft { name: string; gruppen: { titel: string; eintraege: { zeit: string; text: string }[] }[] }

/** Empfänger, die öfter zusammen gebraucht werden. Ändert sich die Gruppe, gilt das sofort für alle ihre Benachrichtigungen. */
export interface Gruppe {
  id: number;
  name: string;
  /** Dienste ohne "notify.", mindestens einer. */
  dienste: string[];
}

/** Nachricht über notify-Dienste von Home Assistant, meist die Handy-Apps einer oder mehrerer Personen. */
export interface Benachrichtigung {
  id: number;
  /** Für wen, z.B. "Gerätewarte". */
  name: string;
  gruppenIds: number[];
  /** Einzelnes Gerät: Dienst ohne "notify.", z.B. "mobile_app_pixel_8". Leer, wenn es nur an Gruppen geht. */
  dienst: string;
  /** Zusätzliche Geräte. Eigenes Feld, damit Bestände aus älteren Versionen unverändert gelten – alle zusammen, auch die der Gruppen, liefert geraete(). */
  weitereDienste: string[];
  aktiv: boolean;
  /** Wie Date.getDay(): 0 = Sonntag. */
  wochentage: number[];
  /** Ortszeit "hh:mm". */
  uhrzeit: string;
  themen: Thema[];
  /** Wie weit "bald fällig" vorausschaut. */
  vorlaufTage: number;
  /** Neue Mängel zusätzlich sofort melden. */
  mangelSofort: boolean;
  /** Melden, wenn die Sicherung nicht nach SharePoint kommt. */
  uploadFehler: boolean;
  /** Tag der letzten planmässigen Nachricht, damit ein Neustart keine zweite auslöst. */
  zuletzt: string | null;
}

export interface Daten {
  version: 1;
  naechsteId: number;
  kategorien: Kategorie[];
  standorte: Standort[];
  artikel: Artikel[];
  pruefungen: Pruefung[];
  maengel: Mangel[];
  material: Material[];
  reservierungen: Reservierung[];
  verlauf: Ereignis[];
  gruppen: Gruppe[];
  benachrichtigungen: Benachrichtigung[];
  /** Sind die Nummern (C-001) sichtbar? Vergeben werden sie immer. */
  nummernZeigen: boolean;
  /** Gibt es „Ausgeben“? Was schon ausgegeben ist, bleibt auch sonst sichtbar, bis es zurück ist. */
  ausgabeZeigen: boolean;
  rechte: Rechte;
  aufbewahrung: Aufbewahrung;
}

// --- Protokoll ---------------------------------------------------------

/** Wer eine Änderung ausgelöst hat. */
export interface Urheber {
  /** Schlüssel des Kontos, siehe `Person`. Leer ohne Anmeldung. */
  konto: string;
  name: string;
  weg: 'Seitenleiste' | 'Anmeldung' | 'Ohne Anmeldung' | 'Automatisch';
}

/** Der Teil eines Eintrags, der Namen enthalten kann. */
export interface ProtokollInhalt extends Urheber {
  /** War das Rechtesystem eingeschaltet? Sonst durfte jeder alles. */
  rechtesystem: boolean;
  bezeichnung: string;
  felder: { feld: string; alt: unknown; neu: unknown }[];
  grund: string;
}

export interface ProtokollEintrag {
  nr: number;
  zeit: string;
  aktion: string;
  art: string;
  id: number | string | null;
  artikelId: number | null;
  /** Nummer des ersten Eintrags derselben Aktion. */
  vorgang: number;
  inhaltHash: string;
  vorgaenger: string;
  hash: string;
  /** Beides null, wenn der Inhalt nach Ablauf der Aufbewahrung gelöscht ist. */
  salz: string | null;
  inhalt: ProtokollInhalt | null;
}

export interface ProtokollPruefung {
  eintraege: number;
  seit: string | null;
  letzter: { nr: number; hash: string } | null;
  /** Erster Eintrag, der nicht passt; null, wenn alles stimmt. */
  fehler: { nr: number; grund: string } | null;
  /** Dateien mit Zeilen, die ein Absturz halb geschrieben hat. */
  reste: number;
}

export interface Anmeldung {
  zeit: string;
  /** Leer bei einer Sperre. */
  name: string;
  konto: string;
  /** gesperrt: zu viele Fehlversuche. */
  ergebnis: 'angemeldet' | 'gesperrt';
}

/** Was beim Einspielen einer Sicherung aus dem jetzigen Bestand erhalten bleibt. */
export interface Einspielvorschau {
  artikel: number;
  /** Die Sicherung gehört zu einem anderen Bestand und ersetzt den jetzigen ganz. */
  fremd: boolean;
  pruefungen: number;
  maengel: number;
  /** Geräte mit Prüfungen oder Mängeln, die in der Sicherung fehlen. Sie kommen ausgemustert zurück. */
  geraete: string[];
}

/** Notify-Dienst in Home Assistant, der Nachrichten annimmt. */
export interface Nachrichtenziel { dienst: string; name: string }

/** Antwort auf „Nachweis prüfen“. */
export interface NachweisAuskunft {
  gefunden: { nr: number; zeit: string; name: string; felder: { feld: string; wert: string }[] } | null;
  protokollFehler: string | null;
}

export interface SharepointStatus {
  eingerichtet: boolean;
  /** Was in der Konfiguration noch fehlt; leer, wenn gar nichts eingetragen ist. */
  fehlt: string[];
  ordner: string;
  zuletzt: { zeit: string; datei: string; link: string } | null;
  /** Sicherungen, die dort gerade liegen, neueste zuerst. */
  dateien: string[];
  /** Alte Sicherungen ließen sich nicht löschen. */
  aufraeumen: string | null;
  /** Letzter Fehlschlag; null, sobald es wieder geklappt hat. */
  fehler: { zeit: string; text: string } | null;
  /** Letzte Monatssicherung. Zwölf bleiben dort. */
  monat: { zeit: string; datei: string; link: string } | null;
  /** Letzter Monatsnachweis. */
  nachweis: { zeit: string; datei: string; link: string } | null;
  /** Letzte Prüfsumme des Protokolls, die dort hinterlegt wurde. */
  pruefsumme: { zeit: string; nr: number } | null;
  /** Monatssicherung, Nachweis oder Prüfsumme kam nicht hin. */
  zusatzFehler: { zeit: string; text: string } | null;
  /** Das Protokoll hier passt nicht mehr zu den Prüfsummen dort. */
  abweichung: { zeit: string; text: string } | null;
}

/** Was ein Import dazubringt (bzw. in der Vorschau: bringen würde). */
export interface Importergebnis {
  neu: number;
  /** Übersprungen, weil Nummer oder Barcode schon vergeben sind. */
  vorhanden: number;
  kategorienNeu: string[];
  /** Bisher unbenutzte Kategorien, die die Prüfungen aus der Datei bekommen. */
  kategorienAngepasst: string[];
  standorte: string[];
  material: number;
}

export type Dringlichkeit = 'ueberfaellig' | 'bald' | 'ok';

export interface Faelligkeit {
  pruefartId: number;
  name: string;
  letzte: string | null;
  /** null = noch nie geprüft, gilt als überfällig. */
  naechste: string | null;
  dringlichkeit: Dringlichkeit;
  intervallMonate: number;
  /** Der Termin ist von Hand gesetzt, nicht berechnet. */
  vonHand: boolean;
  /** Zuletzt durchgefallen: Vor dem nächsten Einsatz muss eine Prüfung bestanden sein. */
  nachpruefung: boolean;
}

/** Artikel samt allem, was sich aus Kategorie und Prüfungen ableitet. */
export interface ArtikelAnsicht extends Artikel {
  art: ArtikelArt;
  /** Steht hinter dem Namen: die Nummer, oder bei ausgeblendeten Nummern der Barcode, falls der Name mehrfach vorkommt. Kann leer sein. */
  kennung: string;
  faelligkeiten: Faelligkeit[];
  ausmustern: { datum: string; dringlichkeit: Dringlichkeit } | null;
  offeneMaengel: number;
  /** Zustand, sobald der letzte Mangel behoben ist. */
  statusNachMangel: Status;
}

export interface Kennzahlen {
  ueberfaellig: number;
  bald: number;
  maengel: number;
  /** Verbrauchsmaterial unter Mindestbestand. */
  material: number;
  /** Ausgegebenes, dessen Rückgabetermin vorbei ist. */
  rueckgabe: number;
}

export interface ReservierungAnsicht extends Omit<Reservierung, 'angelegtVon'> {
  /** Von der angemeldeten Person eingetragen. */
  eigene: boolean;
}

/** Alles für die Oberfläche, beschränkt auf das, was die angemeldete Person sehen darf. */
export interface Stand {
  ich: Ich;
  rechteAktiv: boolean;
  nummernZeigen: boolean;
  ausgabeZeigen: boolean;
  heute: string;
  kategorien: Kategorie[];
  standorte: Standort[];
  artikel: ArtikelAnsicht[];
  maengel: Mangel[];
  pruefungen: Pruefung[];
  material: Material[];
  reservierungen: ReservierungAnsicht[];
  gruppen: Gruppe[];
  benachrichtigungen: Benachrichtigung[];
  /** Prüfungen, die auf die Bestätigung dieser Person warten. */
  zuBestaetigen: number[];
  /** Nur für Administratoren: Prüfungen aus einem Import. Nur diese lassen sich löschen. */
  importiert: number[];
  /** Ist überhaupt eine Befähigung hinterlegt? Sonst wäre der Hinweis darauf überall. */
  befaehigungen: boolean;
  /** Ist der Upload nach SharePoint eingerichtet? */
  sharepoint: boolean;
  /** Nur für Administratoren: Das Protokoll passt nicht zu den Prüfsummen in SharePoint. */
  protokollWarnung: string | null;
  /** Nur für Administratoren: Seit einem Jahr hat niemand nachgesehen, was gelöscht werden kann. */
  aufbewahrungFaellig: boolean;
  kennzahlen: Kennzahlen;
}

export interface PersonAnsicht extends Person {
  /** Administrator in Home Assistant: darf immer alles, damit sich niemand aussperrt. */
  haAdmin: boolean;
  /** Weder in Home Assistant noch in der Konfiguration des Add-ons (mehr) zu finden. */
  unbekannt: boolean;
}

/** Zur Auswahl beim Prüfen. */
export interface PrueferAnsicht { schluessel: string; name: string; ich: boolean; befaehigungen: Befaehigung[] }

/** Für die Seite „Personen & Rechte“. */
export interface RechteAnsicht extends Omit<Rechte, 'personen'> {
  personen: PersonAnsicht[];
  /** Eigener Schlüssel, leer ohne Anmeldung. */
  ich: string;
  /** false = Home Assistant verrät seine Benutzer nicht; dann erscheint, wer das Programm geöffnet hat. */
  haLesbar: boolean;
}
