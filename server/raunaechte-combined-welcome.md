# Rauhnächte 2026/27 · kombiniertes Willkommen

Der vorhandene Versand der Website begrüßt künftig neue kostenlose Teilnehmer in einer einzigen Mail mit Zoom-Zugang und dem freigegebenen Workbook. Dieselbe bestehende SMTP-Verbindung, SMTP_FROM und CONTACT_NOTIFICATION_TO bleiben erhalten. Keine Änderung am Newsletter, an Stripe, am bezahlten Altbestand oder an Live-Erinnerungen.

## Private Dateien vor der Aktivierung einspielen

Über den bereits bestehenden geschützten Hostinger-Ordner, nicht in Git, dist, public, public_html oder ein öffentliches Assetverzeichnis:

`~/domains/spirit-healing.tr/nodejs/rauhnaechte-intern-2026-27/`

- `Rauhnaechte-Workbook-Final-2026-27.pdf` — 7614469 Bytes, SHA256 `0b69cd49966c481f16102d95392205f03969c59c3ee23d57f2f05e2119987c1f`
- `Rauhnaechte-Workbook-Cover-Final-2026-27.jpg` — 130355 Bytes, SHA256 `71a40a9cc58297bd1327e9da4d6e4a1e704023426f529afee50c584e9a01e5c5`

Altes Paket nicht löschen oder überschreiben. Die Dateien werden serverseitig auf beide Hashes und Größen geprüft, bevor ein neuer Zustellversuch beansprucht wird. Fehlende oder falsche Dateien lassen den Versandauftrag unverändert offen. Der Download ist keine öffentliche Route; der PDF-Anhang befindet sich nur in der einzelnen Registrierungs-E-Mail. Die Bilddatei wird per CID eingebettet.

## Übergang vom einmaligen Versand

1. Die bereits bestätigte einmalige BCC-Zustellung und ihre Empfängerliste unverändert als privaten Nachweis behalten.
2. Neuen Code freigeben und ausrollen. Die bestehenden produktiven Einstellungen einschließlich Zoom-Zugang und SMTP unverändert lassen. `RAUNAECHTE_WORKBOOK_ENABLED=false` beibehalten; den Modus der Erinnerungen nicht ändern.
3. Den tatsächlichen Schnittpunkt als UTC-Sekunde festlegen und dokumentieren. `RAUNAECHTE_COMBINED_WELCOME_START_AT=YYYY-MM-DDTHH:mm:ssZ` setzen, wenn die privaten Dateien bereitgestellt sind. Die Seite bleibt beim üblichen 15-Sekunden-Rhythmus. Alle kostenlosen Anmeldungen, deren SQL-Registrierungszeit ab diesem Schnittpunkt liegt und deren Welcome-Status noch pending ist, erhalten die kombinierte Fassung. Vor der Aktivierung bereits versandte Anmeldungen werden nicht erneut begrüßt.
4. Direkt nach der Aktivierung nur die neue Teilnehmerliste gegen die BCC-Bestätigung vergleichen (nicht gegen Newsletter). Für diejenigen, die zwischen BCC-Moment und kombiniertem Versand eine alte Willkommen-Mail erhielten und nicht im BCC standen, ist eine eigene Workbook-Nachlieferung nötig. Keine bereits bestätigten BCC-Adressen und keine bestätigten kombinierten Zustellungen in diese Nachlieferung aufnehmen. Offene bzw. ungewisse Versandzustände prüfen, nicht automatisch erneut versenden.

SQL für aggregierte Kontrolle:

```sql
SELECT COALESCE(welcome_variant,'legacy') AS variante, welcome_status, COUNT(*) AS anzahl
FROM raunaechte_deliveries
WHERE LEFT(stripe_id,5)='free_'
GROUP BY welcome_variant, welcome_status;
```

`welcome_variant='combined_workbook_2026'` wird mit dem existierenden atomaren Zustellanspruch aufgezeichnet. Nur `welcome_status='sent'` bedeutet SMTP-Annahme; `needs_review` oder festsitzende `sending` müssen geprüft werden. Der normale Deduplizierungsschlüssel bleibt erhalten. Ein Neustart löst keine zweite Willkommensmail aus.

Ein fehlender Startwert belässt die alte Funktion unverändert. Bei einer kombinierten, aber noch nicht abgeschlossenen Zustellung wird ein Zurücksetzen der neuen Umgebungsvariablen nicht automatisch eine alte Begrüßung auslösen. Den separaten alten Workbook-Worker nicht gleichzeitig aktivieren.

## Tests

`node --test tests/raunaechte-*.test.mjs tests/experienceReminders.test.mjs tests/closingMail.test.mjs`

Die Kombination wurde zusätzlich in der tatsächlichen Node-Anwendung über den bestehenden HTTP-Anmelde-Endpunkt mit isolierter In-Memory-Testdatenbank und echtem Nodemailer-MIME-Stream ohne Netzwerk-SMTP geprüft. Beide Anmeldungen derselben Adresse erzeugten genau eine E-Mail mit den exakten privaten Dateien. Produktive SMTP-Zustellung und DB-Zeitbedingungen müssen beim eigentlichen Deployment gesondert kontrolliert werden.
