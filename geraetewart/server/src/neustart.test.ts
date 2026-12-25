import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import fs from 'fs';
import test from 'node:test';
import os from 'os';
import path from 'path';

/** Je Start ein eigener Prozess: So ist geprüft, was allein aus den Dateien wieder zusammenfindet. */
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-neustart-'));
const datei = path.join(ordner, 'geraetewart.json');
const p = path.join(ordner, 'protokoll');
test.after(() => fs.rmSync(ordner, { recursive: true }));
const laufe = (code: string) => execFileSync(process.execPath, ['-e', `(async()=>{const s=require(${JSON.stringify(path.join(__dirname, 'speicher.js'))});const P=require(${JSON.stringify(path.join(__dirname, 'protokoll.js'))});
  const aendere=(n)=>s.aendere(d=>{d.nummernZeigen=n},{aktion:'Test',wer:P.PROGRAMM});await s.starteProtokoll();${code}})().catch(e=>{console.error(e);process.exit(1)})`], { env: { ...process.env, DATA_FILE: datei }, stdio: ['ignore', 'pipe', 'pipe'] });
const jahr = () => path.join(p, fs.readdirSync(p).find(n => /^\d{4}\.jsonl$/.test(n))!);
const aktionen = (): string[] => fs.readFileSync(jahr(), 'utf-8').split('\n').filter(Boolean).map(z => JSON.parse(z).aktion);

test('Vorhandener Bestand bleibt unverändert, sein Stand ist festgehalten', async () => {
  const { beispielBestand } = await import('./vorlagen');
  const alt = beispielBestand() as unknown as Record<string, unknown>;
  // Wie von einer älteren Version geschrieben, ohne neuere Felder.
  delete alt.ausgabeZeigen;
  fs.writeFileSync(datei, JSON.stringify(alt, null, 2));
  const vorher = fs.readFileSync(datei);
  laufe('');
  assert.deepEqual(fs.readFileSync(datei), vorher);
  assert.deepEqual(fs.readFileSync(path.join(p, 'anfang.json')), vorher);
  assert.deepEqual(aktionen(), ['Beginn der Protokollierung']);
  laufe('');
  laufe('');
  assert.equal(aktionen().length, 1, 'ein Neustart ist kein Ereignis');
});

test('Absturz zwischen Protokoll und Datendatei', () => {
  laufe('await aendere(true)');
  const davor = fs.readFileSync(datei);
  laufe('await aendere(false)');
  fs.writeFileSync(datei, davor); // so, als wäre die zweite Änderung nie geschrieben worden
  laufe('');
  assert.equal(aktionen().at(-1), 'Nicht wirksam geworden: Nr. 3 bis 3');
  laufe('await aendere(false)');
  assert.deepEqual(aktionen().slice(-2), ['Nicht wirksam geworden: Nr. 3 bis 3', 'Test']);
});

test('Während es steht: fremde Datendatei und abgeschnittenes Protokoll', () => {
  fs.writeFileSync(datei, fs.readFileSync(datei, 'utf-8').replace('"version": 1', '"version":  1'));
  laufe('');
  assert.equal(aktionen().at(-1), 'Bestand außerhalb des Programms geändert');
  laufe('await aendere(true)');
  const zeilen = fs.readFileSync(jahr(), 'utf-8').split('\n').filter(Boolean);
  fs.writeFileSync(jahr(), `${zeilen.slice(0, -1).join('\n')}\n`);
  laufe('');
  assert.equal(aktionen().at(-1), `Protokoll unvollständig: Nr. ${zeilen.length} bis ${zeilen.length} fehlen`);
});
