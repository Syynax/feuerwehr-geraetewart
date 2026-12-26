import { useState } from 'react';
import { BilderDialog, fotosZuMangel } from '../bilder';
import { BehebenFormular, MangelAendern } from '../dialoge/pruefen';
import { datumDe, ort } from '../hilfen';
import { useApp } from '../kontext';
import { ArtikelName, Knopf, Leer, Schalter, Seite } from '../ui';

export function Maengel() {
  const { stand, darf, oeffne, oeffneAkte } = useApp();
  const [ansicht, setAnsicht] = useState<'offen' | 'behoben'>('offen');
  const artikel = new Map(stand.artikel.map(a => [a.id, a]));
  const liste = stand.maengel
    // Mängel an Ausgemustertem sind erledigt, ohne behoben zu sein.
    .filter(m => (ansicht === 'behoben' ? m.behobenAm : !m.behobenAm && artikel.get(m.artikelId)!.status !== 'ausgemustert'))
    .sort((a, b) => (b.behobenAm ?? b.gemeldetAm).localeCompare(a.behobenAm ?? a.gemeldetAm) || b.id - a.id);
  return (
    <Seite titel="Mängel">
      <Schalter label="Ansicht" wert={ansicht} setze={setAnsicht} optionen={[{ wert: 'offen', text: 'Offen' }, { wert: 'behoben', text: 'Behoben' }]} />
      {darf.irgendwo('maengel', 2) && <p className="blass">Neuen Mangel melden: Gerät oben suchen oder scannen, dann „Mangel melden“.</p>}
      {liste.length === 0 ? <Leer>{ansicht === 'offen' ? 'Keine offenen Mängel.' : 'Noch nichts behoben.'}</Leer> : (
        <section className="karte"><ul className="liste klickbar">
          {liste.map(m => {
            const a = artikel.get(m.artikelId)!;
            const anzahl = m.bilder.length + fotosZuMangel(stand, m).length;
            return (
              <li key={m.id}>
                <button type="button" onClick={() => oeffneAkte(a.id)}>
                  <div>
                    <ArtikelName a={a} />
                    <span className="umbruch">{m.beschreibung}</span>
                    <small>{ort(stand, a)} · gemeldet {datumDe(m.gemeldetAm)} von {m.gemeldetVon}</small>
                    {m.behobenAm && <small>Behoben {datumDe(m.behobenAm)} von {m.behobenVon}{m.massnahme && `: ${m.massnahme}`}</small>}
                  </div>
                </button>
                {anzahl > 0 && <Knopf icon="image" aria-label={anzahl === 1 ? 'Bild ansehen' : `${anzahl} Bilder ansehen`} onClick={() => oeffne(<BilderDialog mangelId={m.id} />)}>{anzahl}</Knopf>}
                {darf('maengel', 3, a) && <Knopf icon="pen" art="flach" aria-label="Mangel berichtigen" onClick={() => oeffne(<MangelAendern mangel={m} />)} />}
                {!m.behobenAm && darf('maengel', 3, a) && <Knopf icon="check" onClick={() => oeffne(<BehebenFormular mangel={m} artikel={a} />)}>Beheben</Knopf>}
              </li>
            );
          })}
        </ul></section>
      )}
    </Seite>
  );
}
