import { HA_SENSOREN, SUPERVISOR_TOKEN } from './config';
import { artikelAnsichten, heute, kennzahlen, type Kennzahlen } from './domain/fristen';
import type { Daten } from './typen';

/**
 * Meldet die Kennzahlen als Sensoren an Home Assistant. Damit lassen sich
 * dort Automationen bauen, etwa eine Handy-Nachricht bei überfälliger Prüfung.
 */

const SENSOREN: [schluessel: keyof Kennzahlen, entity: string, name: string, icon: string][] = [
  ['ueberfaellig', 'sensor.geraetewart_pruefungen_ueberfaellig', 'Prüfungen überfällig', 'mdi:alert-circle'],
  ['bald', 'sensor.geraetewart_pruefungen_bald_faellig', 'Prüfungen bald fällig', 'mdi:calendar-clock'],
  ['maengel', 'sensor.geraetewart_offene_maengel', 'Offene Mängel', 'mdi:wrench-clock'],
  ['schlaeucheInPflege', 'sensor.geraetewart_schlaeuche_in_pflege', 'Schläuche in Pflege', 'mdi:pipe'],
  ['material', 'sensor.geraetewart_material_nachbestellen', 'Material nachbestellen', 'mdi:package-variant'],
  ['rueckgabe', 'sensor.geraetewart_rueckgabe_ueberfaellig', 'Rückgabe überfällig', 'mdi:account-clock'],
];

const INTERVALL_MS = 15 * 60 * 1000;

async function melde(daten: Daten): Promise<void> {
  const z = kennzahlen(artikelAnsichten(daten, heute()), daten.material, heute());
  for (const [schluessel, entity, name, icon] of SENSOREN) {
    const antwort = await fetch(`http://supervisor/core/api/states/${entity}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SUPERVISOR_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: String(z[schluessel]),
        attributes: { friendly_name: `Gerätewart: ${name}`, icon, unit_of_measurement: 'Stück', state_class: 'measurement' },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!antwort.ok) throw new Error(`Home Assistant antwortet mit ${antwort.status}`);
  }
}

/**
 * Liefert eine Funktion, die nach Änderungen aufzurufen ist. Zusätzlich wird
 * regelmässig gemeldet: Fristen laufen auch ohne Zutun ab, und ein Neustart
 * von Home Assistant vergisst die Werte.
 */
export function starteSensoren(lade: () => Promise<Daten>): (d: Daten) => void {
  if (!HA_SENSOREN || !SUPERVISOR_TOKEN) return () => {};

  let gestoert = false;
  const sende = (daten: Daten) => {
    melde(daten).then(
      () => { gestoert = false; },
      err => {
        // Während Home Assistant neu startet, ist das normal – einmal melden reicht.
        if (!gestoert) console.warn('Sensoren nicht gemeldet:', err instanceof Error ? err.message : err);
        gestoert = true;
      },
    );
  };
  const takt = () => void lade().then(sende, () => { /* defekte Datei meldet schon der Start */ });
  takt();
  setInterval(takt, INTERVALL_MS).unref();

  // Mehrere Klicks kurz hintereinander ergeben eine Meldung.
  let wartet: NodeJS.Timeout | undefined;
  return daten => {
    clearTimeout(wartet);
    wartet = setTimeout(() => sende(daten), 2000);
    wartet.unref();
  };
}
