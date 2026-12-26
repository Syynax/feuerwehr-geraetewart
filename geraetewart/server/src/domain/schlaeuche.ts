import type { Daten } from '../typen';
import { Eingabefehler, idListe, objekt } from './eingabe';
import { loescheArtikel, mustereAus, nachweise } from './bestand';
import { artikelName } from './fristen';

/**
 * Bis Version 1.20.0 gab es neben den Geräten auch Schläuche samt Schlauchwart. Sie laufen jetzt über ein anderes Programm.
 * Nur Saugschläuche bleiben, als Gerät. Die Art „schlauch“ haben seitdem nur noch alte Bestände.
 */

const SAUG = /saugschl/i;

/** Stellt um, wozu niemand etwas entscheiden muss. An den Schläuchen selbst ändert sich nichts. */
export function stelleUm(d: Daten): Daten {
  const alte = d.kategorien.filter(k => k.art === 'schlauch').map(k => k.id);
  for (const k of d.kategorien) {
    if (k.art === 'schlauch' && (k.pruefungGeraetewart || SAUG.test(k.name))) k.art = 'geraet';
    k.pruefungGeraetewart = false;
  }
  const benutzt = new Set(d.artikel.map(a => a.kategorieId));
  d.kategorien = d.kategorien.filter(k => k.art !== 'schlauch' || benutzt.has(k.id));

  // Rollen nur für Schläuche haben nichts mehr zu tun. Befähigungen bleiben als Nachweis und gelten für die Saugschläuche weiter.
  const weg = new Set(d.rechte.rollen.filter(r => r.fuer === 'schlauch').map(r => r.id));
  d.rechte.rollen = d.rechte.rollen.filter(r => !weg.has(r.id));
  d.rechte.personen = d.rechte.personen.map(p => ({ ...p, rollenIds: p.rollenIds.filter(r => !weg.has(r)) })).filter(p => p.admin || p.rollenIds.length > 0);
  if (d.rechte.ohneRolle !== null && weg.has(d.rechte.ohneRolle)) d.rechte.ohneRolle = null;
  for (const b of d.rechte.befaehigungen) if (b.fuer === 'schlauch') b.fuer = alte.filter(id => d.kategorien.some(k => k.id === id));
  return d;
}

export const umzustellen = (d: Daten): boolean => JSON.stringify(stelleUm(structuredClone(d))) !== JSON.stringify(d);

/** Nimmt die übrigen Schläuche heraus: Ohne Nachweise werden sie gelöscht, sonst ausgemustert. */
export function entferneSchlaeuche(d: Daten, eingabe: unknown, wer: string): void {
  for (const id of idListe(objekt(eingabe).ids)) {
    const a = d.artikel.find(x => x.id === id);
    if (!a) continue;
    if (d.kategorien.find(k => k.id === a.kategorieId)!.art !== 'schlauch') throw new Eingabefehler(`${artikelName(d, a)} ist kein Schlauch.`, 409);
    if (nachweise(d, a) || a.sperre) mustereAus(d, { ids: [id], grund: 'Schläuche laufen über ein anderes Programm' }, wer);
    else loescheArtikel(d, id);
  }
  stelleUm(d);
}
