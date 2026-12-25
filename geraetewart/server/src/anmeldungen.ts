import fs from 'fs/promises';
import path from 'path';
import { protokoll } from './protokoll';
import type { Anmeldung } from './typen';
import { saveJsonFile, loadJsonFile, withFileLock } from './utils/fileStore';

/** Wer sich mit Passwort angemeldet hat. Bewusst nicht im Protokoll: Hier wird nach 90 Tagen gelöscht. */
const DATEI = path.join(protokoll.ordner, 'anmeldungen.json');
const TAGE = 90;
const HOECHSTENS = 5000;

const frisch = (liste: Anmeldung[]): Anmeldung[] => {
  const ab = new Date(Date.now() - TAGE * 86_400_000).toISOString();
  return liste.filter(a => a.zeit >= ab).slice(0, HOECHSTENS);
};

/** Neueste zuerst. */
export const liesAnmeldungen = async (): Promise<Anmeldung[]> => frisch(await loadJsonFile<Anmeldung[]>(DATEI, []).catch(() => []));

let letzteSperre = 0;
/** Bei Fehlversuchen nie den eingegebenen Namen übergeben, dort landet auch mal ein Passwort. Scheitert es, geht die Anmeldung trotzdem. */
export async function merkeAnmeldung(neu: Omit<Anmeldung, 'zeit'>): Promise<void> {
  // Wer gesperrt weiterprobiert, soll die Liste nicht füllen.
  if (neu.ergebnis === 'gesperrt') {
    if (Date.now() - letzteSperre < 60_000) return;
    letzteSperre = Date.now();
  }
  await withFileLock(DATEI, async () => {
    await fs.mkdir(protokoll.ordner, { recursive: true });
    await saveJsonFile(DATEI, [{ zeit: new Date().toISOString(), ...neu }, ...await liesAnmeldungen()].slice(0, HOECHSTENS));
  }).catch(err => console.warn('Anmeldung nicht vermerkt:', err instanceof Error ? err.message : err));
}

/** Täglich, damit auch ohne neue Anmeldung nichts länger bleibt. */
export const raeumeAnmeldungen = (): Promise<void> => withFileLock(DATEI, async () => {
  const alle = await loadJsonFile<Anmeldung[]>(DATEI, []);
  const bleibt = frisch(alle);
  if (bleibt.length < alle.length) await saveJsonFile(DATEI, bleibt);
});
