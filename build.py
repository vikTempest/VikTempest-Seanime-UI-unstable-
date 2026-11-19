"""Builds staffelwahl-test.json from src/seasons.js and the shared AniList cache src/anilist.js.

Usage: python3 build.py
"""
import json

VERSION = "0.1.0"


def read(path):
    with open(path, encoding="utf8") as f:
        return f.read()


src = "\n".join(l for l in read("src/seasons.js").split("\n") if not l.startswith("/// <reference"))
lib = "\n".join(l for l in read("src/anilist.js").strip().split("\n") if not l.startswith("//"))
assert src.count("$vsAniLib()") == 1
payload = src.replace("$vsAniLib()", lib)

manifest = {
    "id": "viktempest-staffelwahl-test",
    "name": "Staffelwahl (Test)",
    "version": VERSION,
    "manifestURI": "",
    "language": "javascript",
    "type": "plugin",
    "description": "Test: Staffelwahl über der Folgenliste, in Seanimes eigenem Plugin-Platz.",
    "author": "Vik",
    "lang": "de",
    "plugin": {"version": "1", "permissions": {"scopes": ["anilist", "storage"]}},
    "payload": payload,
}
with open("staffelwahl-test.json", "w", encoding="utf8") as f:
    json.dump(manifest, f, indent=2, ensure_ascii=False)
print("wrote staffelwahl-test.json", VERSION)
