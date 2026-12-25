// Eine Quelle für beide Seiten: die Typen des Servers.
export type * from '../../server/src/typen';

export interface Sitzung {
  feuerwehr: string;
  angemeldet: boolean;
  benutzer: string;
  benutzerFehlen: boolean;
  /** Gelten Name und Passwort aus Home Assistant? */
  haAnmeldung: boolean;
  /** Über Home Assistant geöffnet, aber die Option `anmeldung` steht auf „immer“. */
  doppelt: boolean;
}
