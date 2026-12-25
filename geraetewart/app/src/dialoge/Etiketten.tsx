import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Druck } from '../druck';
import { useApp } from '../kontext';
import type { ArtikelAnsicht } from '../typen';
import { Dialog, Knopf } from '../ui';

/** QR-Etiketten zum Ausdrucken und Aufkleben. Im Code steht Barcode oder Nummer. */
export function Etiketten({ artikel }: { artikel: ArtikelAnsicht[] }) {
  const { stand, sitzung, schliesse } = useApp();
  const beschriftung = (a: ArtikelAnsicht) => (stand.nummernZeigen ? a.nummer : a.barcode);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [drucken, setDrucken] = useState(false);
  useEffect(() => {
    let aktiv = true;
    void Promise.all(artikel.map(a => QRCode.toDataURL(a.barcode || a.nummer, { margin: 0, width: 240 })))
      .then(c => { if (aktiv) setCodes(c); });
    return () => { aktiv = false; };
  }, [artikel]);

  const bogen = codes && (
    <div className="etiketten">
      {artikel.map((a, i) => (
        <div key={a.id}>
          <img src={codes[i]} alt="" />
          <div><strong>{a.bezeichnung}</strong>{beschriftung(a) && <b>{beschriftung(a)}</b>}{a.laenge && <span>{String(a.laenge).replace('.', ',')} m</span>}<small>{sitzung.feuerwehr}</small></div>
        </div>
      ))}
    </div>
  );
  return (
    <Dialog titel={`${artikel.length} ${artikel.length === 1 ? 'Etikett' : 'Etiketten'}`} breit>
      <div className="inhalt">{bogen ?? 'Einen Moment …'}</div>
      <footer>
        <Knopf onClick={schliesse}>Schließen</Knopf>
        <Knopf icon="print" art="haupt" disabled={!codes} onClick={() => setDrucken(true)}>Drucken</Knopf>
      </footer>
      {drucken && <Druck fertig={() => setDrucken(false)}>{bogen}</Druck>}
    </Dialog>
  );
}
