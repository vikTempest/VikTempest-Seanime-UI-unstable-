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
const intervals = []
let brand = " 220 38 38"
global.$storage = { get: (k) => disk[k], set: (k, v) => { disk[k] = JSON.parse(JSON.stringify(v)) } }
global.$anilist = {
    customQuery: (body) => ({ Page: { media: body.variables.ids.map((id) => media[id]) } }),
    getAnimeCollection: () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "CURRENT", progress: 5, media: { id: 3, episodes: 12, status: "RELEASING", startDate: { year: 2022 }, nextAiringEpisode: { episode: 9, airingAt: 1800000000 } } },
        { status: "CURRENT", progress: 7, media: { id: 1, episodes: 12, status: "RELEASING", startDate: { year: 2020 }, nextAiringEpisode: { episode: 8, airingAt: 1800000000 } } }] }] } }),
    getMangaCollection: () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "CURRENT", progress: 4, media: { id: 900, chapters: 10, title: { english: "Manga" }, coverImage: { large: "mc" } } },
        { status: "CURRENT", progress: 20, media: { id: 901, chapters: 20, title: { english: "Done" } } },
        { status: "PLANNING", media: { id: 902, title: { english: "Later" } } }] }] } }),
    getMangaDetails: () => ({ recommendations: { edges: [900, 950].map((id) => ({ node: { mediaRecommendation:
        { id: id, type: "MANGA", title: { english: "M" + id }, coverImage: { large: "c" } } } })) } }),
    getAnimeDetails: () => ({ recommendations: { edges: [1, 2, 3, 4, 5].map((i) => ({ node: { mediaRecommendation:
        { id: 100 + i, title: { english: "Rec " + i }, coverImage: { large: "c" + i }, isAdult: i === 2 } } })) } }),
}
global.$ui = { register: (fn) => { uiFn = fn } }
let hook, tab, domReady
const videoEvents = {}, timers = []
const appended = []
let progressHook
global.$app = { onAnimeLibraryCollection: (cb) => { hook = cb }, onAnimeLibraryStreamCollection: () => {}, onPreUpdateEntryProgress: (cb) => { progressHook = cb } }
let pageView
let observed, bannerView, mangaView
const ctx = {
    newWebview: (opts) => {
        if (opts.slot === "after-home-screen-toolbar") {
            bannerView = { sent: [], handlers: {} }
            return { setContent: (f) => assert(f().includes("Karussell")), channel: {
                send: (ev, data) => bannerView.sent.push([ev, data]), on: (ev, cb) => { bannerView.handlers[ev] = cb } } }
        }
        if (opts.slot === "manga-screen-bottom") {
            mangaView = { sent: [], handlers: {} }
            return { setContent: (f) => assert(f().includes("Karussell")), channel: {
                send: (ev, data) => mangaView.sent.push([ev, data]), on: (ev, cb) => { mangaView.handlers[ev] = cb } } }
        }
        if (opts.slot === "screen") {
            assert.strictEqual(opts.sidebar.label, "VikTempest")
            pageView = { sent: [], handlers: {}, html: "" }
            return { setContent: (f) => { pageView.html = f() }, channel: {
                send: (ev, data) => pageView.sent.push([ev, data]), on: (ev, cb) => { pageView.handlers[ev] = cb } } }
        }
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
    setInterval: (fn) => { intervals.push(fn); return () => {} },
    anime: { registerEntryEpisodeTab: (o) => { tab = o } },
    appSettings: { set: () => Promise.resolve() },
    toast: { success: () => {} },
    continuity: { getWatchHistory: () => ({ 1: { mediaId: 1, episodeNumber: 7, currentTime: 600, duration: 1400, timeUpdated: "2026-11-30T20:00:00Z" } }) },
    dom: {
        onReady: (cb) => { domReady = cb }, onMainTabReady: () => {},
        observe: (sel, cb) => { observed = [sel, cb]; return [() => {}, () => {}] },
        queryOne: (sel) => Promise.resolve(sel === "body" ? {
            append: (el) => appended.push(el),
            setAttribute: (k) => calls.push("cover:on"), removeAttribute: (k) => calls.push("cover:off"),
            getComputedStyle: (k) => Promise.resolve(k === "--color-brand-500" ? brand : ""),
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
info = { media: { id: 3, title: { english: "Show 2" } }, episode: { episodeNumber: 6, progressNumber: 6, episodeTitle: "Six" } }
videoEvents["video-loaded"]()
videoEvents["video-completed"]({ currentTime: 1200, duration: 1400 })
assert.deepStrictEqual(disk["ui:history"].map((x) => [x.m, x.e, x.c, x.ti]), [[3, 6, 1, "Show 2"]])
// Episode 7: only a minute watched -> not in the history yet (3 minutes by default)
info.episode = { episodeNumber: 7, progressNumber: 7 }
videoEvents["video-loaded"]()
videoEvents["video-paused"]({ currentTime: 60, duration: 1400 })
assert.strictEqual(disk["ui:history"].length, 1)
videoEvents["video-terminated"]()
// Watching with Seanime's "auto next": the next episode starts without a "loaded" event the plugin
// can rely on; the new playback id in the status events starts counting for it
{
    const realNow = Date.now
    let clock = realNow()
    Date.now = () => clock
    const watch = (id, secs) => { for (let k = 0; k < secs; k++) { clock += 1000; videoEvents["video-status"]({ playbackId: id, currentTime: k, duration: 1400, paused: false }) } }
    info = { id: "p8", media: { id: 4, title: { english: "Alone" } }, episode: { episodeNumber: 8, progressNumber: 8 } }
    videoEvents["video-loaded"]({ state: { playbackInfo: info } })
    watch("p8", 200)
    info = { id: "p9", media: { id: 4, title: { english: "Alone" } }, episode: { episodeNumber: 9, progressNumber: 9 } }
    watch("p9", 100)
    assert.deepStrictEqual(disk["ui:history"].filter((x) => x.m === 4).map((x) => x.e), [8])
    watch("p9", 100)
    assert.deepStrictEqual(disk["ui:history"].filter((x) => x.m === 4).map((x) => x.e), [8, 9])
    // Online stream: episode details still from episode 2, the requested episode is 3 -> saved as 3
    info = { id: "u3", media: { id: 4, title: { english: "Alone" } }, episode: { episodeNumber: 2, progressNumber: 2 },
        onlinestreamParams: { mediaId: 4, episodeNumber: 3 } }
    videoEvents["video-loaded"]({ state: { playbackInfo: info } })
    watch("u3", 200)
    assert.ok(disk["ui:history"].some((x) => x.m === 4 && x.e === 3))
    // No episode details at all: the requested number is enough
    info = { id: "u4", media: { id: 4, title: { english: "Alone" } }, onlinestreamParams: { mediaId: 4, episodeNumber: 4 } }
    videoEvents["video-loaded"]({ state: { playbackInfo: info } })
    watch("u4", 200)
    assert.ok(disk["ui:history"].some((x) => x.m === 4 && x.e === 4))
    Date.now = realNow
    disk["ui:history"] = disk["ui:history"].filter((x) => x.m !== 4)
    videoEvents["video-terminated"]()
}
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
setTimeout(() => {
    assert.deepStrictEqual(last("theme"), { rgb: [220, 38, 38] })
    // Accent colour changed in Seanime's settings: the next check sends it, an unchanged one sends nothing
    brand = "249 115 22"
    sent.length = 0
    intervals.forEach((fn) => fn())
    setTimeout(() => {
        assert.deepStrictEqual(last("theme"), { rgb: [249, 115, 22] })
        const n = sent.length
        intervals.forEach((fn) => fn())
        setTimeout(() => assert.ok(!sent.slice(n).some((x) => x[0] === "theme")), 0)
    }, 0)
}, 0)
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
// "Folgen" tab: Seanime's list as it is; a click steps out to the plugin's page and back into online streaming
const col = { episodes: [1] }
assert.strictEqual(tab.onEpisodeCollection({ mediaId: 1, episodeCollection: col }), col)
navigated.length = 0
calls.length = 0
tab.onSelectEpisode({ mediaId: 1, episodeNumber: 4 })
// The page is left only once the dark screen is up
assert.strictEqual(navigated.length, 0)
setTimeout(() => {
    assert.strictEqual(calls[calls.length - 1], "cover:on")
    assert.deepStrictEqual(navigated.pop(), ["/webview", { id: "viktempest-anime-ui-test" }])
    onNav({ pathname: "/webview", searchParams: { id: "viktempest-anime-ui-test" } })
    assert.deepStrictEqual(navigated.pop(), ["/entry", { id: "1", tab: "onlinestream", episode: "4" }])
    // From another page (e.g. the history) it opens directly
    tab.onSelectEpisode({ mediaId: 1, episodeNumber: 5 })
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
// Continue watching order: AniList's last update counts when our own history has nothing newer
{
    const keep = $anilist.getAnimeCollection
    $anilist.getAnimeCollection = () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "CURRENT", progress: 2, updatedAt: 100, media: { id: 500, startDate: { year: 2024 } } },
        { status: "CURRENT", progress: 2, updatedAt: 9e9, media: { id: 501, startDate: { year: 2024 } } }] }] } })
    const lc3 = { lists: [], continueWatchingList: [500, 501].map((id) => ({ baseAnime: { id: id, startDate: { year: 2024 } } })) }
    hook({ libraryCollection: lc3, next: () => {} })
    $anilist.getAnimeCollection = keep
    assert.deepStrictEqual(lc3.continueWatchingList.map((e) => e.baseAnime.id), [501, 500])
}
// The carousel above the "Folgen" grid is hidden by one style element
domReady()
setTimeout(() => {
    assert.strictEqual(appended.length, 1)
    assert.match(appended[0].text, /plugin-episode-tab-view\] \.UI-Carousel__root\{display:none\}/)
    assert.match(appended[0].text, /body\[data-anime-ui-loading\]::after/)
    assert.deepStrictEqual(navigated.pop(), ["/entry", { id: "1", tab: "onlinestream", episode: "5" }])
    setTimeout(continueCard, 5)
}, 0)
function continueCard() {
    // A "continue watching" card: the dark screen goes up on the click itself
    assert.match(observed[0], /data-continue-watching-container/)
    let clicked
    observed[1]([{ id: "c1", attributes: {}, addEventListener: (ev, cb) => { clicked = cb } }])
    calls.length = 0
    clicked()
    setTimeout(() => {
        assert.ok(calls.includes("cover:on"))
        // Banner: what you watch first, recommendations (not on your list, no adult ones) fill up
        bannerView.handlers.ready()
        timers.pop()()
        const slides = bannerView.sent.filter((x) => x[0] === "banner").pop()[1]
        assert.ok(slides.length >= 4 && slides.length <= 7)
        assert.deepStrictEqual(slides.filter((x) => x.kind === "rec").map((x) => x.id), [101, 103, 104, 105])
        assert.ok(slides.every((x) => x.id && x.title && x.label))
        bannerView.handlers.open({ id: 101 })
        assert.deepStrictEqual(navigated.pop(), ["/entry", { id: "101" }])
        // Manga banner: what you read (next chapter, finished ones left out), then recommendations not on your list
        mangaView.handlers.ready()
        timers.pop()()
        const ms = mangaView.sent.filter((x) => x[0] === "banner").pop()[1]
        assert.deepStrictEqual(ms.map((x) => [x.id, x.label]), [[900, "Weiterlesen · Kapitel 5"], [950, "Für dich"]])
        assert.ok(ms.every((x) => x.read) && ms[0].pct === 40)
        mangaView.handlers.open({ id: 950 })
        assert.deepStrictEqual(navigated.pop(), ["/manga/entry", { id: "950" }])
        nextSeasonTest()
        pageTests()
        console.log("smoke ok")
        syncTests().catch((e) => { console.error(e); process.exit(1) })
    }, 0)
}

function pageTests() {
    // Manga: a chapter counted on AniList goes into the history; anime progress doesn't
    let n = 0
    progressHook({ mediaId: 900, progress: 45, next: () => n++ })
    progressHook({ mediaId: 3, progress: 8, next: () => n++ })
    assert.strictEqual(n, 2)
    // Seanime's own watch history comes in once
    timers.forEach((f) => { try { f() } catch (e) {} })
    const h = disk["ui:history"]
    assert.ok(h.some((x) => x.k === "m" && x.m === 900 && x.e === 45 && x.ti === "Manga"))
    assert.ok(h.some((x) => x.k === "a" && x.m === 1 && x.e === 7 && x.c === 0 && x.p === 600))
    assert.strictEqual(disk["ui:continuityImported"], true)
    // The page: anime newest first, manga, one series entry for seasons 1 and 2
    assert.ok(pageView.html.includes("data:image/jpeg;base64,"))
    pageView.handlers.ready()
    const d = pageView.sent.filter((x) => x[0] === "data").pop()[1]
    assert.deepStrictEqual(d.anime.map((x) => [x.m, x.e]), [[3, 6], [1, 7]])
    assert.deepStrictEqual(d.manga.map((x) => x.e), [45])
    assert.strictEqual(d.seasons.length, 1)
    assert.deepStrictEqual(d.seasons[0].seasons.map((x) => x.m), [1, 3])
    // Episode 7 of season 1 is unfinished: the button on its page resumes it
    onNav({ pathname: "/entry", searchParams: { id: "1" } })
    // Settings: kept, bad values ignored
    pageView.handlers.set({ key: "minMinutes", value: 5 })
    pageView.handlers.set({ key: "recs", value: "yes" })
    pageView.handlers.set({ key: "nope", value: 1 })
    assert.deepStrictEqual([disk["ui:settings"].minMinutes, disk["ui:settings"].recs, "nope" in disk["ui:settings"]], [5, true, false])
    // Remove one, then clear all
    pageView.handlers.remove({ k: "m", m: 900, e: 45 })
    assert.ok(!disk["ui:history"].some((x) => x.k === "m"))
    pageView.handlers.clear()
    assert.deepStrictEqual(disk["ui:history"], [])
}

// Sync: a fake GitHub with one gist. Two devices with the same key end up with the same history.
const gists = {}
let gistN = 0
global.fetch = (url, o) => {
    o = o || {}
    const ok = (j) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(j) })
    if (o.headers.Authorization !== "Bearer ghp_ok") return Promise.resolve({ ok: false, status: 401 })
    const path = url.replace("https://api.github.com", "")
    if (path.startsWith("/gists?")) return ok(Object.keys(gists).map((id) => gists[id]))
    if (path === "/gists" && o.method === "POST") { const g = JSON.parse(o.body); g.id = "g" + (++gistN); gists[g.id] = g; return ok(g) }
    const g = gists[path.slice(7)]
    if (o.method === "PATCH") { Object.assign(g.files, JSON.parse(o.body).files); return ok(g) }
    return ok(JSON.parse(JSON.stringify(g)))
}
function syncTests() {
    disk["ui:removed"] = {}
    const now = Math.floor(Date.now() / 1000)
    disk["ui:history"] = [{ k: "a", m: 3, e: 1, t: now - 50, c: 1, ti: "Show 2" }]
    pageView.handlers.set({ key: "syncToken", value: "ghp_ok" })
    return wait().then(() => {
        assert.strictEqual(disk["ui:syncStatus"].err, "")
        const remote = JSON.parse(gists.g1.files["viktempest-verlauf.json"].content)
        assert.deepStrictEqual(remote.history.map((x) => x.e), [1])
        // The other device adds episode 2 and removes nothing; this device removes episode 1 meanwhile
        remote.history.push({ k: "a", m: 3, e: 2, t: now - 40, c: 0, ti: "Show 2" })
        gists.g1.files["viktempest-verlauf.json"].content = JSON.stringify(remote)
        pageView.handlers.remove({ k: "a", m: 3, e: 1 })
        pageView.handlers.sync()
        return wait()
    }).then(() => {
        assert.deepStrictEqual(disk["ui:history"].map((x) => x.e), [2])
        assert.deepStrictEqual(JSON.parse(gists.g1.files["viktempest-verlauf.json"].content).history.map((x) => x.e), [2])
        // The key never goes back to the page
        const d = pageView.sent.filter((x) => x[0] === "data").pop()[1]
        assert.deepStrictEqual([d.settings.syncToken, d.sync.on], ["", true])
        // A wrong key: a readable error, history untouched
        pageView.handlers.set({ key: "syncToken", value: "ghp_bad" })
        return wait()
    }).then(() => {
        assert.match(disk["ui:syncStatus"].err, /Schlüssel stimmt nicht/)
        assert.deepStrictEqual(disk["ui:history"].map((x) => x.e), [2])
        console.log("sync ok")
    })
}
function wait() { return new Promise((r) => setTimeout(r, 20)) }

function nextSeasonTest() {
    // Season 1 completed, season 2 out but not started -> season 2 episode 1 joins "continue watching",
    // and the series watched last comes first
    const keep = $anilist.getAnimeCollection
    $anilist.getAnimeCollection = () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "COMPLETED", progress: 12, media: { id: 1, format: "TV", episodes: 12, startDate: { year: 2020 } } },
        { status: "CURRENT", progress: 2, media: { id: 4, format: "TV", episodes: 12, startDate: { year: 2023 } } }] }] } })
    store["vsa:m:3"].status = "FINISHED"
    const keepHistory = disk["ui:history"]
    const nowS = Math.floor(Date.now() / 1000)
    disk["ui:history"] = [{ k: "a", m: 4, e: 2, t: nowS - 200, dk: 20231228 }, { k: "a", m: 1, e: 12, t: nowS - 100, dk: 20201228 }]
    const lc = { lists: [], continueWatchingList: [{ type: "main", episodeNumber: 3, progressNumber: 3, localFile: { path: "x" },
        baseAnime: { id: 4, title: { english: "Alone" }, startDate: { year: 2023 } } }] }
    hook({ libraryCollection: lc, next: () => {} })
    $anilist.getAnimeCollection = keep
    disk["ui:history"] = keepHistory
    const ids = lc.continueWatchingList.map((e) => [e.baseAnime.id, e.episodeNumber])
    assert.deepStrictEqual(ids, [[3, 1], [4, 3]])
    const added = lc.continueWatchingList[0]
    assert.strictEqual(added.baseAnime.title.english, "Show 2")
    assert.ok(!("localFile" in added))
    // Clicking that card opens the series page: Seanime's automatic start of episode 1 is skipped
    assert.deepStrictEqual(store["ui:newSeasons"], [3])
    let click
    observed[1]([{ id: "c2", attributes: { "data-media-id": "3" }, addEventListener: (ev, cb) => { click = cb } }])
    click()
    const before = navigated.length
    tab.onSelectEpisode({ mediaId: 3, episodeNumber: 1 })
    assert.strictEqual(navigated.length, before)
    // A click in the episode list afterwards plays as usual
    tab.onSelectEpisode({ mediaId: 3, episodeNumber: 1 })
    assert.strictEqual(navigated.length, before + 1)
    navigated.pop()
    // A series finished long ago (no recent history, completed years ago) gets nothing added
    disk["ui:history"] = [{ k: "a", m: 4, e: 2, t: nowS - 200, dk: 20231228 }]
    $anilist.getAnimeCollection = () => ({ MediaListCollection: { lists: [{ entries: [
        { status: "COMPLETED", progress: 12, completedAt: { year: 2021, month: 3, day: 1 }, media: { id: 1, format: "TV", episodes: 12, startDate: { year: 2020 } } }] }] } })
    const old = { lists: [], continueWatchingList: [JSON.parse(JSON.stringify(lc.continueWatchingList[1]))] }
    hook({ libraryCollection: old, next: () => {} })
    $anilist.getAnimeCollection = keep
    assert.deepStrictEqual(old.continueWatchingList.map((e) => e.baseAnime.id), [4])
    disk["ui:history"] = keepHistory
}
