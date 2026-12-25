import { useState } from 'react';
import { datumDe } from '../hilfen';
import { useApp } from '../kontext';
import type { Stand } from '../typen';
import { Feld, Formular, Knopf, Leer, Schalter, Seite, usePruefer, Wahl } from '../ui';

const tag = (z: string) => new Date(z).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

export function Kalender() {
  const { stand, darf, sende, oeffne } = useApp();
  const [ansicht, setAnsicht] = useState<'kommend' | 'vergangen'>('kommend');
  const fahrzeuge = stand.standorte.filter(s => s.art === 'fahrzeug');
  const kommend = ansicht === 'kommend';
  const liste = stand.reservierungen.filter(r => (r.bis >= `${stand.heute}T00:00`) === kommend)
    .sort((a, b) => (kommend ? 1 : -1) * a.von.localeCompare(b.von));
  const tage = [...new Set(liste.map(r => r.von.slice(0, 10)))];
  return (
    <Seite titel="Fahrzeugkalender" aktionen={darf('kalender', 2) &&
      <Knopf icon="plus" art="haupt" disabled={fahrzeuge.length === 0} onClick={() => oeffne(<ReservierenFormular />)}>Reservieren</Knopf>}>
      <Schalter label="Zeitraum" wert={ansicht} setze={setAnsicht} optionen={[{ wert: 'kommend', text: 'Kommende' }, { wert: 'vergangen', text: 'Vergangene' }]} />
      {liste.length === 0 && <Leer icon="calendar">{fahrzeuge.length === 0 && darf('standorte', 2) ? 'Bitte zuerst ein Fahrzeug anlegen.' : 'Keine Reservierungen.'}</Leer>}
      {tage.map(t => (
        <section key={t} className="karte">
          <h2>{tag(`${t}T00:00`)}</h2>
          <ul className="liste">
            {liste.filter(r => r.von.startsWith(t)).map(r => (
              <li key={r.id}>
                <div>
                  <strong>{stand.standorte.find(s => s.id === r.standortId)?.name} · {r.zweck}</strong>
                  <small>{r.von.slice(11)} bis {r.bis.startsWith(t) ? '' : `${datumDe(r.bis)}, `}{r.bis.slice(11)} Uhr · {r.wer}</small>
                </div>
                {(darf('kalender', 3) || (r.eigene && darf('kalender', 2))) && <>
                  <Knopf icon="pen" art="flach" aria-label="Reservierung ändern" onClick={() => oeffne(<ReservierenFormular reservierung={r} />)} />
                  <Knopf icon="trash" art="flach" aria-label="Reservierung löschen" onClick={() => oeffne(
                  <Formular titel="Reservierung löschen?" knopf="Löschen" art="gefahr" absenden={() => sende('DELETE', `/reservierungen/${r.id}`, undefined, 'Reservierung gelöscht')}>
                    <p>{r.zweck}, {datumDe(r.von)}</p>
                  </Formular>)} /></>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Seite>
  );
}

export function ReservierenFormular({ standortId, reservierung: r }: { standortId?: number; reservierung?: Stand['reservierungen'][number] }) {
  const { stand, sende } = useApp();
  const fahrzeuge = stand.standorte.filter(s => s.art === 'fahrzeug');
  const [fahrzeug, setFahrzeug] = useState(String(r?.standortId ?? standortId ?? fahrzeuge[0]?.id ?? ''));
  const [von, setVon] = useState(r?.von ?? `${stand.heute}T18:00`);
  const [bis, setBis] = useState(r?.bis ?? `${stand.heute}T20:00`);
  const [zweck, setZweck] = useState(r?.zweck ?? '');
  const [ich, setIch] = usePruefer();
  // Beim Ändern steht dort oft jemand anderes – das ist nicht der eigene Name.
  const [fuer, setFuer] = useState(r?.wer);
  const [wer, setWer] = fuer === undefined ? [ich, setIch] : [fuer, setFuer];
  return (
    <Formular titel={r ? 'Reservierung ändern' : 'Fahrzeug reservieren'} knopf={r ? 'Speichern' : 'Reservieren'} absenden={() =>
      sende(r ? 'PUT' : 'POST', r ? `/reservierungen/${r.id}` : '/reservierungen', { standortId: Number(fahrzeug), von, bis, zweck, wer }, r ? 'Geändert' : 'Reserviert')}>
      <Wahl label="Fahrzeug" required wert={fahrzeug} setze={setFahrzeug} optionen={fahrzeuge.map(s => [s.id, s.name])} />
      <div className="felder">
        <Feld label="Von" type="datetime-local" required wert={von} setze={w => {
          setVon(w);
          // Das Ende wandert mit, sonst läge es beim Umplanen vor dem Beginn.
          if (w && bis <= w) setBis(`${w.slice(0, 10)}T23:59`);
        }} />
        <Feld label="Bis" type="datetime-local" required min={von} wert={bis} setze={setBis} />
      </div>
      <Feld label="Wofür?" required wert={zweck} setze={setZweck} maxLength={200} />
      <Feld label="Wer?" required wert={wer} setze={setWer} maxLength={80} />
    </Formular>
  );
}
