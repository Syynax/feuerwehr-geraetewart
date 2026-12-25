import assert from 'node:assert/strict';
import test from 'node:test';
import { leererBestand } from '../vorlagen';
import { legeArtikelAn, stornierePruefung, pruefe, speichereKategorie } from './bestand';
import { artikelAnsichten, dringlichkeit, heute, istDatum, plusMonate } from './fristen';

test('Monatsende rutscht nicht in den Folgemonat', () => {
  assert.equal(plusMonate('2026-01-31', 1), '2026-02-28');
  assert.equal(plusMonate('2023-08-31', 6), '2024-02-29');
  assert.equal(plusMonate('2026-12-15', 12), '2027-12-15');
});

test('Unmögliche Daten werden erkannt', () => {
  assert.equal(istDatum('2026-02-30'), false);
  assert.equal(istDatum('2026-2-3'), false);
  assert.equal(istDatum('2026-02-28'), true);
});

test('Am Fälligkeitstag selbst ist noch nichts überfällig', () => {
  assert.equal(dringlichkeit('2026-06-10', '2026-06-10'), 'bald');
  assert.equal(dringlichkeit('2026-06-09', '2026-06-10'), 'ueberfaellig');
  assert.equal(dringlichkeit('2026-07-10', '2026-06-10'), 'bald');
  assert.equal(dringlichkeit('2026-07-11', '2026-06-10'), 'ok');
  assert.equal(dringlichkeit(null, '2026-06-10'), 'ueberfaellig');
});

function mitGurt() {
  const d = leererBestand();
  const kat = d.kategorien.find(k => k.name === 'Haltegurt')!;
  const a = legeArtikelAn(d, { kategorieId: kat.id, nummer: 'HG-001', startPruefungen: { [kat.pruefarten[0].id]: '2025-03-01' } }, 'Test');
  const frist = (stichtag: string) => artikelAnsichten(d, stichtag).find(x => x.id === a.id)!.faelligkeiten[0];
  return { d, kat, a, frist };
}

test('Frist: Startwert, bestandene Prüfung, nicht bestandene Prüfung, Löschen', () => {
  const { d, kat, a, frist } = mitGurt();
  const eintrag = { auftraege: [{ artikelId: a.id, pruefartId: kat.pruefarten[0].id }], pruefer: 'P' };
  assert.equal(frist('2026-01-01').naechste, '2026-03-01');

  const [gut] = pruefe(d, { ...eintrag, datum: '2026-02-10', bestanden: true, nachtragGrund: 'Papier' }, 'Test');
  assert.equal(frist('2026-03-01').naechste, '2027-02-10');

  const [schlecht] = pruefe(d, { ...eintrag, datum: '2026-03-10', bestanden: false, nachtragGrund: 'Papier' }, 'Test');
  const f = frist('2026-03-10');
  assert.deepEqual([f.letzte, f.naechste, f.dringlichkeit, f.nachpruefung], ['2026-02-10', '2026-03-10', 'ueberfaellig', true], 'durchgefallen verlangt sofort eine neue Prüfung');

  stornierePruefung(d, schlecht.id, { grund: 'Tippfehler' }, 'Test');
  assert.equal(frist('2026-03-10').naechste, '2027-02-10');

  stornierePruefung(d, gut.id, { grund: 'Tippfehler' }, 'Test');
  assert.equal(frist('2026-01-01').naechste, '2026-03-01');
});

test('Eine nachgetragene ältere Prüfung verschiebt die Frist nicht nach hinten', () => {
  const { d, kat, a, frist } = mitGurt();
  pruefe(d, { auftraege: [{ artikelId: a.id, pruefartId: kat.pruefarten[0].id }], datum: '2024-05-01', bestanden: true, nachtragGrund: 'Papier' }, 'Test');
  assert.equal(frist('2026-01-01').letzte, '2025-03-01');
});

test('Geändertes Intervall gilt sofort, auch wenn die Prüfung umbenannt wird', () => {
  const { d, kat, frist } = mitGurt();
  speichereKategorie(d, kat.id, { ...kat, pruefarten: [{ ...kat.pruefarten[0], name: 'Neu', intervallMonate: 6 }] }, 'Test');
  assert.equal(frist('2025-04-01').naechste, '2025-09-01');
});

test('Ausmusterung: eigenes Datum geht dem Höchstalter vor', () => {
  const d = leererBestand();
  const leine = d.kategorien.find(k => k.name === 'Feuerwehrleine')!;
  const basis = { kategorieId: leine.id, baujahr: 2010 };
  legeArtikelAn(d, { ...basis, nummer: 'FL-1' }, 'Test');
  legeArtikelAn(d, { ...basis, nummer: 'FL-2', ausmusternAm: '2027-05-01' }, 'Test');
  assert.deepEqual(artikelAnsichten(d, heute()).map(a => a.ausmustern?.datum), ['2030-12-31', '2027-05-01']);
});
