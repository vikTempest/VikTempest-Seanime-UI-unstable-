# Everything Stable gets, Unstable gets too (Vik, 16.12.): extensions, providers and CSS from the
# Stable repo, with their links pointing here, so what is installed from this repo updates from here.
# The Anime UI is left out: it goes the other way (tested here first, then into Stable).
# A file is copied only when it changed in Stable since the last run (.github/stable-sync.json),
# so a test version made here stays until Stable releases that extension again.
# Usage: stable_sync.py STABLE_CHECKOUT UNSTABLE_CHECKOUT
import hashlib, json, os, re, shutil, sys

ST, U = sys.argv[1], sys.argv[2]
SB = "https://raw.githubusercontent.com/vikTempest/vikTempest-Seanime-UI/main/"
UB = "https://raw.githubusercontent.com/vikTempest/Seanime-UI-Test/main/"
SITE = ("https://github.com/vikTempest/vikTempest-Seanime-UI", "https://github.com/vikTempest/VikTempest-Seanime-UI-unstable-")
SKIP = {"extensions/viktempest-anime-ui.json"}
STATE = os.path.join(U, ".github/stable-sync.json")


def here(path):
    # Same file under the name this repo uses
    if path == "css/viktempest-anime-ui.css":
        return "css/custom-css-ohne-feste-farbe.css"
    return "bilder/" + path[len("docs/images/"):] if path.startswith("docs/images/") else path


def copy(path):
    src, dst = os.path.join(ST, path), os.path.join(U, here(path))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if not path.endswith((".json", ".js", ".css")):
        shutil.copyfile(src, dst)
        return
    text = open(src, encoding="utf-8").read()
    for ref in sorted(set(re.findall(re.escape(SB) + r"([\w./-]+)", text))):
        if ref.startswith("docs/images/") and os.path.isfile(os.path.join(ST, ref)):
            copy(ref)
        text = text.replace(SB + ref, UB + here(ref))
    text = re.sub(re.escape(SITE[0]) + r"(?![\w-])", SITE[1], text)
    open(dst, "w", encoding="utf-8", newline="").write(text)


state = json.load(open(STATE)) if os.path.exists(STATE) else {}
done = []
for top in ("extensions", "providers", "css"):
    for root, _, files in os.walk(os.path.join(ST, top)):
        for name in sorted(files):
            path = os.path.relpath(os.path.join(root, name), ST).replace(os.sep, "/")
            if path in SKIP:
                continue
            h = hashlib.sha256(open(os.path.join(ST, path), "rb").read()).hexdigest()
            if state.get(path) == h:
                continue
            copy(path)
            state[path] = h
            done.append(path)
json.dump(dict(sorted(state.items())), open(STATE, "w"), indent=2)
print("\n".join(done) or "nothing new")
