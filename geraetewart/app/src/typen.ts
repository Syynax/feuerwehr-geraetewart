// Eine Quelle für beide Seiten: die Typen des Servers.
export type * from '../../server/src/typen';
import type { ArtikelAnsicht, Benachrichtigung, Gruppe, Kategorie, Mangel, Material, Pruefung, Reservierung, Standort } from '../../server/src/typen';

export interface Stand {
  heute: string;
  kategorien: Kategorie[];
  standorte: Standort[];
  artikel: ArtikelAnsicht[];
  maengel: Mangel[];
  pruefungen: Pruefung[];
  material: Material[];
  reservierungen: Reservierung[];
  gruppen: Gruppe[];
  benachrichtigungen: Benachrichtigung[];
  /** Ist der Upload nach SharePoint eingerichtet? */
  sharepoint: boolean;
  kennzahlen: {
    ueberfaellig: number; bald: number; maengel: number; schlaeucheInPflege: number; material: number; rueckgabe: number;
  };
}

export interface Sitzung {
  feuerwehr: string;
  angemeldet: boolean;
  benutzer: string;
  benutzerFehlen: boolean;
}
