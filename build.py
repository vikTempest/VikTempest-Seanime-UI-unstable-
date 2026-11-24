"""Builds viktempest-anime-ui-test.json from src/seasons.js and the shared AniList cache src/anilist.js.

Usage: python3 build.py
"""
import json

VERSION = "0.4.0"
ID = "viktempest-anime-ui-test"


def read(path):
    with open(path, encoding="utf8") as f:
        return f.read()


src = "\n".join(l for l in read("src/seasons.js").split("\n") if not l.startswith("/// <reference"))
lib = "\n".join(l for l in read("src/anilist.js").strip().split("\n") if not l.startswith("//"))
assert src.count("$vsAniLib()") == 2
payload = src.replace("$vsAniLib()", lib).replace("$EXT_ID", json.dumps(ID))

manifest = {
    "id": ID,
    "name": "VikTempest Anime UI (Test)",
    "version": VERSION,
    "manifestURI": "",
    "language": "javascript",
    "type": "plugin",
    "description": "Testversion der neuen VikTempest Anime UI (Serien, Staffeln, Player). Läuft neben der normalen VikTempest UI, ohne sie zu ersetzen. Bisher: Staffelwahl über der Folgenliste und eine Einblendung am Folgenende.",
    "author": "Vik",
    "lang": "de",
    "plugin": {"version": "1", "permissions": {"scopes": ["anilist", "playback", "settings", "storage"]}},
    "payload": payload,
}
with open("viktempest-anime-ui-test.json", "w", encoding="utf8") as f:
    json.dump(manifest, f, indent=2, ensure_ascii=False)
print("wrote viktempest-anime-ui-test.json", VERSION)
