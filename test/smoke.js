// Runs the built plugin with a fake Seanime: one series with S1 -> movie -> S2, the picker asks for
// its seasons, and a pick opens the other season.
const assert = require("assert")
const fs = require("fs")
const payload = JSON.parse(fs.readFileSync(__dirname + "/../viktempest-ui-test.json", "utf8")).payload

const media = {
    1: { id: 1, type: "ANIME", format: "TV", episodes: 12, startDate: { year: 2020 }, title: { english: "Show" },
         relations: { edges: [{ relationType: "SEQUEL", node: { id: 2, type: "ANIME" } }] } },
    2: { id: 2, type: "ANIME", format: "MOVIE", episodes: 1, startDate: { year: 2021 }, title: { english: "Show Movie" },
         relations: { edges: [{ relationType: "PREQUEL", node: { id: 1, type: "ANIME" } }, { relationType: "SEQUEL", node: { id: 3, type: "ANIME" } }] } },
    3: { id: 3, type: "ANIME", format: "TV", episodes: 12, startDate: { year: 2022 }, title: { english: "Show 2" },
         relations: { edges: [{ relationType: "PREQUEL", node: { id: 2, type: "ANIME" } }] } },
}
const store = {}, sent = [], navigated = []
let onNav, handlers = {}, uiFn
global.$store = { get: (k) => store[k], set: (k, v) => { store[k] = v } }
global.$storage = { get: () => null, set: () => {} }
global.$anilist = {
    customQuery: (body) => ({ Page: { media: body.variables.ids.map((id) => media[id]) } }),
    getAnimeCollection: () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "COMPLETED", progress: 12, media: { id: 1 } }, { status: "CURRENT", progress: 5, media: { id: 3 } }] }] } }),
}
global.$ui = { register: (fn) => { uiFn = fn } }
const ctx = {
    newWebview: (opts) => {
        assert.strictEqual(opts.slot, "before-anime-entry-episode-list")
        return { setContent: (f) => assert(f().includes("webview.send(\"ready\"")), channel: {
            send: (ev, data) => sent.push([ev, data]), on: (ev, cb) => { handlers[ev] = cb } } }
    },
    screen: { onNavigate: (cb) => { onNav = cb }, loadCurrent: () => {}, navigateTo: (p, q) => navigated.push([p, q]) },
}
new Function(payload + "\ninit()")()
uiFn(ctx)

onNav({ pathname: "/entry", searchParams: { id: "3" } })
let [ev, data] = sent.pop()
assert.strictEqual(ev, "seasons")
assert.strictEqual(data.current, 3)
assert.deepStrictEqual(data.seasons.map((s) => s.label), ["Staffel 1", "Staffel 2"])
assert.deepStrictEqual(data.seasons.map((s) => s.progress), ["✓", "5/12"])

// A new picker (page reload) gets the seasons again
handlers.ready()
assert.strictEqual(sent.pop()[1].current, 3)

// Picking season 1 opens its page, picking the open one does nothing
handlers.pick({ id: 1 })
handlers.pick({ id: 3 })
assert.deepStrictEqual(navigated, [["/entry", { id: "1" }]])

// The movie page keeps its own entry; a page without other seasons hides the picker
onNav({ pathname: "/entry", searchParams: { id: "2" } })
assert.deepStrictEqual(sent.pop()[1].seasons.map((s) => s.label), ["Staffel 1", "MOVIE", "Staffel 2"])
media[4] = { id: 4, type: "ANIME", format: "TV", startDate: { year: 2023 }, title: { english: "Alone" }, relations: { edges: [] } }
onNav({ pathname: "/entry", searchParams: { id: "4" } })
assert.strictEqual(sent.pop()[1], null)
console.log("smoke ok")
