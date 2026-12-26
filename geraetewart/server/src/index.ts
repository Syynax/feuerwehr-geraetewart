import fs from 'fs/promises';
import path from 'path';
import { raeumeAnmeldungen } from './anmeldungen';
import { app } from './app';
import { starteBilderAufraeumen } from './bilder';
import { ANMELDE_MODUS, AUTOMATISCHE_SICHERUNG, BENUTZER, DATA_FILE, PORT, SICHERUNGEN_BEHALTEN } from './config';
import { starteNachrichten } from './haNachrichten';
import { starteSensoren } from './haSensoren';
import { starteSharepoint } from './sharepoint';
import { stelleUm, umzustellen } from './domain/schlaeuche';
import { aendere, beiAenderung, lade, starteProtokoll } from './speicher';
import { merkeEinstellungen } from './optionenProtokoll';
import { DatenDefektError, laufendeSchreibvorgaenge, raeumeAbbruchReste } from './utils/fileStore';
import { raeumeImportSicherungen, sicherungsOrdner, starteSicherungsTakt } from './utils/sicherung';

async function start() {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  // Eine liegengebliebene .tmp-Datei ist unvollständig, die echte unversehrt.
  await raeumeAbbruchReste(DATA_FILE);

  const daten = await lade();
  console.log(`Bestand: ${daten.artikel.length} Artikel, ${daten.pruefungen.length} Prüfungen`);

  await starteProtokoll();
  if (umzustellen(daten)) {
    // Klappt es nicht, läuft das Programm trotzdem; der nächste Start versucht es wieder.
    await aendere(stelleUm, { aktion: 'Umgestellt: Schläuche und Schlauchwart entfallen', wer: { konto: '', name: 'Gerätewart', weg: 'Automatisch' } }, true).then(
      () => console.log('Umgestellt: Schläuche und Schlauchwart entfallen, Saugschläuche sind jetzt Geräte'),
      err => console.warn('Umstellen:', err instanceof Error ? err.message : err));
  }
  await merkeEinstellungen().catch(err => console.warn('Protokoll:', err instanceof Error ? err.message : err));
  const raeume = () => void raeumeAnmeldungen().catch(err => console.warn('Anmeldungen nicht aufgeräumt:', err instanceof Error ? err.message : err));
  raeume();
  setInterval(raeume, 24 * 60 * 60 * 1000).unref();

  if (AUTOMATISCHE_SICHERUNG) {
    starteSicherungsTakt(DATA_FILE, SICHERUNGEN_BEHALTEN);
    await raeumeImportSicherungen(DATA_FILE, SICHERUNGEN_BEHALTEN);
  }
  starteBilderAufraeumen();
  starteSharepoint();
  const sensoren = starteSensoren(lade);
  const nachrichten = starteNachrichten(await lade(), lade, aendere);
  beiAenderung(d => { sensoren(d); nachrichten(d); });

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gerätewart läuft auf Port ${PORT} – Anmeldung: ${ANMELDE_MODUS}, ${BENUTZER.length} Benutzer`);
  });

  // Home Assistant stoppt mit SIGTERM: laufende Schreibvorgänge erst zu Ende bringen.
  let beendet = false;
  const beenden = () => {
    if (beendet) return;
    beendet = true;
    server.close();
    const ende = Date.now() + 8000;
    const warte = () => {
      if (laufendeSchreibvorgaenge() === 0 || Date.now() > ende) process.exit(0);
      setTimeout(warte, 50);
    };
    warte();
  };
  process.on('SIGTERM', beenden);
  process.on('SIGINT', beenden);
}

start().catch(err => {
  if (err instanceof DatenDefektError) {
    console.error('Der Datenbestand ist beschädigt. Das Add-on startet bewusst nicht, damit nichts überschrieben wird.');
    console.error(`  Datei:       ${err.datei}`);
    console.error(`  Grund:       ${err.ursache instanceof Error ? err.ursache.message : err.ursache}`);
    console.error(`  Sicherungen: ${sicherungsOrdner(DATA_FILE)}`);
  } else {
    console.error('Start fehlgeschlagen:', err);
  }
  process.exit(1);
});
