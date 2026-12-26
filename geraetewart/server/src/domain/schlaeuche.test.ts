import assert from 'node:assert/strict';
import test from 'node:test';
import type { Daten } from '../typen';
import { beispielBestand, leererBestand } from '../vorlagen';
import * as b from './bestand';
import { heute } from './fristen';
import { importiere } from './importieren';
import { entferneSchlaeuche, stelleUm, umzustellen } from './schlaeuche';

/** Wie ein Bestand in Version 1.20.0 aussah: Schläuche, Schlauchwart und die Befähigung dazu. */
function alterBestand() {
  const d = leererBestand();
  const saug = d.kategorien.find(k => k.name === 'A-Saugschlauch')!;
  Object.assign(saug, { art: 'schlauch', pruefungGeraetewart: true });
  const lege = (name: string) => {
    const k = { id: d.naechsteId++, name, art: 'schlauch' as const, praefix: name[0], maxAlterJahre: null, pruefungGeraetewart: false,
      pruefarten: [{ id: d.naechsteId++, name: 'Druckprüfung', intervallMonate: 0, checkliste: [], grundlage: '' }] };
    d.kategorien.push(k);
    return k;
  };
  const [c] = [lege('C-Druckschlauch'), lege('D-Druckschlauch')];
  const a = b.legeArtikelAn(d, { kategorieId: saug.id, laenge: 1.6, startPruefungen: { [saug.pruefarten[0].id]: '2026-01-05' } }, 'T');
  const schlaeuche = b.legeSerieAn(d, { kategorieId: c.id, anzahl: 4, laenge: 15 }, 'T');
  const stufen = { bestand: 3, ausgabe: 2, pruefungen: 3, maengel: 3, standorte: 1, material: 0, kalender: 0, einstellungen: 0, protokoll: 0 };
  d.rechte = {
    aktiv: true, ohneRolle: 1,
    rollen: [{ id: 1, name: 'Schlauchwart', beschreibung: '', fuer: 'schlauch', stufen }, { id: 2, name: 'Gerätewart', beschreibung: '', fuer: 'geraet', stufen }],
    personen: [{ schluessel: 'ha:1', name: 'Kim', admin: false, rollenIds: [1] }, { schluessel: 'ha:2', name: 'Alex', admin: false, rollenIds: [1, 2] }, { schluessel: 'ha:3', name: 'Chris', admin: true, rollenIds: [1] }],
    befaehigungen: [{ id: 1, konto: '', name: 'Kim', qualifikation: 'Lehrgang', fuer: 'schlauch', seit: '2020-01-01', bis: null, beauftragtVon: '', urkunde: true }],
  };
  return { d, saug, c, a, schlaeuche };
}
const kopie = (d: Daten): Daten => b.pruefeDaten(JSON.parse(JSON.stringify(d)));

test('Umstellen: Saugschläuche werden Geräte, der Schlauchwart entfällt, sonst bleibt alles', () => {
  const { d, saug, c, a } = alterBestand();
  const vorher = kopie(d);
  assert.equal(umzustellen(d), true);
  assert.deepEqual(d, vorher, 'Nachsehen ändert nichts');
  stelleUm(d);
  assert.deepEqual([saug.art, saug.pruefungGeraetewart, a.laenge, a.startPruefungen[saug.pruefarten[0].id]], ['geraet', false, 1.6, '2026-01-05']);
  assert.deepEqual([d.artikel, d.pruefungen, d.maengel, d.verlauf], [vorher.artikel, vorher.pruefungen, vorher.maengel, vorher.verlauf]);
  assert.deepEqual(d.kategorien.filter(k => k.art === 'schlauch').map(k => k.name), ['C-Druckschlauch'], 'nur die leere ist weg');
  assert.deepEqual(d.rechte.rollen.map(r => r.name), ['Gerätewart']);
  assert.deepEqual([d.rechte.ohneRolle, d.rechte.personen.map(p => [p.name, p.rollenIds])], [null, [['Alex', [2]], ['Chris', []]]]);
  assert.deepEqual(d.rechte.befaehigungen.map(x => [x.name, x.fuer]), [['Kim', [saug.id, c.id]]]);
  assert.equal(umzustellen(d), false, 'nur einmal');
  assert.deepEqual(kopie(d), d);
  assert.equal(umzustellen(beispielBestand()), false);
});

test('Schläuche herausnehmen: ohne Nachweis gelöscht, sonst ausgemustert', () => {
  const { d, saug, c, a, schlaeuche: [geprueft, kaputt, neu, gesperrt] } = alterBestand();
  stelleUm(d);
  b.pruefe(d, { auftraege: [{ artikelId: geprueft.id, pruefartId: c.pruefarten[0].id }], datum: heute(), druck: 12, bestanden: true, pruefer: 'P' }, 'T');
  b.meldeMangel(d, { artikelId: kaputt.id, beschreibung: 'Loch' }, 'T');
  gesperrt.sperre = { am: '2026-01-01T10:00:00.000Z', grund: 'Unfall', von: { konto: '', name: 'T' } };
  assert.throws(() => entferneSchlaeuche(kopie(d), { ids: [a.id] }, 'T'), /kein Schlauch/);
  // Ist einer inzwischen weg, stört das nicht.
  entferneSchlaeuche(d, { ids: [geprueft.id, kaputt.id, neu.id, gesperrt.id, 99999] }, 'T');
  assert.deepEqual(d.artikel.map(x => [x.id, x.status]), [[a.id, 'einsatzbereit'], [geprueft.id, 'ausgemustert'], [kaputt.id, 'ausgemustert'], [gesperrt.id, 'ausgemustert']]);
  assert.deepEqual([d.pruefungen.length, d.maengel.length, Boolean(gesperrt.sperre)], [1, 1, true]);
  assert.match(d.verlauf.at(-1)!.text, /Ausgemustert: Schläuche laufen über ein anderes Programm/);
  assert.equal(d.kategorien.some(k => k.id === c.id), true, 'die Kategorie gehört zu den Nachweisen');
  assert.deepEqual(kopie(d), d);
  assert.ok(saug);
});

test('Sind alle Schläuche ohne Nachweis, verschwindet auch die Kategorie', () => {
  const { d, c, schlaeuche } = alterBestand();
  stelleUm(d);
  entferneSchlaeuche(d, { ids: schlaeuche.map(x => x.id) }, 'T');
  assert.equal(d.kategorien.some(k => k.id === c.id), false);
  assert.deepEqual(d.artikel.map(x => x.bezeichnung), ['A-Saugschlauch']);
});

test('Import aus einem alten Bestand: Der Saugschlauch kommt als Gerät an', () => {
  const { d: quelle } = alterBestand();
  const d = leererBestand();
  importiere(d, JSON.parse(JSON.stringify(quelle)), 'T');
  const k = d.kategorien.filter(x => /Saugschlauch/.test(x.name));
  assert.deepEqual([k.length, k[0].art, d.artikel.find(x => x.kategorieId === k[0].id)!.laenge], [1, 'geraet', 1.6]);
});

test('Druck gehört auch beim Saugschlauch als Gerät zur bestandenen Prüfung, und die Kategorie lässt sich wechseln', () => {
  const { d, saug, a, schlaeuche: [s] } = alterBestand();
  stelleUm(d);
  const auftrag = { auftraege: [{ artikelId: a.id, pruefartId: saug.pruefarten[0].id }], datum: heute(), bestanden: true, pruefer: 'P' };
  assert.throws(() => b.pruefe(d, auftrag, 'T'), /Prüfdruck/);
  b.pruefe(d, { ...auftrag, druck: 8 }, 'T');
  b.aendereArtikel(d, s.id, { ...s, kategorieId: saug.id }, 'T');
  assert.deepEqual([s.kategorieId, s.laenge], [saug.id, 15]);
});
