/** Datumsangaben sind immer "JJJJ-MM-TT", Zeitpunkte ISO mit Uhrzeit. */

export type ArtikelArt = 'schlauch' | 'geraet';

export const STATUS = ['einsatzbereit', 'schmutzig', 'trocknet', 'defekt', 'ausgemustert'] as const;
/** schmutzig und trocknet gibt es nur bei Schläuchen (Schlauchpflege). */
export type Status = (typeof STATUS)[number];

export interface Pruefart {
  id: number;
  name: string;
  /** Abstand in Monaten. 0 = keine feste Frist (z.B. bei jeder Schlauchwäsche). */
  intervallMonate: number;
  /** Punkte, die beim Prüfen einzeln abzuhaken sind. Leer = keine Checkliste. */
  checkliste: string[];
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
  hersteller: string;
  seriennummer: string;
  baujahr: number | null;
  /** Nur Schläuche, in Metern. */
  laenge: number | null;
  standortId: number | null;
  /** Gerätefach oder Regal, z.B. "G3". */
  fach: string;
  status: Status;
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
}

export interface Ausgabe {
  an: string;
  seit: string;
  rueckgabeBis: string | null;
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
  /** Prüfdruck in bar, nur Schläuche. */
  druck: number | null;
  bemerkung: string;
  checkliste: { punkt: string; ok: boolean }[];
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
}

export const THEMEN = ['ueberfaellig', 'bald', 'maengel', 'material', 'rueckgabe'] as const;
export type Thema = (typeof THEMEN)[number];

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
}

/** Notify-Dienst in Home Assistant, der Nachrichten annimmt. */
export interface Nachrichtenziel { dienst: string; name: string }

export interface SharepointStatus {
  eingerichtet: boolean;
  /** Was in der Konfiguration noch fehlt; leer, wenn gar nichts eingetragen ist. */
  fehlt: string[];
  ordner: string;
  zuletzt: { zeit: string; datei: string; link: string } | null;
  /** Letzter Fehlschlag; null, sobald es wieder geklappt hat. */
  fehler: { zeit: string; text: string } | null;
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
}

/** Artikel samt allem, was sich aus Kategorie und Prüfungen ableitet. */
export interface ArtikelAnsicht extends Artikel {
  art: ArtikelArt;
  faelligkeiten: Faelligkeit[];
  ausmustern: { datum: string; dringlichkeit: Dringlichkeit } | null;
  offeneMaengel: number;
}
