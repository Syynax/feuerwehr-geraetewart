import { useCallback, useEffect, useState } from 'react';
import { BEREICHE, BEREICH_NAMEN, type Geltung, type Rolle, type Stufen } from '../../../server/src/domain/rechte';
import { ruf, type Methode } from '../api';
import { useApp } from '../kontext';
import type { Befaehigung, PersonAnsicht, RechteAnsicht } from '../typen';
import { datumDe } from '../hilfen';
import { Feld, Formular, Haken, Icon, Knopf, Leer, Seite, SuchWahl, Textfeld, Wahl } from '../ui';

type Speichern = (methode: Methode, pfad: string, body: unknown, erfolg: string) => Promise<void>;

/** Nur für Administratoren: wer welche Rolle hat und was eine Rolle darf. */
export function Rechte() {
  const { stand, sende, oeffne, meldung } = useApp();
  const [r, setR] = useState<RechteAnsicht | null>(null);
  const [fehler, setFehler] = useState('');
  const lade = useCallback(() => ruf<RechteAnsicht>('GET', '/rechte').then(neu => { setR(neu); setFehler(''); }, (e: Error) => setFehler(e.message)), []);
  useEffect(() => { void lade(); }, [lade]);
  if (!r) return <Seite titel="Personen & Rechte">{fehler && <p className="hinweis rot">{fehler}</p>}</Seite>;

  const speichere: Speichern = async (...args) => {
    await sende(...args);
    await lade();
  };
  const rollenVon = (p: PersonAnsicht) => (p.admin || p.haAdmin ? 'Admin' : r.rollen.filter(x => p.rollenIds.includes(x.id)).map(x => x.name).join(', '));
  const ohne = r.personen.filter(p => !rollenVon(p));
  const ohneText = r.rollen.find(x => x.id === r.ohneRolle)?.name;

  return (
    <Seite titel="Personen & Rechte">
      <section className="karte">
        <h2>Rechtesystem <span className={`marke ${r.aktiv ? 'gruen' : 'grau'}`}>{r.aktiv ? 'Ein' : 'Aus'}</span></h2>
        {r.aktiv ? <>
          <p>Jeder sieht nur, was seine Rolle erlaubt. Alles andere schickt das Programm gar nicht erst an den Browser.</p>
          <div className="felder">
            <OhneRolle r={r} wert={r.ohneRolle} setze={ohneRolle => void speichere('PUT', '/rechte', { aktiv: true, ohneRolle }, 'Gespeichert').catch((e: Error) => meldung(e.message, true))} />
          </div>
          <Knopf art="flach" icon="lock-open" onClick={() => oeffne(
            <Formular titel="Rechtesystem ausschalten?" knopf="Ausschalten" art="gefahr" absenden={() => speichere('PUT', '/rechte', { aktiv: false, ohneRolle: r.ohneRolle }, 'Rechtesystem ist aus')}>
              <p>Danach sieht und darf wieder jeder alles, der das Programm öffnen kann. Rollen und Zuordnungen bleiben gespeichert.</p>
            </Formular>)}>Ausschalten</Knopf>
        </> : <>
          <p>Im Moment sieht und darf jeder alles, der das Programm öffnen kann. Gib zuerst unten den Personen ihre Rollen und schalte dann ein.</p>
          <Knopf icon="lock" art="haupt" onClick={() => oeffne(<Einschalten r={r} ohne={ohne} speichere={speichere} />)}>Rechtesystem einschalten</Knopf>
        </>}
      </section>

      <section className="karte">
        <h2>Personen</h2>
        {!r.haLesbar && <p className="hinweis gelb">Home Assistant nennt seine Benutzer gerade nicht. Hier stehen deshalb nur die Benutzer aus der Konfiguration des Add-ons und alle, die das Programm seit dem letzten Start geöffnet haben.</p>}
        {r.personen.length === 0 ? <Leer icon="user">Noch niemand bekannt.</Leer> : (
          <ul className="liste klickbar">
            {r.personen.map(p => (
              <li key={p.schluessel}><button type="button" onClick={() => oeffne(<PersonFormular person={p} r={r} speichere={speichere} />)}>
                <div><strong>{p.name}{p.schluessel === r.ich && ' (du)'}</strong><small>{p.unbekannt ? 'Gibt es nicht mehr' : p.schluessel.startsWith('ha:') ? 'Home Assistant' : 'Benutzer aus dem Add-on'}</small></div>
                {rollenVon(p)
                  ? <span className={`marke ${p.admin || p.haAdmin ? 'blau' : 'gruen'}`}>{rollenVon(p)}</span>
                  : <span className="marke grau">{ohneText ? `${ohneText} (Standard)` : 'Keine Rolle'}</span>}
              </button></li>
            ))}
          </ul>
        )}
      </section>

      <section className="karte">
        <h2>Befähigung zum Prüfen</h2>
        <p>Wer darf was prüfen, und seit wann? Beim Prüfen warnt das Programm, wenn nichts Gültiges hinterlegt ist, und schreibt es in den Nachweis. Gesperrt wird nichts.</p>
        {r.befaehigungen.length > 0 && <ul className="liste klickbar">
          {[...r.befaehigungen].sort((a, b) => a.name.localeCompare(b.name, 'de')).map(b => (
            <li key={b.id}><button type="button" onClick={() => oeffne(<BefaehigungFormular alt={b} r={r} speichere={speichere} />)}>
              <div><strong>{b.name}</strong><small>{b.qualifikation}</small><small>Gilt für: {geltungText(b.fuer, stand.kategorien)}</small></div>
              <GueltigMarke b={b} heute={stand.heute} />
            </button></li>
          ))}
        </ul>}
        <Knopf icon="plus" onClick={() => oeffne(<BefaehigungFormular r={r} speichere={speichere} />)}>Befähigung eintragen</Knopf>
      </section>

      <section className="karte">
        <h2>Rollen</h2>
        <p>Wer mehrere Rollen hat, darf alles, was eine davon erlaubt.</p>
        <ul className="liste klickbar">
          {r.rollen.map(x => (
            <li key={x.id}><button type="button" onClick={() => oeffne(<RolleFormular alt={x} speichere={speichere} />)}>
              <div><strong>{x.name}</strong><small>{x.beschreibung}</small><small>Gilt für: {geltungText(x.fuer, stand.kategorien)}</small></div>
            </button></li>
          ))}
        </ul>
        <Knopf icon="plus" onClick={() => oeffne(<RolleFormular speichere={speichere} />)}>Rolle anlegen</Knopf>
      </section>
    </Seite>
  );
}

function geltungText(fuer: Geltung, kategorien: { id: number; name: string }[]): string {
  if (!Array.isArray(fuer)) return { alle: 'alle Schläuche und Geräte', schlauch: 'nur Schläuche', geraet: 'nur Geräte' }[fuer];
  return kategorien.filter(k => fuer.includes(k.id)).map(k => k.name).join(', ') || 'nichts (Kategorie gelöscht)';
}

function OhneRolle({ r, wert, setze }: { r: RechteAnsicht; wert: number | null; setze: (w: number | null) => void }) {
  return <Wahl label="Wer keine Rolle hat" wert={String(wert ?? '')} setze={w => setze(w ? Number(w) : null)}
    optionen={[['', 'sieht nichts'], ...r.rollen.map(x => [x.id, `gilt als ${x.name}`] as [number, string])]} />;
}

function Einschalten({ r, ohne, speichere }: { r: RechteAnsicht; ohne: PersonAnsicht[]; speichere: Speichern }) {
  const [ohneRolle, setOhneRolle] = useState(r.ohneRolle);
  const andere = ohne.filter(p => p.schluessel !== r.ich);
  return (
    <Formular titel="Rechtesystem einschalten?" knopf="Einschalten" gesperrt={!r.ich}
      absenden={() => speichere('PUT', '/rechte', { aktiv: true, ohneRolle }, 'Rechtesystem ist ein')}>
      {r.ich
        ? <p>Es gilt sofort. <strong>Du wirst Administrator</strong> und darfst weiterhin alles, ebenso die Administratoren von Home Assistant.</p>
        : <p className="hinweis rot"><Icon name="triangle-exclamation" /> Das Programm weiß gerade nicht, wer du bist – du kämst selbst nicht mehr hinein. Bitte über Home Assistant öffnen oder anmelden.</p>}
      <OhneRolle r={r} wert={ohneRolle} setze={setOhneRolle} />
      {andere.length > 0 && <p className="blass">Noch ohne Rolle: {andere.map(p => p.name).join(', ')}</p>}
    </Formular>
  );
}

function PersonFormular({ person, r, speichere }: { person: PersonAnsicht; r: RechteAnsicht; speichere: Speichern }) {
  const [admin, setAdmin] = useState(person.admin);
  const [ids, setIds] = useState(person.rollenIds);
  return (
    <Formular titel={person.name} knopf="Speichern" absenden={() => speichere('PUT', '/rechte/personen',
      { schluessel: person.schluessel, name: person.name, admin, rollenIds: ids }, `${person.name} gespeichert`)}>
      {person.haAdmin && <p className="hinweis blau"><Icon name="circle-info" /> Administrator in Home Assistant. Darf hier immer alles, damit sich niemand aussperrt.</p>}
      {person.unbekannt && <p className="hinweis gelb">Diese Person gibt es weder in Home Assistant noch in der Konfiguration des Add-ons. Ohne Haken verschwindet sie aus der Liste.</p>}
      {!person.haAdmin && <>
        <h3>Rollen</h3>
        {r.rollen.map(x => <Haken key={x.id} wert={ids.includes(x.id)} setze={an => setIds(alt => (an ? [...alt, x.id] : alt.filter(i => i !== x.id)))}
          label={<><strong>{x.name}</strong><small>{x.beschreibung}</small></>} />)}
        <h3>Verwaltung</h3>
        <Haken wert={admin} setze={setAdmin} label={<><strong>Administrator</strong><small>Darf alles, auch Rechte vergeben, Daten importieren und Sicherungen einspielen.</small></>} />
      </>}
    </Formular>
  );
}

function GeltungWahl({ fuer, setze }: { fuer: Geltung; setze: (f: Geltung) => void }) {
  const { stand } = useApp();
  return <>
    <Wahl label="Gilt für" wert={Array.isArray(fuer) ? 'auswahl' : fuer} setze={w => setze(w === 'auswahl' ? [] : w as Geltung)}
      optionen={[['alle', 'Alle Schläuche und Geräte'], ['schlauch', 'Nur Schläuche'], ['geraet', 'Nur Geräte'], ['auswahl', 'Nur bestimmte Kategorien …']]} />
    {Array.isArray(fuer) && <div className="kasten ganz">{stand.kategorien.map(k => <Haken key={k.id} label={k.name} wert={fuer.includes(k.id)}
      setze={an => setze(an ? [...fuer, k.id] : fuer.filter(i => i !== k.id))} />)}</div>}
  </>;
}

/** So lange vorher ist zu sehen, dass eine Befähigung ausläuft. */
const VORLAUF_TAGE = 60;
function GueltigMarke({ b, heute }: { b: Befaehigung; heute: string }) {
  if (b.seit > heute) return <span className="marke grau">Ab {datumDe(b.seit)}</span>;
  if (b.bis === null) return <span className="marke gruen">Gültig</span>;
  if (b.bis < heute) return <span className="marke rot">Abgelaufen {datumDe(b.bis)}</span>;
  const bald = (Date.parse(b.bis) - Date.parse(heute)) / 86_400_000 <= VORLAUF_TAGE;
  return <span className={`marke ${bald ? 'gelb' : 'gruen'}`}>Bis {datumDe(b.bis)}</span>;
}

function BefaehigungFormular({ alt, r, speichere }: { alt?: Befaehigung; r: RechteAnsicht; speichere: Speichern }) {
  const { stand, oeffne, schliesse } = useApp();
  const [name, setName] = useState(alt?.name ?? '');
  const [qualifikation, setQualifikation] = useState(alt?.qualifikation ?? '');
  const [fuer, setFuer] = useState<Geltung>(alt?.fuer ?? 'alle');
  const [seit, setSeit] = useState(alt?.seit ?? '');
  const [bis, setBis] = useState(alt?.bis ?? '');
  const [beauftragtVon, setBeauftragtVon] = useState(alt?.beauftragtVon ?? '');
  const [urkunde, setUrkunde] = useState(alt?.urkunde ?? false);
  const passend = r.personen.filter(p => p.name === name.trim());
  const konto = alt && name.trim() === alt.name ? alt.konto : passend.length === 1 ? passend[0].schluessel : '';
  return (
    <Formular titel={alt ? `Befähigung: ${alt.name}` : 'Befähigung eintragen'} knopf="Speichern" breit absenden={() => {
      if (passend.length > 1 && !konto) throw new Error(`${name} gibt es mehrfach. Bitte die Namen in Home Assistant unterscheiden.`);
      return speichere(alt ? 'PUT' : 'POST', `/rechte/befaehigungen${alt ? `/${alt.id}` : ''}`, { konto, name, qualifikation, fuer, seit, bis: bis || null, beauftragtVon, urkunde }, 'Befähigung gespeichert');
    }}>
      <div className="felder">
        <SuchWahl label="Person" required frei wert={name} setze={setName} maxLength={80} optionen={[...new Set(r.personen.map(p => p.name))].map((n): [string, string] => [n, n])} />
        <Feld label="Qualifikation" required wert={qualifikation} setze={setQualifikation} maxLength={200} placeholder="z. B. Gerätewart nach FwDV 2" />
        {name.trim() !== '' && !konto && passend.length === 0 && <p className="blass ganz">{name.trim()} hat hier kein Konto. Das geht, nur bestätigen kann diese Person ihre Prüfungen dann nicht.</p>}
        <GeltungWahl fuer={fuer} setze={setFuer} />
        <Feld label="Gültig ab" type="date" required wert={seit} setze={setSeit} />
        <Feld label="Gültig bis" type="date" wert={bis} setze={setBis} min={seit || undefined} hilfe="Leer heißt: unbefristet" />
        <Feld label="Beauftragt durch" wert={beauftragtVon} setze={setBeauftragtVon} maxLength={120} placeholder="z. B. Wehrführung" />
      </div>
      <Haken wert={urkunde} setze={setUrkunde} label={<><strong>Urkunde liegt vor</strong><small>Die Urkunde selbst bleibt in der Personalakte und kommt nicht ins Programm.</small></>} />
      {alt && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel="Befähigung löschen?" knopf="Löschen" art="gefahr" absenden={async () => {
          await speichere('DELETE', `/rechte/befaehigungen/${alt.id}`, undefined, 'Befähigung gelöscht');
          schliesse();
        }}><p>Gedacht für falsch Eingetragenes. Endet sie, trage oben besser „Gültig bis“ ein{alt.bis === null ? `, etwa ${datumDe(stand.heute)}` : ''}. An den Prüfungen bleibt der Stand von damals stehen.</p></Formular>)}>Befähigung löschen</Knopf>}
    </Formular>
  );
}

function RolleFormular({ alt, speichere }: { alt?: Rolle; speichere: Speichern }) {
  const { oeffne, schliesse } = useApp();
  const [name, setName] = useState(alt?.name ?? '');
  const [beschreibung, setBeschreibung] = useState(alt?.beschreibung ?? '');
  const [fuer, setFuer] = useState<Geltung>(alt?.fuer ?? 'alle');
  const [stufen, setStufen] = useState<Stufen>(() => alt?.stufen ?? Object.fromEntries(BEREICH_NAMEN.map(b => [b, b === 'bestand' ? 1 : 0])) as Stufen);
  // Ohne den Artikel zu sehen, geht nichts anderes mit ihm.
  const ohneBestand = stufen.bestand === 0;
  const wahl = (b: typeof BEREICH_NAMEN[number]) => (
    <Wahl key={b} label={BEREICHE[b].name} wert={String(BEREICHE[b].jeArtikel && ohneBestand ? 0 : stufen[b])} disabled={b !== 'bestand' && BEREICHE[b].jeArtikel && ohneBestand}
      setze={w => setStufen(s => ({ ...s, [b]: Number(w) }))} optionen={BEREICHE[b].stufen.map((t, i) => [i, t])} />
  );
  return (
    <Formular titel={alt ? alt.name : 'Rolle anlegen'} knopf="Speichern" breit absenden={() => {
      const gueltig = ohneBestand ? Object.fromEntries(BEREICH_NAMEN.map(b => [b, BEREICHE[b].jeArtikel ? 0 : stufen[b]])) : stufen;
      return speichere(alt ? 'PUT' : 'POST', alt ? `/rechte/rollen/${alt.id}` : '/rechte/rollen', { name, beschreibung, fuer, stufen: gueltig }, `${name} gespeichert`);
    }}>
      <Feld label="Name" required autoFocus={!alt} maxLength={60} wert={name} setze={setName} placeholder="z. B. Jugendwart" />
      <Textfeld label="Wozu?" rows={3} maxLength={300} wert={beschreibung} setze={setBeschreibung} />
      <h3>Bei Schläuchen und Geräten</h3>
      <GeltungWahl fuer={fuer} setze={setFuer} />
      <div className="felder weit">{BEREICH_NAMEN.filter(b => BEREICHE[b].jeArtikel).map(wahl)}</div>
      <h3>Alles andere</h3>
      <div className="felder weit">{BEREICH_NAMEN.filter(b => !BEREICHE[b].jeArtikel).map(wahl)}</div>
      {alt && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${alt.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await speichere('DELETE', `/rechte/rollen/${alt.id}`, undefined, 'Rolle gelöscht');
          schliesse();
        }}><p>Das geht nur, wenn niemand mehr diese Rolle hat.</p></Formular>)}>Rolle löschen</Knopf>}
    </Formular>
  );
}
