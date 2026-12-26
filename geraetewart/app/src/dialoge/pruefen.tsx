import { useEffect, useState, type ReactNode } from 'react';
import { befaehigungenVon, standAm } from '../../../server/src/domain/befaehigung';
import { NACHTRAG_TAGE, brauchtDruck, istNachtrag, pruefartenVon } from '../../../server/src/domain/fristen';
import { ruf } from '../api';
import { BerichtWahl, BildWahl, MangelBilder, type NeueDatei } from '../bilder';
import { artikelName, aufzaehlung, datumDe, zahlDe, zeitDe, zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, Fassung, Mangel, PrueferAnsicht, Pruefung, Stand } from '../typen';
import { ArtikelName, Feld, Formular, Haken, Knopf, Schalter, SuchWahl, Textfeld, Welches, useAuswahl, usePruefer } from '../ui';

/** Wer hat wann geprüft? Für alle Formulare gleich. `alt`: beim Berichtigen. */
function usePruefAngaben(artikel: ArtikelAnsicht[], alt?: Pruefung, vorgabe?: { datum: string; pruefer: string }): { felder: ReactNode; angaben: Record<string, string | NeueDatei[]> } {
  const { stand } = useApp();
  const [gemerkt, merke] = usePruefer();
  const [name, setName] = useState(alt ? alt.pruefer : gemerkt || (vorgabe?.pruefer ?? ''));
  const [extern, setExtern] = useState(Boolean(alt?.prueferFirma));
  const [firma, setFirma] = useState(alt?.prueferFirma ?? '');
  const [datum, setDatum] = useState(alt?.datum ?? vorgabe?.datum ?? stand.heute);
  const [nachtragGrund, setNachtragGrund] = useState('');
  const [berichte, setBerichte] = useState<NeueDatei[]>([]);
  const [konten, setKonten] = useState<PrueferAnsicht[]>([]);
  useEffect(() => { ruf<PrueferAnsicht[]>('GET', '/pruefer').then(setKonten, () => {}); }, []);
  // Heißen zwei gleich, ist nicht klar, wer gemeint ist.
  const passend = extern ? [] : konten.filter(k => k.schluessel && k.name === name.trim());
  const nachtrag = !alt && datum !== '' && istNachtrag(datum, stand.heute);
  const konto = passend.length === 1 ? passend[0] : null;
  const alle = konten.flatMap(k => k.befaehigungen);
  // Ist für niemanden etwas hinterlegt, nutzt die Feuerwehr das nicht.
  const warnungen = extern || name.trim() === '' || datum === '' || alle.length === 0 ? [] : [...new Set(artikel.map(a => a.kategorieId))].flatMap(kid => {
    const k = stand.kategorien.find(x => x.id === kid)!;
    const b = standAm(befaehigungenVon(alle, konto?.schluessel ?? '', name), k, datum);
    return b.art === 'gueltig' ? [] : [`${k.name}: ${b.text || 'keine Befähigung hinterlegt'}`];
  });
  return {
    angaben: {
      pruefer: name, prueferKonto: konto?.schluessel ?? '', prueferFirma: extern ? firma : '',
      datum, nachtragGrund: nachtrag ? nachtragGrund : '', ...(!alt && extern && { berichte }),
    },
    felder: <>
      <SuchWahl label="Geprüft von" required frei wert={name} setze={n => { setName(n); if (!alt && !extern) merke(n); }} maxLength={80}
        optionen={extern ? [] : [...new Set(konten.map(k => k.name))].map((n): [string, string] => [n, n])} />
      <Feld label="Prüfdatum" type="date" required max={stand.heute} wert={datum} setze={setDatum} />
      {extern && <Feld label="Firma" required wert={firma} setze={setFirma} maxLength={120} />}
      {nachtrag && <Feld label="Warum erst jetzt eingetragen?" required wert={nachtragGrund} setze={setNachtragGrund} maxLength={300} placeholder="z. B. von Papier übertragen"
        hilfe={`Das Prüfdatum liegt mehr als ${NACHTRAG_TAGE} Tage zurück`} />}
      <div className="ganz"><Haken label="Externe Firma hat geprüft" wert={extern} setze={an => { setExtern(an); if (an && name === gemerkt) setName(''); if (!an && name === '') setName(gemerkt); }} /></div>
      {extern && !alt && <BerichtWahl berichte={berichte} setze={setBerichte} />}
      {warnungen.length > 0 && <div className="hinweis gelb ganz" role="status"><div><strong>{name.trim()} ist dafür nicht als befähigt hinterlegt</strong><br />{warnungen.join('. ')}. Speichern geht trotzdem, es steht dann so im Nachweis.</div></div>}
      {konto && <p className="blass ganz">{konto.ich ? 'Mit dem Speichern bestätigst du: „Ich habe diese Prüfung durchgeführt.“' : `${konto.name} muss die Prüfung danach noch selbst bestätigen.`}</p>}
    </>,
  };
}

/** Was vor jeder Berichtigung dastand. */
export function Fassungen({ fassungen }: { fassungen: Fassung[] }) {
  if (fassungen.length === 0) return null;
  const NAME: Record<string, string> = { datum: 'Datum', pruefer: 'Geprüft von', prueferFirma: 'Firma', druck: 'Prüfdruck', bemerkung: 'Bemerkung', beschreibung: 'Beschreibung', massnahme: 'Maßnahme', bestaetigt: 'Vom Prüfer bestätigt' };
  const wert = (feld: string, w: string | number | null) => (w === null || w === '' ? 'leer' : feld === 'datum' ? datumDe(String(w)) : feld === 'bestaetigt' ? zeitDe(String(w)) : feld === 'druck' ? `${zahlDe(Number(w))} bar` : `„${w}“`);
  return (
    <details><summary>Berichtigt ({fassungen.length})</summary>
      <ul className="punkte">{[...fassungen].reverse().map((f, i) => (
        <li key={i} className="umbruch">Bis {zeitDe(f.bis)}: {Object.entries(f.alt).filter(([k]) => k in NAME).map(([k, w]) => `${NAME[k]} ${wert(k, w)}`).join(', ')}. Geändert von {f.von.name}, Grund: {f.grund}</li>
      ))}</ul>
    </details>
  );
}

/** Prüfungen, die jemand anderes für mich eingetragen hat. */
export function BestaetigenFormular() {
  const { stand, sende } = useApp();
  const [liste] = useState(() => stand.pruefungen.filter(p => stand.zuBestaetigen.includes(p.id)).sort((a, b) => b.datum.localeCompare(a.datum)));
  const [weg, setWeg] = useState<ReadonlySet<number>>(new Set());
  const ids = liste.filter(p => !weg.has(p.id)).map(p => p.id);
  return (
    <Formular titel="Prüfungen bestätigen" knopf={`${ids.length} bestätigen`} gesperrt={ids.length === 0} breit
      absenden={() => sende('POST', '/pruefungen/bestaetigen', { ids }, ids.length === 1 ? 'Prüfung bestätigt' : `${ids.length} Prüfungen bestätigt`)}>
      <p>Jemand anderes hat eingetragen, dass du geprüft hast. Mit dem Bestätigen sagst du: <strong>„Ich habe diese Prüfungen durchgeführt.“</strong></p>
      <div className="kasten">{liste.map(p => <Haken key={p.id} wert={!weg.has(p.id)}
        setze={an => setWeg(alt => { const neu = new Set(alt); if (an) neu.delete(p.id); else neu.add(p.id); return neu; })}
        label={<><strong>{artikelName(stand.artikel.find(a => a.id === p.artikelId)!)}</strong>
          <small>{[p.pruefart, datumDe(p.datum), p.bestanden ? 'bestanden' : 'nicht bestanden', p.druck !== null && `${zahlDe(p.druck)} bar`, p.bemerkung, `eingetragen von ${p.eingetragenVon?.name}`].filter(Boolean).join(' · ')}</small></>} />)}</div>
      <p className="blass">Stimmt etwas nicht, nimm den Haken weg und lass die Prüfung berichtigen oder stornieren.</p>
    </Formular>
  );
}

export function StornoFormular({ pruefung: p }: { pruefung: Pruefung }) {
  const { stand, sende } = useApp();
  const [grund, setGrund] = useState('');
  const [angabeEntfernen, setAngabeEntfernen] = useState(true);
  const doppelt = p.bestanden && stand.artikel.find(a => a.id === p.artikelId)?.startPruefungen[p.pruefartId] === p.datum;
  return (
    <Formular titel="Prüfung stornieren?" knopf="Stornieren" art="gefahr" absenden={() => sende('POST', `/pruefungen/${p.id}/stornieren`, { grund, angabeEntfernen: doppelt && angabeEntfernen }, 'Prüfung storniert')}>
      <p>{p.pruefart} vom {datumDe(p.datum)}. Sie bleibt durchgestrichen stehen, zählt aber nicht mehr. Die Frist wird neu berechnet.{!p.bestanden && ' Der offene Mangel aus dieser Prüfung wird geschlossen.'}</p>
      <Feld label="Grund" required autoFocus wert={grund} setze={setGrund} maxLength={500} placeholder="z. B. falsches Gerät gewählt" />
      {doppelt && <Haken label={<>Auch „Zuletzt geprüft {datumDe(p.datum)}“ entfernen<small>Das Datum steht zusätzlich bei den Fristen. Bleibt es dort, zählt es weiter.</small></>} wert={angabeEntfernen} setze={setAngabeEntfernen} />}
    </Formular>
  );
}

/** Eine aus der Akte, sonst stehen alle importierten zur Wahl. Nur für Administratoren. */
export function ImportierteLoeschen({ nur }: { nur?: Pruefung }) {
  const { stand, sende } = useApp();
  const [grund, setGrund] = useState('');
  const [angabeEntfernen, setAngabeEntfernen] = useState(true);
  const artikel = new Map(stand.artikel.map(a => [a.id, a]));
  const liste = stand.pruefungen.filter(p => stand.importiert.includes(p.id) && !artikel.get(p.artikelId)!.sperre).sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);
  const auswahl = useAuswahl(liste.map(p => p.id));
  const weg = nur ? [nur] : liste.filter(p => auswahl.hat(p.id));
  const doppelt = weg.some(p => p.bestanden && artikel.get(p.artikelId)?.startPruefungen[p.pruefartId] === p.datum);
  return (
    <Formular titel={nur ? 'Importierte Prüfung löschen?' : 'Importierte Prüfungen löschen'} knopf={nur ? 'Löschen' : `${weg.length} löschen`} art="gefahr" gesperrt={weg.length === 0} breit={!nur}
      absenden={() => sende('POST', '/pruefungen/loeschen', { ids: weg.map(p => p.id), grund, angabeEntfernen: doppelt && angabeEntfernen }, weg.length === 1 ? 'Prüfung gelöscht' : `${weg.length} Prüfungen gelöscht`)}>
      {nur && <p>{nur.pruefart} vom {datumDe(nur.datum)}.</p>}
      <p>{nur ? 'Sie verschwindet' : 'Sie verschwinden'} aus Akte, Prüfbuch und Nachweis, die Frist wird neu berechnet.{weg.some(p => !p.bestanden && !p.storniert) && ' Ein offener Mangel daraus wird geschlossen.'} Im Protokoll bleibt stehen, was gelöscht wurde. Zurückholen geht nur über eine Sicherung, vorher wird eine angelegt.</p>
      <Feld label="Grund" required autoFocus={Boolean(nur)} wert={grund} setze={setGrund} maxLength={500} placeholder="z. B. falsche Datei importiert" />
      {doppelt && <Haken label={<>Auch dasselbe Datum unter „Zuletzt geprüft“ entfernen<small>Bleibt es dort, gilt das Gerät weiter als geprüft.</small></>} wert={angabeEntfernen} setze={setAngabeEntfernen} />}
      {!nur && <>
        {liste.length > 1 && <Haken label={`Alle ${liste.length}`} wert={auswahl.alle} setze={auswahl.schalteAlle} />}
        <ul className="liste">
          {liste.map(p => <li key={p.id}><Haken wert={auswahl.hat(p.id)} setze={() => auswahl.schalte(p.id)}
            label={<><ArtikelName a={artikel.get(p.artikelId)!} /><small>{[datumDe(p.datum), p.pruefart, p.pruefer, p.storniert ? 'storniert' : !p.bestanden && 'nicht bestanden'].filter(Boolean).join(' · ')}</small></>} /></li>)}
        </ul>
      </>}
    </Formular>
  );
}

export interface Auftrag { artikelId: number; pruefartId: number }

/** Eine Prüfung im Bericht. Dieselbe zusätzliche Prüfung an mehreren Geräten hat verschiedene IDs, ist hier aber eine. */
interface Pruefposten { schluessel: string; name: string; gruppe: string; checkliste: string[]; auftraege: Auftrag[] }

function posten(stand: Stand, artikel: ArtikelAnsicht[], nur?: Auftrag[]): Pruefposten[] {
  const alle = new Map<string, Pruefposten>();
  for (const a of artikel) {
    const kategorie = stand.kategorien.find(k => k.id === a.kategorieId)!;
    for (const p of pruefartenVon(a, kategorie)) {
      const auftrag = { artikelId: a.id, pruefartId: p.id };
      if (nur && !nur.some(x => x.artikelId === a.id && x.pruefartId === p.id)) continue;
      const eigene = a.eigenePruefarten.includes(p);
      const schluessel = eigene ? JSON.stringify([p.name, p.checkliste]) : String(p.id);
      const da = alle.get(schluessel);
      if (da) da.auftraege.push(auftrag);
      else alle.set(schluessel, { schluessel, name: p.name, gruppe: eigene ? '' : kategorie.name, checkliste: p.checkliste, auftraege: [auftrag] });
    }
  }
  return [...alle.values()];
}

/**
 * Prüfbericht für einen oder viele Artikel. Mit `auftraege` steht schon fest,
 * was geprüft wird; sonst wählt man die Prüfarten im Dialog.
 */
export function PruefFormular({ artikel, auftraege, fertig, beispiel }: {
  artikel: ArtikelAnsicht[]; auftraege?: Auftrag[]; fertig?: () => void;
  /** Schon ausgefüllt, nur für die Einführung. */
  beispiel?: { punkte: boolean; bestanden: boolean; datum: string; pruefer: string };
}) {
  const { stand, sende } = useApp();
  // Bleibt beim Ausfüllen gleich, auch wenn jemand anderes gerade etwas ändert.
  const [arten] = useState(() => posten(stand, artikel, auftraege));
  const mehrereKategorien = new Set(artikel.map(a => a.kategorieId)).size > 1;

  // Vorbelegt ist, was ansteht – gibt es nur eine Prüfart, dann diese.
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(() => new Set(
    arten.filter(p => auftraege || arten.length === 1 || p.auftraege.some(x =>
      artikel.find(a => a.id === x.artikelId)!.faelligkeiten.some(f => f.pruefartId === x.pruefartId && f.dringlichkeit !== 'ok'))).map(p => p.schluessel),
  ));
  const [haken, setHaken] = useState<Record<string, (boolean | null)[]>>(() =>
    Object.fromEntries(arten.map(p => [p.schluessel, p.checkliste.map(() => (beispiel?.punkte ? true : null))])));
  const [ergebnis, setErgebnis] = useState<'ja' | 'nein' | null>(beispiel?.bestanden ? 'ja' : null);
  const { felder, angaben } = usePruefAngaben(artikel, undefined, beispiel);
  const [druck, setDruck] = useState('');
  const [bemerkung, setBemerkung] = useState('');
  const [bilder, setBilder] = useState<string[]>([]);

  const aktive = arten.filter(p => gewaehlt.has(p.schluessel));
  const punkte = aktive.flatMap(p => haken[p.schluessel]);
  const mangelhaft = punkte.includes(false);
  const bestanden = mangelhaft ? 'nein' : ergebnis;
  const mitDruck = (p: Pruefposten) => brauchtDruck(stand.kategorien.find(k => k.id === artikel.find(a => a.id === p.auftraege[0].artikelId)!.kategorieId)!, p);
  const druckNoetig = bestanden === 'ja' && aktive.some(mitDruck);

  const absenden = async () => {
    if (aktive.length === 0) throw new Error('Bitte wählen, was geprüft wurde.');
    if (punkte.includes(null)) throw new Error('Bitte alle Punkte der Checkliste beantworten.');
    if (bestanden === null) throw new Error('Bitte das Ergebnis wählen.');
    await sende('POST', '/pruefungen', {
      auftraege: aktive.flatMap(p => p.auftraege),
      checklisten: Object.fromEntries(aktive.flatMap(p => p.auftraege.map(x => [x.pruefartId, haken[p.schluessel]]))),
      ...angaben, bilder, bemerkung, druck: zuZahl(druck), bestanden: bestanden === 'ja',
    }, bestanden === 'ja' ? 'Prüfung eingetragen' : 'Eingetragen – Mangel angelegt');
    fertig?.();
  };

  return (
    <Formular titel={artikel.length === 1 ? `${artikel[0].bezeichnung} prüfen` : `${artikel.length} Artikel prüfen`} knopf="Prüfung speichern"
      breit gesperrt={arten.length === 0} absenden={absenden}>
      {artikel.length === 1 ? <Welches a={artikel[0]} /> : <p className="blass">{aufzaehlung(artikel)}</p>}
      {arten.length === 0 && <p>Hier ist keine Prüfung hinterlegt. Das geht in der Akte unter „Fristen bearbeiten“ oder für die ganze Kategorie unter „Einstellungen“.</p>}

      {arten.map(p => (
        <section key={p.schluessel} className="kasten">
          {auftraege
            ? <strong>{p.name}</strong>
            : <Haken wert={gewaehlt.has(p.schluessel)} label={<><strong>{mehrereKategorien && p.gruppe && `${p.gruppe}: `}{p.name}</strong>
              {!p.gruppe && artikel.length > 1 && <small>nur bei {p.auftraege.length} von {artikel.length}</small>}</>}
            setze={an => setGewaehlt(alt => { const neu = new Set(alt); if (an) neu.add(p.schluessel); else neu.delete(p.schluessel); return neu; })} />}
          {gewaehlt.has(p.schluessel) && p.checkliste.length > 0 && (
            <div className="checkliste">
              {p.checkliste.map((punkt, i) => (
                <div key={i}>
                  <span>{punkt}</span>
                  <Schalter label={punkt} wert={haken[p.schluessel][i] === null ? null : haken[p.schluessel][i] ? 'ok' : 'nok'}
                    optionen={[{ wert: 'ok', text: 'OK', farbe: 'gruen' }, { wert: 'nok', text: 'Mangel', farbe: 'rot' }]}
                    setze={w => setHaken(alt => ({ ...alt, [p.schluessel]: alt[p.schluessel].map((h, j) => (j === i ? w === 'ok' : h)) }))} />
                </div>
              ))}
              <Knopf icon="check-double" onClick={() => setHaken(alt => ({ ...alt, [p.schluessel]: alt[p.schluessel].map(() => true) }))}>Alles OK</Knopf>
            </div>
          )}
        </section>
      ))}

      <div className="feld ganz ergebnis"><span>Ergebnis</span>
        <Schalter label="Ergebnis" wert={bestanden} setze={setErgebnis} optionen={[
          ...(mangelhaft ? [] : [{ wert: 'ja' as const, text: 'Bestanden', farbe: 'gruen' as const }]),
          { wert: 'nein', text: 'Nicht bestanden', farbe: 'rot' },
        ]} />
      </div>
      <div className="felder">
        {felder}
        {aktive.some(mitDruck) && <Feld label="Prüfdruck (bar)" inputMode="decimal" required={druckNoetig} wert={druck} setze={setDruck} />}
        <Textfeld label="Bemerkung" wert={bemerkung} setze={setBemerkung} maxLength={2000} />
        <BildWahl bilder={bilder} setze={setBilder} hilfe={artikel.length > 1 ? 'Hängen danach bei allen Geräten dieser Prüfung.' : undefined} />
      </div>
    </Formular>
  );
}

export function MangelFormular({ artikel }: { artikel: ArtikelAnsicht }) {
  const { sende } = useApp();
  const [beschreibung, setBeschreibung] = useState('');
  const [von, setVon] = usePruefer();
  const [imDienst, setImDienst] = useState(false);
  const [bilder, setBilder] = useState<string[]>([]);
  return (
    <Formular titel={`Mangel melden: ${artikel.bezeichnung}`} knopf="Mangel melden" absenden={() =>
      sende('POST', '/maengel', { artikelId: artikel.id, beschreibung, gemeldetVon: von, einsatzbereit: imDienst, bilder }, 'Mangel gemeldet')}>
      <Welches a={artikel} />
      <Textfeld label="Was ist kaputt?" required autoFocus wert={beschreibung} setze={setBeschreibung} maxLength={2000} />
      <BildWahl bilder={bilder} setze={setBilder} />
      <Feld label="Gemeldet von" required wert={von} setze={setVon} maxLength={80} />
      <Haken label="Weiter einsatzbereit" wert={imDienst} setze={setImDienst} />
    </Formular>
  );
}

/** Was nach dem letzten behobenen Mangel noch fehlt, bis der Artikel wieder in Dienst darf. */
export const nochNoetig = (a: ArtikelAnsicht): string | null => ({
  defekt: 'Vor dem nächsten Einsatz muss die Prüfung wiederholt und bestanden werden.',
} as Partial<Record<string, string>>)[a.statusNachMangel] ?? null;

export function BehebenFormular({ mangel, artikel }: { mangel: Mangel; artikel: ArtikelAnsicht }) {
  const { sende } = useApp();
  const danach = artikel.status === 'defekt' && artikel.offeneMaengel === 1 ? nochNoetig(artikel) : null;
  const [massnahme, setMassnahme] = useState('');
  const [von, setVon] = usePruefer();
  return (
    <Formular titel={`Mangel beheben: ${artikelName(artikel)}`} knopf="Ist behoben" absenden={() =>
      sende('POST', `/maengel/${mangel.id}/beheben`, { massnahme, behobenVon: von }, 'Mangel behoben')}>
      <p>{mangel.beschreibung}</p>
      {danach && <p className="hinweis gelb">{danach}</p>}
      <MangelBilder mangel={mangel} />
      <Textfeld label="Was wurde gemacht?" autoFocus wert={massnahme} setze={setMassnahme} maxLength={2000} />
      <Feld label="Behoben von" required wert={von} setze={setVon} maxLength={80} />
    </Formular>
  );
}

export function MangelAendern({ mangel }: { mangel: Mangel }) {
  const { sende } = useApp();
  const [beschreibung, setBeschreibung] = useState(mangel.beschreibung);
  const [massnahme, setMassnahme] = useState(mangel.massnahme);
  const [grund, setGrund] = useState('');
  return (
    <Formular titel="Mangel berichtigen" knopf="Speichern" absenden={() =>
      sende('PUT', `/maengel/${mangel.id}`, { beschreibung, massnahme, grund }, 'Mangel berichtigt')}>
      <Textfeld label="Was ist kaputt?" required autoFocus wert={beschreibung} setze={setBeschreibung} maxLength={2000} />
      {mangel.behobenAm && <Textfeld label="Was wurde gemacht?" wert={massnahme} setze={setMassnahme} maxLength={2000} />}
      <Feld label="Grund der Änderung" required wert={grund} setze={setGrund} maxLength={500} placeholder="z. B. Tippfehler" />
      <p className="blass">Der alte Text bleibt gespeichert.</p>
      <Fassungen fassungen={mangel.fassungen} />
    </Formular>
  );
}

export function PruefungAendern({ pruefung: p, artikel }: { pruefung: Pruefung; artikel: ArtikelAnsicht }) {
  const { stand, sende } = useApp();
  const { felder, angaben } = usePruefAngaben([artikel], p);
  const [grund, setGrund] = useState('');
  const [druck, setDruck] = useState(p.druck === null ? '' : String(p.druck).replace('.', ','));
  const [bemerkung, setBemerkung] = useState(p.bemerkung);
  return (
    <Formular titel={`${p.pruefart} berichtigen`} knopf="Speichern" absenden={() =>
      sende('PUT', `/pruefungen/${p.id}`, { ...angaben, druck: zuZahl(druck), bemerkung, grund }, 'Prüfung berichtigt')}>
      <div className="felder">
        {felder}
        {(p.druck !== null || brauchtDruck(stand.kategorien.find(k => k.id === artikel.kategorieId)!, { name: p.pruefart })) && <Feld label="Prüfdruck (bar)" inputMode="decimal" required={p.druck !== null} wert={druck} setze={setDruck} />}
        <Textfeld label="Bemerkung" wert={bemerkung} setze={setBemerkung} maxLength={2000} />
      </div>
      <Feld label="Grund der Änderung" required wert={grund} setze={setGrund} maxLength={500} placeholder="z. B. Tippfehler" />
      <p className="blass">Die alten Angaben bleiben gespeichert. Stimmt das Ergebnis nicht, die Prüfung stornieren und neu eintragen.</p>
    </Formular>
  );
}
