# Kistenkrach

Fass-Schlacht im Keller für bis zu vier Handys im selben WLAN, oder allein gegen den Computer.
Eigenständiges Spiel mit eigenen Figuren, Levels, Grafiken und eigener Musik. Läuft im Browser, auf iPhone und Android, ohne Installation und ohne Internet.

## Starten

1. `Kistenkrach starten.command` doppelklicken, oder im Terminal: `npm install` (nur beim ersten Mal), dann `npm start`
2. Fragt macOS, ob `node` eingehende Verbindungen annehmen darf: **Erlauben**
3. Handys ins selbe WLAN bringen und den QR-Code scannen, oder die angezeigte Adresse eintippen

Anderer Port: `PORT=8080 npm start`

## Spielen

| | Handy | Laptop |
|---|---|---|
| Laufen | Steuerkreuz gedrückt halten, der Daumen darf rutschen | Pfeiltasten oder WASD |
| Stehen bleiben | loslassen | Taste loslassen |
| Fass legen | roter Knopf | Leertaste |
| Pause | Pause-Knopf oben rechts | P oder Esc |

Steuerkreuz lieber rechts? Zahnrad > „Steuerkreuz“ > „Rechts“. Der Fass-Knopf liegt immer auf der anderen Seite.
Wer lieber wischt: Zahnrad > „Wischen statt Steuerkreuz“. Dann läuft die Figur von selbst weiter, kurzes Antippen hält sie an.
Jeder Mitspieler kann pausieren und fortsetzen, danach zählt es kurz herunter.

Extras in den Kisten: mehr Fässer, größere Reichweite, mehr Tempo, Schild (schützt einmal).
Nach 2:30 Minuten steigt das Wasser von außen nach innen.

Musik, Geräusche, Lautstärken und Bedienung stehen hinter dem Zahnrad und gelten je Gerät.

## Wenn etwas hakt

- **Handy findet den Server nicht:** gleiches WLAN? Kein Gastnetz? macOS-Firewall erlaubt `node`? VPN aus?
- **Kein Ton:** einmal auf den Bildschirm tippen, Lautstärke und Stummschalter prüfen.
- **Mehr Platz auf dem iPhone:** Teilen > Zum Home-Bildschirm, dann von dort starten.

## Technik

- `server/game.js` Spielregeln, `server/bot.js` Computergegner, `server/room.js` Lobby und Partien, `server/app.js` HTTP und WebSocket
- `public/js/shared.js` Figuren und Levels, `art.js` Zeichnungen, `audio.js` Musik und Geräusche, `render.js` Spielfeld, `input.js` Steuerkreuz, Tasten, Wischen
- `npm test` prüft Regeln, Computergegner und Server

Schrift: Lilita One (SIL Open Font License, siehe `public/fonts/LICENSE.txt`)
