# VikTempest Anime UI 2.0.0 unstable

Eigene Oberfläche für [Seanime](https://seanime.app) mit Startseite im Netflix-Stil, Kalender „Diese Woche“, Top 10 der Season, „Weil du X geschaut hast“, Verlauf, Manga-Seite mit Comick-Kapiteln und mehr.

![Banner](bilder/banner.png)

## Inhalt

| Datei | Was | Version |
|---|---|---|
| [`extensions/viktempest-anime-ui-testrepo.json`](extensions/viktempest-anime-ui-testrepo.json) | VikTempest Anime UI (Unstable, eigene ID) | 2.1.16 |
| [`extensions/viktempest-autopause.json`](extensions/viktempest-autopause.json) | VikTempest Manga Auto-Pause (Plugin) | 2.0.0 |
| [`extensions/comick-source.json`](extensions/comick-source.json) | Comick (ohne AniList), Custom Source | 2.0.0 |
| [`extensions/anilist-custom-ratings.json`](extensions/anilist-custom-ratings.json) | AniList Custom Ratings (Plugin): Knopf „Bewerten“ auf Anime- und Manga-Seiten, Kategorien-Bewertung, Custom Lists | 1.8.2 |
| [`css/custom-css-ohne-feste-farbe.css`](css/custom-css-ohne-feste-farbe.css) | Custom CSS, Farben kommen aus dem Seanime-Theme | 2.0.0 |

## Installieren

1. Seanime öffnen → **Erweiterungen** → **Erweiterung hinzufügen** (Add extension).
2. Diese Links einzeln einfügen und installieren:
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/viktempest-anime-ui-testrepo.json`
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/viktempest-autopause.json`
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/comick-source.json`
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/anilist-custom-ratings.json` (Custom Ratings, optional)
3. Die Plugins verlangen beim ersten Start Berechtigungen (AniList, Speicher, Netzwerk zu Comick/GitHub). Zustimmen.
4. Custom Ratings: Liegt unter **Erweiterungen** noch „AniList Custom Ratings“ 1.7 oder älter (Datei `anilist-custom-lists.json`), diese erst deinstallieren, sonst gibt es die Knöpfe doppelt. Deine Bewertungen liegen auf AniList und bleiben erhalten.
5. Custom CSS: Inhalt von [`css/custom-css-ohne-feste-farbe.css`](css/custom-css-ohne-feste-farbe.css) kopieren → **Einstellungen → User Interface → Tab „CSS“ → Custom CSS** einfügen und speichern.

Alternativ die JSON-Dateien aus dem [Release v2.0.0](../../releases/tag/v2.0.0) herunterladen und in den Seanime-Ordner `extensions` legen (Windows: `%APPDATA%\Seanime\extensions`), dann Seanime neu starten.

Updates kommen automatisch: Jede Erweiterung zeigt per `manifestURI` auf ihre Datei hier im Repo.

## Empfohlene Seanime-Einstellungen

- **User Interface → Sorting → Continue watching sorting:** „Most recent watch“ (Watch continuity an)
- **Theme:** eigene Farben an, Akzent- und Hintergrundfarbe frei wählbar

## Bilder

| | |
|---|---|
| ![Heute neu](bilder/heute-neu.png) | ![Weil du geschaut hast](bilder/weil-du-banner.png) |
| ![Trailer-Knopf](bilder/trailer-knopf.png) | ![Verlauf](bilder/verlauf-seite.png) |
| ![Einstellungen](bilder/einstellungen.png) | |
