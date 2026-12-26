import assert from 'node:assert/strict';
import test from 'node:test';
import type { Daten } from '../typen';
import { beispielBestand, leererBestand } from '../vorlagen';
import * as b from './bestand';
import { artikelAnsichten, heute, importierte } from './fristen';
import { importiere } from './importieren';

const kat = (d: Daten, name: string) => d.kategorien.find(k => k.name === name)!;
/** Was der Benutzer sieht, ohne die internen IDs. */
const sicht = (d: Daten) => artikelAnsichten(d, heute()).map(a => ({
  nummer: a.nummer, status: a.status, ort: d.standorte.find(s => s.id === a.standortId)?.name, fach: a.fach, ausgabe: a.ausgabe,
  fristen: a.faelligkeiten.map(f => [f.name, f.letzte, f.naechste]), maengel: a.offeneMaengel,
})).sort((x, y) => x.nummer.localeCompare(y.nummer));

test('Import in leeren Bestand: Orte, Fristen, Mängel und Historie kommen vollständig an', () => {
  const quelle = beispielBestand();
  const d = leererBestand();
  const r = importiere(d, structuredClone(quelle), 'Anna');
  assert.equal(r.neu, quelle.artikel.length);
  assert.equal(r.vorhanden, 0);
  assert.deepEqual(r.kategorienNeu, []);
  assert.deepEqual(sicht(d), sicht(quelle));
  assert.equal(d.pruefungen.length, quelle.pruefungen.length);
  assert.equal(d.material.length, quelle.material.length);
  assert.equal(d.verlauf.length, quelle.verlauf.length + quelle.artikel.length);
  // Auch die IDs müssen stimmen, sonst startet das Add-on danach nicht mehr.
  assert.deepEqual(b.pruefeDaten(structuredClone(d)), d);
});

test('Zweiter Import ändert nichts am Bestand', () => {
  const quelle = beispielBestand();
  const d = leererBestand();
  importiere(d, structuredClone(quelle), 'T');
  const vorher = structuredClone(d);
  const r = importiere(d, structuredClone(quelle), 'T');
  assert.equal(r.neu, 0);
  assert.equal(r.vorhanden, quelle.artikel.length);
  assert.deepEqual(d, vorher);
});

test('Vorhandene Artikel und ihre Fristen bleiben, abweichende Kategorie wird getrennt angelegt', () => {
  const quelle = leererBestand();
  const fremd = kat(quelle, 'Motorsäge');
  b.speichereKategorie(quelle, fremd.id, { ...fremd, pruefarten: [{ name: 'Sichtprüfung', intervallMonate: 3, checkliste: [] }] }, 'Test');
  b.legeArtikelAn(quelle, { kategorieId: fremd.id, nummer: 'MS-1', bezeichnung: 'Fremd' }, 'T');
  b.legeArtikelAn(quelle, { kategorieId: fremd.id, nummer: 'MS-2', startPruefungen: { [kat(quelle, 'Motorsäge').pruefarten[0].id]: '2026-01-15' } }, 'T');

  const d = leererBestand();
  b.legeArtikelAn(d, { kategorieId: kat(d, 'Motorsäge').id, nummer: 'ms-1', bezeichnung: 'Eigene' }, 'T');
  const eigene = structuredClone(kat(d, 'Motorsäge'));

  const r = importiere(d, quelle, 'T');
  assert.deepEqual([r.neu, r.vorhanden, r.kategorienNeu], [1, 1, ['Motorsäge (Import)']]);
  assert.deepEqual(kat(d, 'Motorsäge'), eigene);
  assert.equal(d.artikel.find(a => a.nummer === 'ms-1')!.bezeichnung, 'Eigene');
  assert.deepEqual(sicht(d).find(a => a.nummer === 'MS-2')!.fristen, [['Sichtprüfung', '2026-01-15', '2026-04-15']]);
});

test('Unbenutzte Vorlage übernimmt die Prüfungen aus der Datei', () => {
  const quelle = leererBestand();
  const k = kat(quelle, 'Feuerlöscher');
  b.speichereKategorie(quelle, k.id, { ...k, pruefarten: [{ name: 'Sichtprüfung', intervallMonate: 12, checkliste: [] }] }, 'Test');
  b.legeArtikelAn(quelle, { kategorieId: k.id, nummer: 'F-1' }, 'T');
  const d = leererBestand();
  assert.deepEqual(importiere(d, quelle, 'T').kategorienAngepasst, ['Feuerlöscher']);
  assert.deepEqual(kat(d, 'Feuerlöscher').pruefarten.map(p => [p.name, p.intervallMonate]), [['Sichtprüfung', 12]]);
});

test('Eine fremde Datei wird abgelehnt', () => {
  assert.throws(() => importiere(leererBestand(), { artikel: [] }, 'T'), /keine Sicherung/);
});

test('Importierte Prüfungen lassen sich löschen, hier eingetragene nicht', () => {
  const quelle = leererBestand();
  const k = kat(quelle, 'Strahlrohr / Armatur');
  const [art] = k.pruefarten;
  const pruefe = (d: Daten, artikelId: number, pruefartId: number, bestanden: boolean) =>
    b.pruefe(d, { auftraege: [{ artikelId, pruefartId }], datum: heute(), bestanden, pruefer: 'P', checklisten: { [pruefartId]: art.checkliste.map(() => bestanden) } }, 'T')[0];
  const a1 = b.legeArtikelAn(quelle, { kategorieId: k.id, nummer: 'R-1', startPruefungen: { [art.id]: heute() } }, 'T');
  const a2 = b.legeArtikelAn(quelle, { kategorieId: k.id, nummer: 'R-2' }, 'T');
  pruefe(quelle, a1.id, art.id, true);
  pruefe(quelle, a2.id, art.id, false);

  const d = leererBestand();
  importiere(d, quelle, 'T');
  const [gut, schlecht] = d.pruefungen;
  const hier = pruefe(d, gut.artikelId, gut.pruefartId, true);
  assert.deepEqual([...importierte(d)], [gut.id, schlecht.id]);
  assert.deepEqual([...importierte(quelle)], []);

  assert.throws(() => b.loescheImportierte(d, { ids: [gut.id] }, 'Admin'), /Grund/);
  assert.throws(() => b.loescheImportierte(structuredClone(d), { ids: [gut.id, hier.id], grund: 'x' }, 'Admin'), /nur stornieren/);
  d.artikel[0].sperre = { am: '2026-01-01T10:00:00.000Z', von: { konto: '', name: 'T' }, grund: 'Unfall' };
  assert.throws(() => b.loescheImportierte(d, { ids: [gut.id], grund: 'x' }, 'Admin'), /gesperrt/);
  d.artikel[0].sperre = null;

  b.stornierePruefung(d, hier.id, { grund: 'doppelt' }, 'T');
  b.stornierePruefung(d, gut.id, { grund: 'falsch' }, 'T');
  b.loescheImportierte(d, { ids: [gut.id, schlecht.id], grund: 'Falsche Datei', angabeEntfernen: true }, 'Admin');
  assert.deepEqual(d.pruefungen.map(p => p.id), [hier.id]);
  assert.deepEqual(d.artikel.map(a => [a.status, a.startPruefungen]), [['einsatzbereit', {}], ['einsatzbereit', {}]]);
  assert.deepEqual(artikelAnsichten(d, heute()).map(a => a.faelligkeiten[0].letzte), [null, null], 'gilt nicht mehr als geprüft');
  assert.deepEqual([d.maengel[0].behobenAm, d.maengel[0].pruefungId], [heute(), null]);
  assert.match(d.verlauf.find(v => v.text.startsWith('Importierte Prüfung gelöscht'))!.text, /auch unter „Zuletzt geprüft“ entfernt, Grund: Falsche Datei/);
  assert.deepEqual(b.pruefeDaten(structuredClone(d)), d);
});

test('Auch Importe von vor Version 1.14.0 werden erkannt, von Hand geht der Vermerk nicht', () => {
  const quelle = beispielBestand();
  const d = leererBestand();
  importiere(d, quelle, 'T');
  const alle = d.pruefungen.map(p => p.id);
  assert.ok(alle.length > 1);
  const a = d.artikel.find(x => x.id === d.pruefungen[0].artikelId)!;
  const [art] = d.kategorien.find(k => k.id === a.kategorieId)!.pruefarten;
  const auftrag = { auftraege: [{ artikelId: a.id, pruefartId: art.id }], datum: '2026-01-01', bestanden: true, checklisten: { [art.id]: art.checkliste.map(() => true) }, druck: 8 };
  assert.throws(() => b.pruefe(d, { ...auftrag, nachtragGrund: 'Aus einer Datei importiert' }, 'T'), /eigenen Worten/);
  b.pruefe(d, { ...auftrag, nachtragGrund: 'Papier' }, 'T');
  for (const p of d.pruefungen) Object.assign(p, { eingetragenAm: null, eingetragenVon: null, nachtragGrund: '' });
  assert.deepEqual([...importierte(d)], alle, 'die später eingetragene zählt nicht dazu');
});
