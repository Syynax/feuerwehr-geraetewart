import assert from 'node:assert/strict';
import test from 'node:test';
import type { Daten } from '../typen';
import { beispielBestand, leererBestand } from '../vorlagen';
import * as b from './bestand';
import { artikelAnsichten, artikelName, heute, kennzahlen, plusTage } from './fristen';

const kat = (d: Daten, name: string) => d.kategorien.find(k => k.name === name)!;

function mitSchlaeuchen(anzahl = 3) {
  const d = leererBestand();
  const lager = d.standorte[0].id;
  const ids = b.legeSerieAn(d, {
    kategorieId: kat(d, 'C-Druckschlauch').id, praefix: 'C', von: 1, anzahl, laenge: 15, standortId: lager,
  }, 'Test').map(a => a.id);
  const status = () => d.artikel.map(a => a.status);
  return { d, ids, lager, status };
}

test('Serie: fortlaufende Nummern, Überschneidung wird abgelehnt', () => {
  const { d } = mitSchlaeuchen(3);
  assert.deepEqual(d.artikel.map(a => a.nummer), ['C-001', 'C-002', 'C-003']);
  assert.throws(() => b.legeSerieAn(d, { kategorieId: d.artikel[0].kategorieId, praefix: 'C', von: 3, anzahl: 2 }, 'T'), /C-003 ist schon vergeben/);
});

test('Nummer und Barcode sind gegenseitig eindeutig', () => {
  const d = leererBestand();
  const kategorieId = kat(d, 'Sonstiges').id;
  b.legeArtikelAn(d, { kategorieId, nummer: 'G-1', barcode: '4711' }, 'T');
  assert.throws(() => b.legeArtikelAn(d, { kategorieId, nummer: '4711' }, 'T'), /vergeben/);
  assert.throws(() => b.legeArtikelAn(d, { kategorieId, nummer: 'G-2', barcode: 'g-1' }, 'T'), /ist schon vergeben/);
});

test('Ohne Nummer vergibt das Programm die nächste freie, auch bei Serien', () => {
  const d = leererBestand();
  const c = kat(d, 'C-Druckschlauch').id;
  assert.equal(b.legeArtikelAn(d, { kategorieId: c, nummer: 'C-007' }, 'T').nummer, 'C-007');
  b.legeArtikelAn(d, { kategorieId: kat(d, 'Sonstiges').id, nummer: 'X-1', barcode: 'c-009' }, 'T');
  assert.deepEqual(b.legeSerieAn(d, { kategorieId: c, anzahl: 3 }, 'T').map(a => a.nummer), ['C-008', 'C-010', 'C-011']);
  const ohneKuerzel = b.speichereKategorie(d, null, { name: 'Zelt', art: 'geraet', praefix: '', pruefarten: [] }).id;
  assert.equal(b.legeArtikelAn(d, { kategorieId: ohneKuerzel, nummer: '' }, 'T').nummer, 'ZEL-001');
});

test('Ausgeblendete Nummern: Gleichnamige unterscheidet der Barcode, sonst steht nur der Name da', () => {
  const d = leererBestand();
  const kategorieId = kat(d, 'Sonstiges').id;
  const lege = (nummer: string, bezeichnung: string, barcode = '') => b.legeArtikelAn(d, { kategorieId, nummer, bezeichnung, barcode }, 'T');
  const alle = [lege('S-1', 'Zelt', '4711'), lege('S-2', 'Zelt'), lege('S-3', 'Lampe', '4712')];
  assert.deepEqual(alle.map(a => artikelName(d, a)), ['Zelt (4711)', 'Zelt', 'Lampe']);
  assert.deepEqual(artikelAnsichten(d, heute()).map(a => a.kennung), ['4711', '', '']);
  assert.throws(() => b.nimmZurueck(d, { ids: [alle[2].id] }, 'T'), /Lampe ist nicht ausgegeben/);
  d.nummernZeigen = true;
  assert.deepEqual(alle.map(a => artikelName(d, a)), ['Zelt (S-1)', 'Zelt (S-2)', 'Lampe (S-3)']);
  assert.equal(b.pruefeDaten(JSON.parse(JSON.stringify(d))).nummernZeigen, true);
  const { nummernZeigen: _, ...alt } = JSON.parse(JSON.stringify(d));
  const geladen = b.pruefeDaten(alt);
  assert.equal(geladen.nummernZeigen, false);
  assert.deepEqual(geladen.artikel, d.artikel);
});

test('Schlauchpflege: kompletter Kreislauf mit Druckprüfung', () => {
  const { d, ids, lager, status } = mitSchlaeuchen(3);
  b.schlauchpflege(d, { schritt: 'schmutzig', ids }, 'T');
  assert.deepEqual(status(), ['schmutzig', 'schmutzig', 'schmutzig']);

  b.schlauchpflege(d, { schritt: 'gewaschen', ids, durchgefallen: [ids[2]], datum: heute(), druck: 12, pruefer: 'P' }, 'T');
  assert.deepEqual(status(), ['trocknet', 'trocknet', 'defekt']);
  assert.deepEqual(d.pruefungen.map(p => [p.bestanden, p.druck]), [[true, 12], [true, 12], [false, 12]]);
  assert.equal(d.maengel.length, 1);

  b.schlauchpflege(d, { schritt: 'einlagern', ids: ids.slice(0, 2), standortId: lager }, 'T');
  assert.deepEqual(status(), ['einsatzbereit', 'einsatzbereit', 'defekt']);

  b.behebeMangel(d, d.maengel[0].id, { massnahme: 'Neu eingebunden' }, 'T');
  assert.equal(status()[2], 'einsatzbereit');
});

test('Schlauchpflege: Schritte lassen sich nicht überspringen', () => {
  const { d, ids } = mitSchlaeuchen(1);
  assert.throws(() => b.schlauchpflege(d, { schritt: 'einlagern', ids }, 'T'), /passt nicht/);
  assert.throws(() => b.schlauchpflege(d, { schritt: 'gewaschen', ids, datum: heute() }, 'T'), /passt nicht/);
});

test('Durchgefallener Schlauch wird auch ohne passende Prüfart defekt', () => {
  const { d, ids, status } = mitSchlaeuchen(1);
  const k = kat(d, 'C-Druckschlauch');
  b.speichereKategorie(d, k.id, { ...k, pruefarten: [] });
  b.schlauchpflege(d, { schritt: 'schmutzig', ids }, 'T');
  b.schlauchpflege(d, { schritt: 'gewaschen', ids, durchgefallen: ids, datum: heute() }, 'T');
  assert.deepEqual(status(), ['defekt']);
  assert.equal(d.maengel.length, 1);
});

test('Checkliste: offener Punkt verhindert "bestanden" und landet im Mangel', () => {
  const d = leererBestand();
  const k = kat(d, 'Motorsäge');
  const [p] = k.pruefarten;
  const a = b.legeArtikelAn(d, { kategorieId: k.id, nummer: 'MS-1' }, 'T');
  const haken = p.checkliste.map((_, i) => i !== 0);
  const eintrag = { auftraege: [{ artikelId: a.id, pruefartId: p.id }], datum: heute() };
  assert.throws(() => b.pruefe(d, { ...eintrag, bestanden: true }, 'T'), /Checkliste/);
  assert.throws(() => b.pruefe(d, { ...eintrag, bestanden: true, checklisten: { [p.id]: haken } }, 'T'), /nicht bestanden sein/);
  assert.equal(d.pruefungen.length, 0);

  b.pruefe(d, { ...eintrag, bestanden: false, checklisten: { [p.id]: haken } }, 'T');
  assert.equal(a.status, 'defekt');
  assert.match(d.maengel[0].beschreibung, new RegExp(p.checkliste[0]));
});

test('Erst der letzte behobene Mangel macht wieder einsatzbereit', () => {
  const { d, ids, status } = mitSchlaeuchen(1);
  const eins = b.meldeMangel(d, { artikelId: ids[0], beschreibung: 'Loch' }, 'T');
  const zwei = b.meldeMangel(d, { artikelId: ids[0], beschreibung: 'Kupplung' }, 'T');
  b.behebeMangel(d, eins.id, {}, 'T');
  assert.deepEqual(status(), ['defekt']);
  b.behebeMangel(d, zwei.id, {}, 'T');
  assert.deepEqual(status(), ['einsatzbereit']);
});

test('Ausgabe: nicht doppelt, nicht defekt, Rückgabe überfällig zählt', () => {
  const { d, ids } = mitSchlaeuchen(2);
  b.gebeAus(d, { ids: [ids[0]], an: 'Anna', rueckgabeBis: heute() }, 'T');
  assert.throws(() => b.gebeAus(d, { ids: [ids[0]], an: 'Ben' }, 'T'), /schon an Anna/);
  b.meldeMangel(d, { artikelId: ids[1], beschreibung: 'Loch' }, 'T');
  assert.throws(() => b.gebeAus(d, { ids: [ids[1]], an: 'Ben' }, 'T'), /nicht einsatzbereit/);

  const morgen = plusTage(heute(), 1);
  assert.equal(kennzahlen(artikelAnsichten(d, morgen), d.material, morgen).rueckgabe, 1);
  b.nimmZurueck(d, { ids: [ids[0]] }, 'T');
  assert.equal(d.artikel[0].ausgabe, null);
});

test('Material: kein negativer Bestand, keine Rundungsreste', () => {
  const d = leererBestand();
  const m = b.speichereMaterial(d, null, { name: 'Öl', bestand: 0.3, mindestbestand: 0.2 });
  b.bucheMaterial(d, m.id, { menge: -0.1 }, 'T');
  assert.equal(m.bestand, 0.2);
  assert.equal(kennzahlen([], d.material, heute()).material, 0);
  assert.throws(() => b.bucheMaterial(d, m.id, { menge: -1 }, 'T'), /nur noch/);
});

test('Reservierung: Überschneidung abgelehnt, direkt anschliessend erlaubt', () => {
  const d = leererBestand();
  const mtw = b.speichereStandort(d, null, { name: 'MTW', art: 'fahrzeug' }).id;
  b.reserviere(d, { standortId: mtw, von: '2026-05-01T10:00', bis: '2026-05-01T12:00', zweck: 'A' }, 'T');
  b.reserviere(d, { standortId: mtw, von: '2026-05-01T12:00', bis: '2026-05-01T13:00', zweck: 'B' }, 'T');
  assert.throws(() => b.reserviere(d, { standortId: mtw, von: '2026-05-01T11:59', bis: '2026-05-01T12:01', zweck: 'C' }, 'T'), /schon reserviert/);
});

test('Belegte Standorte und Kategorien lassen sich nicht löschen', () => {
  const { d, lager } = mitSchlaeuchen(1);
  assert.throws(() => b.loescheStandort(d, lager), /zuerst umlagern/);
  assert.throws(() => b.loescheKategorie(d, d.artikel[0].kategorieId), /noch 1 Artikel/);
});

test('Sicherung: Beispielbestand übersteht Ausfuhr und Einfuhr unverändert', () => {
  const d = beispielBestand();
  assert.deepEqual(b.pruefeDaten(JSON.parse(JSON.stringify(d))), d);
});

test('Sicherung: kaputte Verweise und doppelte IDs werden abgelehnt', () => {
  const kopie = () => JSON.parse(JSON.stringify(beispielBestand())) as Daten;
  const a = kopie(); a.artikel[0].kategorieId = 999999;
  assert.throws(() => b.pruefeDaten(a), /Kategorie fehlt/);
  const c = kopie(); c.artikel[1].id = c.artikel[0].id;
  assert.throws(() => b.pruefeDaten(c), /doppelt/);
  assert.throws(() => b.pruefeDaten({ sorten: [] }), /keine Sicherung/);
});
