import PDFDocument from 'pdfkit';
import type { Nachweis, NachweisArtikel } from './domain/nachweis';

/** Zeichnet den Nachweis als PDF im Format A4. Was darin steht, liegt als `nachweis.json` bei, damit es sich nachrechnen lässt. */

/** Immer mit dem Pfad ansprechen: Unter einem eigenen Namen liest pdfkit die Datei bei jedem Wechsel neu, das kostet Minuten. */
const SCHRIFT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf');
const FETT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSansCondensed-Bold.ttf');
const LINKS = 40;
const BREITE = 595.28 - 2 * LINKS;
const OBEN = 40;
const UNTEN = 841.89 - 62;
const GRAU = '#555555';
const ROT = '#a01219';

const tagDe = (t: string | null) => (t ? t.slice(0, 10).split('-').reverse().join('.') : '–');
const zeitDe = (z: string) => new Date(z).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const zahl = (n: number) => n.toLocaleString('de-DE');

interface Text { t: string; fett?: boolean; farbe?: string; durch?: boolean }
type Zelle = Text[];

const FELD: Record<string, string> = { datum: 'Datum', pruefer: 'Geprüft von', prueferFirma: 'Firma', druck: 'Prüfdruck', bemerkung: 'Bemerkung', beschreibung: 'Beschreibung', massnahme: 'Maßnahme', bestaetigt: 'Vom Prüfer bestätigt' };
const berichtigt = (f: NachweisArtikel['pruefungen'][number]['fassungen'][number]): string =>
  `Berichtigt ${zeitDe(f.bis)} von ${f.von}, Grund: ${f.grund}. Vorher: ${Object.entries(f.alt).filter(([k]) => k in FELD)
    .map(([k, w]) => `${FELD[k]} ${w === null || w === '' ? 'leer' : k === 'datum' ? tagDe(String(w)) : k === 'bestaetigt' ? zeitDe(String(w)) : k === 'druck' ? `${zahl(Number(w))} bar` : `„${w}“`}`).join(', ')}`;

export async function zeichneNachweis(n: Nachweis, nummer: string, pruefwert: string, json: string): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4', margins: { top: OBEN, bottom: 0, left: LINKS, right: LINKS }, bufferPages: true, autoFirstPage: false, lang: 'de-DE', font: SCHRIFT,
    info: { Title: `Nachweis ${nummer}`, Author: n.feuerwehr, Creator: 'Gerätewart', CreationDate: new Date(n.erstelltAm) },
  });
  const teile: Buffer[] = [];
  const fertig = new Promise<Buffer>((ja, nein) => { doc.on('data', t => teile.push(t)).on('end', () => ja(Buffer.concat(teile))).on('error', nein); });
  doc.file(Buffer.from(json, 'utf-8'), { name: 'nachweis.json', type: 'application/json', description: 'Inhalt dieses Nachweises. Die SHA-256-Prüfsumme dieser Datei ist der Prüfwert.', creationDate: new Date(n.erstelltAm), modifiedDate: new Date(n.erstelltAm) });
  doc.addPage();
  let y = OBEN;

  const stil = (x: Text, groesse: number) => doc.font(x.fett ? FETT : SCHRIFT).fontSize(groesse).fillColor(x.farbe ?? '#000000');
  const hoehe = (z: Zelle, breite: number, groesse: number) => z.reduce((h, x) => h + stil(x, groesse).heightOfString(x.t, { width: breite }), 0);
  const platz = (h: number, kopf?: () => void) => {
    if (y + h <= UNTEN) return;
    doc.addPage();
    y = OBEN;
    kopf?.();
  };
  const schreibe = (z: Zelle, x: number, oben: number, breite: number, groesse: number) => {
    for (const t of z) {
      stil(t, groesse).text(t.t, x, oben, { width: breite, strike: t.durch });
      oben += doc.heightOfString(t.t, { width: breite });
    }
  };
  const absatz = (t: string, { groesse = 9, ...x }: Partial<Text> & { groesse?: number } = {}, danach = 4) => {
    const h = hoehe([{ t, ...x }], BREITE, groesse);
    platz(h);
    schreibe([{ t, ...x }], LINKS, y, BREITE, groesse);
    y += h + danach;
  };

  /** Zeile einer Tabelle. Passt sie auf keine Seite, geht sie auf der nächsten weiter. */
  const zeile = (zellen: Zelle[], breiten: number[], kopf?: () => void, grund?: string) => {
    let rest = zellen;
    for (;;) {
      const h = Math.max(...rest.map((z, i) => hoehe(z, breiten[i] - 6, 7.5))) + 6;
      if (h <= UNTEN - OBEN - 60) {
        platz(h, kopf);
        if (grund) doc.rect(LINKS, y, BREITE, h).fill(grund);
        let x = LINKS;
        rest.forEach((z, i) => { schreibe(z, x + 3, y + 3, breiten[i] - 6, 7.5); x += breiten[i]; });
        y += h;
        doc.moveTo(LINKS, y).lineTo(LINKS + BREITE, y).lineWidth(0.4).strokeColor('#bbbbbb').stroke();
        return;
      }
      // Nur ausgeschriebene Bemerkungen werden so lang. Geteilt wird je Zelle nach Absätzen, notfalls mitten im Text.
      const teilen = (z: Zelle): [Zelle, Zelle] => {
        const laenge = z.reduce((s, t) => s + t.t.length, 0);
        if (laenge < 2) return [z, []];
        let weg = Math.ceil(laenge / 2);
        const a: Zelle = [], b: Zelle = [];
        for (const t of z) {
          if (weg >= t.t.length) a.push(t);
          else if (weg <= 0) b.push(t);
          else { const s = t.t.lastIndexOf(' ', weg); const i = s > 0 ? s : weg; a.push({ ...t, t: t.t.slice(0, i) }); b.push({ ...t, t: t.t.slice(i).trimStart() }); }
          weg -= t.t.length;
        }
        return [a, b];
      };
      const paare = rest.map((z, i) => (hoehe(z, breiten[i] - 6, 7.5) > (UNTEN - OBEN) / 3 ? teilen(z) : [z, []] as [Zelle, Zelle]));
      zeile(paare.map(p => p[0]), breiten, kopf, grund);
      rest = paare.map(p => p[1]);
    }
  };
  /** `wozu` steht über dem Kopf, wenn die Tabelle auf der nächsten Seite weitergeht. */
  const tabelle = (titel: string[], breiten: number[], zeilen: Zelle[][], wozu: string) => {
    const kopf = () => zeile(titel.map(t => [{ t, fett: true }]), breiten, undefined, '#eeeeee');
    platz(50);
    kopf();
    for (const z of zeilen) zeile(z, breiten, () => { absatz(`${wozu} – Fortsetzung`, { groesse: 8, farbe: GRAU }, 3); kopf(); });
  };

  // --- Erste Seite ---
  stil({ t: '', farbe: GRAU }, 10).text(n.feuerwehr, LINKS, y);
  y += 16;
  absatz('Nachweis über Prüfungen und Mängel', { fett: true, groesse: 18 }, 8);
  const angaben: [string, string][] = [
    ['Umfang', n.umfang],
    ['Zeitraum', n.von ? `${tagDe(n.von)} bis ${tagDe(n.bis)}` : `Von Beginn an bis ${tagDe(n.bis)}`],
    ['Erstellt', `${zeitDe(n.erstelltAm)} von ${n.erstelltVon}`],
    ['Nachweis-Nr.', nummer],
    ['Prüfwert', pruefwert],
  ];
  for (const [k, w] of angaben) zeile([[{ t: k, fett: true }], [{ t: w }]], [90, BREITE - 90]);
  y += 12;

  const z = n.zahlen;
  absatz('Zusammenfassung', { fett: true, groesse: 12 });
  const werte: [string, number, boolean?][] = [
    ['Geräte', z.artikel], ['Davon mit überfälliger Prüfung', z.ueberfaellig, z.ueberfaellig > 0],
    ['Prüfungen', z.pruefungen], ['Bestanden', z.bestanden], ['Nicht bestanden', z.nichtBestanden, z.nichtBestanden > 0],
    ['Storniert (falsch eingetragen, mit Grund aufgeführt)', z.storniert, z.storniert > 0], ['Nachträglich berichtigt', z.berichtigt], ['Nachgetragen (mehr als 14 Tage nach der Prüfung)', z.nachgetragen],
    ...(n.befaehigungen ? [['Ohne gültige Befähigung des Prüfers im Programm', z.ohneBefaehigung, z.ohneBefaehigung > 0] as [string, number, boolean]] : []),
    ['Vom Prüfer noch nicht bestätigt', z.unbestaetigt], ['Von einer Firma geprüft, Prüfbericht fehlt', z.berichtFehlt],
    ['Mängel', z.maengel], ['Davon noch offen', z.maengelOffen, z.maengelOffen > 0],
  ];
  for (const [k, w, rot] of werte) zeile([[{ t: k }], [{ t: zahl(w), fett: true, farbe: rot ? ROT : undefined }]], [BREITE - 70, 70]);
  y += 12;

  absatz('Hinweise', { fett: true, groesse: 12 });
  const p = n.protokoll;
  const hinweise = [
    'Aufgeführt ist alles, was im Zeitraum geprüft, eingetragen, berichtigt oder storniert wurde, dazu alle Mängel, die im Zeitraum offen waren.',
    'Fristen und Zustand gelten für den Zeitpunkt, an dem dieser Nachweis erstellt wurde. Ausgemusterte Geräte stehen nur darin, wenn es im Zeitraum etwas zu ihnen gab.',
    p.fehler ? `ACHTUNG: Das Protokoll ist nicht unversehrt. ${p.fehler}` : `Das Protokoll des Programms wurde dabei nachgerechnet: Alle ${zahl(p.eintraege)} Einträge sind vollständig und unverändert.`,
    ...(p.seit ? [`Es beginnt am ${zeitDe(p.seit)} Uhr. Was davor eingetragen wurde, ist nicht auf diese Weise gesichert.`] : []),
    ...(z.ohneEintragender > 0 ? [`Bei ${zahl(z.ohneEintragender)} Prüfungen ist nicht gespeichert, wer sie wann eingetragen hat. Sie stammen aus einer Version vor 1.14.0.`] : []),
    'Bestätigt ist eine Prüfung, wenn der Prüfer sie mit eigenem Konto selbst eingetragen oder ihr nachträglich zugestimmt hat. Das gibt es seit Version 1.16.0.',
    ...(n.befaehigungen ? ['Die Befähigung ist so angegeben, wie sie am Prüftag im Programm hinterlegt war. Die Urkunden liegen beim Träger.'] : ['Befähigungen der Prüfer sind im Programm nicht hinterlegt.']),
    n.rechtesystem ? 'Das Rechtesystem ist eingeschaltet.' : 'Das Rechtesystem ist ausgeschaltet: Jeder mit Zugang kann alles eintragen und ändern.',
  ];
  for (const h of hinweise) absatz(`• ${h}`, { groesse: 8, farbe: h.startsWith('ACHTUNG') ? ROT : undefined }, 2);
  if (p.nr > 0) absatz(`• Letzter Eintrag im Protokoll: Nr. ${zahl(p.nr)}, Prüfsumme ${p.hash}`, { groesse: 8 }, 2);

  platz(90);
  y = Math.max(y + 40, UNTEN - 60);
  const halb = (BREITE - 30) / 2;
  [LINKS, LINKS + halb + 30].forEach((x, i) => {
    doc.moveTo(x, y).lineTo(x + halb, y).lineWidth(0.6).strokeColor('#000000').stroke();
    stil({ t: '', farbe: GRAU }, 8).text(i === 0 ? 'Ort, Datum, Unterschrift Gerätewart' : 'Ort, Datum, Unterschrift Leitung', x, y + 3);
  });

  // --- Je Artikel ---
  const mitEintrag = n.artikel.filter(a => a.pruefungen.length > 0 || a.maengel.length > 0 || n.artikel.length === 1);
  const ohneEintrag = n.artikel.filter(a => !mitEintrag.includes(a));
  if (mitEintrag.length > 0) { doc.addPage(); y = OBEN; }
  const frist = (f: NachweisArtikel['fristen'][number]): Text => ({
    t: `${f.name}: zuletzt ${tagDe(f.letzte)}${f.ohneBericht ? ' (Angabe ohne Prüfbericht)' : ''}, ${f.ohneFrist ? 'ohne feste Frist' : f.naechste ? `nächste ${tagDe(f.naechste)}` : 'noch nie geprüft'}${f.ueberfaellig ? ' – ÜBERFÄLLIG' : ''}`,
    farbe: f.ueberfaellig ? ROT : undefined,
  });
  let nr = 0;
  for (const a of mitEintrag) {
    // Bei großen Beständen dauert es: zwischendurch andere Anfragen bedienen.
    if (nr++ % 10 === 9) await new Promise(r => { setImmediate(r); });
    platz(110);
    absatz(a.name, { fett: true, groesse: 11 }, 1);
    absatz([`Nr. ${a.nummer}`, a.kategorie, a.barcodes.length > 0 && `Barcode ${a.barcodes.join(', ')}`, a.seriennummer && `Seriennummer ${a.seriennummer}`, a.hersteller, a.baujahr && `Baujahr ${a.baujahr}`, a.standort, a.status]
      .filter(Boolean).join(' · '), { groesse: 8, farbe: GRAU }, 3);
    for (const f of a.fristen) { const { t, farbe } = frist(f); absatz(t, { groesse: 8, farbe }, 1); }
    y += 4;
    if (a.pruefungen.length > 0) tabelle(['Datum', 'Prüfung', 'Ergebnis', 'Geprüft von', 'Einzelheiten'], [55, 100, 65, 85, BREITE - 305], a.pruefungen.map(x => {
      const durch = x.storniert !== null;
      const ok = x.checkliste.filter(c => c.ok).map(c => c.punkt);
      const nicht = x.checkliste.filter(c => !c.ok).map(c => c.punkt);
      const mehr: (Text | false)[] = [
        durch && { t: `STORNIERT ${zeitDe(x.storniert!.am)} von ${x.storniert!.von}, Grund: ${x.storniert!.grund}`, fett: true, farbe: ROT },
        x.druck !== null && { t: `Prüfdruck ${zahl(x.druck)} bar` },
        nicht.length > 0 && { t: `Nicht in Ordnung: ${nicht.join(', ')}`, farbe: ROT }, ok.length > 0 && { t: `In Ordnung: ${ok.join(', ')}` },
        x.bemerkung !== '' && { t: `Bemerkung: ${x.bemerkung}` },
        { t: x.eingetragenAm ? `Eingetragen ${zeitDe(x.eingetragenAm)} von ${x.eingetragenVon}` : 'Eingetragen: nicht gespeichert', farbe: GRAU },
        x.nachtragGrund !== '' && { t: `Nachgetragen: ${x.nachtragGrund}` },
        x.bestaetigtAm !== null && { t: `Vom Prüfer bestätigt ${zeitDe(x.bestaetigtAm)}`, farbe: GRAU }, x.bestaetigungFehlt && { t: 'Vom Prüfer noch nicht bestätigt' },
        ...x.berichte.map(b => {
          const was = b.foto ? 'Bild zur Prüfung' : `Prüfbericht ${b.name}`;
          return { t: b.entfernt === null ? `${was}, Prüfsumme ${b.summe.slice(0, 16)}…` : `${was} entfernt, Grund: ${b.entfernt}` };
        }),
        x.berichtFehlt && { t: 'Prüfbericht der Firma fehlt', farbe: ROT },
        ...x.fassungen.map(f => ({ t: berichtigt(f) })),
      ];
      const b = x.befaehigung;
      const befaehigt: Text[] = !b || b.art === 'extern' || (b.art === 'fehlt' && !n.befaehigungen) ? []
        : [b.art === 'gueltig' ? { t: b.text, farbe: GRAU } : { t: b.art === 'fehlt' ? 'Befähigung nicht hinterlegt' : `Befähigung ungültig: ${b.text}`, farbe: ROT }];
      return [
        [{ t: tagDe(x.datum), durch }], [{ t: x.pruefart, durch }, ...(x.grundlage ? [{ t: `nach ${x.grundlage}`, farbe: GRAU }] : [])],
        [durch ? { t: 'Storniert', fett: true } : x.bestanden ? { t: 'Bestanden' } : { t: 'Nicht bestanden', fett: true, farbe: ROT }],
        [{ t: x.pruefer, durch }, ...(x.prueferFirma ? [{ t: x.prueferFirma }] : []), ...befaehigt], mehr.filter(m => m !== false),
      ];
    }), `${a.name}, Nr. ${a.nummer}`);
    if (a.maengel.length > 0) {
      y += 5;
      tabelle(['Gemeldet', 'Mangel', 'Behoben', 'Einzelheiten'], [85, 160, 85, BREITE - 330], a.maengel.map(m => [
        [{ t: tagDe(m.gemeldetAm) }, { t: m.gemeldetVon }], [{ t: m.beschreibung }],
        m.behobenAm ? [{ t: tagDe(m.behobenAm) }, { t: m.behobenVon }] : [{ t: 'Offen', fett: true, farbe: ROT }],
        [
          ...(m.massnahme ? [{ t: `Maßnahme: ${m.massnahme}` }] : []), ...(m.bilder > 0 ? [{ t: m.bilder === 1 ? '1 Bild im Programm' : `${m.bilder} Bilder im Programm` }] : []),
          ...(m.eingetragenAm ? [{ t: `Eingetragen ${zeitDe(m.eingetragenAm)} von ${m.eingetragenVon}`, farbe: GRAU }] : []),
          ...(m.behobenEingetragenVon ? [{ t: `Behebung eingetragen von ${m.behobenEingetragenVon}`, farbe: GRAU }] : []), ...m.fassungen.map(f => ({ t: berichtigt(f) })),
        ],
      ]), `${a.name}, Nr. ${a.nummer}`);
    }
    y += 16;
  }

  if (ohneEintrag.length > 0) {
    platz(110);
    absatz('Im Zeitraum ohne Prüfung und ohne Mangel', { fett: true, groesse: 12 });
    tabelle(['Name', 'Nummer', 'Kategorie', 'Fristen'], [130, 65, 95, BREITE - 290], ohneEintrag.map(a => [
      [{ t: a.name }], [{ t: a.nummer }], [{ t: a.kategorie }], a.fristen.length > 0 ? a.fristen.map(frist) : [{ t: 'Keine Prüfung vorgesehen' }],
    ]), 'Im Zeitraum ohne Prüfung und ohne Mangel');
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    stil({ t: '', farbe: GRAU }, 6.5).text(`Nachweis-Nr. ${nummer} · Prüfwert ${pruefwert}`, LINKS, 841.89 - 40, { lineBreak: false });
    doc.text(`Seite ${i + 1} von ${count}`, LINKS, 841.89 - 40, { width: BREITE, align: 'right', lineBreak: false });
  }
  doc.end();
  return fertig;
}
