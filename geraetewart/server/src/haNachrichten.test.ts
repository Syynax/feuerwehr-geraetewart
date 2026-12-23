import assert from 'node:assert/strict';
import http from 'http';
import type { AddressInfo } from 'net';
import test, { after, before, beforeEach } from 'node:test';
import { bericht, loescheBenachrichtigung, speichereBenachrichtigung } from './domain/benachrichtigung';
import * as b from './domain/bestand';
import { heute, plusTage } from './domain/fristen';
import type { Daten } from './typen';
import { leererBestand } from './vorlagen';

/** Nachgebautes Home Assistant, das mitschreibt, was ankommt. */
let empfangen: { url: string; auth?: string; body: any }[] = [];
let antwortStatus = 200;
const ha = http.createServer((req, res) => {
  let roh = '';
  req.on('data', t => { roh += t; });
  req.on('end', () => {
    if (req.method === 'POST') empfangen.push({ url: req.url!, auth: req.headers.authorization, body: JSON.parse(roh) });
    res.writeHead(antwortStatus, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url === '/services' ? [
      { domain: 'light', services: { turn_on: {} } },
      { domain: 'notify', services: { send_message: {}, persistent_notification: {}, mobile_app_pixel_8: {} } },
    ] : []));
  });
});

let nachrichten: typeof import('./haNachrichten');
before(async () => {
  await new Promise<void>(r => { ha.listen(0, '127.0.0.1', r); });
  // config liest die Umgebung beim Laden – sie muss vor dem Import stehen.
  process.env.HA_API = `http://127.0.0.1:${(ha.address() as AddressInfo).port}`;
  process.env.SUPERVISOR_TOKEN = 'test-token';
  nachrichten = await import('./haNachrichten');
});
after(() => { ha.close(); });
beforeEach(() => { empfangen = []; antwortStatus = 200; });

const EINGABE = {
  name: 'Anna', dienst: 'mobile_app_pixel_8', aktiv: true, wochentage: [0, 1, 2, 3, 4, 5, 6], uhrzeit: '18:00',
  themen: ['ueberfaellig', 'bald'], vorlaufTage: 30, mangelSofort: false,
};
const um = (zeit: string, tage = 0) => new Date(`${plusTage(heute(), tage)}T${zeit}:00`);

function mitGeraet() {
  const d = leererBestand();
  const k = d.kategorien.find(x => x.name === 'Tragbare Leiter')!;
  const a = b.legeArtikelAn(d, { kategorieId: k.id, nummer: 'LEI-1', bezeichnung: 'Steckleiter' }, 'T');
  const versand = nachrichten.erzeugeVersand(async () => d, async fn => { fn(d); });
  return { d, a, k, versand };
}

test('Ziele: Handys zuerst, unbrauchbare Dienste fehlen', async () => {
  assert.deepEqual(await nachrichten.ladeZiele(), [
    { dienst: 'mobile_app_pixel_8', name: 'Handy: pixel 8' },
    { dienst: 'persistent_notification', name: 'Nur in Home Assistant (Glocke)' },
  ]);
});

test('Nachricht kommt zur eingestellten Zeit und nur einmal am Tag', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, EINGABE, um('09:00'));
  await versand(um('17:59'));
  assert.equal(empfangen.length, 0);
  await versand(um('18:00'));
  await versand(um('18:01'));
  assert.equal(empfangen.length, 1);
  assert.equal(empfangen[0].url, '/services/notify/mobile_app_pixel_8');
  assert.equal(empfangen[0].auth, 'Bearer test-token');
  assert.match(empfangen[0].body.message, /Prüfungen überfällig: 1\n• Steckleiter \(LEI-1\): .*nie geprüft/);
  await versand(um('18:00', 1));
  assert.equal(empfangen.length, 2);
});

test('Falscher Wochentag, ausgeschaltet oder nichts zu melden: keine Nachricht', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, { ...EINGABE, wochentage: [(um('18:00').getDay() + 1) % 7] }, um('09:00'));
  speichereBenachrichtigung(d, null, { ...EINGABE, aktiv: false }, um('09:00'));
  speichereBenachrichtigung(d, null, { ...EINGABE, themen: ['material'] }, um('09:00'));
  await versand(um('18:00'));
  assert.equal(empfangen.length, 0);
});

test('Nach der Uhrzeit angelegt: heute kommt nichts mehr', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, EINGABE, um('19:00'));
  await versand(um('19:01'));
  assert.equal(empfangen.length, 0);
});

test('Fehlschlag wird nach einer Pause wiederholt', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, EINGABE, um('09:00'));
  antwortStatus = 500;
  await versand(um('18:00'));
  await versand(um('18:01'));
  assert.equal(empfangen.length, 1);
  antwortStatus = 200;
  await versand(um('18:10'));
  assert.equal(empfangen.length, 2);
  assert.equal(d.benachrichtigungen[0].zuletzt, heute());
});

test('Vorlauf bestimmt, was als bald fällig gemeldet wird', () => {
  const { d, a, k } = mitGeraet();
  a.startPruefungen[k.pruefarten[0].id] = plusTage(heute(), -340);
  const n = speichereBenachrichtigung(d, null, EINGABE);
  assert.match(bericht(d, n, heute())!, /Fällig in den nächsten 30 Tagen: 1/);
  assert.equal(bericht(d, { ...n, vorlaufTage: 3 }, heute()), null);
});

test('Neuer Mangel wird sofort und nur einmal gemeldet', async () => {
  const { d, a } = mitGeraet();
  speichereBenachrichtigung(d, null, { ...EINGABE, themen: [], mangelSofort: true });
  speichereBenachrichtigung(d, null, EINGABE);
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Alt' }, 'T');
  const melde = nachrichten.erzeugeMangelMelder(d);
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Sprosse gebrochen' }, 'Anna');
  await melde(d);
  await melde(d);
  assert.deepEqual(empfangen.map(e => e.body.message), ['Neuer Mangel: 1\n• Steckleiter (LEI-1): Sprosse gebrochen – Anna']);
});

test('Eingaben werden geprüft, Sicherung mit und ohne Benachrichtigungen lädt', () => {
  const d = leererBestand();
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, dienst: '../light/turn_on' }), /ungültiger Name/);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, uhrzeit: '25:00' }), /Uhrzeit/);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, themen: [] }), /mindestens/);
  const n = speichereBenachrichtigung(d, null, EINGABE);
  assert.deepEqual(b.pruefeDaten(structuredClone(d)), d);
  loescheBenachrichtigung(d, n.id);
  const { benachrichtigungen: _, ...alt } = structuredClone(d);
  assert.deepEqual((b.pruefeDaten(alt) as Daten).benachrichtigungen, []);
});
