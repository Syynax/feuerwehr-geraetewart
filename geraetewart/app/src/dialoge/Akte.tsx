import { useEffect, useState } from 'react';
import { ruf } from '../api';
import { berichtFehlt, unbestaetigt } from '../../../server/src/domain/befaehigung';
import { angabeAusFalscher } from '../../../server/src/domain/fristen';
import { barcodesVon } from '../../../server/src/domain/nummern';
import { BerichtNachreichen, Berichte, BilderDialog, MangelBilder, PruefungBilder } from '../bilder';
import { abstandText, artikelName, datumDe, findeCode, ort, zahlDe, zeitDe } from '../hilfen';
import { useHandscanner } from '../handscanner';
import { useApp } from '../kontext';
import type { Ereignis } from '../typen';
import { Dialog, Formular, Frist, Icon, Knopf, StatusMarke } from '../ui';
import { ArtikelFormular, AusgebenFormular, AusmusternFormular, SperreFormular, UmlagernFormular } from './artikel';
import { Etiketten } from './Etiketten';
import { NachweisFormular } from './nachweis';
import { ImportierteLoeschen, BehebenFormular, Fassungen, MangelAendern, MangelFormular, nochNoetig, PruefFormular, PruefungAendern, StornoFormular } from './pruefen';
import { FristenFormular, planOhneZuletzt } from './pruefplan';

/** Geräteakte: alles zu einem Artikel an einer Stelle. */
export function Akte({ artikelId }: { artikelId: number }) {
  const { stand, darf, sende, tue, oeffne, schliesse, oeffneAkte, meldung, gehe } = useApp();
  // Nächstes Gerät scannen, ohne die Akte erst zu schließen.
  useHandscanner(code => {
    const naechstes = findeCode(stand, code);
    if (!naechstes) return meldung(`„${code}“ ist nicht bekannt.`, true);
    schliesse();
    oeffneAkte(naechstes.id);
  });
  const a = stand.artikel.find(x => x.id === artikelId);
  const mitVerlauf = Boolean(a && darf('ausgabe', 1, a) && darf('pruefungen', 2, a) && darf('maengel', 1, a));
  const [verlauf, setVerlauf] = useState<Ereignis[]>([]);
  useEffect(() => {
    if (!mitVerlauf) return;
    let aktiv = true;
    // `stand` wechselt nach jeder Änderung – dann ist auch der Verlauf neu.
    ruf<Ereignis[]>('GET', `/artikel/${artikelId}/verlauf`).then(v => { if (aktiv) setVerlauf(v); }, () => {});
    return () => { aktiv = false; };
  }, [artikelId, stand, mitVerlauf]);
  if (!a) return <Dialog titel="Nicht gefunden"><div className="inhalt">Diesen Artikel gibt es nicht mehr.</div></Dialog>;

  const kategorie = stand.kategorien.find(k => k.id === a.kategorieId)!;
  const pruefungen = stand.pruefungen.filter(p => p.artikelId === a.id).sort((x, y) => y.datum.localeCompare(x.datum) || y.id - x.id);
  const maengel = stand.maengel.filter(m => m.artikelId === a.id && !m.behobenAm);
  const aktiv = a.status !== 'ausgemustert';
  const darfFristen = aktiv && darf.fristen(a);
  const entfallen = kategorie.pruefarten.filter(p => a.fristen[p.id]?.entfaellt).map(p => p.name);
  const rueckgabeVorbei = a.ausgabe?.rueckgabeBis && a.ausgabe.rueckgabeBis < stand.heute;

  const angaben: [string, string | null][] = [
    ['Kategorie', kategorie.name], ['Standort', ort(stand, a)], ['Länge', a.laenge ? `${zahlDe(a.laenge)} m` : null],
    ['Hersteller', a.hersteller], ['Seriennummer', a.seriennummer], [a.weitereBarcodes.length > 0 ? 'Barcodes' : 'Barcode', barcodesVon(a).join(', ')], ['Baujahr', a.baujahr ? String(a.baujahr) : null],
  ];

  return (
    <Dialog titel={<>{a.bezeichnung} <StatusMarke a={a} /></>} breit>
      <div className="inhalt akte">
        {stand.nummernZeigen && <p className="gross">Nummer {a.nummer}</p>}

        <div className="knoepfe">
          {aktiv && <>
            {darf('pruefungen', 3, a) && <Knopf icon="clipboard-check" art="haupt" onClick={() => oeffne(<PruefFormular artikel={[a]} />)}>Prüfen</Knopf>}
            {darf('maengel', 2, a) && <Knopf icon="triangle-exclamation" onClick={() => oeffne(<MangelFormular artikel={a} />)}>Mangel melden</Knopf>}
            {darf('bestand', 2, a) && <Knopf icon="right-left" onClick={() => oeffne(<UmlagernFormular artikel={[a]} />)}>Umlagern</Knopf>}
            {darf('ausgabe', 2, a) && (a.ausgabe
              ? <Knopf icon="arrow-rotate-left" onClick={() => void tue('POST', '/rueckgabe', { ids: [a.id] }, 'Zurückgenommen')}>Zurücknehmen</Knopf>
              : stand.ausgabeZeigen && a.status === 'einsatzbereit' && <Knopf icon="user" onClick={() => oeffne(<AusgebenFormular artikel={[a]} />)}>Ausgeben</Knopf>)}
          </>}
          {darf('bestand', 3, a) && <><Knopf icon="pen" onClick={() => oeffne(<ArtikelFormular artikel={a} />)}>Bearbeiten</Knopf>
          {a.barcodeMoeglich && <Knopf icon="qrcode" onClick={() => oeffne(<Etiketten artikel={[a]} />)}>Etikett</Knopf>}</>}
        </div>

        {a.sperre && (
          <div className="hinweis gelb"><Icon name="lock" />
            <div className="umbruch"><strong>Nach Unfall gesperrt: Hierzu wird nichts gelöscht.</strong><br /><small>{zeitDe(a.sperre.am)}, {a.sperre.von.name}{a.sperre.grund && `: ${a.sperre.grund}`}</small></div>
            {stand.ich.admin && <Knopf onClick={() => oeffne(<SperreFormular artikel={a} />)}>Aufheben</Knopf>}
          </div>
        )}
        {maengel.map(m => (
          <div key={m.id} className="hinweis rot">
            <Icon name="wrench" />
            <div><strong>{m.beschreibung}</strong><br /><small>{datumDe(m.gemeldetAm)}, {m.gemeldetVon}</small><MangelBilder mangel={m} /><Fassungen fassungen={m.fassungen} /></div>
            {m.bilder.length === 0 && darf('maengel', 2, a) && <Knopf icon="camera" art="flach" aria-label="Bild hinzufügen" onClick={() => oeffne(<BilderDialog mangelId={m.id} />)} />}
            {darf('maengel', 3, a) && <Knopf icon="pen" art="flach" aria-label="Mangel berichtigen" onClick={() => oeffne(<MangelAendern mangel={m} />)} />}
            {darf('maengel', 3, a) && <Knopf onClick={() => oeffne(<BehebenFormular mangel={m} artikel={a} />)}>Beheben</Knopf>}
          </div>
        ))}
        {a.status === 'defekt' && maengel.length === 0 && a.statusNachMangel === 'defekt' && (
          <div className="hinweis gelb"><Icon name="clipboard-check" /><div>{nochNoetig(a)}</div></div>
        )}
        {a.ausgabe && (
          <div className={`hinweis ${rueckgabeVorbei ? 'rot' : 'blau'}`}>
            <Icon name="user" />
            <div>Ausgegeben {a.ausgabe.an && <>an <strong>{a.ausgabe.an}</strong> </>}seit {datumDe(a.ausgabe.seit)}
              {a.ausgabe.rueckgabeBis && <>, Rückgabe bis {datumDe(a.ausgabe.rueckgabeBis)}</>}</div>
          </div>
        )}

        <dl>{angaben.filter(([, w]) => w).map(([n, w]) => <div key={n}><dt>{n}</dt><dd>{w}</dd></div>)}</dl>
        {a.bemerkung && <p className="kasten umbruch">{a.bemerkung}</p>}

        {(a.faelligkeiten.length > 0 || a.ausmustern || darfFristen) && (
          <div className="ueberschrift"><h3>Fristen</h3>
            {darfFristen && <Knopf icon="pen" onClick={() => oeffne(<FristenFormular artikel={a} kategorie={kategorie} />)}>Fristen bearbeiten</Knopf>}
          </div>
        )}
        {darfFristen && a.faelligkeiten.map(f => {
          const tag = angabeAusFalscher(a, f.pruefartId, pruefungen);
          return tag && (
            <div key={f.pruefartId} className="hinweis gelb umbrechen">
              <div><strong>{f.name}: Das Gerät gilt noch als geprüft</strong><br />Die Prüfung vom {datumDe(tag)} wurde storniert oder berichtigt. Das Datum steht aber auch unter „Zuletzt geprüft“ und zählt deshalb weiter.</div>
              <Knopf onClick={() => tue('PUT', `/artikel/${a.id}/fristen`, { pruefplan: planOhneZuletzt(a, kategorie, f.pruefartId), vorher: a }, 'Datum entfernt, Frist neu berechnet')}>Datum entfernen</Knopf></div>
          );
        })}
        <ul className="liste">
          {a.faelligkeiten.map(f => (
            <li key={f.pruefartId}>
              <div><strong>{f.name}</strong><small>{abstandText(f.intervallMonate)} · zuletzt {datumDe(f.letzte)}{f.letzte && f.letzte === a.startPruefungen[f.pruefartId] && !pruefungen.some(p => p.pruefartId === f.pruefartId && p.datum === f.letzte && p.bestanden && !p.storniert) && ' (Angabe ohne Prüfbericht)'}{f.vonHand && ' · Termin von Hand gesetzt'}</small></div>
              {(f.intervallMonate > 0 || f.vonHand || f.nachpruefung) && <Frist datum={f.naechste} dringlichkeit={f.dringlichkeit} nachpruefung={f.nachpruefung} />}
            </li>
          ))}
          {a.ausmustern && <li><strong>Ausmustern</strong><Frist {...a.ausmustern} /></li>}
        </ul>
        {aktiv && entfallen.length > 0 && <p className="blass">Entfällt bei diesem Gerät: {entfallen.join(', ')}</p>}

        {pruefungen.length > 0 && <h3>Prüfungen</h3>}
        <ul className="liste">
          {pruefungen.map(p => (
            <li key={p.id} className={p.storniert ? 'storniert' : ''}>
              <div>
                <strong>{datumDe(p.datum)} · {p.pruefart}</strong>
                <small>{[p.prueferFirma ? `${p.pruefer}, ${p.prueferFirma}` : p.pruefer, p.druck !== null && `${zahlDe(p.druck)} bar`, p.grundlage && `nach ${p.grundlage}`, p.bemerkung].filter(Boolean).join(' · ')}</small>
                {p.eingetragenAm && <small>Eingetragen {zeitDe(p.eingetragenAm)} von {p.eingetragenVon?.name}{p.nachtragGrund && `, nachgetragen: ${p.nachtragGrund}`}</small>}
                {p.storniert && <small className="umbruch">Storniert {zeitDe(p.storniert.am)} von {p.storniert.von.name}, Grund: {p.storniert.grund}</small>}
                {p.befaehigung?.art === 'gueltig' && <small>Befähigung: {p.befaehigung.text}</small>}
                {stand.befaehigungen && (p.befaehigung?.art === 'fehlt' || p.befaehigung?.art === 'ungueltig') && <small className="warnung">Befähigung {p.befaehigung.text ? `ungültig: ${p.befaehigung.text}` : 'nicht hinterlegt'}</small>}
                {p.bestaetigt && <small>Vom Prüfer bestätigt {zeitDe(p.bestaetigt.am)}</small>}
                {unbestaetigt(p) && <small>Vom Prüfer noch nicht bestätigt</small>}
                {berichtFehlt(p) && <small className="warnung">Prüfbericht der Firma fehlt</small>}
                <PruefungBilder pruefung={p} artikel={a} />
                <Berichte pruefung={p} />
                {!p.storniert && p.prueferFirma && darf('pruefungen', 3, a) && <Knopf icon="paperclip" art="flach" onClick={() => oeffne(<BerichtNachreichen pruefung={p} />)}>Prüfbericht anhängen</Knopf>}
                <Fassungen fassungen={p.fassungen} />
                {p.checkliste.length > 0 && (
                  <details><summary>Checkliste</summary>
                    <ul className="punkte">{p.checkliste.map((c, i) => <li key={i} className={c.ok ? '' : 'rot'}><Icon name={c.ok ? 'check' : 'xmark'} /> {c.punkt}</li>)}</ul>
                  </details>
                )}
              </div>
              {p.storniert ? <span className="marke grau">Storniert</span> : <span className={`marke ${p.bestanden ? 'gruen' : 'rot'}`}>{p.bestanden ? 'Bestanden' : 'Durchgefallen'}</span>}
              {!p.storniert && darf('pruefungen', 4, a) && <Knopf icon="pen" art="flach" aria-label="Prüfung berichtigen" onClick={() => oeffne(<PruefungAendern pruefung={p} artikel={a} />)} />}
              {!p.storniert && darf('pruefungen', 4, a) && <Knopf icon="ban" art="flach" aria-label="Prüfung stornieren" onClick={() => oeffne(<StornoFormular pruefung={p} />)} />}
              {stand.importiert.includes(p.id) && !a.sperre && <Knopf icon="trash" art="flach" aria-label="Importierte Prüfung löschen" onClick={() => oeffne(<ImportierteLoeschen nur={p} />)} />}
            </li>
          ))}
        </ul>

        {mitVerlauf && <details>
          <summary>Verlauf ({verlauf.length})</summary>
          <ul className="liste verlauf">{verlauf.map(v => <li key={v.id}><div><span className="umbruch">{v.text}</span><small>{zeitDe(v.zeit)} · {v.wer}</small></div></li>)}</ul>
        </details>}

        <div className="knoepfe">
          {darf('protokoll', 1) && <Knopf icon="clock-rotate-left" art="flach" onClick={() => { schliesse(); gehe(`protokoll/${a.id}`); }}>Protokoll</Knopf>}
          {darf('pruefungen', 2, a) && darf('maengel', 1, a) && <Knopf icon="file-pdf" art="flach" onClick={() => oeffne(<NachweisFormular artikel={a} />)}>Nachweis</Knopf>}
          {darf('bestand', 3, a) && (aktiv
            ? <Knopf icon="box-archive" art="flach" onClick={() => oeffne(<AusmusternFormular artikel={[a]} />)}>Ausmustern</Knopf>
            : <Knopf icon="arrow-rotate-left" onClick={() => void tue('POST', `/artikel/${a.id}/reaktivieren`, {}, 'Wieder im Bestand')}>Wieder in Dienst nehmen</Knopf>)}
          {darf('bestand', 3, a) && !a.sperre && <Knopf icon="lock" art="flach" onClick={() => oeffne(<SperreFormular artikel={a} />)}>Nach Unfall sperren</Knopf>}
          {darf('bestand', 4, a) && !a.sperre && pruefungen.length === 0 && !a.ausgabe && !stand.maengel.some(m => m.artikelId === a.id) && <Knopf icon="trash" art="flach" onClick={() => oeffne(
            <Formular titel={`${artikelName(a)} endgültig löschen?`} knopf="Endgültig löschen" art="gefahr" absenden={async () => {
              await sende('DELETE', `/artikel/${a.id}`, undefined, `${artikelName(a)} gelöscht`);
              schliesse(); // auch die Akte darunter
            }}>
              <p>Gedacht für falsch Angelegtes. Es geht nur, solange es dazu keine Prüfung, keinen Mangel und keine Ausgabe gibt. Für ausgediente Geräte ist „Ausmustern“ der richtige Weg.</p>
            </Formular>)}>Löschen</Knopf>}
        </div>
      </div>
    </Dialog>
  );
}
