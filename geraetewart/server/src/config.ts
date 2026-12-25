import fs from 'fs';
import path from 'path';

/**
 * Laufzeit-Konfiguration. Im Add-on legt Home Assistant die Optionen in
 * /data/options.json ab, run.sh reicht den Pfad über OPTIONS_FILE herein.
 * Lokal greifen Umgebungsvariablen bzw. die Defaults.
 */

type Optionen = Record<string, unknown>;

function leseOptionen(): Optionen {
  const datei = process.env.OPTIONS_FILE;
  if (!datei) return {};
  try {
    const inhalt = JSON.parse(fs.readFileSync(datei, 'utf-8')) as unknown;
    if (inhalt && typeof inhalt === 'object' && !Array.isArray(inhalt)) return inhalt as Optionen;
  } catch (err) {
    console.warn(`Add-on-Optionen aus ${datei} nicht lesbar – es gelten die Defaults.`, err);
  }
  return {};
}

const optionen = leseOptionen();

const text = (wert: unknown): string | undefined =>
  typeof wert === 'string' && wert.trim() ? wert.trim() : undefined;

const ganz = (wert: unknown, standard: number, min: number, max: number): number => {
  const n = Number(wert ?? standard);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : standard;
};

export const DATA_FILE = path.resolve(process.env.DATA_FILE ?? path.join(__dirname, '..', '..', 'data', 'geraetewart.json'));
export const PUBLIC_DIR = path.resolve(process.env.PUBLIC_DIR ?? path.join(__dirname, '..', '..', 'app', 'dist'));
export const PORT = Number(process.env.PORT) || 8099;

export const FEUERWEHR = text(optionen.feuerwehr) ?? text(process.env.FEUERWEHR) ?? 'Freiwillige Feuerwehr';

export const AUTOMATISCHE_SICHERUNG = optionen.automatische_sicherung !== false;
export const SICHERUNGEN_BEHALTEN = ganz(optionen.sicherungen_behalten, 30, 1, 365);

/** Kennzahlen als Sensoren an Home Assistant melden. Das Token gibt es nur im Add-on. */
export const HA_SENSOREN = optionen.ha_sensoren !== false;
export const SUPERVISOR_TOKEN = process.env.SUPERVISOR_TOKEN ?? '';
export const HA_API = process.env.HA_API ?? 'http://supervisor/core/api';
export const SUPERVISOR_API = process.env.SUPERVISOR_API ?? 'http://supervisor';

// --- SharePoint --------------------------------------------------------

export interface SharepointAngaben { website: string; mandant: string; anwendung: string; schluessel: string; ordner: string }

export const SHAREPOINT: SharepointAngaben = {
  website: text(optionen.sharepoint_website) ?? '',
  mandant: text(optionen.sharepoint_mandant_id) ?? '',
  anwendung: text(optionen.sharepoint_anwendungs_id) ?? '',
  schluessel: text(optionen.sharepoint_schluessel) ?? '',
  ordner: text(optionen.sharepoint_ordner) ?? 'Geraetewart',
};
/** Nur für Tests umstellbar. */
export const LOGIN_API = process.env.LOGIN_API ?? 'https://login.microsoftonline.com';
export const GRAPH_API = process.env.GRAPH_API ?? 'https://graph.microsoft.com/v1.0';

// --- Anmeldung ---------------------------------------------------------

export type AnmeldeModus = 'immer' | 'nur_direktzugriff' | 'aus';
const MODI: AnmeldeModus[] = ['immer', 'nur_direktzugriff', 'aus'];
const modus = (text(optionen.anmeldung) ?? process.env.ANMELDUNG ?? 'nur_direktzugriff') as AnmeldeModus;
export const ANMELDE_MODUS: AnmeldeModus = MODI.includes(modus) ? modus : 'immer';

/** Darf man sich mit Name und Passwort aus Home Assistant anmelden? */
export const HA_ANMELDUNG = optionen.ha_anmeldung !== false && SUPERVISOR_TOKEN !== '';

export interface Benutzer { name: string; passwort: string }

function leseBenutzer(wert: unknown): Benutzer[] {
  if (!Array.isArray(wert)) return [];
  const benutzer: Benutzer[] = [];
  for (const eintrag of wert as Optionen[]) {
    const name = text(eintrag?.name);
    const passwort = typeof eintrag?.passwort === 'string' ? eintrag.passwort : '';
    if (!name || !passwort) {
      console.warn('Benutzereintrag ohne Name oder Passwort wird ignoriert.');
    } else if (benutzer.some(b => b.name.toLowerCase() === name.toLowerCase())) {
      console.warn(`Benutzer "${name}" ist doppelt konfiguriert – nur der erste Eintrag zählt.`);
    } else {
      benutzer.push({ name, passwort });
    }
  }
  return benutzer;
}

export const BENUTZER = leseBenutzer(optionen.benutzer);
export const SITZUNGSDAUER_MS = ganz(optionen.sitzungsdauer_tage, 30, 1, 365) * 24 * 60 * 60 * 1000;

/** Aus package.json, gleich mit der Version des Add-ons. */
export const VERSION = ((): string => {
  try {
    return (JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf-8')) as { version: string }).version;
  } catch {
    return 'unbekannt';
  }
})();
