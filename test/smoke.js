// Runs the built plugin with a fake Seanime: one series with S1 -> movie -> S2, the picker asks for
// its seasons, and a pick opens the other season.
const assert = require("assert")
const fs = require("fs")
const payload = JSON.parse(fs.readFileSync(__dirname + "/../viktempest-anime-ui-test.json", "utf8")).payload

const media = {
    1: { id: 1, type: "ANIME", format: "TV", episodes: 12, startDate: { year: 2020 }, title: { english: "Show" },
         relations: { edges: [{ relationType: "SEQUEL", node: { id: 2, type: "ANIME" } }] } },
    2: { id: 2, type: "ANIME", format: "MOVIE", episodes: 1, startDate: { year: 2021 }, title: { english: "Show Movie" },
         relations: { edges: [{ relationType: "PREQUEL", node: { id: 1, type: "ANIME" } }, { relationType: "SEQUEL", node: { id: 3, type: "ANIME" } }] } },
    3: { id: 3, type: "ANIME", format: "TV", episodes: 12, startDate: { year: 2022 }, title: { english: "Show 2" },
         relations: { edges: [{ relationType: "PREQUEL", node: { id: 2, type: "ANIME" } }] } },
}
const store = {}, sent = [], navigated = []
let onNav, handlers = {}, uiFn, ended, info = null
const messages = [], calls = []
const last = (ev) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][0] === ev) return sent[i][1] }
global.$store = { get: (k) => store[k], set: (k, v) => { store[k] = v } }
const disk = {}
global.$storage = { get: (k) => disk[k], set: (k, v) => { disk[k] = JSON.parse(JSON.stringify(v)) } }
global.$anilist = {
    customQuery: (body) => ({ Page: { media: body.variables.ids.map((id) => media[id]) } }),
    getAnimeCollection: () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "CURRENT", progress: 5, media: { id: 3, episodes: 12, status: "RELEASING", startDate: { year: 2022 }, nextAiringEpisode: { episode: 9 } } },
        { status: "CURRENT", progress: 7, media: { id: 1, episodes: 12, status: "RELEASING", startDate: { year: 2020 }, nextAiringEpisode: { episode: 8 } } }] }] } }),
    getAnimeDetails: () => ({ recommendations: { edges: [1, 2, 3, 4, 5].map((i) => ({ node: { mediaRecommendation:
        { id: 100 + i, title: { english: "Rec " + i }, coverImage: { large: "c" + i }, isAdult: i === 2 } } })) } }),
}
global.$ui = { register: (fn) => { uiFn = fn } }
let hook, tab, domReady
const videoEvents = {}, timers = []
const appended = []
global.$app = { onAnimeLibraryCollection: (cb) => { hook = cb }, onAnimeLibraryStreamCollection: () => {} }
const ctx = {
    newWebview: (opts) => {
        assert.strictEqual(opts.slot, "before-anime-entry-episode-list")
        return { setContent: (f) => assert(f().includes("webview.send(\"ready\"")), channel: {
            send: (ev, data) => sent.push([ev, data]), on: (ev, cb) => { handlers[ev] = cb } } }
    },
    videoCore: {
        addEventListener: (ev, cb) => { videoEvents[ev] = cb; if (ev === "video-ended") ended = cb },
        getCurrentPlaybackInfo: () => info,
        showMessage: (m) => messages.push(m),
        setFullscreen: (v) => calls.push("fullscreen:" + v),
        terminate: () => calls.push("terminate"),
    },
    setTimeout: (fn) => { timers.push(fn) },
    anime: { registerEntryEpisodeTab: (o) => { tab = o } },
    appSettings: { set: () => Promise.resolve() },
    toast: { success: () => {} },
    dom: {
        onReady: (cb) => { domReady = cb }, onMainTabReady: () => {},
        queryOne: (sel) => Promise.resolve(sel === "body" ? {
            append: (el) => appended.push(el),
            setAttribute: (k) => calls.push("cover:on"), removeAttribute: (k) => calls.push("cover:off"),
            getComputedStyle: (k) => Promise.resolve(k === "--color-brand-500" ? " 220 38 38" : ""),
        } : null),
        createElement: () => Promise.resolve({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v }, setText(x) { this.text = x } }),
    },
    screen: { onNavigate: (cb) => { onNav = cb }, loadCurrent: () => {}, navigateTo: (p, q) => navigated.push([p, q]) },
}
new Function(payload + "\ninit()")()
uiFn(ctx)

onNav({ pathname: "/entry", searchParams: { id: "3" } })
let data = last("seasons")
assert.strictEqual(data.current, 3)
assert.deepStrictEqual(data.seasons.map((s) => s.title), ["Show", "Show 2"])
assert.ok(!("progress" in data.seasons[0]))

// History: episodes seen to 80 % are kept; "Weiterschauen" goes on after them, even if AniList is behind
info = { media: { id: 3 }, episode: { episodeNumber: 6, progressNumber: 6 } }
videoEvents["video-completed"]()
assert.deepStrictEqual(disk["ui:history"].map((x) => [x.m, x.e]), [[3, 6]])
sent.length = 0
handlers.history()
let hist = last("history")
assert.deepStrictEqual(hist.seasons.map((x) => [x.id, x.watched, x.total, x.eps.length]), [[1, 7, 12, 0], [3, 6, 12, 1]])
info = null

// A new picker (page reload) gets the seasons again
sent.length = 0
handlers.ready()
assert.strictEqual(last("seasons").current, 3)

// Picking season 1 opens its page, picking the open one does nothing
handlers.pick({ id: 1 })
handlers.pick({ id: 3 })
assert.deepStrictEqual(navigated, [["/entry", { id: "1", tab: "ext:viktempest-anime-ui-test" }]])

// "Weiterschauen": episode 7 of season 2 (6 is in the history); nothing while a video is loaded
assert.deepStrictEqual(last("next"), { episode: 7 })
// Theme colour from Seanime's brand colour, for the buttons
setTimeout(() => assert.deepStrictEqual(last("theme"), { rgb: [220, 38, 38] }), 0)
videoEvents["video-loaded"]()
assert.strictEqual(last("next"), null)
videoEvents["video-terminated"]()
timers.pop()()
assert.deepStrictEqual(last("next"), { episode: 7 })
// Episode 8 isn't out yet: no button; not on the list: episode 1
onNav({ pathname: "/entry", searchParams: { id: "1" } })
assert.strictEqual(last("next"), null)

// The movie page keeps its own entry; a page without other seasons hides the picker
onNav({ pathname: "/entry", searchParams: { id: "2" } })
assert.deepStrictEqual(last("seasons").seasons.map((s) => s.title), ["Show", "Show Movie", "Show 2"])
media[4] = { id: 4, type: "ANIME", format: "TV", startDate: { year: 2023 }, title: { english: "Alone" }, relations: { edges: [] } }
onNav({ pathname: "/entry", searchParams: { id: "4" } })
assert.strictEqual(last("seasons"), null)

// End of an episode: the next one is still airing -> the player says when
const ep = (n) => ({ episodeNumber: n, progressNumber: n })
info = { media: { id: 3, episodes: 12, nextAiringEpisode: { episode: 8, airingAt: 1763830800 } }, episode: ep(7) }
ended()
assert.match(messages.pop(), /^Folge 8 erscheint am \w\w, \d+\.\d+\. um \d\d:\d\d$/)
// Mid-season with the next episode out: Seanime's own auto next, nothing from us
info = { media: { id: 3, episodes: 12 }, episode: ep(5) }
sent.length = 0
ended()
assert.strictEqual(messages.length + sent.length, 0)

// Last episode of season 1 -> card for season 2 (the movie in between is skipped)
onNav({ pathname: "/entry", searchParams: { id: "1" } })
info = { media: { id: 1, episodes: 12 }, episode: ep(12) }
ended()
let card = last("card")
assert.deepStrictEqual([card.kind, card.id, card.title], ["next", 3, "Show 2"])
assert.ok(calls.includes("fullscreen:false"))
handlers.go({ id: 3 })
assert.deepStrictEqual(navigated.pop(), ["/entry", { id: "3", tab: "onlinestream" }])
assert.ok(calls.includes("terminate"))

// Sequel announced but not out -> the player says when it starts
media[5] = { id: 5, type: "ANIME", format: "TV", status: "NOT_YET_RELEASED", startDate: { year: 2027, month: 4 }, title: { english: "Alone 2" },
             relations: { edges: [{ relationType: "PREQUEL", node: { id: 4, type: "ANIME" } }] } }
media[4].relations.edges.push({ relationType: "SEQUEL", node: { id: 5, type: "ANIME" } })
store["vsa:m:4"] = null
info = { media: { id: 4, episodes: 12 }, episode: ep(12) }
ended()
assert.strictEqual(messages.pop(), "Alone 2 startet im April 2027")

// Last season, no sequel -> 4 recommendations without adult ones, card cleared on the next page
onNav({ pathname: "/entry", searchParams: { id: "3" } })
info = { media: { id: 3, episodes: 12 }, episode: ep(12) }
ended()
card = last("card")
assert.deepStrictEqual(card.items.map((x) => x.id), [101, 103, 104, 105])
onNav({ pathname: "/entry", searchParams: { id: "1" } })
assert.strictEqual(last("card"), null)
// "Folgen" tab: Seanime's list as it is; a click goes over the home page into online streaming
const col = { episodes: [1] }
assert.strictEqual(tab.onEpisodeCollection({ mediaId: 1, episodeCollection: col }), col)
navigated.length = 0
calls.length = 0
tab.onSelectEpisode({ mediaId: 1, episodeNumber: 4 })
// The page is left only once the dark screen is up
assert.strictEqual(navigated.length, 0)
setTimeout(() => {
    assert.strictEqual(calls[calls.length - 1], "cover:on")
    assert.deepStrictEqual(navigated.pop(), ["/entry", {}])
    onNav({ pathname: "/", searchParams: {} })
    assert.deepStrictEqual(navigated.pop(), ["/entry", { id: "1", tab: "onlinestream", episode: "4" }])
    videoEvents["video-loaded"]()
    setTimeout(() => assert.strictEqual(calls[calls.length - 1], "cover:off"), 0)
}, 0)

// Home page: one entry per series, the season you are watching; other anime stay where they are
const entry = (id, status) => ({ mediaId: id, media: { id: id, startDate: media[id] ? media[id].startDate : {} }, listData: { status: status } })
const lc = {
    lists: [{ entries: [entry(1, "COMPLETED"), entry(4, "CURRENT"), entry(3, "CURRENT")] }],
    continueWatchingList: [{ baseAnime: { id: 3, startDate: { year: 2022 } } }, { baseAnime: { id: 1, startDate: { year: 2020 } } }],
}
let nextCalled = false
hook({ libraryCollection: lc, next: () => { nextCalled = true } })
assert.ok(nextCalled)
assert.deepStrictEqual(lc.lists[0].entries.map((e) => e.mediaId), [3, 4])
// Continue watching: season 1 is behind season 2, which you have started, so only season 2 stays
assert.deepStrictEqual(lc.continueWatchingList.map((e) => e.baseAnime.id), [3])
// Food Wars: season 2 completed, season 1 stuck at episode 5 -> gone; a rewatch stays
const lc2 = { lists: [{ entries: [entry(3, "COMPLETED")] }],
    continueWatchingList: [{ baseAnime: { id: 1, startDate: { year: 2020 } } }] }
lc2.lists[0].entries[0].media.startDate = { year: 2022 }
hook({ libraryCollection: lc2, next: () => {} })
assert.deepStrictEqual(lc2.continueWatchingList, [])
lc2.lists[0].entries.push(entry(1, "REPEATING"))
lc2.continueWatchingList = [{ baseAnime: { id: 1, startDate: { year: 2020 } } }]
hook({ libraryCollection: lc2, next: () => {} })
assert.strictEqual(lc2.continueWatchingList.length, 1)
// The carousel above the "Folgen" grid is hidden by one style element
domReady()
setTimeout(() => {
    assert.strictEqual(appended.length, 1)
    assert.match(appended[0].text, /plugin-episode-tab-view\] \.UI-Carousel__root\{display:none\}/)
    assert.match(appended[0].text, /body\[data-anime-ui-loading\]::after/)
    console.log("smoke ok")
}, 0)
