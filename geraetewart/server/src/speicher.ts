import path from 'path';
import { DATA_FILE } from './config';
import { pruefeDaten } from './domain/bestand';
import type { Daten } from './typen';
import {
  DatenDefektError, dateiStempel, legeDefekteDateiBeiseite, loadJsonFile, saveJsonFile, withFileLock,
} from './utils/fileStore';
import { leererBestand } from './vorlagen';

let nachAenderung: (d: Daten) => void = () => {};
export function beiAenderung(fn: (d: Daten) => void): void {
  nachAenderung = fn;
}

export async function lade(): Promise<Daten> {
  const roh = await loadJsonFile<unknown>(DATA_FILE, null);
  if (roh === null) return leererBestand();
  try {
    return pruefeDaten(roh);
  } catch (err) {
    // Gültiges JSON in falscher Form ist ebenso ein Defekt.
    throw new DatenDefektError(DATA_FILE, err);
  }
}

/**
 * Lesen, ändern, speichern – unter Sperre. Wirft `aktion`, bleibt die Datei
 * unberührt. Vor grossen Änderungen legt `vorherSichern` den alten Stand daneben.
 */
export function aendere<T>(aktion: (d: Daten) => T, vorherSichern = false): Promise<T> {
  return withFileLock(DATA_FILE, async () => {
    const daten = await lade();
    if (vorherSichern) await saveJsonFile(`${DATA_FILE}.backup-${dateiStempel()}`, daten);
    const ergebnis = aktion(daten);
    await saveJsonFile(DATA_FILE, daten);
    nachAenderung(daten);
    return ergebnis;
  });
}

/** Ersetzt den kompletten Bestand; der alte bleibt als Sicherung daneben liegen. */
export function ersetze(neu: Daten): Promise<void> {
  return withFileLock(DATA_FILE, async () => {
    try {
      await saveJsonFile(`${DATA_FILE}.backup-${dateiStempel()}`, await lade());
    } catch (err) {
      if (!(err instanceof DatenDefektError)) throw err;
      const ziel = await legeDefekteDateiBeiseite(DATA_FILE);
      console.warn(`Bisheriger Bestand war beschädigt, liegt jetzt unter ${path.basename(ziel)}.`);
    }
    await saveJsonFile(DATA_FILE, neu);
    nachAenderung(neu);
  });
}
