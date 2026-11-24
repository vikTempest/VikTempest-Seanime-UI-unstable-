/// <reference path="./plugin.d.ts" />
/// <reference path="./app.d.ts" />

// Staffelwahl (test build)
//
// One "Staffel 2 ▾" picker right above the episode list of an anime page. It lives in Seanime's own
// plugin slot "before-anime-entry-episode-list": Seanime draws the slot itself on every anime page,
// so nothing is pushed into the page and the picker can't go missing when Seanime rebuilds it.
// The seasons come from the AniList PREQUEL/SEQUEL relations (shared cache in anilist.js).
// Picking a season opens its page. Your lists are not touched.
// At the end of an episode: when the next one isn't out yet, the player says when it comes; at the
// end of a season a card above the player starts the next season after a countdown, or shows a few
// recommendations and closes by itself.

function init() {

    // ---- Home page: one card per series
    // Seanime builds the home page from your list. This hook keeps one entry per series in every
    // section (e.g. "Currently watching", "Completed") and in "Continue watching": the season you are
    // watching, otherwise the latest one. It only changes what Seanime shows, AniList stays as it is.
    // Hooks are compiled from their own source text, so everything they need is inside the function.
    function mergeSeasons(e) {
        try {
            const lc = e.libraryCollection || e.streamCollection
            if (lc) {
                const ids = []
                ;(lc.lists || []).forEach((list) => (list.entries || []).forEach((en) => { if (en && en.mediaId) ids.push(en.mediaId) }))
                ;(lc.anime || []).forEach((m) => { if (m && m.id) ids.push(m.id) })
                ;(lc.continueWatchingList || []).forEach((ep) => { if (ep && ep.baseAnime && ep.baseAnime.id) ids.push(ep.baseAnime.id) })

                // PREQUEL/SEQUEL of every id from the cache, several rounds so seasons also connect
                // through ones that aren't shown here. Seanime waits for this hook, so at most one
                // AniList request; the rest is loaded in the background and merged next time.
                const ani = $vsAniLib()
                const rel = {}
                let wanted = ids.slice(), requests = 1
                for (let round = 0; round < 8 && wanted.length; round++) {
                    const missing = wanted.filter((id) => !rel[id] && !ani.get(id, { full: true, stale: true }))
                    if (missing.length && requests > 0) {
                        requests--
                        try { ani.fetch(missing, { maxRequests: 1, stale: true, interactive: true }) }
                        catch (err) { console.warn("anime-ui: could not load relations", err) }
                    }
                    wanted.forEach((id) => {
                        const n = !rel[id] && ani.get(id, { full: true, stale: true })
                        if (n) rel[id] = (n.rel || []).filter((r) => r.mediaType !== "MANGA" && (r.type === "PREQUEL" || r.type === "SEQUEL")).map((r) => r.id)
                    })
                    const next = []
                    wanted.forEach((id) => (rel[id] || []).forEach((o) => { if (!rel[o] && next.indexOf(o) === -1) next.push(o) }))
                    wanted = next
                }

                // Ids connected through PREQUEL/SEQUEL are one series
                const parent = {}
                const find = (x) => { while (parent[x] !== undefined && parent[x] !== x) x = parent[x]; return x }
                Object.keys(rel).forEach((k) => {
                    const id = parseInt(k, 10)
                    if (parent[id] === undefined) parent[id] = id
                    rel[k].forEach((o) => {
                        if (parent[o] === undefined) parent[o] = o
                        const a = find(id), b = find(o)
                        if (a !== b) parent[b] = a
                    })
                })

                const dateKey = (m) => {
                    const d = (m && m.startDate) || {}
                    return d.year ? d.year * 10000 + (d.month || 12) * 100 + (d.day || 28) : 99999999
                }
                const WATCHING = { CURRENT: true, REPEATING: true, PAUSED: true }
                // Lower wins: a season you are watching (earliest first), otherwise the latest one
                const rank = (item, m) => {
                    const ld = item && (item.listData || item.entryListData)
                    return ld && WATCHING[ld.status] ? dateKey(m) : 1000000000 - dateKey(m)
                }
                // One item per series, at the place of the first one
                const merge = (items, mediaOf, rankOf) => {
                    const best = {}
                    items.forEach((item, i) => {
                        const m = mediaOf(item)
                        if (!m || !m.id) return
                        const root = find(m.id), k = rankOf(item, m), cur = best[root]
                        if (!cur) best[root] = { i: i, k: k, pos: i }
                        else if (k < cur.k) best[root] = { i: i, k: k, pos: cur.pos }
                    })
                    const at = {}
                    Object.keys(best).forEach((r) => { at[best[r].pos] = best[r].i })
                    const out = []
                    items.forEach((item, i) => {
                        const m = mediaOf(item)
                        if (!m || !m.id) out.push(item)
                        else if (at[i] !== undefined) out.push(items[at[i]])
                    })
                    return out
                }

                ;(lc.lists || []).forEach((list) => {
                    if (list.entries && list.entries.length > 1) list.entries = merge(list.entries, (en) => en && en.media, rank)
                })
                if (lc.anime && lc.anime.length > 1) lc.anime = merge(lc.anime, (m) => m, () => 0)
                // Continue watching: the earliest season with a next episode is the one you are on
                if (lc.continueWatchingList && lc.continueWatchingList.length > 1) {
                    lc.continueWatchingList = merge(lc.continueWatchingList, (ep) => ep && ep.baseAnime, (ep, m) => dateKey(m))
                }
            }
        }
        catch (err) {
            console.error("anime-ui: merging seasons failed", err)
        }
        e.next()
    }
    $app.onAnimeLibraryCollection(mergeSeasons)
    $app.onAnimeLibraryStreamCollection(mergeSeasons)
    $ui.register((ctx) => {
        const ani = $vsAniLib()
        // Formats that count as a season. Movies and OVAs are walked through (so a movie between two
        // seasons doesn't break the chain) but not listed.
        const SEASON_FORMATS = { TV: true, TV_SHORT: true, ONA: true }
        const MAX_ENTRIES = 40

        function dateKey(n) {
            const d = n.startDate || {}
            return d.year ? d.year * 10000 + (d.month || 12) * 100 + (d.day || 28) : 99999999
        }

        // From the cache (also old copies), otherwise one AniList request
        function nodeOf(id) {
            const cached = ani.get(id, { full: true, stale: true })
            if (cached) return cached
            ani.fetch([id], { deep: true, interactive: true })
            return ani.get(id, { full: true, stale: true })
        }

        // Every anime connected through PREQUEL/SEQUEL, oldest first
        function franchise(startId) {
            const seen = {}, result = [], queue = [startId]
            while (queue.length && result.length < MAX_ENTRIES) {
                const id = queue.shift()
                if (seen[id]) continue
                seen[id] = true
                const node = nodeOf(id)
                if (!node || node.missing) continue
                result.push(node)
                ;(node.rel || []).forEach((r) => {
                    if ((r.type === "PREQUEL" || r.type === "SEQUEL") && r.mediaType !== "MANGA" && !seen[r.id]) queue.push(r.id)
                })
            }
            return result.sort((a, b) => dateKey(a) - dateKey(b) || a.id - b.id)
        }

        function titleOf(n) {
            const t = n.title || {}
            return t.english || t.romaji || t.native || ("#" + n.id)
        }

        // { current, seasons: [{ id, label, title }] }, or null when there is nothing to pick
        function seasonsFor(mediaId) {
            const seasons = franchise(mediaId).filter((n) => SEASON_FORMATS[n.format] || n.id === mediaId)
            if (seasons.length < 2 || !seasons.some((n) => n.id === mediaId)) return null
            let number = 0
            return {
                current: mediaId,
                seasons: seasons.map((n) => ({
                    id: n.id,
                    // A movie or OVA page that is part of the chain keeps its own entry, without a number
                    label: SEASON_FORMATS[n.format] ? "Staffel " + (++number) : (n.format || "Extra"),
                    title: titleOf(n),
                })),
            }
        }

        // ---- The picker
        const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;color:#fff;color-scheme:dark;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
#p{display:none;box-sizing:border-box;position:relative;width:max-content;max-width:calc(100% - 8px);margin:4px;padding:6px 12px;
  border-radius:12px;transition:background-color .15s ease}
#p.on{display:block}
#p:hover{background:rgba(255,255,255,.06)}
#p:focus-within{background:rgba(255,255,255,.06);box-shadow:0 0 0 2px rgba(255,255,255,.55)}
.h{display:flex;align-items:center;gap:6px;font-size:1.125rem;font-weight:600;line-height:1.3;white-space:nowrap}
.h svg{flex:none;width:18px;height:18px;opacity:.75}
.m{margin-top:2px;font-size:.875rem;color:rgba(255,255,255,.62);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:16px;border:0}
option{background:#171717;color:#fff}
#c{display:none;box-sizing:border-box;margin:4px 4px 12px;padding:16px;border-radius:16px;background:#141414;
  border:1px solid rgba(255,255,255,.1)}
#c.on{display:block}
.ct{font-size:1.125rem;font-weight:600;line-height:1.3}
.cs{margin-top:2px;font-size:.875rem;color:rgba(255,255,255,.62)}
.nx{display:flex;gap:16px;align-items:center}
.nx img{flex:none;width:64px;aspect-ratio:2/3;object-fit:cover;border-radius:8px;background:#222}
.rw{display:grid;grid-template-columns:repeat(4,minmax(0,140px));gap:12px;margin-top:12px}
.rc{all:unset;cursor:pointer;border-radius:10px;padding:4px;transition:background-color .15s ease}
.rc:hover,.rc:focus-visible{background:rgba(255,255,255,.08)}
.rc:focus-visible{box-shadow:0 0 0 2px rgba(255,255,255,.55)}
.rc img{display:block;width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:8px;background:#222}
.rc span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;margin-top:6px;font-size:.8125rem;line-height:1.3}
.bt{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
.b{all:unset;box-sizing:border-box;min-height:40px;padding:0 16px;display:inline-flex;align-items:center;border-radius:10px;
  font-size:.875rem;font-weight:600;cursor:pointer;background:rgba(255,255,255,.1);transition:background-color .15s ease}
.b:hover{background:rgba(255,255,255,.16)}
.b.p{background:#fff;color:#000}
.b.p:hover{background:rgba(255,255,255,.85)}
.b:focus-visible{box-shadow:0 0 0 2px #0c0c0c,0 0 0 4px rgba(255,255,255,.7)}
#r{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap}
#w{gap:8px;margin:4px}
#w[hidden]{display:none}
#w svg{width:16px;height:16px}
@media (max-width:640px){.h{font-size:1rem}.rw{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (prefers-reduced-motion:reduce){#p,.rc,.b{transition:none}}
</style></head><body>
<div id="c" role="region" aria-label="Wie geht es weiter" aria-live="polite"></div>
<div id="r"><div id="p"><div class="h"><span id="t"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></div>
<div class="m" id="m"></div><select id="s" aria-label="Staffel wählen"></select></div>
<button class="b p" id="w" hidden><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg><span id="wt"></span></button></div>
<script>
(function(){
  var p=document.getElementById("p"),s=document.getElementById("s"),current=0;
  function esc(x){return String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
  s.addEventListener("change",function(){var id=+s.value;if(id&&id!==current)window.webview.send("pick",{id:id})});
  window.webview.on("seasons",function(d){
    if(!d||!d.seasons){p.className="";return}
    current=d.current;
    var cur=d.seasons.filter(function(x){return x.id===d.current})[0]||d.seasons[0];
    document.getElementById("t").textContent=cur.label;
    document.getElementById("m").textContent=cur.title;
    s.innerHTML=d.seasons.map(function(x){
      return '<option value="'+x.id+'"'+(x.id===d.current?" selected":"")+">"+
        esc(x.label+" · "+x.title)+"</option>"}).join("");
    p.className="on";
  });
  // "Weiterschauen": the next episode of this season
  var w=document.getElementById("w");
  w.addEventListener("click",function(){window.webview.send("continue",{})});
  window.webview.on("next",function(d){
    if(!d){w.hidden=true;return}
    document.getElementById("wt").textContent=(d.episode>1?"Weiterschauen":"Ansehen")+" · Folge "+d.episode;
    w.hidden=false;
  });
  // End card: the next season with a countdown, or recommendations that close by themselves
  var c=document.getElementById("c"),timer=null;
  function stop(){if(timer){clearInterval(timer);timer=null}}
  function img(u){return u?'<img src="'+esc(u)+'" alt="">':'<img alt="">'}
  function count(n,el,fmt,done){el.textContent=fmt(n);stop();timer=setInterval(function(){n--;
    if(n<=0){stop();done()}else el.textContent=fmt(n)},1000)}
  function close(){stop();c.className="";c.innerHTML="";window.webview.send("close",{})}
  window.webview.on("card",function(d){
    stop();c.onmouseenter=c.onfocusin=null;
    if(!d){c.className="";c.innerHTML="";return}
    if(d.kind==="next"){
      c.innerHTML='<div class="nx">'+img(d.cover)+'<div><div class="ct">'+esc(d.label)+': '+esc(d.title)+'</div>'+
        '<div class="cs" id="cd"></div><div class="bt"><button class="b p" id="go">Jetzt ansehen</button>'+
        '<button class="b" id="no">Abbrechen</button></div></div></div>';
      function go(){stop();window.webview.send("go",{id:d.id})}
      document.getElementById("go").onclick=go;
      document.getElementById("no").onclick=close;
      count(d.seconds,document.getElementById("cd"),function(n){return "Startet in "+n+" s"},go);
    }else{
      c.innerHTML='<div class="ct">Das war die letzte Staffel</div><div class="cs" id="cd"></div><div class="rw">'+
        d.items.map(function(x){return '<button class="rc" data-id="'+x.id+'">'+img(x.cover)+'<span>'+esc(x.title)+'</span></button>'}).join("")+
        '</div><div class="bt"><button class="b" id="no">Schließen</button></div>';
      Array.prototype.forEach.call(c.querySelectorAll(".rc"),function(b){b.onclick=function(){stop();window.webview.send("open",{id:+b.getAttribute("data-id")})}});
      document.getElementById("no").onclick=close;
      var cd=document.getElementById("cd");
      count(d.seconds,cd,function(n){return "Vielleicht gefällt dir das. Schließt in "+n+" s"},close);
      // Looking at the suggestions stops the countdown
      c.onmouseenter=c.onfocusin=function(){if(timer){stop();cd.textContent="Vielleicht gefällt dir das"}};
    }
    c.className="on";
  });
  window.webview.send("ready",{});
})();
</script></body></html>`

        const view = ctx.newWebview({ slot: "before-anime-entry-episode-list", fullWidth: true, autoHeight: true })
        view.setContent(() => HTML)

        let mediaId = 0
        // A video is loaded: no "Weiterschauen" button while you watch
        let playing = false
        // The end card of this page (see below), sent again to a new picker
        let card = null
        function push() {
            let data = null
            try { data = mediaId ? seasonsFor(mediaId) : null }
            catch (e) { console.warn("staffelwahl: could not load the seasons", e) }
            view.channel.send("seasons", data)
            view.channel.send("card", card)
            view.channel.send("next", playing ? null : nextEpisodeOf(mediaId))
        }

        // The episode to watch next on this page: after your progress, if it is out already.
        // From Seanime's copy of your list, no AniList request.
        function nextEpisodeOf(id) {
            if (!id) return null
            let entry = null
            try {
                const col = JSON.parse(JSON.stringify($anilist.getAnimeCollection(false)))
                ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) => {
                    ;((list && list.entries) || []).forEach((e) => { if (e && e.media && e.media.id === id) entry = e })
                })
            }
            catch (e) {
                console.warn("anime-ui: could not read your list", e)
            }
            const media = (entry && entry.media) || ani.get(id, { stale: true }) || {}
            if (media.status === "NOT_YET_RELEASED") return null
            const next = ((entry && entry.progress) || 0) + 1
            if (media.episodes && next > media.episodes) return null
            if (media.nextAiringEpisode && next >= media.nextAiringEpisode.episode) return null
            return { episode: next }
        }

        ctx.screen.onNavigate((e) => {
            if (pendingPlay && e.pathname !== "/entry") playNow()
            const id = e.pathname === "/entry" ? parseInt(String((e.searchParams || {}).id || ""), 10) || 0 : 0
            if (id === mediaId) return
            mediaId = id
            card = null
            if (id) push()
        })
        // A new picker (page opened, Seanime reloaded) asks for its seasons
        view.channel.on("ready", push)
        view.channel.on("continue", () => {
            const n = nextEpisodeOf(mediaId)
            if (n) play(mediaId, n.episode)
        })
        view.channel.on("pick", (e) => {
            const id = e && parseInt(String(e.id), 10)
            if (id && id !== mediaId) ctx.screen.navigateTo("/entry", { id: String(id), tab: EPISODES_TAB })
        })

        // ---- Episode list
        // A "Folgen" tab on the anime page: Seanime's own episode list with pictures, for the season
        // whose page is open (switch seasons with the picker above). Seanime draws it; the plugin
        // only says what a click does: start the episode in online streaming.
        const EPISODES_TAB = "ext:" + $EXT_ID
        ctx.anime.registerEntryEpisodeTab({
            name: "Folgen",
            icon: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='currentColor' width='18' height='18'><path d='M4 5h16v2H4zm0 6h10v2H4zm0 6h10v2H4zm13-5 5 3.5-5 3.5z'/></svg>",
            shouldShow: () => true,
            onEpisodeCollection: (e) => e.episodeCollection,
            onSelectEpisode: (e) => {
                if (e && e.mediaId && e.episodeNumber) play(e.mediaId, e.episodeNumber)
            },
        })

        // Seanime only picks the view (episode list, online streaming) when the anime id in the
        // address changes, so on the same page the plugin goes over the home page first: it opens
        // the anime page without an id, Seanime goes home by itself, then the episode opens.
        // shortcut: the home page shows for a moment; a plugin API to open a view would remove it.
        // A dark screen with a spinner hides the detour, until the video loads (at most 8 s).
        // Seanime's own slot for floating plugin windows, over the whole app.
        const COVER_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#0c0c0c;color-scheme:dark}
body{display:flex;align-items:center;justify-content:center}
i{width:40px;height:40px;border-radius:50%;border:3px solid rgba(255,255,255,.15);border-top-color:#fff;animation:r .8s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){i{animation-duration:2.4s}}
</style></head><body><i role="status" aria-label="Folge wird geladen"></i></body></html>`
        const cover = ctx.newWebview({ slot: "fixed", width: "100vw", height: "100vh", zIndex: 9999, hidden: true,
            window: { frameless: true, defaultX: 0, defaultY: 0 } })
        cover.setContent(() => COVER_HTML)
        let coverToken = 0
        function showCover() {
            const token = ++coverToken
            try { cover.show() } catch (e) {}
            ctx.setTimeout(() => { if (coverToken === token) hideCover() }, 8000)
        }
        function hideCover() {
            coverToken++
            try { cover.hide() } catch (e) {}
        }

        let pendingPlay = null
        function play(id, episode) {
            showCover()
            pendingPlay = { id: String(id), tab: "onlinestream", episode: String(episode) }
            ctx.screen.navigateTo("/entry", {})
            // If Seanime doesn't go home by itself, open the episode anyway
            ctx.setTimeout(() => { if (pendingPlay) playNow() }, 1500)
        }
        function playNow() {
            const q = pendingPlay
            pendingPlay = null
            if (q) ctx.screen.navigateTo("/entry", q)
        }

        // In the "Folgen" tab only the episode grid, without Seanime's big episode carousel above it.
        // Plain CSS on Seanime's own class names, put on the page once (again after a reload).
        const STYLE = "[data-anime-entry-page-plugin-episode-tab-view] .UI-Carousel__root{display:none}"
        function addStyle() {
            ctx.dom.queryOne("[data-anime-ui-style]").then((el) => {
                if (el) return
                return Promise.all([ctx.dom.createElement("style"), ctx.dom.queryOne("body")]).then((r) => {
                    if (!r[0] || !r[1]) return
                    r[0].setAttribute("data-anime-ui-style", "1")
                    r[0].setText(STYLE)
                    r[1].append(r[0])
                })
            }).catch((err) => console.warn("anime-ui: could not add the style", err))
        }
        ctx.dom.onReady(addStyle)
        ctx.dom.onMainTabReady(addStyle)

        // Anime pages open on the "Folgen" tab: Seanime's "Default episode source" setting. Set once
        // (Seanime asks you to allow it); changed back later, the plugin leaves it alone.
        try {
            if (!$storage.get("ui:defaultSourceSet") && ctx.appSettings && ctx.appSettings.set) {
                ctx.setTimeout(() => {
                    Promise.resolve(ctx.appSettings.set("library.defaultPlaybackSource", EPISODES_TAB))
                        .then(() => {
                            $storage.set("ui:defaultSourceSet", true)
                            ctx.toast.success("Anime-Seiten öffnen ab jetzt mit der Folgenliste.")
                        })
                        .catch((err) => console.warn("anime-ui: could not set the default episode source", err))
                }, 1500)
            }
        }
        catch (err) {}

        // ---- End of an episode
        // Seanime's own "auto next" plays the next episode of the same season. This covers what it
        // can't: the next episode isn't out yet, or the season is over.
        const vc = ctx.videoCore
        const DAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
        const pad = (n) => (n < 10 ? "0" : "") + n

        function airText(sec) {
            const d = new Date(sec * 1000)
            return "am " + DAYS[d.getDay()] + ", " + d.getDate() + "." + (d.getMonth() + 1) + ". um " + pad(d.getHours()) + ":" + pad(d.getMinutes())
        }
        function startText(n) {
            const d = n.startDate || {}
            if (d.year && d.month && d.day) return "am " + d.day + "." + d.month + "." + d.year
            if (d.year && d.month) return "im " + ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August",
                "September", "Oktober", "November", "Dezember"][d.month - 1] + " " + d.year
            return d.year ? String(d.year) : "bald"
        }

        // The next season: the first season that starts after this one (a movie in between is
        // skipped), otherwise whatever comes next (e.g. a final movie)
        function sequelOf(id) {
            const all = franchise(id)
            const me = all.filter((n) => n.id === id)[0]
            if (!me) return null
            const later = all.filter((n) => n.id !== id && n.status !== "CANCELLED" && dateKey(n) > dateKey(me))
            return later.filter((n) => SEASON_FORMATS[n.format])[0] || later[0] || null
        }

        function recommendations(id) {
            try {
                const d = JSON.parse(JSON.stringify($anilist.getAnimeDetails(id)))
                return ((d && d.recommendations && d.recommendations.edges) || [])
                    .map((e) => e && e.node && e.node.mediaRecommendation)
                    .filter((m) => m && m.id && !m.isAdult)
                    .slice(0, 4)
                    .map((m) => ({ id: m.id, title: titleOf(m), cover: (m.coverImage && (m.coverImage.large || m.coverImage.extraLarge)) || "" }))
            }
            catch (e) {
                console.warn("staffelwahl: no recommendations", e)
                return []
            }
        }

        function showCard(c) {
            card = c
            // The card sits above the player, out of sight in fullscreen
            try { vc.setFullscreen(false) } catch (e) {}
            view.channel.send("card", c)
        }

        function onEnded() {
            const info = JSON.parse(JSON.stringify(vc.getCurrentPlaybackInfo() || null))
            const media = info && info.media, ep = info && info.episode
            if (!media || !media.id || !ep) return
            const num = ep.progressNumber || ep.episodeNumber || 0
            const airing = media.nextAiringEpisode
            if (airing && airing.episode && num >= airing.episode - 1) {
                vc.showMessage("Folge " + airing.episode + " erscheint " + airText(airing.airingAt), 10000)
                return
            }
            if (!media.episodes || num < media.episodes) return
            const next = sequelOf(media.id)
            if (next && next.status === "NOT_YET_RELEASED") {
                vc.showMessage(titleOf(next) + " startet " + startText(next), 10000)
                return
            }
            if (next) {
                const list = seasonsFor(next.id)
                const entry = list && list.seasons.filter((x) => x.id === next.id)[0]
                showCard({ kind: "next", id: next.id, label: entry ? entry.label : "Weiter", title: titleOf(next), cover: next.cover || "", seconds: 10 })
                return
            }
            const items = recommendations(media.id)
            if (items.length) showCard({ kind: "recs", items: items, seconds: 20 })
        }

        try {
            vc.addEventListener("video-ended", () => {
                try { onEnded() } catch (e) { console.warn("staffelwahl: end of episode", e) }
            })
            vc.addEventListener("video-loaded", () => {
                hideCover()
                playing = true
                view.channel.send("next", null)
            })
            vc.addEventListener("video-terminated", () => {
                playing = false
                if (mediaId) view.channel.send("next", nextEpisodeOf(mediaId))
            })
        }
        catch (e) {
            console.warn("staffelwahl: player events not available", e)
        }

        view.channel.on("close", () => { card = null })
        // Next season: close the old player first, so Seanime doesn't keep playing the old season
        view.channel.on("go", (e) => {
            const id = e && parseInt(String(e.id), 10)
            if (!id) return
            try { vc.terminate() } catch (err) {}
            ctx.screen.navigateTo("/entry", { id: String(id), tab: "onlinestream" })
        })
        view.channel.on("open", (e) => {
            const id = e && parseInt(String(e.id), 10)
            if (id) ctx.screen.navigateTo("/entry", { id: String(id), tab: EPISODES_TAB })
        })
        ctx.screen.loadCurrent()

        // Your whole list with all relations in one request, at most once a day and a little after
        // the start, so the home page can put the seasons of every series together
        ctx.setTimeout(() => {
            try { ani.warm() } catch (e) { console.warn("anime-ui: could not load your list", e) }
        }, 20000)
    })
}
