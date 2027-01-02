# Spirit Healing Academy

Die Academy ist der öffentliche, statische Teil für **spirit-healing-academy.com**. Quelltexte und Bilder liegen im selben Repository wie Spirit Healing. Als Webroot dient ausschließlich das Ergebnis von `build.mjs`. Die Website benötigt weder einen Node-Prozess noch Umgebungsvariablen, Datenbank, Worker oder Anmeldecookies.

## Änderungen

| Was soll sich ändern? | Wo liegt die Vorlage? |
| --- | --- |
| Texte und Reihenfolge der Abschnitte | `pages/`, eine HTML-Datei pro Seite |
| Menü und gemeinsame Bereiche | `content/navigation.json`, `layout.html` |
| Vortragsarchiv und einzelne Vorträge | `content/vortraege.json` |
| Termine | `content/termine.json` mit Datum im Format JJJJ-MM-TT und Status `fixed` oder `idea` |
| Aufstellungstage | Die öffentliche Terminliste aus `../src/content/constellationDays.js` liefert Datum und Sprache. Keine Zahlungslinks werden übernommen. |
| Bildauswahl | `content/bilder.json` verweist auf bestehende Dateien unter `../public/` |
| Farben, Abstände, mobile Ansicht | `ui/style.css` |
| Goldener Schriftzug | `ui/academy.svg`, `ui/lettering.js` |

Ein neuer Termin verweist auf eine öffentliche Seite. Die Startseite zeigt den nächsten bestätigten Tag nach deutscher Ortszeit. Mehrere Einträge am selben Tag sind möglich. Vorschläge erhalten keine Buchungsfunktion. Die Academy verlinkt für Mitgliedschaft, Einzelbegleitung und den digitalen Kalender weiterhin direkt auf spirit-healing.tr.

## Vorschau und Test

Ab Repository-Wurzel mit Node.js 22 oder neuer. Die Academy hat keine eigenen npm-Pakete.

```sh
node --test academy/academy.test.mjs
node academy/build.mjs academy/build
python3 -m http.server 8090 --bind 127.0.0.1 --directory academy/build
```

Dann [die Startseite](http://127.0.0.1:8090/) und direkte Unterseiten wie [/kalender/](http://127.0.0.1:8090/kalender/) öffnen. Zur erneuten Ausgabe einen frischen Zielordner verwenden. Der Build lehnt bestehende Zielordner ab. Mit ImageMagick 6 erzeugt `node academy/build.mjs academy/build-web --webp` kleinere Bilder für die Veröffentlichung. Die drei freigegebenen Kalenderbeispiele bleiben unverändert. Alle Schriften werden lokal geladen. Die Lizenzen liegen bei den Schriften.

## Ein gemeinsamer Arbeitsstand

1. `main` bleibt der freigegebene Stand. Vor Beginn auf `beta` prüfen, ob sich `main` inzwischen geändert hat. Änderungen auf `beta` erhalten und bei Bedarf mit `main` zusammenführen. Kein erzwungener Push.
2. Kleine, zusammengehörige Änderungen auf `beta` sammeln. Tests und Vorschau pro Version prüfen. Die Datei `.ignore` hält die Academy aus der Tailwind-Suche der bestehenden Website heraus. Sie beeinflusst Git nicht. Für einen Vergleich zwei frische Arbeitskopien mit demselben Node und npm verwenden und jeweils `npm ci --ignore-scripts`, `npm test` und `npm run build` ausführen. Die Dateien in `dist` müssen bei reinen Academy-Änderungen übereinstimmen.
3. Nach Freigabe den Vergleich `main...beta` prüfen und regulär zusammenführen, sobald die Deployment-Einstellungen geprüft sind. Den bestehenden Arbeitsbranch danach ohne Force-Push auf den gemeinsamen Stand bringen. Für Korrekturen die Änderungen einzeln rückgängig machen.
4. Für die erste statische Website den geprüften Commit und das letzte funktionierende Paket festhalten. Ausschließlich den **Inhalt des fertigen Ausgabeordners** im separaten Webroot der Academy ausliefern. Erst das Ziel, vorhandene Inhalte und die Sicherung prüfen. Kein Repository-Root, `.env`, Backend, Startbefehl, Mailversand oder zweiter Serverprozess. Beim Aktualisieren erst die versionierten Assets, dann die HTML-Seiten austauschen. Zurückrollen durch erneutes Ausliefern des vorherigen Pakets.

Für die Änderungsphase enthalten die Seiten `noindex`. Sie sind auf einer verbundenen Domain öffentlich erreichbar. HTTPS, direkte Abrufe mit und ohne abschließenden Schrägstrich, Navigation, mobile Ansicht und das Mitgliederziel nach dem Hochladen erneut prüfen. Für die bisherige Domain Startseite und reguläre Einstiegslinks separat prüfen.

Ein späterer gemeinsamer Betrieb mit der bestehenden Express-App benötigt vorher eine geprüfte Trennung nach Hostnamen. Die neue Domain erst dann dort als Alias aufschalten. Die Weiterleitung aller alten Pfade, ein zweites Mitgliederkonto und ein zweiter Worker gehören nicht zu dieser Ausgabe.
