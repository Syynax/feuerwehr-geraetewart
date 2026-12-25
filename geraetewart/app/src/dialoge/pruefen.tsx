import { useState } from 'react';
import { BildWahl, MangelBilder } from '../bilder';
import { artikelName, aufzaehlung, zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, Mangel } from '../typen';
import { ArtikelName, Feld, Formular, Haken, Knopf, Schalter, Textfeld, Welches, usePruefer } from '../ui';

export interface Auftrag { artikelId: number; pruefartId: number }

/**
 * Prüfbericht für einen oder viele Artikel. Mit `auftraege` steht schon fest,
 * was geprüft wird; sonst wählt man die Prüfarten im Dialog.
 */
export function PruefFormular({ artikel, auftraege, fertig }: { artikel: ArtikelAnsicht[]; auftraege?: Auftrag[]; fertig?: () => void }) {
  const { stand, sende } = useApp();
  const kategorieIds = new Set(artikel.map(a => a.kategorieId));
  const kategorien = stand.kategorien.filter(k => kategorieIds.has(k.id));
  const arten = kategorien.flatMap(k => k.pruefarten.map(p => ({ ...p, kategorie: k })))
    .filter(p => !auftraege || auftraege.some(x => x.pruefartId === p.id));

  // Vorbelegt ist, was ansteht – gibt es nur eine Prüfart, dann diese.
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<number>>(() => new Set(
    auftraege || arten.length === 1 ? arten.map(p => p.id)
      : artikel.flatMap(a => a.faelligkeiten.filter(x => x.dringlichkeit !== 'ok').map(x => x.pruefartId)),
  ));
  const [haken, setHaken] = useState<Record<number, (boolean | null)[]>>(() =>
    Object.fromEntries(arten.map(p => [p.id, p.checkliste.map(() => null)])));
  const [ergebnis, setErgebnis] = useState<'ja' | 'nein' | null>(null);
  const [pruefer, setPruefer] = usePruefer();
  const [datum, setDatum] = useState(stand.heute);
  const [druck, setDruck] = useState('');
  const [bemerkung, setBemerkung] = useState('');

  const aktive = arten.filter(p => gewaehlt.has(p.id));
  const punkte = aktive.flatMap(p => haken[p.id]);
  const mangelhaft = punkte.includes(false);
  const bestanden = mangelhaft ? 'nein' : ergebnis;

  const absenden = async () => {
    if (aktive.length === 0) throw new Error('Bitte wählen, was geprüft wurde.');
    if (punkte.includes(null)) throw new Error('Bitte alle Punkte der Checkliste beantworten.');
    if (bestanden === null) throw new Error('Bitte das Ergebnis wählen.');
    await sende('POST', '/pruefungen', {
      auftraege: auftraege ?? artikel.flatMap(a => aktive.filter(p => p.kategorie.id === a.kategorieId)
        .map(p => ({ artikelId: a.id, pruefartId: p.id }))),
      checklisten: Object.fromEntries(aktive.map(p => [p.id, haken[p.id]])),
      datum, pruefer, bemerkung, druck: zuZahl(druck), bestanden: bestanden === 'ja',
    }, bestanden === 'ja' ? 'Prüfung eingetragen' : 'Eingetragen – Mangel angelegt');
    fertig?.();
  };

  return (
    <Formular titel={artikel.length === 1 ? `${artikel[0].bezeichnung} prüfen` : `${artikel.length} Artikel prüfen`} knopf="Prüfung speichern"
      breit gesperrt={arten.length === 0} absenden={absenden}>
      {artikel.length === 1 ? <Welches a={artikel[0]} /> : <p className="blass">{aufzaehlung(artikel)}</p>}
      {arten.length === 0 && <p>Für diese Kategorie ist keine Prüfung hinterlegt. Das geht unter „Einstellungen“.</p>}

      {arten.map(p => (
        <section key={p.id} className="kasten">
          {auftraege
            ? <strong>{p.name}</strong>
            : <Haken wert={gewaehlt.has(p.id)} label={<strong>{kategorien.length > 1 && `${p.kategorie.name}: `}{p.name}</strong>}
              setze={an => setGewaehlt(alt => { const neu = new Set(alt); if (an) neu.add(p.id); else neu.delete(p.id); return neu; })} />}
          {gewaehlt.has(p.id) && p.checkliste.length > 0 && (
            <div className="checkliste">
              {p.checkliste.map((punkt, i) => (
                <div key={i}>
                  <span>{punkt}</span>
                  <Schalter label={punkt} wert={haken[p.id][i] === null ? null : haken[p.id][i] ? 'ok' : 'nok'}
                    optionen={[{ wert: 'ok', text: 'OK', farbe: 'gruen' }, { wert: 'nok', text: 'Mangel', farbe: 'rot' }]}
                    setze={w => setHaken(alt => ({ ...alt, [p.id]: alt[p.id].map((h, j) => (j === i ? w === 'ok' : h)) }))} />
                </div>
              ))}
              <Knopf icon="check-double" onClick={() => setHaken(alt => ({ ...alt, [p.id]: alt[p.id].map(() => true) }))}>Alles OK</Knopf>
            </div>
          )}
        </section>
      ))}

      <div className="feld ganz"><span>Ergebnis</span>
        <Schalter label="Ergebnis" wert={bestanden} setze={setErgebnis} optionen={[
          ...(mangelhaft ? [] : [{ wert: 'ja' as const, text: 'Bestanden', farbe: 'gruen' as const }]),
          { wert: 'nein', text: 'Nicht bestanden', farbe: 'rot' },
        ]} />
      </div>
      <div className="felder">
        <Feld label="Prüfer" required wert={pruefer} setze={setPruefer} maxLength={80} />
        <Feld label="Datum" type="date" required max={stand.heute} wert={datum} setze={setDatum} />
        {artikel.some(a => a.art === 'schlauch') && <Feld label="Prüfdruck (bar)" inputMode="decimal" wert={druck} setze={setDruck} />}
        <Textfeld label="Bemerkung" wert={bemerkung} setze={setBemerkung} maxLength={2000} />
      </div>
    </Formular>
  );
}

/** Schlauchpflege, Schritt 2: gewaschen und unter Druck geprüft. */
export function WaschFormular({ artikel, fertig }: { artikel: ArtikelAnsicht[]; fertig: () => void }) {
  const { stand, sende } = useApp();
  const [durchgefallen, setDurchgefallen] = useState<ReadonlySet<number>>(new Set());
  const [pruefer, setPruefer] = usePruefer();
  const [datum, setDatum] = useState(stand.heute);
  const [druck, setDruck] = useState('');
  const [bemerkung, setBemerkung] = useState('');
  return (
    <Formular titel={`${artikel.length} ${artikel.length === 1 ? 'Schlauch' : 'Schläuche'} gewaschen und geprüft`} knopf="Speichern" breit absenden={async () => {
      await sende('POST', '/schlauchpflege', {
        schritt: 'gewaschen', ids: artikel.map(a => a.id), durchgefallen: [...durchgefallen], pruefer, datum, druck: zuZahl(druck), bemerkung,
      }, durchgefallen.size ? `${durchgefallen.size} durchgefallen – als defekt markiert` : 'Alle bestanden – jetzt trocknen');
      fertig();
    }}>
      <p className="blass">Alle gelten als bestanden. Undichte Schläuche auf „Defekt“ stellen.</p>
      <div className="checkliste">
        {artikel.map(a => (
          <div key={a.id}>
            <ArtikelName a={a} />
            <Schalter label={artikelName(a)} wert={durchgefallen.has(a.id) ? 'nok' : 'ok'}
              optionen={[{ wert: 'ok', text: 'Dicht', farbe: 'gruen' }, { wert: 'nok', text: 'Defekt', farbe: 'rot' }]}
              setze={w => setDurchgefallen(alt => { const neu = new Set(alt); if (w === 'nok') neu.add(a.id); else neu.delete(a.id); return neu; })} />
          </div>
        ))}
      </div>
      <div className="felder">
        <Feld label="Prüfer" required wert={pruefer} setze={setPruefer} maxLength={80} />
        <Feld label="Datum" type="date" required max={stand.heute} wert={datum} setze={setDatum} />
        <Feld label="Prüfdruck (bar)" inputMode="decimal" wert={druck} setze={setDruck} />
        <Feld label="Bemerkung" wert={bemerkung} setze={setBemerkung} maxLength={2000} />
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
      <Haken label="Kleinigkeit – bleibt trotzdem einsatzbereit" wert={imDienst} setze={setImDienst} />
    </Formular>
  );
}

export function BehebenFormular({ mangel, name }: { mangel: Mangel; name: string }) {
  const { sende } = useApp();
  const [massnahme, setMassnahme] = useState('');
  const [von, setVon] = usePruefer();
  return (
    <Formular titel={`Mangel beheben: ${name}`} knopf="Ist behoben" absenden={() =>
      sende('POST', `/maengel/${mangel.id}/beheben`, { massnahme, behobenVon: von }, 'Mangel behoben')}>
      <p>{mangel.beschreibung}</p>
      <MangelBilder mangel={mangel} />
      <Textfeld label="Was wurde gemacht?" autoFocus wert={massnahme} setze={setMassnahme} maxLength={2000} />
      <Feld label="Behoben von" required wert={von} setze={setVon} maxLength={80} />
    </Formular>
  );
}
