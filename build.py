"""Builds viktempest-anime-ui-test.json from src/seasons.js and the shared AniList cache src/anilist.js.

Usage: python3 build.py
"""
import base64
import json

VERSION = "0.7.10"
ID = "viktempest-anime-ui-test"


def read(path):
    with open(path, encoding="utf8") as f:
        return f.read()


src = "\n".join(l for l in read("src/seasons.js").split("\n") if not l.startswith("/// <reference"))
lib = "\n".join(l for l in read("src/anilist.js").strip().split("\n") if not l.startswith("//"))
assert src.count("$vsAniLib()") == 2
def data_uri(path):
    with open(path, "rb") as f:
        return "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()


LOGO = data_uri("assets/logo.jpg")
# Sidebar icon: Seanime takes an SVG, so the picture goes inside one, cut round
ICON = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><clipPath id="vt-logo">'
        '<circle cx="12" cy="12" r="12"/></clipPath><image href="' + data_uri("assets/logo-small.jpg") +
        '" width="24" height="24" clip-path="url(#vt-logo)"/></svg>')
payload = (src.replace("$vsAniLib()", lib).replace("$EXT_ID", json.dumps(ID))
           .replace("$LOGO_JPG", json.dumps(LOGO)).replace("$LOGO_SVG", json.dumps(ICON)))

manifest = {
    "id": ID,
    "name": "VikTempest Anime UI (Test)",
    "version": VERSION,
    "manifestURI": "",
    "language": "javascript",
    "type": "plugin",
    "description": "Testversion der neuen VikTempest Anime UI (Serien, Staffeln, Player). Läuft neben der normalen VikTempest UI, ohne sie zu ersetzen. Staffelwahl, Folgenliste, Weiterschauen, Verlauf für Anime und Manga, eigene Einstellungen.",
    "author": "Vik",
    "icon": LOGO,
    "lang": "de",
    "plugin": {"version": "1", "permissions": {"scopes": ["anilist", "playback", "settings", "storage"]}},
    "payload": payload,
}
with open("viktempest-anime-ui-test.json", "w", encoding="utf8") as f:
    json.dump(manifest, f, indent=2, ensure_ascii=False)
print("wrote viktempest-anime-ui-test.json", VERSION)
