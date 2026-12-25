import assert from 'node:assert/strict';
import fs from 'fs';
import type { AddressInfo } from 'net';
import test, { after, before, mock } from 'node:test';
import os from 'os';
import path from 'path';
import type { AufbewahrungAnsicht, Auskunft, Daten, ProtokollEintrag } from './typen';

/** config liest die Umgebung beim Laden – sie muss vor dem Import stehen. */
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-aufbewahrung-'));
const datei = path.join(ordner, 'geraetewart.json');
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({ benutzer: ['Anna', 'Ben'].map(name => ({ name, passwort: 'geheim' })) }));
process.env.OPTIONS_FILE = path.join(ordner, 'options.json');
process.env.DATA_FILE = datei;

let basis = '';
let schliessen = () => {};
let erzeugeToken: (n: string) => string;
const ruf = async (methode: string, pfad: string, body?: unknown, wer = 'Anna') => {
  const r = await fetch(basis + pfad, { method: methode, headers: { 'content-type': 'application/json', authorization: `Bearer ${erzeugeToken(wer)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, daten: await r.json() as any };
};
const gut = async (methode: string, pfad: string, body?: unknown, wer?: string) => {
  const r = await ruf(methode, pfad, body, wer);
  assert.equal(r.status, 200, `${methode} ${pfad}: ${JSON.stringify(r.daten)}`);
  return r.daten;
};
const am = (tag: string) => mock.timers.setTime(Date.parse(`${tag}T12:00:00Z`));
const daten = (): Daten => JSON.parse(fs.readFileSync(datei, 'utf-8'));
const protokollDateien = () => fs.readdirSync(path.join(ordner, 'protokoll')).filter(n => /^\d{4}\.jsonl$/.test(n)).sort();
const protokoll = (): ProtokollEintrag[] => protokollDateien().flatMap(n => fs.readFileSync(path.join(ordner, 'protokoll', n), 'utf-8').trim().split('\n').map(z => JSON.parse(z)));
const liste = (): Promise<AufbewahrungAnsicht> => gut('GET', '/aufbewahrung');
const faellig = async () => (await gut('GET', '/stand')).aufbewahrungFaellig;
let kategorie = 0;
let art = 0;
const neu = async (name: string): Promise<number> => (await gut('POST', '/artikel', { kategorieId: kategorie, bezeichnung: name })).id;
const pruefe = (artikelId: number, datum: string, pruefer: string) => gut('POST', '/pruefungen', { datum, pruefer, bestanden: true, auftraege: [{ artikelId, pruefartId: art }] });
const geraete: Record<string, number> = {};

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2015-03-01T12:00:00Z') });
  const { app } = await import('./app');
  ({ erzeugeToken } = await import('./auth'));
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  schliessen = () => server.close();
  kategorie = (await gut('POST', '/kategorien', { name: 'Leinen', art: 'geraet', pruefarten: [{ name: 'Sicht', intervallMonate: 12 }] })).id;
  art = daten().kategorien.find(k => k.id === kategorie)!.pruefarten[0].id;
});
after(() => { schliessen(); mock.timers.reset(); fs.rmSync(ordner, { recursive: true }); });

test('Fristen rechnen, Nummern zusammenfassen', async () => {
  const { bereiche, vorJahren } = await import('./domain/aufbewahrung');
  assert.equal(vorJahren('2026-12-25', 10), '2016-12-25');
  assert.ok('2023-02-28' < vorJahren('2026-02-29', 3) && vorJahren('2026-02-29', 3) < '2023-03-01');
  assert.equal(bereiche([9, 3, 5, 4]), '3–5, 9');
  assert.equal(bereiche([]), '');
});

test('Nichts verschwindet von selbst, vor Ablauf steht nichts zum Löschen an', async () => {
  for (const n of ['Alt', 'Gesperrt', 'Aktiv', 'Spaet']) geraete[n] = await neu(n);
  for (const n of ['Alt', 'Gesperrt', 'Aktiv', 'Spaet']) await pruefe(geraete[n], '2015-03-01', 'Petra Prüfer');
  await gut('POST', '/ausgeben', { ids: [geraete.Aktiv, geraete.Gesperrt], an: 'Kim Muster' });
  const { id: st } = await gut('POST', '/standorte', { name: 'MTW', art: 'fahrzeug' });
  await gut('POST', '/reservierungen', { standortId: st, von: '2015-03-02T10:00', bis: '2015-03-02T12:00', zweck: 'Fahrt mit Kim Muster' });
  const { id: ma } = await gut('POST', '/material', { name: 'Tape', bestand: 5, mindestbestand: 1 });
  await gut('POST', `/material/${ma}/buchen`, { menge: -2, grund: 'Kim Muster' });
  am('2015-06-01');
  await gut('POST', '/artikel/' + geraete.Gesperrt + '/sperre', { sperren: true, grund: 'Unfall Übung' });
  await gut('POST', '/ausmustern', { ids: [geraete.Alt], grund: 'verschlissen' });
  am('2016-01-01');
  await gut('POST', '/rueckgabe', { ids: [geraete.Aktiv, geraete.Gesperrt] });
  await gut('POST', '/ausgeben', { ids: [geraete.Aktiv], an: 'Lou Laufend' });
  await gut('POST', '/ausmustern', { ids: [geraete.Gesperrt] });
  assert.equal(await faellig(), false);
  const l = await liste();
  assert.deepEqual([l.geraete, l.ausgaben, l.sonstiges, l.gesperrt.map(g => g.name)], [[], 0, { reservierungen: 0, buchungen: 0, protokoll: 0, dateien: 0 }, ['Gesperrt']]);
});

test('Ausgaben zählen ab der Rückgabe, laufende bleiben, Gesperrtes bleibt', async () => {
  am('2018-12-31');
  assert.equal((await liste()).ausgaben, 0, 'vor mehr als drei Jahren ausgegeben, aber erst vor knapp drei zurück');
  assert.ok((await liste()).sonstiges.reservierungen === 1 && await faellig());
  am('2019-01-02');
  await gut('POST', '/ausmustern', { ids: [geraete.Spaet] });
  const l = await liste();
  assert.equal(l.ausgaben, 4, 'je zwei im Verlauf und im Protokoll');
  assert.deepEqual([l.sonstiges.reservierungen, l.sonstiges.buchungen, l.geraete.length], [1, 1, 0]);

  const wahl = { geraete: [], ausgaben: true, sonstiges: true, liste: l.liste };
  assert.equal((await ruf('POST', '/aufbewahrung/loeschen', { ...wahl, liste: 'x' })).status, 409);
  assert.equal((await ruf('POST', '/aufbewahrung/loeschen', { ...wahl, geraete: [geraete.Aktiv] })).status, 409, 'nur was ansteht');
  const vorher = protokoll();
  await gut('POST', '/aufbewahrung/loeschen', wahl);
  const d = daten();
  assert.deepEqual([d.reservierungen.length, d.material[0].buchungen.length, d.material[0].bestand], [0, 0, 3]);
  assert.ok(!d.verlauf.some(v => v.artikelId === geraete.Aktiv && v.text.includes('Kim Muster')) && d.verlauf.some(v => v.text === 'Ausgegeben an Lou Laufend'));
  assert.ok(d.verlauf.some(v => v.artikelId === geraete.Gesperrt && v.text.includes('Kim Muster')), 'Gesperrtes bleibt');
  assert.equal(d.pruefungen.length, 4);

  const danach = protokoll();
  assert.deepEqual(danach.slice(0, vorher.length).map(e => e.hash), vorher.map(e => e.hash), 'die Prüfsummen bleiben');
  assert.equal((await gut('GET', '/protokoll/pruefen')).fehler, null);
  const mitKim = danach.filter(e => JSON.stringify(e).includes('Kim Muster'));
  assert.ok(mitKim.length > 0 && mitKim.every(e => e.artikelId === geraete.Gesperrt), 'auch der neue Vermerk nennt niemanden');
  const v = danach.at(-1)!;
  assert.equal(v.aktion, 'Nach Ablauf der Aufbewahrung gelöscht');
  const leer = danach.filter(e => e.inhalt === null).map(e => e.nr);
  const { bereiche } = await import('./domain/aufbewahrung');
  assert.equal(v.inhalt!.felder.find(f => f.feld === 'Inhalt gelöscht bei Nr.')!.neu, bereiche(leer));
  assert.ok(danach.some(e => e.art === 'Kategorie' && e.inhalt), 'Kategorien gehören zum Nachweis');
  assert.equal(await faellig(), false, 'für ein Jahr erledigt');
  assert.equal((await liste()).ausgaben, 0);
});

test('Ausgemusterte Geräte zehn Jahre nach dem letzten Ereignis, samt allem im Protokoll', async () => {
  am('2025-05-31');
  assert.equal((await liste()).geraete.length, 0);
  am('2025-06-02');
  const l = await liste();
  assert.deepEqual(l.geraete, [{ id: geraete.Alt, name: 'Alt', nummer: l.geraete[0].nummer, letztes: '2015-06-01', pruefungen: 1, maengel: 0 }]);
  assert.equal(await faellig(), true);

  // Das Protokoll muss heil sein, sonst wäre hinterher nicht mehr zu klären, was los war.
  const erste = path.join(ordner, 'protokoll', protokollDateien()[0]);
  const heil = fs.readFileSync(erste, 'utf-8');
  fs.writeFileSync(erste, heil.replace('"aktion":"Kategorie angelegt"', '"aktion":"Kategorie erfunden"'));
  const wahl = { geraete: [geraete.Alt], ausgaben: false, sonstiges: false, liste: l.liste };
  const r = await ruf('POST', '/aufbewahrung/loeschen', { ...wahl, liste: (await liste()).liste });
  assert.equal(r.status, 409);
  assert.match(r.daten.error, /nicht unversehrt/);
  assert.ok(daten().artikel.some(a => a.id === geraete.Alt));
  fs.writeFileSync(erste, heil);

  await gut('POST', '/aufbewahrung/loeschen', wahl);
  const d = daten();
  assert.ok(![...d.pruefungen, ...d.verlauf].some(x => x.artikelId === geraete.Alt) && !d.artikel.some(a => a.id === geraete.Alt));
  assert.ok(protokoll().filter(e => e.artikelId === geraete.Alt).every(e => e.inhalt === null && e.salz === null));
  assert.equal((await gut('GET', '/protokoll/pruefen')).fehler, null);
  assert.ok((await gut('GET', '/protokoll')).eintraege.length > 0, 'die Liste zeigt auch Einträge ohne Inhalt');
});

test('Gesperrt nach Unfall: nichts löschen, aufheben nur als Administrator, Einspielen behält die Sperre', async () => {
  const id = await neu('Unfallgerät');
  const bild = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]).toString('base64');
  await gut('POST', '/maengel', { artikelId: id, beschreibung: 'Bruch', bilder: [bild] });
  const alt = await gut('GET', '/sicherung');
  assert.equal((await ruf('POST', `/artikel/${id}/sperre`, { sperren: true })).status, 400, 'Grund ist Pflicht');
  await gut('POST', `/artikel/${id}/sperre`, { sperren: true, grund: 'Person verletzt' });
  assert.equal((await ruf('POST', `/artikel/${id}/sperre`, { sperren: true, grund: 'x' })).status, 409);
  const b = daten().maengel.find(m => m.artikelId === id)!.bilder[0];
  assert.equal((await ruf('POST', `/bilder/${b}/entfernen`, { grund: 'x' })).status, 409);
  const { id: vertippt } = { id: await neu('Vertippt') };
  await gut('POST', `/artikel/${vertippt}/sperre`, { sperren: true, grund: 'x' });
  assert.equal((await ruf('DELETE', `/artikel/${vertippt}`)).status, 409);
  await gut('POST', '/sicherung', { daten: alt, grund: 'Test' });
  assert.equal(daten().artikel.find(a => a.id === id)!.sperre!.grund, 'Person verletzt');
  assert.ok(daten().artikel.some(a => a.bezeichnung === 'Vertippt'), 'auch ohne Prüfung bleibt Gesperrtes erhalten');

  await gut('PUT', '/rechte', { aktiv: true, ohneRolle: null });
  const { rollen } = await gut('GET', '/rechte');
  const gib = (rolle: string) => gut('PUT', '/rechte/personen', { schluessel: 'login:ben', name: 'Ben', admin: false, rollenIds: [rollen.find((r: any) => r.name === rolle).id] });
  await gib('Kamerad');
  assert.equal((await gut('GET', '/stand', undefined, 'Ben')).artikel.find((a: any) => a.id === id).sperre.grund, '');
  assert.ok(!daten().verlauf.some(v => v.text.includes('Person verletzt')), 'der Grund steht nicht im Verlauf');
  assert.equal((await ruf('POST', `/artikel/${id}/sperre`, { sperren: true, grund: 'x' }, 'Ben')).status, 403);
  await gib('Gerätewart');
  assert.equal((await ruf('POST', `/artikel/${id}/sperre`, { sperren: false, grund: 'x' }, 'Ben')).status, 403);
  assert.equal((await ruf('POST', `/artikel/${geraete.Aktiv}/sperre`, { sperren: true, grund: 'x' }, 'Ben')).status, 200);
  for (const [m, p] of [['GET', '/aufbewahrung'], ['PUT', '/aufbewahrung'], ['POST', '/aufbewahrung/loeschen'], ['POST', '/auskunft']]) assert.equal((await ruf(m, p, m === 'GET' ? undefined : {}, 'Ben')).status, 403);
  assert.equal((await gut('GET', '/stand', undefined, 'Ben')).aufbewahrungFaellig, false);
  await gut('POST', `/artikel/${id}/sperre`, { sperren: false, grund: 'geklärt' });
  assert.equal(daten().artikel.find(a => a.id === id)!.sperre, null);
});

test('Beiseitegelegte Kopien verschwinden erst nach Ablauf und nicht, solange etwas gesperrt ist', async () => {
  const p = path.join(ordner, 'protokoll');
  fs.writeFileSync(path.join(p, 'anfang.json'), '{}');
  fs.utimesSync(path.join(p, 'anfang.json'), new Date('2015-03-01'), new Date('2015-03-01'));
  for (const jahr of [2014, 2020]) fs.mkdirSync(path.join(p, `abgeloest-${jahr}-01-01T10-00-00-000Z`));
  fs.writeFileSync(path.join(p, 'abgeloest-2014-01-01T10-00-00-000Z', '2014.jsonl'), 'x');
  fs.writeFileSync(`${datei}.defekt-2014-01-01T10-00-00-000Z`, 'x');
  fs.writeFileSync(path.join(p, 'fremd.txt'), 'x');
  assert.equal((await liste()).sonstiges.dateien, 0, 'noch ist etwas gesperrt');
  for (const g of (await liste()).gesperrt) await gut('POST', `/artikel/${g.id}/sperre`, { sperren: false, grund: 'geklärt' });
  const l = await liste();
  assert.equal(l.sonstiges.dateien, 3);
  await gut('POST', '/aufbewahrung/loeschen', { geraete: [], ausgaben: false, sonstiges: true, liste: l.liste });
  assert.deepEqual(fs.readdirSync(p).filter(n => !/^\d{4}\.jsonl$|^stand\.json$/.test(n)).sort(), ['abgeloest-2020-01-01T10-00-00-000Z', 'fremd.txt']);
  assert.ok(!fs.readdirSync(ordner).some(n => n.includes('.defekt-')));
  assert.equal((await gut('GET', '/protokoll/pruefen')).fehler, null);
});

test('Auskunft findet eine Person überall, aber nicht Namensteile', async () => {
  const a = await gut('POST', '/auskunft', { name: 'petra  prüfer', konto: '' }) as Auskunft;
  const titel = a.gruppen.map(g => g.titel);
  for (const t of ['Prüfungen', 'Verlauf in den Akten', 'Protokoll']) assert.ok(titel.includes(t), titel.join());
  assert.equal(a.gruppen.find(g => g.titel === 'Prüfungen')!.eintraege.length, 3);
  assert.deepEqual((await gut('POST', '/auskunft', { name: 'Petr', konto: '' })).gruppen, []);
  assert.deepEqual((await gut('POST', '/auskunft', { name: '(.*', konto: '' })).gruppen, []);
  const ben = await gut('POST', '/auskunft', { name: 'Unbekannt', konto: 'login:ben' }) as Auskunft;
  assert.ok(ben.gruppen.some(g => g.titel === 'Rechte') && ben.gruppen.some(g => g.titel === 'Protokoll'), 'das Konto genügt');
  assert.equal((await ruf('POST', '/auskunft', { name: 'x' })).status, 400);
});

test('Ein Bestand von vorher bekommt die vorgeschlagenen Fristen', async () => {
  const { pruefeDaten } = await import('./domain/bestand');
  const alt = daten() as any;
  delete alt.aufbewahrung;
  for (const x of alt.artikel) delete x.sperre;
  const d = pruefeDaten(alt);
  assert.deepEqual(d.aufbewahrung, { nachweiseJahre: 10, ausgabenJahre: 3, sonstigesJahre: 3, zuletzt: null });
  assert.ok(d.artikel.every(x => x.sperre === null));
  assert.deepEqual(pruefeDaten(structuredClone(daten())), daten());
});
