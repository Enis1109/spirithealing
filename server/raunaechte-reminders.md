# Rauhnächte 2026/27 · Erinnerungen

Die Erinnerungen sind ein eigener Versand für die drei Live-Abende am 23.12.2026, 30.12.2026 und 06.01.2027. Der erste Durchlauf ist jeweils um 18:30 Uhr deutscher Zeit fällig. Bis kurz vor 19 Uhr kann der laufende Node-Prozess neue Einträge berücksichtigen. Es gibt keinen nachträglichen Versand ab 19 Uhr. Der Prozess muss in diesem Zeitraum durchgehend laufen.

## Inbetriebnahme

1. Zunächst den Stand mit deaktivierten Erinnerungen bereitstellen. Ohne `RAUNAECHTE_REMINDER_MODE` läuft kein zusätzlicher Dienst. Bestehende Anmelde-, Begrüßungs-, Newsletter- oder andere SMTP-Einstellungen unverändert lassen.
2. In der Node.js-Anwendung bei Hostinger die fünf eigenen Variablen einzeln ergänzen. `RAUNAECHTE_INFO_SMTP_PASSWORD` ausschließlich durch die Kontoinhaberin im geschützten Feld eintragen lassen. `RAUNAECHTE_TEST_TO` ist Sabines bestätigte Testadresse und bleibt auch im Live-Betrieb vom Teilnehmerkreis ausgeschlossen. `RAUNAECHTE_EXCLUDE_TEST_TO` sperrt die zweite bekannte Testadresse ebenfalls für den Liveversand. `RAUNAECHTE_LIVE_COPY` enthält die drei privaten Vorlagen im JSON-Format. Die Feldnamen stehen in den Testdaten. Die geprüfte `RAUNAECHTE_ZOOM_URL` des Willkommensversands unverändert nutzen. Alle bestehenden Variablen erhalten.
3. Erst mit `RAUNAECHTE_REMINDER_MODE=test` die Testzustellung anstoßen. Derselbe Versandweg erzeugt beim Start einmalig die erste Live-Erinnerung mit dem Betreffzusatz [TEST]. Er liest keine Anmeldungen. Die Datenbanktabelle für Folgemails wird bei Bedarf neu erstellt. Ein Neustart löst keine zweite Probe aus.
4. Eingang im zugelassenen Postfach, Absender, Antwortadresse, Rücklauf einer Testantwort im Info-Postfach, Zoom-Ziel, Betreff und Mobilansicht prüfen. SMTP-Annahme allein genügt nicht. Fehlende Zustellung untersuchen und keine laufenden Versandmarkierungen zurücksetzen.
5. Erst nach bestätigter Zustellung und Textfreigabe auf `RAUNAECHTE_REMINDER_MODE=live` stellen und den Prozess kontrolliert neu starten. Die getrennte Versandtabelle muss den angenommenen Test für die unveränderte Testadresse enthalten. Für Workbook und Morgenmails steht der getrennte Absender zur Verfügung. Ihre Inhalte und Zeitpläne werden hierdurch nicht aktiviert.
6. Zur Kontrolle je Termin nur summierte Zustände abfragen. Bei `review` oder dauerhaftem `claimed` zuerst Ursache und tatsächliche Zustellung prüfen. Keinen zweiten Versand auf Verdacht auslösen. `accepted` bedeutet Annahme durch SMTP, `expired` das Ende des Zeitfensters vor Beginn der Übergabe.

```sql
SELECT mail_key, status, COUNT(*) AS anzahl
FROM raunaechte_followup_deliveries
GROUP BY mail_key, status;
```

## Anhalten

Nur die neue Mode-Variable auf `off` setzen und den Prozess neu starten. Die getrennte Versandhistorie bleibt erhalten. Vorherige Website-Funktionen verwenden weiterhin ihre bisherigen Einstellungen. Kein Eingriff in Anmeldungen, Welcome-Status oder Newsletter.

## Lokal prüfen

`node --test tests/raunaechte-*.test.mjs tests/experienceReminders.test.mjs tests/closingMail.test.mjs`

Die Tests verwenden fiktive Adressen und lokale Transporte. Ein produktiver Test erfordert die oben beschriebene Bestätigung im Zielpostfach.
