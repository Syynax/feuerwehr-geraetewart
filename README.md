# Gerätewart – Home-Assistant-Add-on für die Feuerwehr

Verwaltet Schläuche, Geräte und Prüffristen einer Feuerwehr. Läuft als Add-on in Home Assistant, die Daten bleiben lokal.

![Übersicht](docs/uebersicht.png)

| Bereich | Inhalt |
| --- | --- |
| **Übersicht** | Was ist überfällig, bald fällig, kaputt oder nachzubestellen? |
| **Schläuche / Geräte** | Bestand mit Suche, Filter, Serienanlage, Sammelaktionen, Excel-Liste, QR-Etiketten und Anlernen vorhandener Barcodes |
| **Schlauchpflege** | Gebraucht → waschen & prüfen → trocknen → einlagern, auch per Scanner |
| **Prüfungen** | Fristen je Kategorie oder Gerät, Prüfberichte mit Checkliste, Sammelprüfung, druckbares Prüfbuch |
| **Mängel** | Melden mit Bildern, beheben, Verlauf |
| **Fahrzeuge & Lager** | Beladung nach Geräteräumen, druckbare Beladeliste |
| **Material / Kalender** | Verbrauchsmaterial mit Mindestbestand, Fahrzeugreservierung |

Dazu ein Rechtesystem mit Rollen, bei dem jeder nur sieht, was er sehen darf, Ausgabe an Personen, eine Akte mit lückenlosem Verlauf je Artikel und Sensoren für Automationen in Home Assistant.

![Schlauchpflege](docs/schlauchpflege.png)

## Installation

1. In Home Assistant den Add-on-Store öffnen, **⋮ → Repositories**
2. `https://github.com/Syynax/feuerwehr-geraetewart` hinzufügen
3. **Gerätewart** installieren und starten – der erste Bau dauert ein paar Minuten

Das Repository muss dafür öffentlich sein. Alles Weitere steht in der [Dokumentation](geraetewart/DOCS.md).

> Die mitgelieferten Prüffristen sind Vorschläge und müssen mit dem aktuellen DGUV Grundsatz 305-002 und den
> Herstellerangaben abgeglichen werden.

## Entwickeln

```bash
cd geraetewart/server && npm ci && npm test && npm run build
cd ../app && npm ci && npm run build
cd ../server && ANMELDUNG=aus npm start   # http://localhost:8099
```

`geraetewart/app` ist die Oberfläche (React, Vite), `geraetewart/server` das Backend (Express, eine JSON-Datei als Ablage).
Prüf- und Ablaufregeln stehen in `server/src/domain`.
