import path from 'path';
import { ANMELDE_MODUS, AUTOMATISCHE_SICHERUNG, BENUTZER, HA_ANMELDUNG, SHAREPOINT, SICHERUNGEN_BEHALTEN, VERSION } from './config';
import { PROGRAMM, protokoll, vermerk } from './protokoll';
import { vermerke } from './speicher';
import { loadJsonFile, saveJsonFile } from './utils/fileStore';

/** Hält fest, wenn sich seit dem letzten Start etwas an der Konfiguration geändert hat, das für den Nachweis zählt. Nie Passwörter. */
export async function merkeEinstellungen(): Promise<void> {
  const datei = path.join(protokoll.ordner, 'optionen.json');
  const jetzt: Record<string, unknown> = {
    'Programmversion': VERSION, 'Anmeldung': ANMELDE_MODUS, 'Anmeldung mit Home Assistant': HA_ANMELDUNG, 'Eigene Benutzer': BENUTZER.map(b => b.name),
    'Tägliche Sicherung': AUTOMATISCHE_SICHERUNG, 'Sicherungen behalten': SICHERUNGEN_BEHALTEN,
    'SharePoint': SHAREPOINT.website ? `${SHAREPOINT.website}, Ordner ${SHAREPOINT.ordner}` : null,
  };
  const vorher = await loadJsonFile<Record<string, unknown>>(datei, {}).catch(() => ({} as Record<string, unknown>));
  const felder = Object.keys(jetzt).filter(f => JSON.stringify(jetzt[f]) !== JSON.stringify(vorher[f] ?? null)).map(f => ({ feld: f, alt: vorher[f] ?? null, neu: jetzt[f] }));
  if (felder.length === 0) return;
  await vermerke(PROGRAMM, vermerk('Konfiguration des Add-ons', felder));
  await saveJsonFile(datei, jetzt);
}
