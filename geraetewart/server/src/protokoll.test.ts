import assert from 'node:assert/strict';
import fs from 'fs';
import type { AddressInfo } from 'net';
import test, { after, before } from 'node:test';
import os from 'os';
import path from 'path';
import type { Daten, ProtokollEintrag, Stand } from './typen';

const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-protokoll-'));
const datei = path.join(ordner, 'geraetewart.json');
const pOrdner = path.join(ordner, 'protokoll');
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({ anmeldung: 'nur_direktzugriff', benutzer: [{ name: 'Anna', passwort: 'geheim' }, { name: 'Ben', passwort: 'geheim' }] }));
process.env.OPTIONS_FILE = path.join(ordner, 'options.json');
process.env.DATA_FILE = datei;

let P: typeof import('./protokoll');
let sp: typeof import('./speicher');
let router: any;
let basis = '';
let schliessen = () => {};
const token: Record<string, string> = {};
const ruf = async (methode: string, pfad: string, body?: unknown, wer = 'Anna') => {
  const r = await fetch(basis + pfad, { method: methode, headers: { 'content-type': 'application/json', authorization: `Bearer ${token[wer]}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, daten: await r.json() as any };
};
const gut = async (methode: string, pfad: string, body?: unknown) => {
  const r = await ruf(methode, pfad, body);
  assert.equal(r.status, 200, `${methode} ${pfad}: ${JSON.stringify(r.daten)}`);
  return r.daten;
};
const alle = async (): Promise<ProtokollEintrag[]> => (await P.protokoll.text()).split('\n').filter(Boolean).map(z => JSON.parse(z));
/** Was seit dem letzten Aufruf dazukam. */
let gesehen = 0;
const neue = async () => { const e = await alle(); const n = e.slice(gesehen); gesehen = e.length; return n; };
const daten = () => JSON.parse(fs.readFileSync(datei, 'utf-8')) as Daten;
const heil = async () => assert.equal((await P.protokoll.pruefe()).fehler, null);

before(async () => {
  const app = await import('./app');
  P = await import('./protokoll');
  sp = await import('./speicher');
  router = app.app;
  const server = app.app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  schliessen = () => server.close();
  for (const n of ['Anna', 'Ben']) {
    const r = await fetch(`${basis}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: n, passwort: 'geheim' }) });
    token[n] = ((await r.json()) as { token: string }).token;
  }
});
after(() => { schliessen(); fs.rmSync(ordner, { recursive: true }); });

test('Jeder Endpunkt, der etwas ändert, hinterlässt einen Eintrag mit Konto und altem und neuem Wert', async () => {
  const getan = new Set<string>();
  const tu = async (methode: string, muster: string, werte: Record<string, unknown>, body: unknown, art: string, pruefe?: (e: ProtokollEintrag[]) => void) => {
    await neue();
    const ergebnis = await gut(methode, muster.replace(/:(\w+)/g, (_, n) => String(werte[n])), body);
    const e = await neue();
    getan.add(`${methode} ${muster}`);
    assert.ok(e.some(x => x.art === art), `${methode} ${muster}: ${art} fehlt, nur ${e.map(x => x.art).join(', ') || 'nichts'}`);
    for (const x of e) assert.deepEqual([x.inhalt!.name, x.inhalt!.konto, x.inhalt!.weg], ['Anna', 'login:anna', 'Anmeldung']);
    pruefe?.(e);
    return ergebnis;
  };
  const feld = (e: ProtokollEintrag[], art: string, name: string) => e.find(x => x.art === art)!.inhalt!.felder.find(f => f.feld === name);

  await sp.starteProtokoll();
  await tu('POST', '/beispieldaten', {}, {}, 'Artikel');
  const s = await gut('GET', '/stand') as Stand;
  const geraet = s.kategorien.find(k => k.name === 'Motorsäge')!;
  const lager = s.standorte[0].id;
  const { id } = await tu('POST', '/artikel', {}, { kategorieId: geraet.id, bezeichnung: 'Säge', standortId: lager }, 'Artikel');
  await tu('POST', '/artikel/serie', {}, { kategorieId: geraet.id, anzahl: 2 }, 'Artikel', e => assert.equal(e.length, 2));
  await tu('PUT', '/artikel/:id', { id }, { kategorieId: geraet.id, nummer: 'MS-99', bezeichnung: 'Säge groß', standortId: null }, 'Artikel', e => {
    assert.deepEqual(feld(e, 'Artikel', 'Name'), { feld: 'Name', alt: 'Säge', neu: 'Säge groß' });
    assert.deepEqual(feld(e, 'Artikel', 'Standort'), { feld: 'Standort', alt: s.standorte[0].name, neu: null });
  });
  await tu('POST', '/artikel/:id/barcodes', { id }, { barcode: 'B1' }, 'Artikel');
  await tu('POST', '/artikel/:id/barcodes/entfernen', { id }, { barcode: 'B1' }, 'Artikel');
  await tu('PUT', '/artikel/:id/fristen', { id }, { pruefplan: [{ id: geraet.pruefarten[0].id, intervallMonate: 6, zuletzt: '2026-01-01' }] }, 'Artikel', e =>
    assert.equal(feld(e, 'Artikel', 'Zuletzt geprüft')!.alt, null));
  await tu('POST', '/umlagern', {}, { ids: [id], standortId: lager, fach: 'G1' }, 'Artikel');
  await tu('POST', '/ausgeben', {}, { ids: [id], an: 'Kim' }, 'Artikel');
  await tu('POST', '/rueckgabe', {}, { ids: [id] }, 'Artikel');
  await tu('POST', '/artikel/:id/sperre', { id }, { sperren: true, grund: 'Unfall' }, 'Artikel', e => assert.ok(feld(e, 'Artikel', 'Nach Unfall gesperrt')!.neu));
  await gut('POST', `/artikel/${id}/sperre`, { sperren: false, grund: 'geklärt' });
  await tu('PUT', '/aufbewahrung', {}, { nachweiseJahre: 12, ausgabenJahre: 3, sonstigesJahre: 3 }, 'Einstellung', e => assert.deepEqual(feld(e, 'Einstellung', 'Jahre für Nachweise'), { feld: 'Jahre für Nachweise', alt: 10, neu: 12 }));
  await tu('POST', '/aufbewahrung/loeschen', {}, { geraete: [], ausgaben: false, sonstiges: false, liste: (await gut('GET', '/aufbewahrung')).liste }, 'Vermerk', e => assert.match(e[0].aktion, /nichts gelöscht/));
  await tu('POST', '/auskunft', {}, { name: 'Kim', konto: '' }, 'Vermerk', e => assert.ok(!JSON.stringify(e).includes('Kim'), 'der Name steht nicht im Vermerk'));
  await tu('POST', '/ausmustern', {}, { ids: [id], grund: 'alt' }, 'Artikel');
  await tu('POST', '/artikel/:id/reaktivieren', { id }, {}, 'Artikel');
  const haken = { [geraet.pruefarten[0].id]: geraet.pruefarten[0].checkliste.map(() => true) };
  await tu('POST', '/pruefungen', {}, { datum: '2026-02-01', nachtragGrund: 'Papier', bestanden: true, pruefer: 'Kim', checklisten: haken, auftraege: [{ artikelId: id, pruefartId: geraet.pruefarten[0].id }] }, 'Prüfung');
  const p = daten().pruefungen.at(-1)!.id;
  await tu('POST', '/pruefungen/:id/berichte', { id: p }, { berichte: [{ name: 'Bericht.pdf', inhalt: Buffer.from('%PDF-1.7 x').toString('base64') }] }, 'Prüfung', e => assert.ok(feld(e, 'Prüfung', 'Prüfberichte und Bilder')));
  await tu('POST', '/pruefungen/:id/bilder', { id: p }, { bilder: [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9]).toString('base64')] }, 'Prüfung', e => assert.match(e[0].aktion, /^Bild/));
  await tu('POST', '/berichte/:bild/entfernen', { bild: daten().pruefungen.at(-1)!.berichte[0].datei }, { grund: 'falsche Datei' }, 'Prüfung');
  assert.equal((await ruf('PUT', `/pruefungen/${p}`, { datum: '2026-02-01', pruefer: 'Anna', prueferKonto: 'login:anna', grund: 'Prüfer' }, 'Ben')).status, 200);
  await neue();
  await tu('POST', '/pruefungen/bestaetigen', {}, { ids: [p] }, 'Prüfung', e => assert.ok(feld(e, 'Prüfung', 'Vom Prüfer bestätigt')!.neu));
  await gut('PUT', `/pruefungen/${p}`, { datum: '2026-02-01', pruefer: 'Kim', grund: 'zurück' });
  await neue();
  await tu('PUT', '/pruefungen/:id', { id: p }, { datum: '2026-02-02', pruefer: 'Kim', grund: 'Datum' }, 'Prüfung', e => assert.deepEqual(feld(e, 'Prüfung', 'Datum'), { feld: 'Datum', alt: '2026-02-01', neu: '2026-02-02' }));
  await tu('POST', '/pruefungen/:id/stornieren', { id: p }, { grund: 'Falsches Gerät' }, 'Prüfung', e => assert.equal(e[0].inhalt!.grund, 'Falsches Gerät'));
  const schlauch = s.artikel.find(a => a.bezeichnung === 'A-Saugschlauch' && a.status === 'einsatzbereit' && !a.ausgabe)!.id;
  await sp.aendere(d => { d.artikel.find(a => a.id === schlauch)!.status = 'schmutzig'; }, { aktion: 'Stand vor 1.21.0', wer: { konto: '', name: 'Test', weg: 'Automatisch' } });
  await tu('POST', '/schlaeuche/freigeben', {}, { ids: [schlauch] }, 'Artikel', e => assert.deepEqual(feld(e, 'Artikel', 'Status'), { feld: 'Status', alt: 'schmutzig', neu: 'einsatzbereit' }));
  const altes = await sp.aendere(d => {
    const k = d.naechsteId++;
    d.kategorien.push({ id: k, name: 'C-Druckschlauch', art: 'schlauch', praefix: 'C', maxAlterJahre: null, pruefungGeraetewart: false, pruefarten: [] });
    return [1, 2].map(() => { const x = d.naechsteId++; d.artikel.push({ ...structuredClone(d.artikel[0]), id: x, kategorieId: k, nummer: `C-${x}`, barcode: '', weitereBarcodes: [], startPruefungen: {}, eigenePruefarten: [], fristen: {} }); return x; });
  }, { aktion: 'Stand vor 1.21.0', wer: { konto: '', name: 'Test', weg: 'Automatisch' } });
  await gut('POST', '/maengel', { artikelId: altes[0], beschreibung: 'Loch' });
  await tu('POST', '/schlaeuche/entfernen', {}, { ids: altes }, 'Artikel', e => assert.ok(altes.every(x => e.some(y => y.artikelId === x))));
  const bild = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
  const { id: m } = await tu('POST', '/maengel', {}, { artikelId: id, beschreibung: 'Riss' }, 'Mangel');
  await tu('POST', '/maengel/:id/bilder', { id: m }, { bilder: [bild] }, 'Mangel');
  const b = daten().maengel.find(x => x.id === m)!.bilder[0];
  await tu('POST', '/nachweis', {}, { umfang: { art: 'artikel', id } }, 'Vermerk', e => assert.equal(e[0].aktion, 'Nachweis erstellt'));
  await tu('POST', '/bilder/:bild/ausblenden', { bild: b }, { grund: 'unscharf' }, 'Mangel');
  await tu('POST', '/bilder/:bild/entfernen', { bild: b }, { grund: 'Person darauf' }, 'Mangel');
  await gut('POST', `/maengel/${m}/bilder`, { bilder: [bild] });
  const b2 = daten().maengel.find(x => x.id === m)!.bilder[0];
  fs.rmSync(path.join(ordner, 'bilder', `${b2}.jpg`));
  await tu('PUT', '/bilder/:bild', { bild: b2 }, { inhalt: bild }, 'Vermerk');
  await tu('PUT', '/maengel/:id', { id: m }, { beschreibung: 'Riss im Griff', grund: 'genauer' }, 'Mangel');
  await tu('POST', '/maengel/:id/beheben', { id: m }, { massnahme: 'geklebt' }, 'Mangel');
  const { id: st } = await tu('POST', '/standorte', {}, { name: 'GW', art: 'fahrzeug' }, 'Standort');
  await tu('PUT', '/standorte/:id', { id: st }, { name: 'GW-L', art: 'fahrzeug' }, 'Standort');
  const { id: r } = await tu('POST', '/reservierungen', {}, { standortId: st, von: '2027-01-01T10:00', bis: '2027-01-01T12:00', zweck: 'Übung' }, 'Reservierung');
  await tu('PUT', '/reservierungen/:id', { id: r }, { standortId: st, von: '2027-01-01T10:00', bis: '2027-01-01T13:00', zweck: 'Übung' }, 'Reservierung');
  await tu('DELETE', '/reservierungen/:id', { id: r }, undefined, 'Reservierung');
  await tu('DELETE', '/standorte/:id', { id: st }, undefined, 'Standort');
  const { id: ma } = await tu('POST', '/material', {}, { name: 'Tape', bestand: 5, mindestbestand: 1 }, 'Material');
  await tu('POST', '/material/:id/buchen', { id: ma }, { menge: -2, grund: 'Übung' }, 'Material', e => assert.equal((feld(e, 'Material', 'Buchung')!.neu as { menge: number }).menge, -2));
  await tu('PUT', '/material/:id', { id: ma }, { name: 'Tape', mindestbestand: 2 }, 'Material');
  await tu('DELETE', '/material/:id', { id: ma }, undefined, 'Material');
  const { id: k } = await tu('POST', '/kategorien', {}, { name: 'Neu', art: 'geraet', pruefarten: [{ name: 'Sicht', intervallMonate: 12 }] }, 'Kategorie');
  await tu('PUT', '/kategorien/:id', { id: k }, { name: 'Neu', art: 'geraet', pruefarten: [] }, 'Kategorie', e => assert.ok(feld(e, 'Kategorie', 'Prüfungen')!.alt));
  await tu('DELETE', '/kategorien/:id', { id: k }, undefined, 'Kategorie');
  await tu('PUT', '/nummern', {}, { zeigen: true }, 'Einstellung');
  await tu('PUT', '/ausgabe', {}, { zeigen: false }, 'Einstellung');
  const { id: g } = await tu('POST', '/gruppen', {}, { name: 'G', dienste: ['mobile_app_a'] }, 'Gruppe');
  await tu('PUT', '/gruppen/:id', { id: g }, { name: 'G2', dienste: ['mobile_app_a'] }, 'Gruppe');
  const n = { name: 'N', dienst: 'mobile_app_a', aktiv: true, wochentage: [1], uhrzeit: '18:00', themen: ['maengel'], vorlaufTage: 30, mangelSofort: false };
  const { id: be } = await tu('POST', '/benachrichtigungen', {}, n, 'Benachrichtigung');
  await tu('PUT', '/benachrichtigungen/:id', { id: be }, { ...n, uhrzeit: '19:00' }, 'Benachrichtigung');
  await tu('DELETE', '/benachrichtigungen/:id', { id: be }, undefined, 'Benachrichtigung');
  await tu('DELETE', '/gruppen/:id', { id: g }, undefined, 'Gruppe');
  await tu('PUT', '/rechte', {}, { aktiv: true, ohneRolle: null }, 'Einstellung', e => assert.ok(e.some(x => x.art === 'Person')));
  const stufen = { bestand: 1 };
  const { id: ro } = await tu('POST', '/rechte/rollen', {}, { name: 'R', fuer: 'alle', stufen }, 'Rolle');
  await tu('PUT', '/rechte/rollen/:id', { id: ro }, { name: 'R2', fuer: 'alle', stufen }, 'Rolle');
  await tu('PUT', '/rechte/personen', {}, { schluessel: 'login:ben', name: 'Ben', admin: false, rollenIds: [ro] }, 'Person', e => assert.deepEqual(feld(e, 'Person', 'Rollen')!.neu, ['R2']));
  assert.equal((await ruf('GET', '/protokoll', undefined, 'Ben')).status, 403);
  await gut('PUT', '/rechte/personen', { schluessel: 'login:ben', name: 'Ben', admin: false, rollenIds: [] });
  const bef = { konto: 'login:ben', name: 'egal', qualifikation: 'Gerätewart', fuer: 'alle', seit: '2020-01-01', bis: null, beauftragtVon: 'Wehrführung', urkunde: true };
  const { id: bf } = await tu('POST', '/rechte/befaehigungen', {}, bef, 'Befähigung', e => assert.equal(e[0].inhalt!.bezeichnung, 'Ben, Gerätewart'));
  await tu('PUT', '/rechte/befaehigungen/:id', { id: bf }, { ...bef, bis: '2030-01-01' }, 'Befähigung');
  await tu('DELETE', '/rechte/befaehigungen/:id', { id: bf }, undefined, 'Befähigung');
  await tu('DELETE', '/rechte/rollen/:id', { id: ro }, undefined, 'Rolle');
  const sicherung = await tu('GET', '/sicherung', {}, undefined, 'Vermerk');
  await tu('POST', '/import', {}, { ...sicherung, artikel: sicherung.artikel.slice(0, 1).map((a: object) => ({ ...a, nummer: 'IMP-1', barcode: '', weitereBarcodes: [] })),
    pruefungen: [{ ...sicherung.pruefungen[0], artikelId: sicherung.artikel[0].id }], maengel: [], verlauf: [], material: [] }, 'Artikel');
  const importiert = daten().pruefungen.at(-1)!;
  await tu('POST', '/pruefungen/loeschen', {}, { ids: [importiert.id], grund: 'Falsche Datei' }, 'Prüfung', e => {
    assert.deepEqual(feld(e, 'Prüfung', 'Datum'), { feld: 'Datum', alt: importiert.datum, neu: null });
    assert.equal(e[0].inhalt!.grund, 'Falsche Datei');
  });
  assert.equal((await ruf('DELETE', `/artikel/${id}`)).status, 409, 'mit Nachweisen bleibt es');
  const { id: falsch } = await gut('POST', '/artikel', { kategorieId: geraet.id, bezeichnung: 'Vertippt' });
  await tu('DELETE', '/artikel/:id', { id: falsch }, undefined, 'Artikel', e => assert.equal(feld(e, 'Artikel', 'Name')!.alt, 'Vertippt'));
  await tu('POST', '/sicherung', {}, { daten: sicherung, grund: 'Übung' }, 'Vermerk', e => assert.equal(e[0].inhalt!.grund, 'Übung'));

  // Kommt ein neuer Endpunkt dazu, muss er hier auftauchen.
  const wege: string[] = router._router.stack.flatMap((x: any) => (x.name === 'router' ? x.handle.stack : []))
    .flatMap((x: any) => (x.route ? Object.keys(x.route.methods).map(me => `${me.toUpperCase()} ${x.route.path}`) : [])).filter((w: string) => !w.startsWith('GET'));
  const ohneAenderung = ['POST /sicherung/vorschau', 'POST /import/vorschau', 'POST /sharepoint/hochladen', 'POST /benachrichtigungen/test', 'POST /protokoll/einspielen', 'POST /nachweis/pruefen', 'POST /sharepoint/abweichung'];
  assert.deepEqual(wege.filter(w => !getan.has(w) && !ohneAenderung.includes(w)), []);
  await heil();
});

test('Entfällt eine Prüfung in der Kategorie, steht die Freigabe im Protokoll und im Verlauf', async () => {
  const { id: k } = await gut('POST', '/kategorien', { name: 'Zelt', art: 'geraet', pruefarten: [{ name: 'Sicht', intervallMonate: 12 }] });
  const { id } = await gut('POST', '/artikel', { kategorieId: k });
  const kat = daten().kategorien.find(x => x.id === k)!;
  await gut('POST', '/pruefungen', { datum: '2026-02-01', nachtragGrund: 'Papier', bestanden: false, auftraege: [{ artikelId: id, pruefartId: kat.pruefarten[0].id }] });
  await gut('POST', `/maengel/${daten().maengel.at(-1)!.id}/beheben`, {});
  assert.equal(daten().artikel.find(a => a.id === id)!.status, 'defekt');
  await neue();
  await gut('PUT', `/kategorien/${k}`, { ...kat, pruefarten: [] });
  const e = (await neue()).find(x => x.art === 'Artikel')!;
  assert.deepEqual(e.inhalt!.felder, [{ feld: 'Status', alt: 'defekt', neu: 'einsatzbereit' }]);
  assert.match((await gut('GET', `/artikel/${id}/verlauf`))[0].text, /Jetzt Einsatzbereit statt Defekt/);
});

test('Suchen, blättern und nach Gerät filtern', async () => {
  const erste = await gut('GET', '/protokoll');
  assert.equal(erste.eintraege.length, 50);
  assert.ok(erste.mehr && erste.eintraege[0].nr > erste.eintraege[1].nr);
  const zweite = await gut('GET', `/protokoll?vor=${erste.eintraege.at(-1).nr}`);
  assert.equal(zweite.eintraege[0].nr, erste.eintraege.at(-1).nr - 1);
  assert.ok((await gut('GET', '/protokoll?suche=zelt%20anna')).eintraege.length > 0);
  assert.equal((await gut('GET', '/protokoll?suche=gibtsnicht')).eintraege.length, 0);
  assert.equal((await gut('GET', '/protokoll?bis=2020-01-01')).eintraege.length, 0);
  const id = daten().artikel.at(-1)!.id;
  assert.ok((await gut('GET', `/protokoll?artikel=${id}`)).eintraege.every((e: ProtokollEintrag) => e.artikelId === id));
});

test('Ändern, Entfernen, Vertauschen und Einfügen fallen auf', async () => {
  const e = await alle();
  const kopie = () => structuredClone(e);
  const erwarte = (nr: number, aendere: (k: ProtokollEintrag[]) => ProtokollEintrag[]) => assert.equal(P.pruefeKette(aendere(kopie()))?.nr, nr);
  assert.equal(P.pruefeKette(kopie()), null);
  erwarte(5, k => { k[4].inhalt!.name = 'Jemand'; return k; });
  erwarte(5, k => { k[4].zeit = '2020-01-01T00:00:00.000Z'; return k; });
  erwarte(5, k => { k[4].artikelId = 1; return k; });
  erwarte(5, k => k.filter((_, i) => i !== 4));
  erwarte(5, k => { [k[4], k[5]] = [k[5], k[4]]; return k; });
  erwarte(6, k => [...k.slice(0, 5), k[4], ...k.slice(5)]);
  // Auch wer die Prüfsumme des Eintrags neu rechnet, scheitert am nächsten.
  erwarte(6, k => { k[4].inhalt!.name = 'Jemand'; k[4].inhaltHash = P.inhaltsSumme(k[4].salz!, k[4].inhalt!); k[4].hash = P.summe(k[4]); return k; });
  // Nach Ablauf der Aufbewahrung geht der Inhalt weg, die Kette bleibt gültig.
  assert.equal(P.pruefeKette(kopie().map(x => ({ ...x, inhalt: null, salz: null }))), null);
});

test('Wer mit anderen Mitteln nachrechnet, kommt auf dieselben Prüfsummen', async () => {
  const { createHash } = await import('crypto');
  const zeile = fs.readFileSync(path.join(pOrdner, fs.readdirSync(pOrdner).find(n => n.endsWith('.jsonl'))!), 'utf-8').split('\n')[3];
  const e = JSON.parse(zeile);
  // Nur aus dem Text der Zeile, ohne sie neu zusammenzusetzen.
  const inhalt = zeile.slice(zeile.indexOf('"inhalt":') + 9, -1);
  assert.equal(createHash('sha256').update(e.salz + inhalt).digest('hex'), e.inhaltHash);
});

test('Lässt sich das Protokoll nicht schreiben, wird auch nichts geändert', async t => {
  const vorher = fs.readFileSync(datei, 'utf-8');
  const n = (await alle()).length;
  const jahr = path.join(pOrdner, fs.readdirSync(pOrdner).find(x => x.endsWith('.jsonl'))!);
  const echt = fs.promises.open;
  (fs.promises as any).open = async (p: string, ...r: any[]) => {
    const h = await (echt as any)(p, ...r);
    if (p !== jahr) return h;
    // Schreibt noch ein Stück, dann ist die Platte voll.
    h.writeFile = async () => { await h.write('{"nr":'); throw Object.assign(new Error('voll'), { code: 'ENOSPC' }); };
    return h;
  };
  t.after(() => { (fs.promises as any).open = echt; });
  const r = await ruf('PUT', '/nummern', { zeigen: !JSON.parse(vorher).nummernZeigen });
  assert.equal(r.status, 507);
  (fs.promises as any).open = echt;
  assert.equal(fs.readFileSync(datei, 'utf-8'), vorher);
  assert.equal((await alle()).length, n);
  await gut('PUT', '/nummern', { zeigen: true });
  await gut('PUT', '/nummern', { zeigen: false });
  await heil();
});

test('Scheitert danach die Datendatei, steht im Protokoll, dass nichts daraus wurde', async t => {
  await neue();
  const echt = fs.promises.rename;
  (fs.promises as any).rename = async (a: string, b: string) => { if (b === datei) throw Object.assign(new Error('voll'), { code: 'ENOSPC' }); return echt(a, b); };
  t.after(() => { (fs.promises as any).rename = echt; });
  assert.equal((await ruf('PUT', '/nummern', { zeigen: true })).status, 500);
  (fs.promises as any).rename = echt;
  assert.equal(daten().nummernZeigen, false);
  const e = await neue();
  assert.equal(e.length, 2);
  assert.equal(e[1].aktion, `Nicht wirksam geworden: Nr. ${e[0].nr} bis ${e[0].nr}`);
  await gut('PUT', '/nummern', { zeigen: true });
  assert.equal((await neue()).length, 1);
});

test('Eine von außen geänderte Datendatei wird bemerkt, die eigene nie', async () => {
  await neue();
  await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? gut('GET', '/stand') : gut('PUT', '/nummern', { zeigen: i % 4 === 0 }))));
  assert.ok((await neue()).every(e => e.art === 'Einstellung'), 'kein falscher Verdacht unter Last');
  const d = daten();
  d.pruefungen[0].pruefer = 'Gefälscht';
  fs.writeFileSync(datei, JSON.stringify(d));
  await gut('GET', '/stand');
  await gut('PUT', '/nummern', { zeigen: !d.nummernZeigen });
  const e = await neue();
  assert.equal(e[0].aktion, 'Bestand außerhalb des Programms geändert');
  assert.equal(e.length, 2);
  assert.equal(e[0].inhalt!.name, 'Programm');
});

test('Anmeldungen stehen getrennt, ohne eingegebene Namen bei Fehlversuchen', async () => {
  const liste = await gut('GET', '/anmeldungen');
  assert.deepEqual(liste.map((a: { name: string }) => a.name), ['Ben', 'Anna']);
  const { liesAnmeldungen } = await import('./anmeldungen');
  const f = path.join(pOrdner, 'anmeldungen.json');
  fs.writeFileSync(f, JSON.stringify([...liste, { zeit: '2020-01-01T00:00:00.000Z', name: 'Alt', konto: '', ergebnis: 'angemeldet' }]));
  assert.equal((await liesAnmeldungen()).length, 2);
  await (await import('./anmeldungen')).raeumeAnmeldungen();
  assert.ok(!fs.readFileSync(f, 'utf-8').includes('Alt'));
});

test('Eine alte Sicherung nimmt keine Prüfung mit und vergibt keine Nummer doppelt', async () => {
  const alt = await gut('GET', '/sicherung') as Daten;
  const k = alt.kategorien.find(x => x.name === 'Haltegurt')!;
  const { id } = await gut('POST', '/artikel', { kategorieId: k.id, bezeichnung: 'Neuer Gurt' });
  const { id: ohne } = await gut('POST', '/artikel', { kategorieId: k.id, bezeichnung: 'Ohne Nachweis' });
  const da = alt.artikel.find(a => a.kategorieId === k.id && a.status !== 'ausgemustert') ?? alt.artikel.find(a => a.status === 'einsatzbereit' && a.kategorieId === alt.kategorien.find(x => x.name === 'Pressluftatmer')!.id)!;
  const art = alt.kategorien.find(x => x.id === da.kategorieId)!.pruefarten[0].id;
  await gut('POST', '/pruefungen', { datum: '2026-03-01', nachtragGrund: 'Papier', bestanden: true, pruefer: 'Kim', auftraege: [{ artikelId: id, pruefartId: k.pruefarten[0].id }] });
  await gut('POST', '/pruefungen', { datum: '2026-03-02', nachtragGrund: 'Papier', bestanden: false, pruefer: 'Kim', auftraege: [{ artikelId: da.id, pruefartId: art }] });
  await gut('PUT', `/artikel/${da.id}`, { ...da, bezeichnung: 'Falsch umbenannt' });
  const vorher = daten();
  const v = await gut('POST', '/sicherung/vorschau', { daten: alt });
  assert.deepEqual([v.pruefungen, v.maengel, v.geraete.length, v.fremd], [2, 1, 1, false]);
  assert.equal((await ruf('POST', '/sicherung', { daten: alt })).status, 400, 'Grund ist Pflicht');
  await neue();
  await gut('POST', '/sicherung', { daten: alt, grund: 'Umbenennung rückgängig' });
  const n = daten();
  assert.equal(n.pruefungen.length, vorher.pruefungen.length);
  assert.equal(n.artikel.find(a => a.id === da.id)!.bezeichnung, da.bezeichnung, 'Stammdaten kommen aus der Sicherung');
  assert.equal(n.artikel.find(a => a.id === da.id)!.status, 'defekt', 'der Zustand folgt der neueren Prüfung');
  assert.equal(n.artikel.find(a => a.id === id)!.status, 'ausgemustert');
  assert.ok(!n.artikel.some(a => a.id === ohne));
  assert.ok(n.naechsteId >= vorher.naechsteId);
  assert.ok((await neue()).some(e => e.inhalt!.felder.some(f => f.alt === 'Ohne Nachweis')), 'auch das Weggefallene steht im Protokoll');
  // Noch einmal dieselbe ändert nichts mehr.
  await gut('POST', '/sicherung', { daten: alt, grund: 'noch einmal' });
  const ohneZaehler = (d: Daten) => JSON.stringify({ ...d, naechsteId: 0 });
  assert.equal(ohneZaehler(daten()), ohneZaehler(n));
  await heil();
});

test('Ein fremder Bestand ersetzt den jetzigen ganz', async () => {
  const { beispielBestand } = await import('./vorlagen');
  const { fuehreSicherungZusammen } = await import('./domain/zusammenfuehren');
  const eigen = beispielBestand();
  const fremd = beispielBestand();
  fremd.artikel.forEach((a, i) => { a.nummer = `X-${i}`; a.bezeichnung = `Fremd ${i}`; });
  const r = fuehreSicherungZusammen(eigen, fremd);
  assert.equal(r.vorschau.fremd, true);
  assert.deepEqual(r.daten.artikel, fremd.artikel);
});

test('Kollidieren Nummern, bekommen gerettete Einträge neue', async () => {
  const { beispielBestand } = await import('./vorlagen');
  const { fuehreSicherungZusammen } = await import('./domain/zusammenfuehren');
  const { pruefeDaten } = await import('./domain/bestand');
  const jetzt = beispielBestand();
  const dort = beispielBestand();
  // Dort steht unter denselben Nummern etwas anderes, und ein Gerät mit Prüfungen fehlt samt Kategorie.
  for (const p of dort.pruefungen) p.pruefartId += 100000;
  for (const m of dort.maengel) m.gemeldetAm = '2020-01-01';
  const weg = jetzt.artikel.find(a => jetzt.pruefungen.some(p => p.artikelId === a.id))!;
  dort.artikel = dort.artikel.filter(a => a.kategorieId !== weg.kategorieId);
  const ids = new Set(dort.artikel.map(a => a.id));
  dort.pruefungen = dort.pruefungen.filter(p => ids.has(p.artikelId));
  dort.maengel = dort.maengel.filter(m => ids.has(m.artikelId));
  dort.verlauf = dort.verlauf.filter(v => ids.has(v.artikelId));
  dort.kategorien = dort.kategorien.filter(k => k.id !== weg.kategorieId);
  dort.artikel[0].nummer = weg.nummer;
  const { daten: neu } = fuehreSicherungZusammen(jetzt, dort);
  assert.doesNotThrow(() => pruefeDaten(neu));
  assert.equal(neu.pruefungen.length, jetzt.pruefungen.length + dort.pruefungen.length);
  assert.ok(neu.artikel.some(a => a.bezeichnung === weg.bezeichnung && a.nummer.startsWith(weg.nummer) && a.status === 'ausgemustert'));
});

test('Nach einem Totalausfall kommt das Protokoll aus der Sicherung zurück', async () => {
  const text = await P.protokoll.text();
  const neuerOrdner = path.join(ordner, 'neu', 'protokoll');
  const neu = P.erzeugeProtokoll(neuerOrdner);
  await neu.haengeAn([P.vermerk('Beginn der Protokollierung')], P.PROGRAMM, false);
  const r = await neu.uebernimm(text);
  assert.equal(r.abgeloest, 1);
  await neu.haengeAn([P.vermerk('danach')], P.PROGRAMM, false);
  const g = await neu.pruefe();
  assert.equal(g.fehler, null);
  assert.equal(g.eintraege, r.eintraege + 1);
  await assert.rejects(neu.uebernimm(text), /steht hier schon/);
  const z = text.split('\n');
  z.splice(2, 1);
  await assert.rejects(neu.uebernimm(z.join('\n')), /nicht unversehrt/);
  await assert.rejects(neu.uebernimm('{"version":1}'), /Nr\. 1|kein Protokoll/);
  assert.equal(fs.readdirSync(neuerOrdner).filter(n => n.startsWith('abgeloest-') && !n.endsWith('.neu')).length, 1);
});

test('Eine halb geschriebene Zeile kommt beiseite, danach geht es weiter', async () => {
  const o = path.join(ordner, 'halb');
  const p1 = P.erzeugeProtokoll(o);
  await p1.haengeAn([P.vermerk('a'), P.vermerk('b')], P.PROGRAMM, false);
  const f = path.join(o, fs.readdirSync(o)[0]);
  fs.appendFileSync(f, '{"nr":3,"zeit":"20');
  const p2 = P.erzeugeProtokoll(o);
  await p2.haengeAn([P.vermerk('c')], P.PROGRAMM, false);
  const g = await p2.pruefe();
  assert.deepEqual([g.fehler, g.eintraege, g.reste], [null, 3, 1]);
});
