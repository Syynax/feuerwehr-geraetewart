import assert from 'node:assert/strict';
import test from 'node:test';
import type { Daten } from '../typen';
import { beispielBestand, leererBestand } from '../vorlagen';
import * as b from './bestand';
import { importiere } from './importieren';
import { stueckzahl } from './nummern';
import { angabeAusFalscher, artikelAnsichten, artikelName, heute, kennzahlen, plusTage, letztePruefung, faelligkeiten } from './fristen';

const kat = (d: Daten, name: string) => d.kategorien.find(k => k.name === name)!;

function mitSchlaeuchen(anzahl = 3) {
  const d = leererBestand();
  const lager = d.standorte[0].id;
  const ids = b.legeSerieAn(d, {
    kategorieId: kat(d, 'A-Saugschlauch').id, praefix: 'C', von: 1, anzahl, laenge: 15, standortId: lager,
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
  const c = kat(d, 'A-Saugschlauch').id;
  assert.equal(b.legeArtikelAn(d, { kategorieId: c, nummer: 'A-007' }, 'T').nummer, 'A-007');
  b.legeArtikelAn(d, { kategorieId: kat(d, 'Sonstiges').id, nummer: 'X-1', barcode: 'a-009' }, 'T');
  assert.deepEqual(b.legeSerieAn(d, { kategorieId: c, anzahl: 3 }, 'T').map(a => a.nummer), ['A-008', 'A-010', 'A-011']);
  const ohneKuerzel = b.speichereKategorie(d, null, { name: 'Zelt', art: 'geraet', praefix: '', pruefarten: [] }, 'Test').id;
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

function mitGeraet() {
  const d = leererBestand();
  const k = kat(d, 'Strahlrohr / Armatur');
  const art = k.pruefarten[0];
  const a = b.legeArtikelAn(d, { kategorieId: k.id, bezeichnung: 'Rohr', startPruefungen: { [art.id]: plusTage(heute(), -40) } }, 'T');
  const pruefe = (bestanden: boolean, datum = heute()) =>
    b.pruefe(d, { auftraege: [{ artikelId: a.id, pruefartId: art.id }], datum, bestanden, pruefer: 'P', checklisten: { [art.id]: art.checkliste.map(() => bestanden) } }, 'T')[0];
  const behebe = () => d.maengel.filter(m => !m.behobenAm).forEach(m => b.behebeMangel(d, m.id, {}, 'T'));
  return { d, k, art, a, pruefe, behebe };
}

const druckAuftrag = (d: Daten, ids: number[]) => ids.map(artikelId => ({ artikelId, pruefartId: kat(d, 'A-Saugschlauch').pruefarten[0].id }));

test('Aus der alten Schlauchpflege: Nichts wird von selbst einsatzbereit, freigeben muss jemand', () => {
  const { d, ids, status } = mitSchlaeuchen(5);
  d.artikel[0].status = 'schmutzig';
  d.artikel[1].status = 'trocknet';
  Object.assign(d.artikel[2], { status: 'defekt', pflegeOffen: 'schmutzig' });
  d.artikel[3].status = 'schmutzig';
  b.pruefe(d, { auftraege: druckAuftrag(d, [ids[3]]), datum: heute(), bestanden: false }, 'T');
  // Der Stand übersteht Speichern und Laden, auch aus einer alten Sicherung.
  assert.deepEqual(b.pruefeDaten(JSON.parse(JSON.stringify(d))), d);
  b.behebeMangel(d, d.maengel[0].id, {}, 'T');
  assert.equal(status()[3], 'defekt', 'repariert heißt noch nicht geprüft');
  b.mustereAus(d, { ids: [ids[1]] }, 'T');
  b.reaktiviere(d, ids[1], 'T');
  b.meldeMangel(d, { artikelId: ids[2], beschreibung: 'Kupplung' }, 'T');
  b.behebeMangel(d, d.maengel.at(-1)!.id, {}, 'T');
  b.pruefe(d, { auftraege: druckAuftrag(d, [ids[3]]), datum: heute(), druck: 12, bestanden: true }, 'T');
  assert.deepEqual(status(), ['schmutzig', 'trocknet', 'schmutzig', 'schmutzig', 'einsatzbereit']);

  assert.throws(() => b.gebeSchlaeucheFrei(d, { ids: [ids[4]] }, 'T'), /muss nicht freigegeben/);
  b.gebeSchlaeucheFrei(d, { ids: ids.slice(0, 4) }, 'T');
  assert.ok(status().every(x => x === 'einsatzbereit'));
  assert.equal(d.verlauf.filter(v => v.text.startsWith('Einsatzbereit gemeldet')).length, 4);

  // Früher stand ein durchgefallener, reparierter Schlauch wieder auf „Schmutzig“.
  b.pruefe(d, { auftraege: druckAuftrag(d, [ids[0]]), datum: heute(), bestanden: false }, 'T');
  b.behebeMangel(d, d.maengel.at(-1)!.id, {}, 'T');
  d.artikel[0].status = 'schmutzig';
  assert.throws(() => b.gebeSchlaeucheFrei(d, { ids: [ids[0]] }, 'T'), /erst neu prüfen/);
});

test('Storniert zählt auch dann nicht mehr, wenn das Datum zusätzlich unter „Zuletzt geprüft“ steht', () => {
  const { d, a, pruefe } = mitGeraet();
  const [p] = d.kategorien.find(k => k.id === a.kategorieId)!.pruefarten;
  const tag = plusTage(heute(), -3);
  const letzte = (x: Daten) => letztePruefung(x.artikel[0], p.id, x.pruefungen);
  const falsch = (x: Daten) => angabeAusFalscher(x.artikel[0], p.id, x.pruefungen);
  a.startPruefungen = { [p.id]: tag };
  pruefe(true, tag);
  const id = d.pruefungen[0].id;
  assert.equal(falsch(d), null, 'solange die Prüfung gilt, ist alles in Ordnung');

  const nur = structuredClone(d);
  b.stornierePruefung(nur, id, { grund: 'Fehler' }, 'T');
  assert.deepEqual([letzte(nur), falsch(nur)], [tag, tag], 'die Akte weist darauf hin');

  const beides = structuredClone(d);
  b.stornierePruefung(beides, id, { grund: 'Fehler', angabeEntfernen: true }, 'T');
  assert.deepEqual([letzte(beides), falsch(beides), beides.artikel[0].startPruefungen], [null, null, {}]);
  assert.match(beides.verlauf.at(-1)!.text, /auch unter „Zuletzt geprüft“ entfernt/);

  // Eine ältere Angabe von der Prüfkarte bleibt.
  const aelter = structuredClone(d);
  aelter.artikel[0].startPruefungen = { [p.id]: plusTage(tag, -300) };
  b.stornierePruefung(aelter, id, { grund: 'Fehler', angabeEntfernen: true }, 'T');
  assert.deepEqual([letzte(aelter), falsch(aelter)], [plusTage(tag, -300), null]);

  const berichtigt = structuredClone(d);
  b.aenderePruefung(berichtigt, id, { ...berichtigt.pruefungen[0], datum: plusTage(tag, -1), grund: 'Tag' }, 'T');
  assert.equal(falsch(berichtigt), tag);
});

test('Durchgefallenes Gerät geht erst nach bestandener Prüfung wieder in Dienst', () => {
  const { d, a, pruefe, behebe } = mitGeraet();
  pruefe(false);
  behebe();
  assert.equal(a.status, 'defekt');
  assert.equal(kennzahlen(artikelAnsichten(d, heute()), [], heute()).ueberfaellig, 1);
  assert.throws(() => b.gebeAus(d, { ids: [a.id], an: 'Max' }, 'T'), /nicht einsatzbereit/);
  pruefe(true, plusTage(heute(), -1));
  assert.equal(a.status, 'defekt', 'eine Prüfung von vorher zählt nicht');
  const gut = pruefe(true);
  assert.equal(a.status, 'einsatzbereit');
  b.stornierePruefung(d, gut.id, { grund: 'Tippfehler' }, 'T');
  assert.equal(a.status, 'defekt', 'ohne die Nachprüfung muss es wieder heraus');
  // Erst geprüft, dann den Mangel abgehakt, geht genauso.
  pruefe(false);
  pruefe(true);
  assert.equal(a.status, 'defekt');
  behebe();
  assert.equal(a.status, 'einsatzbereit');
});

test('Falsch eingetragene Prüfung stornieren räumt Mangel und Status mit auf, fremde Mängel nicht', () => {
  const { d, a, pruefe } = mitGeraet();
  b.stornierePruefung(d, pruefe(false).id, { grund: 'Tippfehler' }, 'T');
  assert.deepEqual([a.status, d.maengel[0].behobenAm, d.maengel.length], ['einsatzbereit', heute(), 1]);
  // Eintrag aus einer Version, die den Zusammenhang noch nicht gespeichert hat.
  const alt = pruefe(false);
  d.maengel.at(-1)!.pruefungId = null;
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Beule' }, 'T');
  b.stornierePruefung(d, alt.id, { grund: 'Tippfehler' }, 'T');
  assert.deepEqual([a.status, d.maengel.filter(m => !m.behobenAm).map(m => m.beschreibung)], ['defekt', ['Beule']]);
});

test('Fällt die Prüfung ganz weg, bleibt nichts für immer defekt', () => {
  const { d, k, a, pruefe, behebe } = mitGeraet();
  pruefe(false);
  behebe();
  b.speichereKategorie(d, k.id, { ...k, pruefarten: [] }, 'Test');
  assert.equal(a.status, 'einsatzbereit');
});

test('Storniertes bleibt stehen, zählt aber nirgends', () => {
  const { d, k, art, a, pruefe } = mitGeraet();
  const vorher = letztePruefung(a, art.id, d.pruefungen);
  const p = pruefe(true);
  assert.equal(letztePruefung(a, art.id, d.pruefungen), heute());
  assert.throws(() => b.stornierePruefung(d, p.id, {}, 'T'), /Grund fehlt/);
  b.stornierePruefung(d, p.id, { grund: 'Falsches Gerät' }, 'Kim', 'ha:kim');
  assert.equal(letztePruefung(a, art.id, d.pruefungen), vorher);
  assert.deepEqual([d.pruefungen.length, p.storniert!.grund, p.storniert!.von], [1, 'Falsches Gerät', { konto: 'ha:kim', name: 'Kim' }]);
  assert.throws(() => b.stornierePruefung(d, p.id, { grund: 'x' }, 'T'), /schon storniert/);
  assert.throws(() => b.aenderePruefung(d, p.id, { datum: heute(), pruefer: 'Z', grund: 'x' }, 'T'), /schon storniert/);
  // Eine stornierte durchgefallene hält nichts mehr auf.
  assert.equal(faelligkeiten(a, k, d.pruefungen, heute())[0].nachpruefung, false);
  assert.deepEqual(b.pruefeDaten(JSON.parse(JSON.stringify(d))), d);
});

test('Berichtigen behält jede frühere Fassung', () => {
  const { d, a, pruefe } = mitGeraet();
  const p = pruefe(true);
  assert.throws(() => b.aenderePruefung(d, p.id, { datum: p.datum, pruefer: 'Q' }, 'T'), /Grund fehlt/);
  b.aenderePruefung(d, p.id, { datum: p.datum, pruefer: 'P' }, 'T');
  assert.equal(p.fassungen.length, 0, 'ohne Änderung keine Fassung und kein Grund nötig');
  b.aenderePruefung(d, p.id, { datum: p.datum, pruefer: 'Q', grund: 'Name' }, 'T');
  b.aenderePruefung(d, p.id, { datum: plusTage(heute(), -60), pruefer: 'Q', prueferFirma: 'Prüf GmbH', grund: 'Datum' }, 'T');
  assert.deepEqual(p.fassungen.map(f => [f.grund, f.alt]), [['Name', { pruefer: 'P' }], ['Datum', { datum: heute(), prueferFirma: '' }]]);
  const m = b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Bäule' }, 'T');
  assert.throws(() => b.aendereMangel(d, m.id, { beschreibung: 'Beule' }, 'T'), /Grund fehlt/);
  b.aendereMangel(d, m.id, { beschreibung: 'Beule', grund: 'Tippfehler' }, 'T');
  assert.deepEqual(m.fassungen[0].alt, { beschreibung: 'Bäule' });
  assert.deepEqual(b.pruefeDaten(JSON.parse(JSON.stringify(d))), d);
});

test('Eingetragen von und am setzt das Programm, Nachträge brauchen einen Grund', () => {
  const { d, art, a, pruefe } = mitGeraet();
  const auftrag = { auftraege: [{ artikelId: a.id, pruefartId: art.id }], bestanden: true, pruefer: 'Extern', prueferKonto: 'ha:x', eingetragenAm: '2000-01-01T00:00:00Z', eingetragenVon: { konto: 'ha:x', name: 'X' } };
  assert.equal(pruefe(true, plusTage(heute(), -14)).nachtragGrund, '');
  assert.throws(() => pruefe(true, plusTage(heute(), -15)), /mehr als 14 Tage zurück/);
  const [p] = b.pruefe(d, { ...auftrag, datum: plusTage(heute(), -400), nachtragGrund: 'von Papier übertragen', prueferFirma: 'Prüf GmbH' }, 'Kim', 'ha:kim');
  assert.deepEqual([p.eingetragenVon, p.eingetragenAm!.slice(0, 4) !== '2000', p.nachtragGrund], [{ konto: 'ha:kim', name: 'Kim' }, true, 'von Papier übertragen']);
  assert.equal(p.prueferKonto, '', 'mit Firma ist es niemand aus der eigenen Wehr');
  assert.equal(p.grundlage, 'DGUV Grundsatz 305-002');
  assert.equal(b.pruefe(d, { ...auftrag, datum: heute() }, 'Kim')[0].prueferKonto, 'ha:x');
});

test('Bestandene Druckprüfung nur mit Prüfdruck', () => {
  const { d, ids } = mitSchlaeuchen(2);
  const auftrag = { auftraege: druckAuftrag(d, ids), datum: heute() };
  assert.throws(() => b.pruefe(structuredClone(d), { ...auftrag, bestanden: true }, 'T'), /Prüfdruck/);
  b.pruefe(d, { ...auftrag, bestanden: false }, 'T');
  assert.equal(d.pruefungen.length, 2, 'ein geplatzter Schlauch hat keinen');
});

test('Löschen geht nur, solange es nichts nachzuweisen gibt', () => {
  const { d, a, pruefe } = mitGeraet();
  const kopie = () => structuredClone(d);
  const mitAusgabe = kopie();
  b.gebeAus(mitAusgabe, { ids: [a.id], an: 'Kim' }, 'T');
  b.nimmZurueck(mitAusgabe, { ids: [a.id] }, 'T');
  assert.throws(() => b.loescheArtikel(mitAusgabe, a.id), /Ausgabe/);
  const mitMangel = kopie();
  b.meldeMangel(mitMangel, { artikelId: a.id, beschreibung: 'Riss' }, 'T');
  assert.throws(() => b.loescheArtikel(mitMangel, a.id), /Mängel/);
  const ohne = kopie();
  b.loescheArtikel(ohne, a.id);
  assert.equal(ohne.artikel.length, 0);
  b.stornierePruefung(d, pruefe(true).id, { grund: 'x' }, 'T');
  assert.throws(() => b.loescheArtikel(d, a.id), /Prüfungen/, 'auch storniert ist ein Nachweis');
});

test('Ein Bestand aus 1.13.0 lädt, ohne dass sich etwas daran ändert', () => {
  const { d, a, pruefe } = mitGeraet();
  pruefe(false);
  const alt = JSON.parse(JSON.stringify(d));
  for (const p of alt.pruefungen) for (const f of ['prueferKonto', 'prueferFirma', 'grundlage', 'eingetragenAm', 'eingetragenVon', 'nachtragGrund', 'storniert', 'fassungen']) delete p[f];
  for (const m of alt.maengel) for (const f of ['bildSummen', 'ausgeblendet', 'eingetragenAm', 'eingetragenVon', 'behobenEingetragenVon', 'fassungen']) delete m[f];
  for (const k of alt.kategorien) for (const p of k.pruefarten) delete p.grundlage;
  const neu = b.pruefeDaten(alt);
  assert.deepEqual(artikelAnsichten(neu, heute()), artikelAnsichten(d, heute()));
  assert.deepEqual([neu.pruefungen[0].eingetragenAm, neu.pruefungen[0].grundlage, neu.maengel[0].eingetragenVon], [null, '', null], 'nichts dazuerfunden');
  assert.deepEqual(['Sicht-, Druck- und Saugprüfung', 'Hauptuntersuchung', 'Elektrische Prüfung'].map(n => neu.kategorien.flatMap(k => k.pruefarten).find(p => p.name === n)!.grundlage), ['DGUV Grundsatz 305-002', '', '']);
  assert.equal(neu.artikel[0].id, a.id);
});

test('Berichtigen: Prüfung, Mangel und Reservierung', () => {
  const { d, a, pruefe } = mitGeraet();
  const p = pruefe(true);
  b.aenderePruefung(d, p.id, { datum: plusTage(heute(), -3), pruefer: 'Q', druck: null, bemerkung: 'neu', bestanden: false, grund: 'Tippfehler' }, 'T');
  assert.deepEqual([p.datum, p.pruefer, p.bemerkung, p.bestanden], [plusTage(heute(), -3), 'Q', 'neu', true]);
  assert.match(d.verlauf.at(-1)!.text, /Prüfer Q statt P/);
  assert.throws(() => b.aenderePruefung(d, p.id, { datum: plusTage(heute(), 1), pruefer: 'Q' }, 'T'), /Zukunft/);
  const m = b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Bäule' }, 'T');
  b.aendereMangel(d, m.id, { beschreibung: 'Beule', massnahme: 'egal', grund: 'Tippfehler' }, 'T');
  assert.deepEqual([m.beschreibung, m.massnahme], ['Beule', '']);
  assert.match(d.verlauf.at(-1)!.text, /Bäule/);

  const lf = b.speichereStandort(d, null, { name: 'LF', art: 'fahrzeug' }).id;
  const r = (von: string, bis: string) => ({ standortId: lf, von: `2027-01-01T${von}`, bis: `2027-01-01T${bis}`, zweck: 'Übung', wer: 'Kai' });
  const eins = b.reserviere(d, r('10:00', '12:00'), 'T', 'ha:1');
  b.reserviere(d, r('12:00', '14:00'), 'T');
  b.aendereReservierung(d, eins.id, r('09:00', '11:00'), 'Chefin');
  assert.deepEqual([eins.von, eins.wer, eins.angelegtVon], ['2027-01-01T09:00', 'Kai', 'ha:1']);
  assert.throws(() => b.aendereReservierung(d, eins.id, r('09:00', '13:00'), 'T'), /schon reserviert/);
});

test('Zwei bearbeiten dasselbe: Unberührtes bleibt, echte Überschneidung wird abgelehnt', () => {
  const { d, a, k, art } = mitGeraet();
  const [eins, zwei] = ['HLF', 'LF'].map(name => b.speichereStandort(d, null, { name, art: 'fahrzeug' }).id);
  const vorher = structuredClone(artikelAnsichten(d, heute())[0]);
  const formular = (mehr: object) => ({ ...vorher, pruefplan: undefined, startPruefungen: undefined, ...mehr, vorher });
  b.lagereUm(d, { ids: [a.id], standortId: eins, fach: 'G1' }, 'T');
  b.aendereFristen(d, a.id, { pruefplan: [{ id: art.id, intervallMonate: 6 }] }, 'T');
  b.aendereArtikel(d, a.id, formular({ bemerkung: 'neu' }), 'T');
  assert.deepEqual([a.standortId, a.fach, a.bemerkung, a.fristen[art.id].intervallMonate], [eins, 'G1', 'neu', 6]);
  assert.throws(() => b.aendereArtikel(d, a.id, formular({ standortId: zwei }), 'T'), /Standort wurde inzwischen/);
  assert.throws(() => b.aendereArtikel(d, a.id, formular({ fach: 'G5' }), 'T'), /inzwischen/, 'das Fach gehört zum Standort');
  assert.throws(() => b.aendereFristen(d, a.id, { pruefplan: [{ id: art.id, intervallMonate: 3 }], vorher }, 'T'), /Fristen wurde inzwischen/);
  // Beide dasselbe eingetragen: kein Streit. Alte Seiten ohne `vorher` gehen wie bisher.
  b.aendereArtikel(d, a.id, formular({ standortId: eins, fach: 'G1' }), 'T');
  b.aendereArtikel(d, a.id, { ...formular({ standortId: zwei }), vorher: undefined }, 'T');
  assert.equal(a.standortId, zwei);

  const alt = structuredClone(k);
  b.speichereKategorie(d, k.id, { ...alt, maxAlterJahre: 10, vorher: alt }, 'Test');
  b.speichereKategorie(d, k.id, { ...alt, name: 'Rohre', vorher: alt }, 'Test');
  assert.deepEqual([k.name, k.maxAlterJahre], ['Rohre', 10]);
});


test('Kann keinen Barcode haben: vorhandener fällt weg, neuer wird abgelehnt, alte Daten dürfen weiter', () => {
  const d = leererBestand();
  const kategorieId = kat(d, 'Sonstiges').id;
  const a = b.legeArtikelAn(d, { kategorieId, bezeichnung: 'Seil', barcode: '4711' }, 'T');
  assert.equal(a.barcodeMoeglich, true);
  const vorher = structuredClone(a);
  b.aendereArtikel(d, a.id, { ...vorher, barcodeMoeglich: false, vorher }, 'T');
  assert.deepEqual([a.barcode, a.weitereBarcodes, a.barcodeMoeglich], ['', [], false]);
  assert.match(d.verlauf.at(-1)!.text, /Barcode/);
  assert.throws(() => b.lerneBarcodeAn(d, a.id, { barcode: '4712' }, 'T'), /kann keinen Barcode/);
  // Zwei gleichzeitig: Wer noch einen Barcode einträgt, erfährt davon.
  assert.throws(() => b.aendereArtikel(d, a.id, { ...vorher, barcode: '4712', vorher }, 'T'), /inzwischen/);
  // Eine Seite von vor dem Update schickt das Häkchen nicht mit und ändert es nicht.
  const { barcodeMoeglich: _, ...alteSeite } = structuredClone(a);
  b.aendereArtikel(d, a.id, { ...alteSeite, fach: 'G1' }, 'T');
  assert.equal(a.barcodeMoeglich, false);
  assert.equal(b.legeSerieAn(d, { kategorieId, anzahl: 2, barcodeMoeglich: false }, 'T').every(x => !x.barcodeMoeglich), true);
  const e = JSON.parse(JSON.stringify(d));
  assert.deepEqual(b.pruefeDaten(e), d);
  delete e.artikel[0].barcodeMoeglich;
  assert.equal(b.pruefeDaten(e).artikel[0].barcodeMoeglich, true);
});

test('Ausgeben abgeschaltet: nichts Neues, Ausgegebenes kommt zurück, alte Daten behalten die Funktion', () => {
  const d = leererBestand();
  const [eins, zwei] = [1, 2].map(() => b.legeArtikelAn(d, { kategorieId: kat(d, 'Sonstiges').id }, 'T').id);
  b.gebeAus(d, { ids: [eins], an: 'Max' }, 'T');
  d.ausgabeZeigen = false;
  assert.throws(() => b.gebeAus(d, { ids: [zwei], an: 'Max' }, 'T'), /abgeschaltet/);
  const { ausgabeZeigen: _, ...alt } = JSON.parse(JSON.stringify(d));
  assert.deepEqual([b.pruefeDaten(JSON.parse(JSON.stringify(d))).ausgabeZeigen, b.pruefeDaten(alt).ausgabeZeigen], [false, true]);
  b.nimmZurueck(d, { ids: [eins] }, 'T');
  assert.equal(d.artikel[0].ausgabe, null);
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

test('Mehrere Barcodes: bearbeiten, eindeutig bleiben, Sicherung und Import', () => {
  const d = leererBestand();
  const kategorieId = kat(d, 'Sonstiges').id;
  const a = b.legeArtikelAn(d, { kategorieId, nummer: 'G-1', bezeichnung: '2x Schlüssel', barcode: ' ', weitereBarcodes: ['A1', 'a1', '', 'A2'] }, 'T');
  assert.deepEqual([a.barcode, a.weitereBarcodes], ['A1', ['A2']], 'ohne Lücken und Doppelte');
  assert.throws(() => b.legeArtikelAn(d, { kategorieId, nummer: 'a2' }, 'T'), /Nummer a2 ist schon vergeben/);
  assert.throws(() => b.legeArtikelAn(d, { kategorieId, nummer: 'G-2', barcode: 'B1', weitereBarcodes: ['g-1'] }, 'T'), /Barcode g-1 ist schon vergeben/);
  assert.throws(() => b.legeArtikelAn(d, { kategorieId, nummer: 'G-2', weitereBarcodes: Array.from({ length: 21 }, (_, i) => `Z${i}`) }, 'T'), /Höchstens 20/);
  // Eine noch offene Seite von vorher kennt das Feld nicht und darf nichts löschen.
  b.aendereArtikel(d, a.id, { kategorieId, nummer: 'G-1', bezeichnung: '2x Schlüssel', barcode: 'A1' }, 'T');
  assert.deepEqual(a.weitereBarcodes, ['A2']);
  b.aendereArtikel(d, a.id, { kategorieId, nummer: 'G-1', bezeichnung: '2x Schlüssel', barcode: '', weitereBarcodes: ['A2', 'A3'] }, 'T');
  assert.deepEqual([a.barcode, a.weitereBarcodes], ['A2', ['A3']]);

  const kopie = JSON.parse(JSON.stringify(d));
  assert.deepEqual(b.pruefeDaten(kopie).artikel, d.artikel);
  const { weitereBarcodes: _, ...alt } = kopie.artikel[0];
  assert.deepEqual(b.pruefeDaten({ ...kopie, artikel: [alt] }).artikel[0].weitereBarcodes, [], 'alte Sicherung');
  const doppelt = { ...kopie, artikel: [kopie.artikel[0], { ...kopie.artikel[0], id: 900, nummer: 'G-9', barcode: 'x', weitereBarcodes: ['a3'] }] };
  assert.throws(() => b.pruefeDaten(doppelt), /kommt doppelt vor/);
  const quelle = { ...kopie, artikel: [{ ...kopie.artikel[0], nummer: 'NEU', barcode: 'neu', weitereBarcodes: ['A3'] }] };
  assert.deepEqual([importiere(d, quelle, 'T').vorhanden, d.artikel.length], [1, 1], 'der zweite Barcode ist schon da');
});

test('Stückzahl aus dem Namen', () => {
  const faelle: [string, number][] = [['2x Kupplungsschlüssel', 2], ['2 x Funkgerät', 2], ['3× Leine', 3], ['2X 15 m Leine', 2], ['Schlüssel', 1], ['1x Axt', 1], ['20x Schelle', 1], ['4x4 Fahrzeug', 1], ['2XL Jacke', 1], ['2xLeine', 2], ['Leine 2x', 1]];
  for (const [name, n] of faelle) assert.equal(stueckzahl(name), n, name);
});

test('Fristen je Gerät: eigener Abstand, eigener Termin, zusätzliche Prüfungen', () => {
  const d = leererBestand();
  const k = kat(d, 'Motorsäge');
  const fest = k.pruefarten.find(p => p.intervallMonate === 12)!;
  const vor = (tage: number) => plusTage(heute(), -tage);
  const eins = b.legeArtikelAn(d, { kategorieId: k.id, bezeichnung: 'Säge', pruefplan: [
    { id: fest.id, zuletzt: vor(100) },
    { id: null, name: 'Kette schärfen', intervallMonate: 3, zuletzt: vor(100), checkliste: ['scharf', ''] },
    { id: null, name: 'Bremse', intervallMonate: 24 },
  ] }, 'T');
  const zwei = b.legeArtikelAn(d, { kategorieId: k.id, bezeichnung: 'Andere', startPruefungen: { [fest.id]: vor(100) } }, 'T');
  const frist = (id: number, name: string) => artikelAnsichten(d, heute()).find(a => a.id === id)!.faelligkeiten.find(f => f.name === name)!;
  const eintraege = (mehr: Record<string, object> = {}) => [
    { id: fest.id, zuletzt: vor(100), ...mehr[fest.name] },
    ...eins.eigenePruefarten.map(p => ({ ...p, zuletzt: eins.startPruefungen[p.id] ?? null, ...mehr[p.name] })),
  ];
  const aendere = (pruefplan: unknown[]) => b.aendereFristen(d, eins.id, { pruefplan }, 'T');
  assert.deepEqual([frist(eins.id, 'Kette schärfen').dringlichkeit, frist(eins.id, 'Bremse').dringlichkeit, frist(eins.id, fest.name).dringlichkeit], ['ueberfaellig', 'ueberfaellig', 'ok']);
  assert.equal(artikelAnsichten(d, heute()).find(a => a.id === zwei.id)!.faelligkeiten.length, k.pruefarten.length, 'andere Geräte bleiben, wie sie sind');

  aendere(eintraege({ [fest.name]: { intervallMonate: 3 } }));
  assert.equal(frist(eins.id, fest.name).dringlichkeit, 'ueberfaellig');
  assert.equal(frist(zwei.id, fest.name).dringlichkeit, 'ok');
  assert.match(d.verlauf.at(-1)!.text, /alle 3 Monate statt alle 12 Monate/);

  // Von Hand gesetzt: gilt, bis neu bestanden ist – und wieder, wenn der Eintrag ein Versehen war.
  aendere(eintraege({ [fest.name]: { termin: plusTage(heute(), 10) } }));
  assert.deepEqual([frist(eins.id, fest.name).naechste, frist(eins.id, fest.name).dringlichkeit, frist(eins.id, fest.name).vonHand], [plusTage(heute(), 10), 'bald', true]);
  const pruefe = (bestanden: boolean) => b.pruefe(d, { auftraege: [{ artikelId: eins.id, pruefartId: fest.id }], datum: heute(), bestanden, pruefer: 'T', checklisten: { [fest.id]: fest.checkliste.map(() => bestanden) } }, 'T')[0];
  const n = pruefe(false);
  assert.equal(frist(eins.id, fest.name).nachpruefung, true, 'nicht bestanden geht dem Termin vor');
  const p = pruefe(true);
  assert.deepEqual([frist(eins.id, fest.name).vonHand, frist(eins.id, fest.name).dringlichkeit], [false, 'ok']);
  b.stornierePruefung(d, p.id, { grund: 'Tippfehler' }, 'T');
  assert.equal(frist(eins.id, fest.name).nachpruefung, true);
  b.stornierePruefung(d, n.id, { grund: 'Tippfehler' }, 'T');
  assert.equal(frist(eins.id, fest.name).naechste, plusTage(heute(), 10));

  // Eigene Prüfung eintragen; mit der ID an einem anderen Gerät geht das nicht.
  const kette = eins.eigenePruefarten[0];
  assert.deepEqual(kette.checkliste, ['scharf']);
  const auftrag = (artikelId: number) => ({ auftraege: [{ artikelId, pruefartId: kette.id }], datum: heute(), bestanden: true, pruefer: 'T', checklisten: { [kette.id]: [true] } });
  assert.throws(() => b.pruefe(d, auftrag(zwei.id), 'T'), /Diese Prüfart/);
  b.pruefe(d, auftrag(eins.id), 'T');
  assert.equal(frist(eins.id, 'Kette schärfen').letzte, heute());

  // Eine Seite von vor dem Update schickt keinen Prüfplan und löscht nichts.
  b.aendereArtikel(d, eins.id, { kategorieId: k.id, nummer: eins.nummer, bezeichnung: 'Säge', startPruefungen: eins.startPruefungen }, 'T');
  assert.deepEqual([eins.eigenePruefarten.length, frist(eins.id, fest.name).vonHand], [2, true]);

  // Sicherung, alte Sicherung, Import mit neuen IDs
  const kopie = JSON.parse(JSON.stringify(d));
  assert.deepEqual(b.pruefeDaten(kopie).artikel, d.artikel);
  const { eigenePruefarten: _e, fristen: _f, ...alt } = kopie.artikel[0];
  assert.deepEqual([b.pruefeDaten({ ...kopie, artikel: [alt, kopie.artikel[1]] }).artikel[0].fristen], [{}]);
  const ziel = leererBestand();
  importiere(ziel, kopie, 'T');
  const fristen = (x: Daten) => artikelAnsichten(x, heute()).find(a => a.bezeichnung === 'Säge')!.faelligkeiten.map(({ pruefartId: _, ...f }) => f);
  assert.deepEqual(fristen(ziel), fristen(d));

  aendere(eintraege().filter(x => x.id !== kette.id));
  assert.deepEqual(eins.eigenePruefarten.map(x => x.name), ['Bremse']);
  assert.match(d.verlauf.at(-1)!.text, /Kette schärfen entfernt/);
  assert.ok(d.pruefungen.some(x => x.pruefart === 'Kette schärfen'), 'Prüfbuch bleibt');
  assert.throws(() => aendere([{ id: 99999, name: 'x', intervallMonate: 1 }]), /gibt es hier nicht/);
  assert.throws(() => aendere([{ id: fest.id }, { id: fest.id }]), /doppelt/);
  assert.throws(() => aendere([{ id: fest.id, zuletzt: plusTage(heute(), 1) }]), /Zukunft/);
});

test('Prüfung der Kategorie bei einem Gerät entfernen und wieder aufnehmen', () => {
  const { d, k, art, a, pruefe } = mitGeraet();
  const zweites = b.legeArtikelAn(d, { kategorieId: k.id, bezeichnung: 'Anderes' }, 'T');
  pruefe(true, plusTage(heute(), -5));
  pruefe(false);
  d.maengel.forEach(m => b.behebeMangel(d, m.id, {}, 'T'));
  assert.equal(a.status, 'defekt', 'wartet auf die Nachprüfung');
  const plan = (entfaellt?: boolean) => ({ pruefplan: [{ id: art.id, intervallMonate: 6, zuletzt: a.startPruefungen[art.id], termin: null, ...(entfaellt !== undefined && { entfaellt }) }] });
  b.aendereFristen(d, a.id, plan(true), 'T');
  const fristen = () => artikelAnsichten(d, heute()).map(x => x.faelligkeiten.map(f => [f.name, f.intervallMonate]));
  assert.deepEqual(fristen(), [[], [[art.name, 12]]], 'nur bei diesem Gerät');
  assert.deepEqual([a.status, zweites.status, d.pruefungen.length], ['einsatzbereit', 'einsatzbereit', 2]);
  assert.match(d.verlauf.at(-1)!.text, /entfernt/);
  assert.throws(() => pruefe(true), /Prüfart/);
  assert.deepEqual(b.pruefeDaten(JSON.parse(JSON.stringify(d))), d);

  // Die Kategorie bleibt unverändert, und ohne die Angabe (Seite von vor dem Update) kommt die Prüfung zurück.
  assert.equal(k.pruefarten.length, 1);
  b.aendereFristen(d, a.id, plan(), 'T');
  assert.deepEqual(fristen()[0], [[art.name, 6]]);
  assert.equal('entfaellt' in a.fristen[art.id], false);
});

test('Serie mit zusätzlicher Prüfung: jedes Stück bekommt seine eigene', () => {
  const d = leererBestand();
  const neu = b.legeSerieAn(d, { kategorieId: kat(d, 'Sonstiges').id, praefix: 'S', anzahl: 3, pruefplan: [{ id: null, name: 'Sicht', intervallMonate: 12 }] }, 'T');
  assert.equal(new Set(neu.map(a => a.eigenePruefarten[0].id)).size, 3);
  b.pruefeDaten(JSON.parse(JSON.stringify(d)));
});
