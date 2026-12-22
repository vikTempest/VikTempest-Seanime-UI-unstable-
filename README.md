# VikTempest Anime UI 2.0.0 unstable

Eigene Oberfläche für [Seanime](https://seanime.app) mit Startseite im Netflix-Stil, Kalender „Diese Woche“, Top 10 der Season, „Weil du X geschaut hast“, Verlauf, Manga-Seite mit Comick-Kapiteln und mehr.

![Banner](bilder/banner.png)

## Inhalt

| Datei | Was | Version |
|---|---|---|
| [`extensions/viktempest-anime-ui-testrepo.json`](extensions/viktempest-anime-ui-testrepo.json) | VikTempest Anime UI (Unstable, eigene ID) | 2.1.17 |
| [`extensions/viktempest-autopause.json`](extensions/viktempest-autopause.json) | VikTempest Manga Auto-Pause (Plugin) | wie Stable |
| [`extensions/comick-source.json`](extensions/comick-source.json) | Comick (ohne AniList), Custom Source | wie Stable |
| [`extensions/anilist-custom-ratings.json`](extensions/anilist-custom-ratings.json) | AniList Custom Ratings (Plugin): Knopf „Bewerten“ auf Anime- und Manga-Seiten, Kategorien-Bewertung, Custom Lists | wie Stable |
| [`css/custom-css-ohne-feste-farbe.css`](css/custom-css-ohne-feste-farbe.css) | Custom CSS, Farben kommen aus dem Seanime-Theme | wie Stable |
| [`providers/aniworld/manifest.json`](providers/aniworld/manifest.json) | AniWorld, Online-Stream-Provider (deutscher Dub und Sub) | wie Stable |

Alles außer der Anime UI kommt automatisch aus dem [Stable-Repo](https://github.com/vikTempest/vikTempest-Seanime-UI) (stündlich, Workflow „Aus Stable übernehmen“). Die Anime UI geht den umgekehrten Weg: erst hier testen, dann nach Stable.

## Installieren

1. Seanime öffnen → **Erweiterungen** → **Erweiterung hinzufügen** (Add extension).
2. Diese Links einzeln einfügen und installieren:
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/viktempest-anime-ui-testrepo.json`
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/viktempest-autopause.json`
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/comick-source.json`
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/extensions/anilist-custom-ratings.json` (Custom Ratings, optional)
   - `https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/providers/aniworld/manifest.json` (AniWorld, optional)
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
