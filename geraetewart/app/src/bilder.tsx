import { useEffect, useRef, useState } from 'react';
import { BERICHTE_BYTES, BERICHTE_JE_PRUEFUNG, BILDER_JE_MANGEL, BILD_ID, alleBilder } from '../../server/src/domain/bildregeln';
import { ladeBild, ladeDatei, ruf } from './api';
import { useApp } from './kontext';
import { Scanner } from './Scanner';
import type { ArtikelAnsicht, Mangel, Pruefbericht, Pruefung } from './typen';
import { datumDe, ladeHerunter, zeitDe } from './hilfen';
import { Dialog, Feld, Formular, Icon, Knopf } from './ui';

// --- Umwandeln ---------------------------------------------------------

/** Lange Seite in Pixeln: Einzelheiten bleiben erkennbar, die Datei bleibt klein. */
const LAENGE = 1600;

/** Verkleinert und als JPEG in Base64. Neu gezeichnet fallen auch Angaben wie der Aufnahmeort weg. */
async function verkleinere(quelle: Blob | HTMLVideoElement): Promise<string> {
  const bild = quelle instanceof Blob
    ? await createImageBitmap(quelle).catch(() => { throw new Error('Dieses Bild lässt sich nicht lesen. Bitte ein Foto im Format JPEG oder PNG nehmen.'); })
    : quelle;
  const [breite, hoehe] = bild instanceof HTMLVideoElement ? [bild.videoWidth, bild.videoHeight] : [bild.width, bild.height];
  const faktor = Math.min(1, LAENGE / Math.max(breite, hoehe));
  const flaeche = document.createElement('canvas');
  flaeche.width = Math.round(breite * faktor);
  flaeche.height = Math.round(hoehe * faktor);
  const stift = flaeche.getContext('2d')!;
  // JPEG kennt keine Durchsichtigkeit, sonst würde sie schwarz.
  stift.fillStyle = '#fff';
  stift.fillRect(0, 0, flaeche.width, flaeche.height);
  stift.drawImage(bild, 0, 0, flaeche.width, flaeche.height);
  return flaeche.toDataURL('image/jpeg', 0.82).split(',')[1];
}

const zuBase64 = (b: Blob): Promise<string> => new Promise((ok, fehler) => {
  const leser = new FileReader();
  leser.onload = () => ok(String(leser.result).split(',')[1]);
  leser.onerror = () => fehler(leser.error);
  leser.readAsDataURL(b);
});

// --- Sicherung ---------------------------------------------------------

type MitDateien = { maengel?: { bilder?: unknown; ausgeblendet?: unknown }[]; pruefungen?: { berichte?: unknown }[] };
const alsListe = (w: unknown) => (Array.isArray(w) ? w : []);
const berichtIds = (d: MitDateien): string[] => [...new Set(alsListe(d.pruefungen).flatMap(p => alsListe(p?.berichte)).filter(b => b && !b.entfernt).map(b => b.datei as unknown))]
  .filter((b): b is string => typeof b === 'string' && BILD_ID.test(b));
const bildIds = (d: MitDateien): string[] =>
  alsListe(d.maengel).flatMap(m => alleBilder({ bilder: alsListe(m?.bilder), ausgeblendet: alsListe(m?.ausgeblendet).filter(Boolean) })).filter((b): b is string => typeof b === 'string' && BILD_ID.test(b));

/** Sicherungsdatei mit allen Bildern und Prüfberichten darin, in Stücken, damit kein riesiger Text entsteht. */
export async function sicherungMitBildern(d: MitDateien): Promise<string[]> {
  const teile = [JSON.stringify(d, null, 2).replace(/\s*}$/, ''), ',\n  "bilddateien": {'];
  let trenner = '\n';
  for (const [id, pfad] of [...bildIds(d).map(b => [b, `/bilder/${b}`]), ...berichtIds(d).map(b => [b, `/berichte/${b}`])]) {
    const datei = await ladeDatei(pfad).catch(() => null);
    if (!datei) continue;
    teile.push(`${trenner}    "${id}": "${await zuBase64(datei)}"`);
    trenner = ',\n';
  }
  return [...teile, '\n  }\n}\n'];
}

/** Liest eine Sicherung oder Importdatei. Aus SharePoint kommen die Bilder als eigene Dateien, sie werden einfach mit ausgewählt. */
export async function liesSicherung(dateien: File[]): Promise<{ name: string; inhalt: MitDateien & { artikel?: unknown[] }; bilder: Map<string, string | File>; fehlend: number }> {
  const json = dateien.find(f => /\.json$/i.test(f.name)) ?? dateien.find(f => !f.type.startsWith('image/') && f.type !== 'application/pdf');
  if (!json) throw new Error('Es fehlt die Sicherungsdatei mit der Endung .json.');
  const { bilddateien, ...inhalt } = JSON.parse(await json.text()) as MitDateien & { bilddateien?: Record<string, string> };
  const ids = [...bildIds(inhalt), ...berichtIds(inhalt)];
  const bilder = new Map<string, string | File>();
  for (const id of ids) {
    const quelle = bilddateien?.[id] ?? dateien.find(f => f.name.toLowerCase().startsWith(id));
    if (quelle) bilder.set(id, quelle);
  }
  return { name: json.name, inhalt, bilder, fehlend: ids.length - bilder.size };
}

/** Einzeln, erst nachdem der Bestand eingespielt ist. Liefert, wie viele nicht ankamen. */
export async function schickeBilder(bilder: Map<string, string | File>): Promise<number> {
  let fehler = 0;
  for (const [id, quelle] of bilder) {
    try {
      await ruf('PUT', `/bilder/${id}`, { inhalt: typeof quelle === 'string' ? quelle : await zuBase64(quelle) });
    } catch {
      fehler++;
    }
  }
  return fehler;
}

// --- Auswählen ---------------------------------------------------------

export interface NeueDatei { name: string; inhalt: string }

/** Aufnehmen und auswählen. `nimm` bekommt fertig verkleinerte Bilder. Mit `pdf` geht auch das, unverändert. */
function BildKnoepfe({ frei, nimm, pdf }: { frei: number; nimm: (dateien: NeueDatei[]) => void | Promise<void>; pdf?: boolean }) {
  const { oeffne } = useApp();
  const kamera = useRef<HTMLInputElement>(null);
  const galerie = useRef<HTMLInputElement>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const verarbeite = async (quellen: (Blob | HTMLVideoElement)[]) => {
    setLaeuft(true);
    setFehler('');
    try {
      const fertig: NeueDatei[] = [];
      for (const q of quellen.slice(0, frei)) {
        const name = q instanceof File ? q.name : 'Foto.jpg';
        if (pdf && q instanceof File && (q.type === 'application/pdf' || /\.pdf$/i.test(name))) {
          if (q.size > BERICHTE_BYTES) throw new Error(`${name} ist größer als ${BERICHTE_BYTES / 1024 / 1024} MB.`);
          fertig.push({ name, inhalt: await zuBase64(q) });
        } else fertig.push({ name: name.replace(/\.[^.]+$/, '.jpg'), inhalt: await verkleinere(q) });
      }
      if (fertig.length > 0) await nimm(fertig);
      if (quellen.length > frei) setFehler(`${pdf ? `Höchstens ${BERICHTE_JE_PRUEFUNG} Prüfberichte je Prüfung` : `Höchstens ${BILDER_JE_MANGEL} Bilder je Mangel`}, der Rest wurde weggelassen.`);
    } catch (err) {
      setFehler(err instanceof Error ? err.message : String(err));
    } finally {
      setLaeuft(false);
    }
  };
  const nimmDateien = (e: React.ChangeEvent<HTMLInputElement>) => {
    const dateien = [...(e.target.files ?? [])];
    e.target.value = '';
    void verarbeite(dateien);
  };
  // Eigenes Kamerabild, denn die App von Home Assistant öffnet bei einem Dateifeld oft nur die Dateiauswahl. Ohne https gibt es nur das.
  const nimmAuf = () => (Boolean(navigator.mediaDevices?.getUserMedia)
    ? oeffne(<Scanner titel="Foto aufnehmen" aufnahme={v => void verarbeite([v])} />)
    : kamera.current?.click());
  return <>
    {frei > 0 && (
      <div className="knoepfe">
        <Knopf icon="camera" disabled={laeuft} onClick={nimmAuf}>Foto aufnehmen</Knopf>
        <Knopf icon={pdf ? 'file-pdf' : 'image'} disabled={laeuft} onClick={() => galerie.current?.click()}>{pdf ? 'Datei auswählen' : 'Bild auswählen'}</Knopf>
      </div>
    )}
    <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={nimmDateien} />
    <input ref={galerie} type="file" accept={pdf ? 'application/pdf,.pdf,image/*' : 'image/*'} multiple hidden aria-label={pdf ? 'Prüfberichte' : 'Bilddateien'} onChange={nimmDateien} />
    {fehler && <p className="hinweis gelb" role="alert">{fehler}</p>}
  </>;
}

/** Im Formular, bevor der Mangel gespeichert ist. */
export function BildWahl({ bilder, setze }: { bilder: string[]; setze: (fn: (alt: string[]) => string[]) => void }) {
  return (
    <fieldset>
      <legend>Bilder</legend>
      {bilder.length > 0 && (
        <div className="bilder">
          {bilder.map((b, i) => (
            <div key={i}>
              <img src={`data:image/jpeg;base64,${b}`} alt={`Bild ${i + 1}`} />
              <Knopf icon="xmark" aria-label={`Bild ${i + 1} entfernen`} onClick={() => setze(alt => alt.filter((_, j) => j !== i))} />
            </div>
          ))}
        </div>
      )}
      <BildKnoepfe frei={BILDER_JE_MANGEL - bilder.length} nimm={neu => setze(alt => [...alt, ...neu.map(b => b.inhalt)].slice(0, BILDER_JE_MANGEL))} />
    </fieldset>
  );
}

/** Bericht einer Firma, PDF oder abfotografiert. Er hängt danach an allen Prüfungen, die zusammen eingetragen werden. */
export function BerichtWahl({ berichte, setze }: { berichte: NeueDatei[]; setze: (fn: (alt: NeueDatei[]) => NeueDatei[]) => void }) {
  return (
    <fieldset className="ganz">
      <legend>Prüfbericht der Firma</legend>
      {berichte.length > 0 && <ul className="liste">{berichte.map((b, i) => (
        <li key={i}><div><span className="umbruch"><Icon name={b.inhalt.startsWith('/9j/') ? 'image' : 'file-pdf'} /> {b.name}</span></div>
          <Knopf icon="xmark" art="flach" aria-label={`${b.name} weglassen`} onClick={() => setze(alt => alt.filter((_, j) => j !== i))} /></li>
      ))}</ul>}
      <BildKnoepfe pdf frei={BERICHTE_JE_PRUEFUNG - berichte.length} nimm={neu => setze(alt => [...alt, ...neu].slice(0, BERICHTE_JE_PRUEFUNG))} />
      <p className="blass">Als PDF oder Foto, zusammen höchstens {BERICHTE_BYTES / 1024 / 1024} MB. Lässt sich in der Akte nachreichen.</p>
    </fieldset>
  );
}

// --- Ansehen -----------------------------------------------------------

function Bild({ id, alt, lade = ladeBild }: { id: string; alt: string; lade?: (id: string) => Promise<Blob> }) {
  const [url, setUrl] = useState<string | null | undefined>();
  useEffect(() => {
    let aktiv = true;
    let adresse = '';
    lade(id).then(b => {
      if (!aktiv) return;
      adresse = URL.createObjectURL(b);
      setUrl(adresse);
    }, () => { if (aktiv) setUrl(null); });
    return () => {
      aktiv = false;
      if (adresse) URL.revokeObjectURL(adresse);
    };
  }, [id, lade]);
  if (url) return <img src={url} alt={alt} />;
  return <span className="ohne-bild">{url === null ? 'Bild fehlt' : <Icon name="image" />}</span>;
}

/** Kleine Vorschau, Antippen zeigt groß. */
export function MangelBilder({ mangel }: { mangel: Mangel }) {
  const { oeffne } = useApp();
  if (mangel.bilder.length === 0) return null;
  return (
    <div className="bilder">
      {mangel.bilder.map((b, i) => (
        <button key={b} type="button" aria-label={`Bild ${i + 1} groß ansehen`} onClick={() => oeffne(<BilderDialog mangelId={mangel.id} />)}><Bild id={b} alt="" /></button>
      ))}
    </div>
  );
}

/** Alle Bilder eines Mangels in groß, dazu hinzufügen und löschen. */
export function BilderDialog({ mangelId }: { mangelId: number }) {
  const { stand, darf, oeffne } = useApp();
  const mangel = stand.maengel.find(m => m.id === mangelId);
  const artikel = mangel && stand.artikel.find(a => a.id === mangel.artikelId);
  if (!mangel || !artikel) return <Dialog titel="Bilder"><div className="inhalt">Diesen Mangel gibt es nicht mehr.</div></Dialog>;
  return (
    <Dialog titel={artikel.bezeichnung} breit>
      <div className="inhalt">
        <p className="umbruch">{mangel.beschreibung}</p>
        {mangel.bilder.map((b, i) => (
          <figure key={b} className="grossbild">
            <Bild id={b} alt={`Bild ${i + 1} zum Mangel`} />
            {darf('maengel', 3, artikel) && <Knopf icon="eye-slash" art="flach" onClick={() => oeffne(<BildWeg id={b} was="ausblenden" />)}>Bild {i + 1} ausblenden</Knopf>}
            {stand.ich.admin && <Knopf icon="trash" art="flach" onClick={() => oeffne(<BildWeg id={b} was="entfernen" />)}>Endgültig entfernen</Knopf>}
          </figure>
        ))}
        {mangel.ausgeblendet.length > 0 && (
          <details><summary>Ausgeblendet ({mangel.ausgeblendet.length})</summary>
            {mangel.ausgeblendet.map(b => (
              <figure key={b.bild} className="grossbild">
                <p className="blass umbruch">{b.entfernt ? 'Endgültig entfernt' : 'Ausgeblendet'} {zeitDe(b.am)} von {b.von.name}, Grund: {b.grund}</p>
                {!b.entfernt && <Bild id={b.bild} alt="Ausgeblendetes Bild" />}
                {!b.entfernt && stand.ich.admin && <Knopf icon="trash" art="flach" onClick={() => oeffne(<BildWeg id={b.bild} was="entfernen" />)}>Endgültig entfernen</Knopf>}
              </figure>
            ))}
          </details>
        )}
        <BilderDazu mangel={mangel} artikel={artikel} />
      </div>
    </Dialog>
  );
}

function BildWeg({ id, was }: { id: string; was: 'ausblenden' | 'entfernen' }) {
  const { sende } = useApp();
  const [grund, setGrund] = useState('');
  return (
    <Formular titel={was === 'ausblenden' ? 'Bild ausblenden?' : 'Bild endgültig entfernen?'} knopf={was === 'ausblenden' ? 'Ausblenden' : 'Entfernen'} art="gefahr"
      absenden={() => sende('POST', `/bilder/${id}/${was}`, { grund }, was === 'ausblenden' ? 'Bild ausgeblendet' : 'Bild entfernt')}>
      <p>{was === 'ausblenden' ? 'Es erscheint nicht mehr beim Mangel, bleibt aber als Nachweis gespeichert.'
        : 'Nur nötig, wenn das Bild nicht gespeichert sein darf, etwa weil eine Person darauf ist. Der Vermerk dazu bleibt. Eine Kopie in SharePoint musst du dort selbst löschen.'}</p>
      <Feld label="Grund" required autoFocus wert={grund} setze={setGrund} maxLength={500} />
    </Formular>
  );
}

/** Bilder zu einem Mangel nachreichen, den es schon gibt. */
export function BilderDazu({ mangel, artikel }: { mangel: Mangel; artikel: ArtikelAnsicht }) {
  const { darf, sende } = useApp();
  if (mangel.behobenAm || !darf('maengel', 2, artikel)) return null;
  return <BildKnoepfe frei={BILDER_JE_MANGEL - mangel.bilder.length}
    nimm={bilder => sende('POST', `/maengel/${mangel.id}/bilder`, { bilder: bilder.map(b => b.inhalt) }, bilder.length === 1 ? 'Bild hinzugefügt' : `${bilder.length} Bilder hinzugefügt`)} />;
}

// --- Prüfberichte ------------------------------------------------------

const ladeBericht = (id: string) => ladeDatei(`/berichte/${id}`);

/** Prüfberichte einer Prüfung: ansehen und, wenn erlaubt, entfernen. */
export function Berichte({ pruefung: p }: { pruefung: Pruefung }) {
  const { stand, oeffne, meldung } = useApp();
  if (p.berichte.length === 0) return null;
  const zeige = async (b: Pruefbericht) => {
    if (b.art === 'jpg') return oeffne(<Dialog titel={b.name} breit><div className="inhalt"><figure className="grossbild"><Bild id={b.datei} alt={b.name} lade={ladeBericht} /></figure></div></Dialog>);
    try {
      ladeHerunter(b.name, await ladeBericht(b.datei), 'application/pdf');
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    }
  };
  return (
    <ul className="berichte">{p.berichte.map(b => (b.entfernt
      ? <li key={b.datei}><small className="umbruch">Prüfbericht {b.name} entfernt {zeitDe(b.entfernt.am)} von {b.entfernt.von.name}, Grund: {b.entfernt.grund}</small></li>
      : <li key={b.datei}>
        <Knopf icon={b.art === 'pdf' ? 'file-pdf' : 'image'} art="flach" onClick={() => void zeige(b)}><span className="umbruch">{b.name}</span></Knopf>
        {stand.ich.admin && <Knopf icon="trash" art="flach" aria-label={`${b.name} entfernen`} onClick={() => oeffne(<BerichtWeg bericht={b} />)} />}
      </li>))}
    </ul>
  );
}

function BerichtWeg({ bericht: b }: { bericht: Pruefbericht }) {
  const { stand, sende } = useApp();
  const [grund, setGrund] = useState('');
  const anzahl = stand.pruefungen.filter(p => p.berichte.some(x => x.datei === b.datei)).length;
  return (
    <Formular titel="Prüfbericht endgültig entfernen?" knopf="Entfernen" art="gefahr" absenden={() => sende('POST', `/berichte/${b.datei}/entfernen`, { grund }, 'Prüfbericht entfernt')}>
      <p>{b.name}{anzahl > 1 && ` hängt an ${anzahl} Prüfungen und verschwindet bei allen`}. Nur nötig, wenn es die falsche Datei ist. Der Vermerk dazu bleibt. Eine Kopie in SharePoint musst du dort selbst löschen.</p>
      <Feld label="Grund" required autoFocus wert={grund} setze={setGrund} maxLength={500} />
    </Formular>
  );
}

export function BerichtNachreichen({ pruefung: p }: { pruefung: Pruefung }) {
  const { sende } = useApp();
  const [berichte, setBerichte] = useState<NeueDatei[]>([]);
  return (
    <Formular titel="Prüfbericht anhängen" knopf="Anhängen" gesperrt={berichte.length === 0} absenden={() => sende('POST', `/pruefungen/${p.id}/berichte`, { berichte }, 'Prüfbericht angehängt')}>
      <p>{p.pruefart} vom {datumDe(p.datum)}, {p.prueferFirma}</p>
      <BerichtWahl berichte={berichte} setze={setBerichte} />
    </Formular>
  );
}
