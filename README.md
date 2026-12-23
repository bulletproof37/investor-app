# Setup-Depot

Statische Web-App zur Vorbereitung von Trades: Regeln prüfen, Positionsgröße berechnen, Risiko sehen.
Kein Broker-Zugang, keine Orderausführung, keine Anlageberatung.

Stand: Regel-Engine und die Seiten Dashboard, Suche, Ideen, Watchlist, Prüfen, Journal und Buchungen. Alle Werte und Kurse der Demo sind erfunden.

    npm install
    npm run dev      # lokal starten
    npm test         # Regeln prüfen
    npm run build    # fertige Seite nach dist/

Grenzwerte und Erklärtexte stehen in `config/rules.yaml`. Echte Depotdaten und Schlüssel gehören nie in dieses Repository.
