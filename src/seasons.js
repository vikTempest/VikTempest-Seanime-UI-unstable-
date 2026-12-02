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
            let opts = null
            try { opts = $storage.get("ui:settings") } catch (err) {}
            if (lc && !(opts && opts.mergeHome === false)) {
                const ids = []
                ;(lc.lists || []).forEach((list) => (list.entries || []).forEach((en) => { if (en && en.mediaId) ids.push(en.mediaId) }))
                ;(lc.anime || []).forEach((m) => { if (m && m.id) ids.push(m.id) })
                ;(lc.continueWatchingList || []).forEach((ep) => { if (ep && ep.baseAnime && ep.baseAnime.id) ids.push(ep.baseAnime.id) })
                // For "next season is out" (see below): finished seasons on your list and what you watched
                let col = null
                try { col = JSON.parse(JSON.stringify($anilist.getAnimeCollection(false))) } catch (err) { console.warn("anime-ui: could not read your list", err) }
                ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) =>
                    ((list && list.entries) || []).forEach((en) => { if (en && en.media && en.status === "COMPLETED") ids.push(en.media.id) }))
                try { ($storage.get("ui:history") || []).forEach((h) => { if (h && h.k === "a" && ids.indexOf(h.m) === -1) ids.push(h.m) }) } catch (err) {}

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
                // Continue watching: drop seasons you are already past. A series counts as far as its
                // latest season that is completed or started (e.g. Food Wars: season 5 completed, so
                // season 3 stuck at episode 5 goes). A rewatch (REPEATING) always stays.
                const cw = lc.continueWatchingList
                if (cw && cw.length) {
                    const furthest = {}, status = {}, listMedia = {}, lastSeen = {}, doneAt = {}, touched = {}
                    const recent = Date.now() / 1000 - 60 * 86400
                    const note = (m, ld) => {
                        if (!m || !m.id || !ld || !(m.startDate && m.startDate.year)) return
                        status[m.id] = ld.status
                        const on = ld.status === "COMPLETED" || ((ld.status === "CURRENT" || ld.status === "PAUSED" || ld.status === "REPEATING") && ld.progress > 0)
                        const r = find(m.id)
                        if (on && !(furthest[r] >= dateKey(m))) furthest[r] = dateKey(m)
                    }
                    ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) =>
                        ((list && list.entries) || []).forEach((en) => {
                            if (!en || !en.media) return
                            listMedia[en.media.id] = en.media
                            note(en.media, en)
                            const c = en.completedAt
                            if (c && c.year) doneAt[en.media.id] = Date.UTC(c.year, (c.month || 1) - 1, c.day || 1) / 1000
                            // AniList's last progress change: catches episodes our own history missed
                            if (en.updatedAt && { CURRENT: 1, REPEATING: 1, PAUSED: 1 }[en.status]) {
                                const r = find(en.media.id)
                                if (!(touched[r] >= en.updatedAt)) touched[r] = en.updatedAt
                            }
                        }))
                    ;(lc.lists || []).forEach((list) => (list.entries || []).forEach((en) => { if (en) note(en.media, en.listData) }))
                    // The plugin's own history counts too: a season you have watched in is started.
                    // It also says when you last watched each series.
                    try {
                        ;($storage.get("ui:history") || []).forEach((h) => {
                            if (h && h.k === "a") {
                                const r = find(h.m)
                                if (h.dk && h.dk < 99999999 && !(furthest[r] >= h.dk)) furthest[r] = h.dk
                                if (!(lastSeen[r] >= h.t)) lastSeen[r] = h.t
                            }
                        })
                    }
                    catch (err) {}
                    const template = cw[0]
                    let list = cw.filter((ep) => {
                        const m = ep && ep.baseAnime
                        if (!m || !m.id || status[m.id] === "REPEATING") return true
                        const f = furthest[find(m.id)]
                        return !(f > dateKey(m))
                    })
                    // The earliest season with a next episode is the one you are on
                    if (list.length > 1) list = merge(list, (ep) => ep && ep.baseAnime, (ep, m) => dateKey(m))

                    // Next season is out: you finished the latest season you watched and the one after
                    // it is airing or done, but you haven't started it, so Seanime shows nothing. It
                    // goes into the row at episode 1, made from a copy of a real card.
                    const has = {}, byRoot = {}
                    list.forEach((ep) => { if (ep && ep.baseAnime && ep.baseAnime.id) has[find(ep.baseAnime.id)] = true })
                    Object.keys(parent).forEach((k) => { const id = parseInt(k, 10), r = find(id); (byRoot[r] = byRoot[r] || []).push(id) })
                    const SEASON = { TV: true, TV_SHORT: true, ONA: true }
                    const OUT = { RELEASING: true, FINISHED: true }
                    const extra = [], newSeasons = []
                    Object.keys(byRoot).forEach((r) => {
                        if (has[r] || !furthest[r]) return
                        const ids = byRoot[r]
                        if (!ids.some((id) => status[id] === "COMPLETED" && listMedia[id] && dateKey(listMedia[id]) === furthest[r])) return
                        // Only series you finished lately (watched here or completed on AniList in the
                        // last 60 days), not every old series that got a new season
                        if (!(lastSeen[r] > recent) && !ids.some((id) => doneAt[id] > recent)) return
                        let best = null
                        ids.forEach((id) => {
                            const n = listMedia[id] || ani.get(id, { full: true, stale: true })
                            if (!n || n.missing || !SEASON[n.format] || !OUT[n.status] || dateKey(n) <= furthest[r]) return
                            if (status[id] && status[id] !== "PLANNING") return
                            if (!best || dateKey(n) < dateKey(best)) best = n
                        })
                        if (best) extra.push({ r: r, n: best })
                    })
                    if (template && template.baseAnime) {
                        extra.sort((x, y) => (lastSeen[y.r] || 0) - (lastSeen[x.r] || 0)).slice(0, 5).forEach((x) => {
                            const n = x.n, t = n.title || {}
                            const ep = JSON.parse(JSON.stringify(template))
                            let base = listMedia[n.id] ? JSON.parse(JSON.stringify(listMedia[n.id])) : null
                            if (!base) {
                                base = Object.assign(JSON.parse(JSON.stringify(template.baseAnime)), {
                                    id: n.id, title: { userPreferred: t.english || t.romaji || t.native || "", english: t.english || "", romaji: t.romaji || "", native: t.native || "" },
                                    coverImage: { extraLarge: n.cover || "", large: n.cover || "", medium: n.cover || "" }, bannerImage: "",
                                    episodes: n.episodes || 0, status: n.status, format: n.format, startDate: n.startDate || {},
                                    season: n.season || "", seasonYear: n.seasonYear || 0,
                                })
                                delete base.idMal
                                delete base.nextAiringEpisode
                            }
                            Object.assign(ep, { displayTitle: "Episode 1", episodeTitle: "Neue Staffel", episodeNumber: 1, absoluteEpisodeNumber: 1,
                                progressNumber: 1, aniDBEpisode: "1", isDownloaded: false, isInvalid: false, metadataIssue: "", baseAnime: base,
                                episodeMetadata: Object.assign({}, ep.episodeMetadata || {}, { image: "", summary: "", overview: "", title: "" }) })
                            delete ep.localFile
                            delete ep.fileMetadata
                            list.push(ep)
                            newSeasons.push(n.id)
                            has[x.r] = true
                        })
                    }

                    // The page side opens these on click instead of starting episode 1 (see boundCards)
                    try { $store.set("ui:newSeasons", newSeasons) } catch (err) {}
                    // Newest first, after your own history; series without history keep Seanime's order
                    const order = list.map((ep, i) => {
                        const r = ep && ep.baseAnime && find(ep.baseAnime.id)
                        return { ep: ep, i: i, t: r ? Math.max(lastSeen[r] || 0, touched[r] || 0) : 0 }
                    })
                    order.sort((x, y) => (y.t - x.t) || (x.i - y.i))
                    lc.continueWatchingList = order.map((x) => x.ep)
                }
            }
        }
        catch (err) {
            console.error("anime-ui: merging seasons failed", err)
        }
        e.next()
    }
    // ---- Manga history: Seanime counts a chapter as read on AniList, the plugin notes it with the time.
    // A plugin can't see the manga reader, so this is per chapter, not per page.
    $app.onPreUpdateEntryProgress((e) => {
        try {
            const id = e.mediaId, ch = e.progress
            if (id && ch) {
                let manga = null
                const col = JSON.parse(JSON.stringify($anilist.getMangaCollection(false)))
                ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) =>
                    ((list && list.entries) || []).forEach((en) => { if (en && en.media && en.media.id === id) manga = en.media }))
                if (manga) {
                    const t = manga.title || {}, c = manga.coverImage || {}
                    const h = ($storage.get("ui:history") || []).filter((x) => !(x.k === "m" && x.m === id && x.e === ch))
                    h.push({ k: "m", m: id, e: ch, t: Math.floor(Date.now() / 1000), c: 1, ti: t.english || t.romaji || t.native || ("#" + id),
                        cv: c.large || c.extraLarge || c.medium || "" })
                    $storage.set("ui:history", h.slice(-1500))
                }
            }
        }
        catch (err) {
            console.warn("anime-ui: could not note the manga chapter", err)
        }
        e.next()
    })
    $app.onAnimeLibraryCollection(mergeSeasons)
    $app.onAnimeLibraryStreamCollection(mergeSeasons)
    $ui.register((ctx) => {
        const ani = $vsAniLib()
        // Formats that count as a season. Movies and OVAs are walked through (so a movie between two
        // seasons doesn't break the chain) but not listed.
        const SEASON_FORMATS = { TV: true, TV_SHORT: true, ONA: true }
        const MAX_ENTRIES = 40
        const LOGO = $LOGO_JPG
        const LOGO_ICON = $LOGO_SVG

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

        // { current, seasons: [{ id, title }] }, or null when there is nothing to pick
        function seasonsFor(mediaId) {
            const seasons = franchise(mediaId).filter((n) => SEASON_FORMATS[n.format] || n.id === mediaId)
            if (seasons.length < 2 || !seasons.some((n) => n.id === mediaId)) return null
            // Only the titles: they already say "Season 2", "Movie" and so on
            return { current: mediaId, seasons: seasons.map((n) => ({ id: n.id, title: titleOf(n) })) }
        }

        // ---- The picker
        const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--acc:255 255 255;--on:#000}
html,body{margin:0;background:transparent;color:#fff;color-scheme:dark;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
#p{display:none;box-sizing:border-box;position:relative;width:max-content;max-width:calc(100% - 8px);margin:4px;padding:6px 12px;
  border-radius:12px;transition:background-color .15s ease}
#p.on{display:block}
#p:hover{background:rgba(255,255,255,.06)}
#p:focus-within{background:rgba(255,255,255,.06);box-shadow:0 0 0 2px rgba(255,255,255,.55)}
.h{display:flex;align-items:center;gap:6px;font-size:1.125rem;font-weight:600;line-height:1.3}
#t{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.h svg{flex:none;width:18px;height:18px;opacity:.75}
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
.b.p{background:rgb(var(--acc));color:var(--on)}
.b.p:hover{background:rgb(var(--acc));filter:brightness(1.12)}
.b:focus-visible{box-shadow:0 0 0 2px #0c0c0c,0 0 0 4px rgb(var(--acc))}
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
<select id="s" aria-label="Staffel wählen"></select></div>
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
    document.getElementById("t").textContent=cur.title;
    s.innerHTML=d.seasons.map(function(x){
      return '<option value="'+x.id+'"'+(x.id===d.current?" selected":"")+">"+
        esc(x.title)+"</option>"}).join("");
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
  // Theme colour: buttons in the colour you picked in Seanime (or your theme)
  window.webview.on("theme",function(d){
    if(!d){document.documentElement.style.removeProperty("--acc");document.documentElement.style.removeProperty("--on");return}
    var c=d.rgb,l=(.299*c[0]+.587*c[1]+.114*c[2])/255;
    document.documentElement.style.setProperty("--acc",c.join(" "));
    document.documentElement.style.setProperty("--on",l>.6?"#000":"#fff");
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
      c.innerHTML='<div class="nx">'+img(d.cover)+'<div><div class="cs">Nächste Staffel</div><div class="ct">'+esc(d.title)+'</div>'+
        '<div class="cs" id="cd"></div><div class="bt"><button class="b p" id="go">Jetzt ansehen</button>'+
        '<button class="b" id="no">Abbrechen</button></div></div></div>';
      function go(){stop();window.webview.send("go",{id:d.id})}
      document.getElementById("go").onclick=go;
      document.getElementById("no").onclick=close;
      if(d.seconds>0)count(d.seconds,document.getElementById("cd"),function(n){return "Startet in "+n+" s"},go);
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
            sendTheme()
        }

        // Your list entry for an anime (status, progress), from Seanime's copy of your list, no
        // AniList request. Read once for all ids, kept for 30 s.
        let listCache = null, listTime = 0
        function listEntryOf(id) {
            if (!listCache || Date.now() - listTime > 30000) {
                listCache = {}
                listTime = Date.now()
                try {
                    const col = JSON.parse(JSON.stringify($anilist.getAnimeCollection(false)))
                    ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) => {
                        ;((list && list.entries) || []).forEach((e) => { if (e && e.media && e.media.id) listCache[e.media.id] = e })
                    })
                }
                catch (e) {
                    console.warn("anime-ui: could not read your list", e)
                }
            }
            return listCache[id] || null
        }
        // The same for your manga list
        let mangaCache = null, mangaTime = 0
        function mangaEntryOf(id) {
            if (!mangaCache || Date.now() - mangaTime > 30000) {
                mangaCache = {}
                mangaTime = Date.now()
                try {
                    const col = JSON.parse(JSON.stringify($anilist.getMangaCollection(false)))
                    ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) => {
                        ;((list && list.entries) || []).forEach((e) => { if (e && e.media && e.media.id) mangaCache[e.media.id] = e })
                    })
                }
                catch (e) {
                    console.warn("anime-ui: could not read your manga list", e)
                }
            }
            return mangaCache[id] || null
        }

        // ---- Settings, kept across updates
        const DEFAULTS = { minMinutes: 3, view: "cards", mergeHome: true, episodesTab: true, countdown: 10, recs: true, themeButtons: true, banner: true, mangaBanner: true, syncToken: "" }
        function settings() {
            let s = null
            try { s = $storage.get("ui:settings") } catch (e) {}
            return Object.assign({}, DEFAULTS, s || {})
        }

        // ---- History: anime episodes (from the player) and manga chapters (from the init hook), newest
        // last. One entry per episode: { k: "a"|"m", m: id, e: episode, t: last seen (s), p/d: position
        // and length (s), c: 1 when finished, ti/cv/im/et/dk: title, cover, episode picture, episode
        // title, start date }. Kept by the plugin itself, so it also knows episodes AniList hasn't counted.
        const HISTORY_KEY = "ui:history"
        function history() {
            try { return ($storage.get(HISTORY_KEY) || []).map((x) => (x.k ? x : Object.assign({ k: "a", c: 1 }, x))) } catch (e) { return [] }
        }
        function saveHistory(h) {
            $storage.set(HISTORY_KEY, h.slice(-1500))
            listTime = 0
        }
        function upsert(entry) {
            const h = history()
            const old = h.filter((x) => x.k === entry.k && x.m === entry.m && x.e === entry.e)[0]
            const merged = Object.assign({}, old || {}, entry)
            if (old && old.c) merged.c = 1
            saveHistory(h.filter((x) => x !== old).concat([merged]))
        }
        function animeInfo(m) {
            const t = (m && m.title) || {}, c = (m && m.coverImage) || {}
            return { ti: t.english || t.romaji || t.native || ("#" + (m && m.id)), cv: c.large || c.extraLarge || c.medium || "",
                bn: (m && m.bannerImage) || "", dk: dateKey(m || {}) }
        }
        function lastOf(id) {
            return history().filter((x) => x.k === "a" && x.m === id).sort((a, b) => b.t - a.t)[0] || null
        }
        // The last finished episode: AniList progress or the history, whichever is further
        function watchedUpTo(id) {
            const entry = listEntryOf(id)
            let n = (entry && entry.progress) || 0
            history().forEach((x) => { if (x.k === "a" && x.m === id && x.c && x.e > n) n = x.e })
            return n
        }

        // The episode to watch next on this page: one you stopped in the middle of, otherwise the one
        // after the last you finished, if it is out
        function nextEpisodeOf(id) {
            if (!id) return null
            const entry = listEntryOf(id)
            const media = (entry && entry.media) || ani.get(id, { stale: true }) || {}
            if (media.status === "NOT_YET_RELEASED") return null
            const last = lastOf(id), done = watchedUpTo(id)
            if (last && !last.c && last.e > done) return { episode: last.e, resume: true }
            const next = done + 1
            if (media.episodes && next > media.episodes) return null
            if (media.nextAiringEpisode && next >= media.nextAiringEpisode.episode) return null
            return { episode: next }
        }

        // Seasons of a series from the cache only (no AniList request), oldest first
        function cachedSeries(id) {
            const seen = {}, out = [], queue = [id]
            while (queue.length && out.length < MAX_ENTRIES) {
                const x = queue.shift()
                if (seen[x]) continue
                seen[x] = true
                const n = ani.get(x, { full: true, stale: true })
                if (!n || n.missing) { if (x === id) out.push({ id: id }); continue }
                out.push(n)
                ;(n.rel || []).forEach((r) => { if ((r.type === "PREQUEL" || r.type === "SEQUEL") && r.mediaType !== "MANGA" && !seen[r.id]) queue.push(r.id) })
            }
            return out.sort((a, b) => dateKey(a) - dateKey(b) || a.id - b.id)
        }

        // Everything the history page shows
        function pageData() {
            const h = history().sort((a, b) => b.t - a.t)
            const pick = (x) => ({ k: x.k, m: x.m, e: x.e, t: x.t, p: x.p || 0, d: x.d || 0, c: x.c ? 1 : 0, ti: x.ti || ("#" + x.m),
                cv: x.cv || "", im: x.im || x.bn || "", et: x.et || "" })
            // Seasons: one entry per series, the season you were in last, every started season with its bar
            const series = [], seriesOf = {}
            h.filter((x) => x.k === "a").forEach((x) => {
                if (seriesOf[x.m]) return
                const all = cachedSeries(x.m).filter((n) => !n.format || SEASON_FORMATS[n.format] || n.id === x.m)
                const item = { m: x.m, t: x.t, ti: x.ti || ("#" + x.m), cv: x.cv || "", seasons: [] }
                all.forEach((n) => {
                    seriesOf[n.id] = item
                    const entry = listEntryOf(n.id), last = lastOf(n.id), watched = watchedUpTo(n.id)
                    const done = !!entry && entry.status === "COMPLETED"
                    if (!watched && !done && !last) return
                    item.seasons.push({ m: n.id, ti: n.title ? titleOf(n) : (last && last.ti) || ("#" + n.id),
                        w: watched, n: n.episodes || (entry && entry.media && entry.media.episodes) || 0, done: done })
                })
                if (!item.seasons.length) item.seasons.push({ m: x.m, ti: item.ti, w: watchedUpTo(x.m), n: 0, done: false })
                const first = all.filter((n) => n.title)[0]
                if (first && item.seasons.length > 1) item.ti = titleOf(first)
                item.e = x.e
                item.cur = x.ti
                series.push(item)
            })
            return {
                anime: h.filter((x) => x.k === "a").slice(0, 300).map(pick),
                manga: h.filter((x) => x.k === "m").slice(0, 300).map(pick),
                seasons: series.slice(0, 100),
                // The sync key stays on the server, the page only learns whether it is set
                settings: Object.assign(settings(), { syncToken: "" }),
                sync: Object.assign({ on: !!settings().syncToken }, $storage.get("ui:syncStatus") || {}),
            }
        }

        // The theme colour (Seanime's own setting or a theme extension), for the buttons
        // (off in the settings: white buttons). Sent to every webview of the plugin.
        const themed = []
        // Seanime puts the accent colour on the page a moment after loading and again whenever it is
        // changed in the settings, so it is read again every few seconds; a change goes out at once.
        let themeNow = ""
        function sendTheme(changedOnly) {
            if (!settings().themeButtons) { themeNow = ""; themed.forEach((v) => v.channel.send("theme", null)); return }
            ctx.dom.queryOne("body").then((b) => b && b.getComputedStyle("--color-brand-500")).then((v) => {
                const rgb = String(v || "").trim().split(/[\s,]+/).map(Number)
                if (rgb.length !== 3 || !rgb.every((n) => n >= 0 && n <= 255)) return
                if (changedOnly === true && rgb.join() === themeNow) return
                themeNow = rgb.join()
                themed.forEach((w) => w.channel.send("theme", { rgb: rgb }))
            }).catch(() => {})
        }
        ctx.setInterval(() => sendTheme(true), 3000)
        themed.push(view)

        ctx.screen.onNavigate((e) => {
            onEntry = e.pathname === "/entry"
            if (pendingPlay && !onEntry) playNow()
            const id = e.pathname === "/entry" ? parseInt(String((e.searchParams || {}).id || ""), 10) || 0 : 0
            if (id === mediaId) return
            mediaId = id
            playing = false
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
                if (skipPlay && e && skipPlay.id === e.mediaId && Date.now() < skipPlay.until) { skipPlay = null; return }
                if (e && e.mediaId && e.episodeNumber) play(e.mediaId, e.episodeNumber)
            },
        })

        // Seanime only picks the view (episode list, online streaming) when the anime page opens
        // anew. On the same page the plugin steps out to its own small page (lighter than the home
        // page) and right back into online streaming at that episode. (0.7.0 tried "0123" as id
        // instead: the page switched, but the episode didn't load.)
        // A dark screen with a spinner covers the switch until the video loads (at most 8 s): one
        // attribute on <body>, drawn by the plugin's style sheet (see STYLE).
        let coverToken = 0
        function showCover(ms) {
            const token = ++coverToken
            ctx.setTimeout(() => { if (coverToken === token) hideCover() }, ms || 8000)
            return ctx.dom.queryOne("body").then((b) => { if (b && coverToken === token) b.setAttribute("data-anime-ui-loading", "1") })
        }
        function hideCover() {
            coverToken++
            ctx.dom.queryOne("body").then((b) => { if (b) b.removeAttribute("data-anime-ui-loading") }).catch(() => {})
        }

        let onEntry = false, pendingPlay = null
        function play(id, episode) {
            const q = { id: String(id), tab: "onlinestream", episode: String(episode) }
            if (!onEntry) { ctx.screen.navigateTo("/entry", q); return }
            pendingPlay = q
            let went = false
            const go = () => {
                if (went || pendingPlay !== q) return
                went = true
                ctx.screen.navigateTo("/webview", { id: $EXT_ID })
                // If the step out isn't reported, open the episode anyway
                ctx.setTimeout(() => { if (pendingPlay === q) playNow() }, 1500)
            }
            showCover().then(go, go)
            ctx.setTimeout(go, 300)
        }
        function playNow() {
            const q = pendingPlay
            pendingPlay = null
            if (q) ctx.screen.navigateTo("/entry", q)
        }

        // "Continue watching" on the home page: Seanime opens the anime page and only starts the
        // episode half a second later (through the "Folgen" tab, see play), so the episode list would
        // show first. The plugin listens to clicks on those cards itself and puts the dark screen up
        // at once. It has to let the tab start the episode: that also clears Seanime's "play next"
        // mark, which would otherwise start an episode on the next anime page you open.
        const boundCards = {}
        let skipPlay = null
        try {
            ctx.dom.observe("[data-continue-watching-container] [data-episode-card]", (els) => {
                ;(els || []).forEach((el) => {
                    if (!el || boundCards[el.id]) return
                    boundCards[el.id] = true
                    const id = parseInt((el.attributes || {})["data-media-id"], 10)
                    el.addEventListener("click", () => {
                        let fresh = []
                        try { fresh = $store.get("ui:newSeasons") || [] } catch (err) {}
                        // A "new season" card opens the series page; the episode doesn't start by itself
                        if (fresh.indexOf(id) !== -1) skipPlay = { id: id, until: Date.now() + 5000 }
                        else showCover(3000)
                    })
                })
            })
        }
        catch (err) {
            console.warn("anime-ui: could not watch the continue-watching cards", err)
        }

        // In the "Folgen" tab only the episode grid, without Seanime's big episode carousel above it.
        // Plain CSS on Seanime's own class names, put on the page once (again after a reload).
        const STYLE = "[data-anime-entry-page-plugin-episode-tab-view] .UI-Carousel__root{display:none}" +
            "body[data-anime-ui-banner] [data-home-screen]>.__header{display:none!important}" +
            // Seanime's carousels cut off cards that grow on hover: room above and below, same layout
            "[data-continue-watching-container] .UI-Carousel__content{padding:16px 0 16px 12px;margin:-16px 0}" +
            // Our banner takes the header's place: home becomes a column so it can move above the toolbar and other plugins.
            "body[data-anime-ui-banner] [data-home-screen]:has(>[data-webview-container=\"" + $EXT_ID + "-after-home-screen-toolbar\"]){display:flex!important;flex-direction:column}" +
            "body[data-anime-ui-banner] [data-home-screen]>*{order:0!important}" +
            "body[data-anime-ui-banner] [data-webview-container=\"" + $EXT_ID + "-after-home-screen-toolbar\"]{order:-1!important}" +
            "body[data-anime-ui-banner] [data-home-screen] [data-home-toolbar-container]{margin-top:0!important;margin-bottom:0!important}" +
            // Manga page: the banner (Seanime's spot at the bottom) moves to the top, in place of Seanime's header.
            // Seanime can show the manga library on the home page too: the banner is only for the manga page.
            "[data-webview-container=\"" + $EXT_ID + "-manga-screen-bottom\"]:not([data-manga-page-container] [data-webview-container=\"" + $EXT_ID + "-manga-screen-bottom\"]){display:none!important}" +
            "body[data-anime-ui-manga-banner] [data-manga-library-view-container]:has(>[data-webview-container=\"" + $EXT_ID + "-manga-screen-bottom\"]){display:flex!important;flex-direction:column}" +
            "body[data-anime-ui-manga-banner] [data-manga-library-view-container]>[data-webview-container=\"" + $EXT_ID + "-manga-screen-bottom\"]{order:-1!important}" +
            "body[data-anime-ui-manga-banner] :is([data-manga-page-dynamic-banner-spacer],[data-manga-page-custom-banner-spacer])," +
            "body[data-anime-ui-manga-banner] [data-manga-page-container] :is([data-library-header-container],[data-custom-library-banner-container],[data-custom-library-banner-top-spacer]){display:none!important}" +
            "body[data-anime-ui-loading]::after{content:'';position:fixed;inset:0;z-index:2147483646;background:#0c0c0c}" +
            "body[data-anime-ui-loading]::before{content:'';position:fixed;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;" +
            "box-sizing:border-box;border-radius:50%;border:3px solid rgba(255,255,255,.15);border-top-color:#fff;z-index:2147483647;" +
            "animation:anime-ui-spin .8s linear infinite}" +
            "@keyframes anime-ui-spin{to{transform:rotate(360deg)}}"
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
            if (!$storage.get("ui:defaultSourceSet") && settings().episodesTab && ctx.appSettings && ctx.appSettings.set) {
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
                showCard({ kind: "next", id: next.id, title: titleOf(next), cover: next.cover || "", seconds: settings().countdown })
                return
            }
            if (!settings().recs) return
            const items = recommendations(media.id)
            if (items.length) showCard({ kind: "recs", items: items, seconds: 20 })
        }

        try {
            vc.addEventListener("video-ended", () => {
                try { onEnded() } catch (e) { console.warn("staffelwahl: end of episode", e) }
            })
            // 80 % seen: into the history
            // History: an episode goes in once you have really watched it for a few minutes (setting,
            // 3 by default; skipping to the middle doesn't count), then its position is kept up to date
            // What plays is taken from the player's own "loaded" event and checked against the id in
            // every status event: with Seanime's "auto next" the next episode can start without the
            // plugin asking, and asking the player afterwards could still name the old episode.
            let seen = 0, lastTick = 0, lastSave = 0, current = null, currentId = "", savedOnce = ""
            function playbackNow() {
                try { return JSON.parse(JSON.stringify(vc.getCurrentPlaybackInfo() || null)) } catch (e) { return null }
            }
            function startPlayback(info) {
                current = info
                currentId = (info && info.id) || ""
                seen = 0
                lastTick = 0
                lastSave = 0
            }
            function note(pos, dur, done) {
                const min = settings().minMinutes * 60
                if (!done && seen < min) return
                // Same playback: the player's latest state wins (online streams fill in the episode late)
                const live = playbackNow()
                const info = (live && live.id && live.id === currentId) ? live : (current || live)
                const media = info && info.media, os = info && info.onlinestreamParams
                let ep = info && info.episode
                // Online streams: the episode number the player was asked for is the reliable one;
                // the attached episode details can still be the previous episode's, or missing.
                if (ep && os && os.episodeNumber && ep.episodeNumber !== os.episodeNumber) ep = null
                const num = (ep && (ep.progressNumber || ep.episodeNumber)) || (os && os.episodeNumber)
                if (!media || !media.id || !num) return
                const meta = (ep && ep.episodeMetadata) || {}
                upsert(Object.assign(animeInfo(media), { k: "a", m: media.id, e: num, t: Math.floor(Date.now() / 1000),
                    p: Math.floor(pos || 0), d: Math.floor(dur || 0), c: done || (dur && pos / dur >= 0.8) ? 1 : 0,
                    im: meta.image || "", et: (ep && ep.episodeTitle) || "" }))
                lastSave = Date.now()
                if (savedOnce !== media.id + ":" + num) {
                    savedOnce = media.id + ":" + num
                    console.log("anime-ui: Verlauf: " + animeInfo(media).ti + ", Folge " + num)
                }
            }
            const safely = (fn) => (ev) => { try { fn(ev || {}) } catch (e) { console.warn("anime-ui: history", e) } }
            vc.addEventListener("video-status", safely((ev) => {
                // Another episode started (auto next): start counting again for it
                if (ev.playbackId && ev.playbackId !== currentId) { startPlayback(playbackNow()); currentId = ev.playbackId }
                const now = Date.now()
                if (!ev.paused && lastTick) seen += Math.min(5, (now - lastTick) / 1000)
                lastTick = ev.paused ? 0 : now
                if (now - lastSave > 15000) note(ev.currentTime, ev.duration, false)
            }))
            vc.addEventListener("video-paused", safely((ev) => { lastTick = 0; note(ev.currentTime, ev.duration, false) }))
            vc.addEventListener("video-completed", safely((ev) => note(ev.currentTime, ev.duration, true)))
            vc.addEventListener("video-loaded", (ev) => {
                let info = null
                try { info = JSON.parse(JSON.stringify((ev && ev.state && ev.state.playbackInfo) || null)) } catch (e) {}
                startPlayback(info || playbackNow())
                hideCover()
                playing = true
                view.channel.send("next", null)
            })
            vc.addEventListener("video-terminated", () => {
                ctx.setTimeout(() => sync(true), 4000)
                playing = false
                // A moment later, so Seanime has counted the episode you just watched
                ctx.setTimeout(() => { if (!playing && mediaId) view.channel.send("next", nextEpisodeOf(mediaId)) }, 3000)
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
        // ---- Banner on the home page: new episodes from your list first, then what you are
        // watching (latest first), then a few recommendations. A click opens the series page.
        // Seanime's official spot below the home toolbar; Seanime's own banner is a theme setting.
        const BANNER = `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
:root{--acc:255 255 255;--on:#000}
html,body{margin:0;background:transparent;color:#fff;color-scheme:dark;overflow:hidden;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#h{position:relative;margin:4px 16px 8px;height:clamp(280px,32vw,440px);border-radius:16px;overflow:hidden;background:#161616}
#h.off{display:none}
.s{position:absolute;inset:0;opacity:0;visibility:hidden;transition:opacity .6s ease,visibility .6s}
.s.on{opacity:1;visibility:visible}
.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 30%;opacity:0;transition:opacity .4s ease}
.bg.ok{opacity:1}
.s::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,10,.92) 0%,rgba(10,10,10,.7) 38%,rgba(10,10,10,.1) 75%),
  linear-gradient(0deg,rgba(10,10,10,.85) 0%,rgba(10,10,10,0) 45%)}
.c{position:absolute;z-index:1;left:clamp(20px,4vw,48px);bottom:clamp(24px,4vw,44px);max-width:min(560px,62%)}
.l{display:inline-block;padding:4px 10px;border-radius:999px;font-size:.75rem;font-weight:700;letter-spacing:.02em;background:rgb(var(--acc));color:var(--on)}
.l.r{background:rgba(255,255,255,.16);color:#fff}
h2{margin:12px 0 0;font-size:clamp(1.4rem,2.6vw,2.25rem);font-weight:800;line-height:1.1;letter-spacing:-.01em;
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.m{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;font-size:.8125rem;color:rgba(255,255,255,.75)}
.sc{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:6px;font-weight:800;font-size:.875rem}
.sc svg{width:13px;height:13px}
.sc.g{background:rgba(34,197,94,.28);color:#4ade80}
.sc.y{background:rgba(234,179,8,.28);color:#facc15}
.sc.o{background:rgba(249,115,22,.28);color:#fb923c}
.sc.r{background:rgba(239,68,68,.28);color:#f87171}
p{margin:10px 0 0;font-size:.9375rem;line-height:1.5;color:rgba(255,255,255,.82);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.pr{width:220px;height:4px;margin-top:14px;border-radius:2px;background:rgba(255,255,255,.2);overflow:hidden}
.pr i{display:block;height:100%;background:rgb(var(--acc))}
.b{all:unset;box-sizing:border-box;margin-top:18px;min-height:44px;padding:0 22px;display:inline-flex;align-items:center;gap:8px;border-radius:10px;
  font-size:.9375rem;font-weight:700;cursor:pointer;background:rgb(var(--acc));color:var(--on);transition:filter .15s ease}
.b:hover{filter:brightness(1.12)}
.b:focus-visible,.d:focus-visible{outline:2px solid #fff;outline-offset:3px}
.b svg{width:18px;height:18px}
#d{position:absolute;z-index:2;right:12px;bottom:8px;display:flex}
.d{all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:center;min-width:24px;height:32px;padding:0 4px;cursor:pointer}
.d span{display:block;position:relative;width:10px;height:10px;border-radius:5px;overflow:hidden;background:rgba(255,255,255,.35);
  transition:width .25s ease,background-color .15s ease}
.d:hover span{background:rgba(255,255,255,.6)}
.d[aria-current=true] span{width:36px;background:rgba(255,255,255,.3)}
.d i{position:absolute;inset:0;background:#fff;transform:scaleX(0);transform-origin:left}
.d[aria-current=true] i{animation:fill 8s linear forwards}
.hold .d i{animation-play-state:paused}
@keyframes fill{to{transform:scaleX(1)}}
@media (max-width:640px){#h{margin:4px 8px 8px;height:340px}.c{max-width:none;right:20px}p{-webkit-line-clamp:2;font-size:.875rem}
  .s::after{background:linear-gradient(0deg,rgba(10,10,10,.95) 0%,rgba(10,10,10,.6) 55%,rgba(10,10,10,.1) 100%)}}
@media (prefers-reduced-motion:reduce){.s,.bg,.d span,.b{transition:none}.d[aria-current=true] i{animation:none;transform:none}}
</style></head><body><div id="h" role="region" aria-roledescription="Karussell" aria-label="Für dich"></div><script>
(function(){
  var h=document.getElementById("h"),S=[],i=0,timer=null,hold=false;
  function esc(x){return String(x==null?"":x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
  // AniList score as x/10 in a coloured badge: green great, yellow good, orange okay, red weak
  function score(n){var c=n>=80?"g":n>=70?"y":n>=60?"o":"r";
    return '<span class="sc '+c+'" aria-label="Bewertung '+(n/10).toFixed(1)+' von 10"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>'+(n/10).toFixed(1)+"</span>"}
  var PLAY='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  var BOOK='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5.5C5.5 4 8.5 4 11 5.5V20c-2.5-1.5-5.5-1.5-8 0zm10 0c2.5-1.5 5.5-1.5 8 0V20c-2.5-1.5-5.5-1.5-8 0z"/></svg>';
  function show(n){if(!S.length)return;i=(n+S.length)%S.length;
    Array.prototype.forEach.call(h.querySelectorAll(".s"),function(s,k){s.className="s"+(k===i?" on":"");s.setAttribute("aria-hidden",k!==i)});
    Array.prototype.forEach.call(h.querySelectorAll(".d"),function(d,k){d.setAttribute("aria-current",k===i)})}
  // The active dot fills up over 8 s (paused while you point at the banner); when full, the next slide
  function tick(){}
  h.addEventListener("animationend",function(ev){if(ev.animationName==="fill"&&S.length>1)show(i+1)});
  window.webview.on("banner",function(list){
    S=list||[];if(!S.length){h.className="off";h.innerHTML="";return}
    h.className="";
    h.innerHTML=S.map(function(x,k){
      return '<div class="s" data-id="'+x.id+'" role="group" aria-roledescription="Folie" aria-label="'+(k+1)+' von '+S.length+'">'+
        (x.img?'<img class="bg" src="'+esc(x.img)+'" alt="" onload="this.className=\\'bg ok\\'">':"")+
        '<div class="c"><span class="l'+(x.kind==="rec"?" r":"")+'">'+esc(x.label)+'</span><h2>'+esc(x.title)+'</h2>'+
        ((x.meta||x.score)?'<div class="m">'+(x.score?score(x.score):"")+(x.meta?"<span>"+esc(x.meta)+"</span>":"")+"</div>":"")+(x.desc?"<p>"+esc(x.desc)+"</p>":"")+
        (x.pct?'<div class="pr"><i style="width:'+x.pct+'%"></i></div>':"")+
        '<button class="b" data-id="'+x.id+'" aria-label="'+esc(x.title)+(x.read?' lesen">'+BOOK+'Lesen':' ansehen">'+PLAY+'Ansehen')+'</button></div></div>'}).join("")+
      (S.length>1?'<div id="d">'+S.map(function(x,k){return '<button class="d" data-k="'+k+'" aria-label="Folie '+(k+1)+': '+esc(x.title)+'"><span><i></i></span></button>'}).join("")+"</div>":"");
    show(Math.min(i,S.length-1));tick();
  });
  h.addEventListener("click",function(ev){
    var d=ev.target.closest(".d");if(d){show(+d.getAttribute("data-k"));tick();return}
    var s=ev.target.closest("[data-id]");if(s)window.webview.send("open",{id:+s.getAttribute("data-id")})});
  function setHold(v){h.classList.toggle("hold",v)}
  h.addEventListener("mouseenter",function(){setHold(true)});h.addEventListener("mouseleave",function(){setHold(false)});
  h.addEventListener("focusin",function(){setHold(true)});h.addEventListener("focusout",function(){setHold(false)});
  window.webview.on("theme",function(d){var r=document.documentElement.style;
    if(!d){r.removeProperty("--acc");r.removeProperty("--on");return}
    var c=d.rgb,l=(.299*c[0]+.587*c[1]+.114*c[2])/255;r.setProperty("--acc",c.join(" "));r.setProperty("--on",l>.6?"#000":"#fff")});
  window.webview.send("ready",{});
})();
</script></body></html>`
        const banner = ctx.newWebview({ slot: "after-home-screen-toolbar", fullWidth: true, autoHeight: true })
        banner.setContent(() => BANNER)
        themed.push(banner)

        function plainText(html) {
            const t = String(html || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim()
            return t.length > 260 ? t.slice(0, 257).replace(/\s+\S*$/, "") + " …" : t
        }
        function slideOf(m, kind, label, pct) {
            const c = m.coverImage || {}
            const meta = [m.seasonYear || (m.startDate && m.startDate.year), (m.genres || []).slice(0, 3).join(", "),
                m.episodes ? m.episodes + " Folgen" : m.chapters ? m.chapters + " Kapitel" : ""].filter(Boolean).join(" · ")
            return { id: m.id, kind: kind, label: label, title: titleOf(m), img: m.bannerImage || c.extraLarge || c.large || "",
                meta: meta, score: m.meanScore || 0, desc: plainText(m.description), pct: pct || 0, read: m.type === "MANGA" || !!m.chapters }
        }

        // Recommendations from the series you watched last, once a day and at most 3 AniList requests
        function recs(manga) {
            let r = null
            try { r = $storage.get(manga ? "ui:mangaRecs" : "ui:recs") } catch (e) {}
            return (r && r.items) || []
        }
        function refreshRecs(manga) {
            const key = manga ? "ui:mangaRecs" : "ui:recs", entryOf = manga ? mangaEntryOf : listEntryOf
            let r = null
            try { r = $storage.get(key) } catch (e) {}
            // (lists from 0.7.7 had no genres: loaded again once)
            if (r && Date.now() / 1000 - r.t < 20 * 3600 && (r.items || []).every((x) => x.genres)) return false
            const recent = []
            history().sort((a, b) => b.t - a.t).forEach((x) => { if (x.k === (manga ? "m" : "a") && recent.indexOf(x.m) === -1) recent.push(x.m) })
            entryOf(0)
            const cache = (manga ? mangaCache : listCache) || {}
            Object.keys(cache).forEach((k) => {
                const e = cache[k]
                if (e && e.status === "CURRENT" && recent.indexOf(e.media.id) === -1) recent.push(e.media.id)
            })
            const count = {}, media = {}
            recent.slice(0, 3).forEach((id) => {
                try {
                    const d = JSON.parse(JSON.stringify(manga ? $anilist.getMangaDetails(id) : $anilist.getAnimeDetails(id)))
                    ;((d && d.recommendations && d.recommendations.edges) || []).forEach((e) => {
                        const m = e && e.node && e.node.mediaRecommendation
                        if (!m || !m.id || m.isAdult || entryOf(m.id)) return
                        count[m.id] = (count[m.id] || 0) + 1
                        media[m.id] = m
                    })
                }
                catch (e) { console.warn("anime-ui: recommendations", e) }
            })
            const items = Object.keys(media).sort((a, b) => count[b] - count[a]).slice(0, 8).map((k) => media[k])
            // AniList's recommendations come without genres: one more request for all of them
            if (items.length) {
                try {
                    const g = ani.request({ query: "query($ids:[Int]){Page(perPage:20){media(id_in:$ids,type:" + (manga ? "MANGA" : "ANIME") + "){id genres seasonYear}}}",
                        variables: { ids: items.map((m) => m.id) } })
                    ;((g && g.Page && g.Page.media) || []).forEach((x) => {
                        items.forEach((m) => { if (m.id === x.id) { m.genres = x.genres || []; m.seasonYear = x.seasonYear || m.seasonYear } })
                    })
                }
                catch (e) { console.warn("anime-ui: genres for recommendations", e) }
            }
            $storage.set(key, { t: Math.floor(Date.now() / 1000), items: items })
            return true
        }

        function bannerData() {
            if (!settings().banner) return []
            listEntryOf(0)
            const now = Date.now() / 1000, out = [], seen = {}
            const add = (slide) => { if (!seen[slide.id]) { seen[slide.id] = true; out.push(slide) } }
            const watching = Object.keys(listCache || {}).map((k) => listCache[k])
                .filter((e) => e && e.media && { CURRENT: 1, REPEATING: 1, PAUSED: 1 }[e.status])
            // 1. A new episode came out in the last 3 days and you haven't seen it
            watching.map((e) => {
                const a = e.media.nextAiringEpisode
                if (!a || !a.airingAt) return null
                const ep = a.episode - 1, at = a.airingAt - 7 * 86400
                if (ep < 1 || at > now || now - at > 3 * 86400 || watchedUpTo(e.media.id) >= ep) return null
                return { e: e, at: at, ep: ep }
            }).filter(Boolean).sort((x, y) => y.at - x.at).slice(0, 3)
                .forEach((x) => add(slideOf(x.e.media, "new", "Neue Folge " + x.ep)))
            // 2. What you are watching, latest first
            const last = {}
            history().forEach((x) => { if (x.k === "a" && !(last[x.m] >= x.t)) last[x.m] = x.t })
            watching.sort((a, b) => (last[b.media.id] || b.updatedAt || 0) - (last[a.media.id] || a.updatedAt || 0))
            let watch = 0
            watching.forEach((e) => {
                if (watch >= 3) return
                const n = nextEpisodeOf(e.media.id)
                if (!n || seen[e.media.id]) return
                const total = e.media.episodes || 0, done = watchedUpTo(e.media.id)
                add(slideOf(e.media, "watch", "Weiterschauen · Folge " + n.episode, total ? Math.round(done * 100 / total) : 0))
                watch++
            })
            // 3. Fill up with recommendations
            recs().forEach((m) => { if (out.length < 7 && !listEntryOf(m.id)) add(slideOf(m, "rec", "Für dich")) })
            return out.slice(0, 7)
        }
        // While our banner shows, Seanime's big banner at the top is hidden (one attribute on <body>,
        // see STYLE), so there aren't two
        function sendBanner() {
            let slides = []
            try { slides = bannerData() } catch (e) { console.warn("anime-ui: banner", e) }
            banner.channel.send("banner", slides)
            ctx.dom.queryOne("body").then((b) => {
                if (!b) return
                if (slides.length) b.setAttribute("data-anime-ui-banner", "1")
                else b.removeAttribute("data-anime-ui-banner")
            }).catch(() => {})
        }
        banner.channel.on("ready", () => {
            sendBanner()
            sendTheme()
            ctx.setTimeout(() => { try { if (refreshRecs()) sendBanner() } catch (e) { console.warn("anime-ui: recommendations", e) } }, 1500)
        })
        banner.channel.on("open", (e) => {
            const id = e && parseInt(String(e.id), 10)
            if (id) ctx.screen.navigateTo("/entry", { id: String(id) })
        })

        // ---- Manga page: the same banner, in Seanime's spot at the bottom of the manga page, moved to
        // the top by the style sheet (see MANGA_STYLE). What you read (latest first), then recommendations.
        const mangaBanner = ctx.newWebview({ slot: "manga-screen-bottom", fullWidth: true, autoHeight: true })
        mangaBanner.setContent(() => BANNER)
        themed.push(mangaBanner)
        function mangaBannerData() {
            if (!settings().mangaBanner) return []
            mangaEntryOf(0)
            const out = [], seen = {}
            const add = (slide) => { if (!seen[slide.id]) { seen[slide.id] = true; out.push(slide) } }
            const last = {}
            history().forEach((x) => { if (x.k === "m" && !(last[x.m] >= x.t)) last[x.m] = x.t })
            Object.keys(mangaCache || {}).map((k) => mangaCache[k])
                .filter((e) => e && e.media && { CURRENT: 1, REPEATING: 1 }[e.status])
                .sort((a, b) => (last[b.media.id] || b.updatedAt || 0) - (last[a.media.id] || a.updatedAt || 0))
                .slice(0, 4).forEach((e) => {
                    const p = e.progress || 0, total = e.media.chapters || 0
                    if (total && p >= total) return
                    add(slideOf(e.media, "watch", "Weiterlesen · Kapitel " + (p + 1), total ? Math.round(p * 100 / total) : 0))
                })
            recs(true).forEach((m) => { if (out.length < 7 && !mangaEntryOf(m.id)) add(slideOf(m, "rec", "Für dich")) })
            return out.slice(0, 7).map((x) => Object.assign(x, { read: true }))
        }
        function sendMangaBanner() {
            let slides = []
            try { slides = mangaBannerData() } catch (e) { console.warn("anime-ui: manga banner", e) }
            mangaBanner.channel.send("banner", slides)
            ctx.dom.queryOne("body").then((b) => {
                if (!b) return
                if (slides.length) b.setAttribute("data-anime-ui-manga-banner", "1")
                else b.removeAttribute("data-anime-ui-manga-banner")
            }).catch(() => {})
        }
        mangaBanner.channel.on("ready", () => {
            sendMangaBanner()
            sendTheme()
            ctx.setTimeout(() => { try { if (refreshRecs(true)) sendMangaBanner() } catch (e) { console.warn("anime-ui: manga recommendations", e) } }, 1500)
        })
        mangaBanner.channel.on("open", (e) => {
            const id = e && parseInt(String(e.id), 10)
            if (id) ctx.screen.navigateTo("/manga/entry", { id: String(id) })
        })

        // ---- The plugin's own page (left sidebar): history of anime, manga and seasons, and settings
        const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
:root{--acc:255 255 255;--on:#000;--line:rgba(255,255,255,.08);--mut:rgba(255,255,255,.62)}
html,body{margin:0;background:transparent;color:#fff;color-scheme:dark;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
body{padding:24px 24px 48px;box-sizing:border-box}
*{box-sizing:border-box}
button,input,select{font:inherit;color:inherit}
.top{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.top img{width:44px;height:44px;border-radius:50%;object-fit:cover;background:#222}
h1{margin:0;font-size:1.5rem;font-weight:700;letter-spacing:-.01em;margin-right:auto}
.seg{display:inline-flex;padding:4px;gap:2px;border-radius:12px;background:rgba(255,255,255,.06)}
.seg button{all:unset;cursor:pointer;min-height:36px;padding:0 14px;display:inline-flex;align-items:center;gap:6px;border-radius:9px;
  font-size:.875rem;font-weight:600;color:var(--mut);transition:background-color .15s ease,color .15s ease}
.seg button:hover{color:#fff}
.seg button[aria-selected=true]{background:rgb(var(--acc));color:var(--on)}
.seg button:focus-visible,.x:focus-visible,.cd:focus-visible,.b:focus-visible,.sw:focus-visible,select:focus-visible,input:focus-visible{
  outline:2px solid rgb(var(--acc));outline-offset:2px}
.seg svg{width:16px;height:16px}
.bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:24px 0 8px}
.q{flex:1 1 200px;max-width:320px;min-height:40px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.04)}
.q::placeholder{color:rgba(255,255,255,.4)}
.sp{margin-left:auto}
h2{margin:28px 0 12px;font-size:.8125rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
.grid.tall{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
.list{display:flex;flex-direction:column;gap:4px}
.it{position:relative}
.cd{all:unset;display:block;width:100%;cursor:pointer;border-radius:12px;padding:6px;transition:background-color .15s ease}
.cd:hover{background:rgba(255,255,255,.06)}
.th{position:relative;display:block;width:100%;aspect-ratio:16/9;border-radius:8px;overflow:hidden;background:#1c1c1c}
.tall .th{aspect-ratio:2/3}
.th img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .2s ease}
.th img.ok{opacity:1}
.pr{position:absolute;left:0;right:0;bottom:0;height:4px;background:rgba(255,255,255,.2)}
.pr i{display:block;height:100%;background:rgb(var(--acc))}
.bd{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.72);font-size:.75rem;font-weight:600}
.tt{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;margin-top:8px;font-weight:600;font-size:.9375rem;line-height:1.3}
.tx{display:block}
.st{display:block;margin-top:2px;font-size:.8125rem;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.list .cd{display:flex;align-items:center;gap:14px}
.list .th{flex:none;width:128px}
.list .tall .th,.list.tall .th{width:56px}
.list .tx{flex:1;min-width:0}
.list .tt{margin-top:0}
.x{all:unset;position:absolute;right:12px;top:12px;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;
  cursor:pointer;background:rgba(0,0,0,.72);opacity:0;transition:opacity .15s ease}
.list .x{top:50%;margin-top:-14px}
.it:hover .x,.it:focus-within .x{opacity:1}
@media (hover:none){.x{opacity:1}}
.x svg{width:14px;height:14px}
.ss{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.sr{font-size:.8125rem}
.sr div:first-child{display:flex;justify-content:space-between;gap:8px;color:var(--mut)}
.sr div:first-child span:last-child{flex:none;white-space:nowrap}
.sr span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#fff}
.sb{height:4px;margin-top:4px;border-radius:2px;background:rgba(255,255,255,.1);overflow:hidden}
.sb i{display:block;height:100%;background:rgb(var(--acc))}
.sc{display:flex;gap:14px}
.sc .th{flex:none;width:84px;aspect-ratio:2/3}
.sc .tx{flex:1;min-width:0}
.em{padding:48px 0;text-align:center;color:var(--mut)}
.set{max-width:680px;margin-top:24px;border-top:1px solid var(--line)}
.row{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0;border-bottom:1px solid var(--line)}
.row b{display:block;font-weight:600;font-size:.9375rem}
.row small{display:block;margin-top:2px;font-size:.8125rem;color:var(--mut);line-height:1.4}
select{min-height:40px;padding:0 10px;border-radius:10px;border:1px solid var(--line);background:#171717}
.sw{all:unset;flex:none;position:relative;width:44px;height:26px;border-radius:13px;background:rgba(255,255,255,.18);cursor:pointer;transition:background-color .15s ease}
.sw::after{content:"";position:absolute;left:3px;top:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .15s ease}
.sw[aria-checked=true]{background:rgb(var(--acc))}
.sw[aria-checked=true]::after{transform:translateX(18px);background:var(--on)}
.b{all:unset;box-sizing:border-box;min-height:40px;padding:0 16px;display:inline-flex;align-items:center;border-radius:10px;
  font-size:.875rem;font-weight:600;cursor:pointer;background:rgba(255,255,255,.1)}
.b:hover{background:rgba(255,255,255,.16)}
.sy{padding:20px 0;border-bottom:1px solid var(--line)}
.sy>b{display:block;font-weight:600;font-size:.9375rem}
.sy small{display:block;margin-top:4px;font-size:.8125rem;color:var(--mut);line-height:1.5}
.sy ol{margin:12px 0 8px;padding-left:20px;font-size:.875rem;line-height:1.6}
.sy p{margin:10px 0 0;font-size:.8125rem}
.ok{color:#86efac}.er{color:#fca5a5}
.bt{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.bt .q{max-width:none}
.b.d{background:#b91c1c}
.b.d:hover{background:#dc2626}
[hidden]{display:none!important}
@media (max-width:640px){body{padding:16px 12px 40px}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .grid.tall{grid-template-columns:repeat(3,minmax(0,1fr))}.list .th{width:96px}.row{flex-wrap:wrap}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>
<div class="top"><img src="${LOGO}" alt=""><h1>VikTempest</h1>
<div class="seg" role="tablist" aria-label="Bereich"><button role="tab" data-p="h" aria-selected="true">Verlauf</button><button role="tab" data-p="s" aria-selected="false">Einstellungen</button></div></div>
<section id="ph">
<div class="bar"><div class="seg" role="tablist" aria-label="Verlauf"><button role="tab" data-k="a" aria-selected="true">Anime</button><button role="tab" data-k="m" aria-selected="false">Manga</button><button role="tab" data-k="s" aria-selected="false">Staffeln</button></div>
<input class="q" id="q" type="search" placeholder="Titel suchen" aria-label="Verlauf durchsuchen">
<div class="seg sp" role="radiogroup" aria-label="Ansicht"><button role="radio" data-v="cards" aria-selected="true" aria-label="Karten"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>Karten</button><button role="radio" data-v="list" aria-selected="false" aria-label="Liste"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 5h16v3H4zm0 5.5h16v3H4zM4 16h16v3H4z"/></svg>Liste</button></div></div>
<div id="out" aria-live="polite"></div></section>
<section id="ps" hidden><div class="set" id="set"></div></section>
<script>
(function(){
  var D=null,kind="a",view="cards",q="";
  function $(id){return document.getElementById(id)}
  function esc(x){return String(x==null?"":x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
  function pad(n){return(n<10?"0":"")+n}
  var DAYS=["So","Mo","Di","Mi","Do","Fr","Sa"];
  function day(t){var d=new Date(t*1000),n=new Date(),y=new Date(n.getFullYear(),n.getMonth(),n.getDate()-1);
    if(d.toDateString()===n.toDateString())return "Heute";if(d.toDateString()===y.toDateString())return "Gestern";
    return DAYS[d.getDay()]+", "+d.getDate()+"."+(d.getMonth()+1)+"."+(d.getFullYear()!==n.getFullYear()?d.getFullYear():"")}
  function hm(t){var d=new Date(t*1000);return pad(d.getHours())+":"+pad(d.getMinutes())}
  function when(t){var g=day(t);return(g==="Heute"||g==="Gestern"?g.toLowerCase():g)+" "+hm(t)}
  function img(u){return u?'<img src="'+esc(u)+'" alt="" loading="lazy" onload="this.className=\\'ok\\'">':""}
  var X='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  function sel(group,attr,val){Array.prototype.forEach.call(document.querySelectorAll(group+" ["+attr+"]"),function(b){b.setAttribute("aria-selected",b.getAttribute(attr)===val);if(b.getAttribute("role")==="radio")b.setAttribute("aria-checked",b.getAttribute(attr)===val)})}
  function card(x){
    var pct=x.c?100:(x.d?Math.min(100,Math.round(x.p*100/x.d)):0),m=x.k==="m";
    var sub=m?"Kapitel "+x.e:"Folge "+x.e+(x.et?" · "+x.et:"");
    return '<div class="it"><button class="cd" data-a="'+(m?"open":"play")+'" data-k="'+x.k+'" data-m="'+x.m+'" data-e="'+x.e+'" aria-label="'+
      esc(x.ti+", "+sub+(m?"":x.c?", nochmal ansehen":", weiterschauen"))+'"><span class="th">'+img(m?x.cv:(x.im||x.cv))+
      (m?"":'<span class="pr"><i style="width:'+pct+'%"></i></span>')+(view==="cards"?'<span class="bd">'+(m?"Kap. ":"Folge ")+x.e+'</span>':"")+
      '</span><span class="tx"><span class="tt">'+esc(x.ti)+'</span><span class="st">'+esc(sub)+'</span><span class="st">'+
      (m?"gelesen ":x.c?"gesehen ":"angefangen ")+when(x.t)+'</span></span></button>'+
      '<button class="x" data-a="remove" data-k="'+x.k+'" data-m="'+x.m+'" data-e="'+x.e+'" aria-label="'+esc(x.ti+" "+(m?"Kapitel ":"Folge ")+x.e)+' aus dem Verlauf entfernen">'+X+'</button></div>'}
  function seriesCard(s){
    return '<div class="it"><button class="cd sc" data-a="open" data-k="a" data-m="'+s.m+'" aria-label="'+esc(s.ti)+' öffnen"><span class="th">'+img(s.cv)+
      '</span><span class="tx"><span class="tt">'+esc(s.ti)+'</span><span class="st">Zuletzt: '+esc(s.cur)+' · Folge '+s.e+' · '+when(s.t)+'</span><span class="ss">'+
      s.seasons.map(function(x){var w=x.done&&x.n?x.n:x.w,p=x.n?Math.min(100,Math.round(w*100/x.n)):0;
        return '<span class="sr"><div><span>'+esc(x.ti)+'</span><span>'+(x.done?"Fertig · ":"")+w+(x.n?"/"+x.n:"")+'</span></div>'+
          (x.n?'<div class="sb"><i style="width:'+p+'%"></i></div>':"")+'</span>'}).join("")+'</span></span></button></div>'}
  function render(){
    var out=$("out");if(!D){out.innerHTML='<div class="em">Lädt…</div>';return}
    var f=function(x){return !q||String(x.ti).toLowerCase().indexOf(q)!==-1||String(x.cur||"").toLowerCase().indexOf(q)!==-1};
    if(kind==="s"){var ss=D.seasons.filter(f);
      out.innerHTML=ss.length?'<div class="'+(view==="cards"?"grid":"list")+'" style="'+(view==="cards"?"grid-template-columns:repeat(auto-fill,minmax(320px,1fr))":"")+'">'+ss.map(seriesCard).join("")+"</div>"
        :'<div class="em">'+(q?"Nichts gefunden.":"Noch keine Serien im Verlauf.")+"</div>";return}
    var items=(kind==="m"?D.manga:D.anime).filter(f);
    if(!items.length){out.innerHTML='<div class="em">'+(q?"Nichts gefunden.":kind==="m"?"Noch keine Kapitel im Verlauf. Kapitel kommen hierher, sobald Seanime sie bei AniList zählt.":"Noch keine Folgen im Verlauf. Eine Folge kommt hierher, sobald du sie ein paar Minuten geschaut hast.")+"</div>";return}
    var groups=[],last=null;items.forEach(function(x){var g=day(x.t);if(g!==last){groups.push({g:g,xs:[]});last=g}groups[groups.length-1].xs.push(x)});
    var cls=(view==="cards"?"grid":"list")+(kind==="m"?" tall":"");
    out.innerHTML=groups.map(function(g){return "<h2>"+esc(g.g)+'</h2><div class="'+cls+'">'+g.xs.map(card).join("")+"</div>"}).join("")}
  var SET=[
    ["minMinutes","Verlauf ab","So lange muss eine Folge laufen, bis sie in den Verlauf kommt.",[[1,"1 Minute"],[3,"3 Minuten"],[5,"5 Minuten"],[10,"10 Minuten"]]],
    ["view","Ansicht im Verlauf","",[["cards","Karten"],["list","Liste"]]],
    ["mergeHome","Staffeln zusammenfassen","Eine Karte pro Serie auf der Startseite und bei Weiterschauen. Wirkt nach dem Neuladen der Startseite."],
    ["episodesTab","Mit der Folgenliste öffnen","Anime-Seiten zeigen zuerst die Folgen. Aus: Seanime entscheidet selbst."],
    ["countdown","Nächste Staffel starten","Nach der letzten Folge einer Staffel.",[[0,"Nur fragen"],[5,"nach 5 s"],[10,"nach 10 s"],[15,"nach 15 s"],[20,"nach 20 s"]]],
    ["recs","Empfehlungen am Ende","Nach der letzten Staffel ein paar ähnliche Anime zeigen."],
    ["banner","Banner auf der Startseite","Neue Folgen, was du schaust und Empfehlungen. Seanimes eigenen Banner kannst du unter Einstellungen → User Interface ausschalten."],
    ["mangaBanner","Banner auf der Manga-Seite","Was du liest und Empfehlungen, statt Seanimes Kopfbereich."],
    ["themeButtons","Knöpfe in der Theme-Farbe","Aus: weiße Knöpfe."]];
  function settings(){
    var s=D.settings;$("set").innerHTML=SET.map(function(r){var v=s[r[0]],c;
      if(r[3])c='<select data-s="'+r[0]+'" aria-label="'+esc(r[1])+'">'+r[3].map(function(o){return '<option value="'+o[0]+'"'+(String(o[0])===String(v)?" selected":"")+">"+o[1]+"</option>"}).join("")+"</select>";
      else c='<button class="sw" role="switch" data-s="'+r[0]+'" aria-checked="'+(!!v)+'" aria-label="'+esc(r[1])+'"></button>';
      return '<div class="row"><div><b>'+r[1]+"</b>"+(r[2]?"<small>"+r[2]+"</small>":"")+"</div>"+c+"</div>"}).join("")+
      '<div class="row"><div><b>Verlauf löschen</b><small>Entfernt alle Folgen und Kapitel aus dem Verlauf. AniList bleibt, wie es ist.</small></div><span id="clr"><button class="b" data-a="ask">Löschen…</button></span></div>'+sync()}
  // Sync between devices: explained step by step, the key is only typed in, never shown again
  function sync(){
    var y=D.sync||{},st=y.t?(y.err?'<p class="er">Fehler: '+esc(y.err)+"</p>":'<p class="ok">Abgeglichen '+when(y.t)+"</p>"):"";
    return '<div class="sy"><b>Geräte abgleichen</b><small>Damit dein Verlauf auf allen Geräten gleich ist, auch wenn jedes Gerät sein eigenes Seanime hat. '+
      'Öffnest du Seanime auf dem Handy über deinen PC, brauchst du das nicht: dann ist es schon derselbe Verlauf.</small>'+
      (y.on?'<p class="ok">Verbunden. Der Verlauf wird alle 5 Minuten und nach jeder Folge abgeglichen.</p>'+st+
        '<div class="bt"><button class="b" data-a="syncnow">Jetzt abgleichen</button><button class="b" data-a="disconnect">Trennen</button></div>'
      :'<ol><li>Auf <b>github.com</b> einloggen (kostenloses Konto reicht).</li>'+
        '<li>Öffne <b>github.com/settings/tokens</b>, dann „Generate new token (classic)“.</li>'+
        '<li>Name z. B. „Seanime“, Ablauf „No expiration“, nur das Häkchen bei <b>gist</b> setzen, unten „Generate token“.</li>'+
        '<li>Den Schlüssel (beginnt mit ghp_) kopieren und hier einfügen. Auf jedem Gerät denselben.</li></ol>'+
        '<small>Dein Verlauf liegt dann in einem privaten Gist in deinem GitHub-Konto. Der Schlüssel kann nur Gists bearbeiten, sonst nichts, und bleibt auf deinem Seanime.</small>'+st+
        '<div class="bt"><input class="q" id="tok" type="password" autocomplete="off" placeholder="ghp_…" aria-label="GitHub-Schlüssel">'+
        '<button class="b" data-a="connect">Verbinden</button></div>')+"</div>"}
  document.addEventListener("click",function(ev){
    var t=ev.target.closest("[data-p],[data-k][role=tab],[data-v],[data-a],[role=switch]");if(!t)return;
    if(t.hasAttribute("data-p")){var p=t.getAttribute("data-p");sel(".top","data-p",p);$("ph").hidden=p!=="h";$("ps").hidden=p!=="s";if(p==="s"&&D)settings();return}
    if(t.getAttribute("role")==="tab"){kind=t.getAttribute("data-k");sel("#ph .bar","data-k",kind);render();return}
    if(t.hasAttribute("data-v")){view=t.getAttribute("data-v");sel("#ph .bar","data-v",view);render();window.webview.send("set",{key:"view",value:view});return}
    if(t.getAttribute("role")==="switch"){var on=t.getAttribute("aria-checked")!=="true";t.setAttribute("aria-checked",on);window.webview.send("set",{key:t.getAttribute("data-s"),value:on});return}
    var a=t.getAttribute("data-a"),d={k:t.getAttribute("data-k"),m:+t.getAttribute("data-m"),e:+t.getAttribute("data-e")};
    if(a==="ask"){$("clr").innerHTML='<button class="b d" data-a="clear">Wirklich löschen</button> <button class="b" data-a="keep">Abbrechen</button>';return}
    if(a==="keep"){settings();return}
    if(a==="clear"){window.webview.send("clear",{});return}
    if(a==="connect"){var v=$("tok").value.trim();if(v){t.textContent="Verbinde…";window.webview.send("set",{key:"syncToken",value:v})}return}
    if(a==="disconnect"){window.webview.send("set",{key:"syncToken",value:""});return}
    if(a==="syncnow"){t.textContent="Gleiche ab…";window.webview.send("sync",{});return}
    if(a==="remove"){var it=t.closest(".it");if(it)it.remove()}
    window.webview.send(a,d)});
  document.addEventListener("change",function(ev){var t=ev.target;if(!t.hasAttribute("data-s"))return;
    var v=t.value;if(/^\\d+$/.test(v))v=+v;window.webview.send("set",{key:t.getAttribute("data-s"),value:v})});
  $("q").addEventListener("input",function(){q=this.value.trim().toLowerCase();render()});
  window.webview.on("data",function(d){var first=!D;D=d;if(first){view=d.settings.view||"cards";sel("#ph .bar","data-v",view)}
    render();if(!$("ps").hidden)settings()});
  window.webview.on("theme",function(d){var r=document.documentElement.style;
    if(!d){r.removeProperty("--acc");r.removeProperty("--on");return}
    var c=d.rgb,l=(.299*c[0]+.587*c[1]+.114*c[2])/255;r.setProperty("--acc",c.join(" "));r.setProperty("--on",l>.6?"#000":"#fff")});
  render();window.webview.send("ready",{});
})();
</script></body></html>`

        const page = ctx.newWebview({ slot: "screen", fullWidth: true, autoHeight: true, sidebar: { label: "VikTempest", icon: LOGO_ICON } })
        page.setContent(() => PAGE)
        themed.push(page)
        function sendPage() {
            try { page.channel.send("data", pageData()) }
            catch (e) { console.warn("anime-ui: could not build the history page", e) }
        }
        page.channel.on("ready", () => { sendPage(); sendTheme(); sync(false).then((changed) => { if (changed) sendPage() }) })
        page.channel.on("sync", () => { sync(true).then(sendPage) })
        page.channel.on("play", (e) => { if (e && e.m && e.e) play(e.m, e.e) })
        page.channel.on("open", (e) => {
            if (!e || !e.m) return
            if (e.k === "m") ctx.screen.navigateTo("/manga/entry", { id: String(e.m) })
            else ctx.screen.navigateTo("/entry", { id: String(e.m) })
        })
        page.channel.on("remove", (e) => {
            if (!e) return
            saveHistory(history().filter((x) => !(x.k === e.k && x.m === e.m && x.e === e.e)))
            forget(e.k + ":" + e.m + ":" + e.e)
        })
        page.channel.on("clear", () => {
            saveHistory([])
            forget("*")
            sendPage()
            ctx.toast.success("Verlauf gelöscht.")
        })
        page.channel.on("set", (e) => {
            if (!e || !(e.key in DEFAULTS) || typeof e.value !== typeof DEFAULTS[e.key]) return
            const s = settings()
            s[e.key] = e.value
            $storage.set("ui:settings", s)
            if (e.key === "themeButtons") sendTheme()
            if (e.key === "banner") sendBanner()
            if (e.key === "mangaBanner") sendMangaBanner()
            if (e.key === "syncToken") {
                $storage.set("ui:syncGist", "")
                $storage.set("ui:syncStatus", null)
                if (e.value) sync(true).then(sendPage)
                else sendPage()
            }
            if (e.key === "episodesTab") {
                Promise.resolve(ctx.appSettings.set("library.defaultPlaybackSource", e.value ? EPISODES_TAB : ""))
                    .catch((err) => console.warn("anime-ui: could not change the default episode source", err))
            }
        })

        // ---- Sync between devices that each run their own Seanime: the history goes into a private
        // GitHub Gist of the user (key from the settings, same key on every device). Merged both ways:
        // per episode the newest entry wins, "finished" stays finished, removed entries stay removed.
        const GIST_FILE = "viktempest-verlauf.json", GIST_DESC = "VikTempest Verlauf (Seanime)"
        const keyOf = (x) => x.k + ":" + x.m + ":" + x.e
        function removed() {
            try { return $storage.get("ui:removed") || {} } catch (e) { return {} }
        }
        function forget(key) {
            const r = removed()
            r[key] = Math.floor(Date.now() / 1000)
            $storage.set("ui:removed", r)
        }
        // shortcut: whole history in one file (about 400 KB at 1500 entries), fine below Gist's 1 MB
        function mergeHistory(a, b, ra, rb) {
            const rm = Object.assign({}, ra)
            Object.keys(rb || {}).forEach((k) => { if (!(rm[k] >= rb[k])) rm[k] = rb[k] })
            const by = {}
            a.concat(b || []).forEach((x) => {
                if (!x || !x.k) return
                const k = keyOf(x), cur = by[k]
                if (!cur) by[k] = x
                else by[k] = Object.assign({}, x.t >= cur.t ? x : cur, { c: x.c || cur.c ? 1 : 0 })
            })
            const all = Object.keys(by).map((k) => by[k])
                .filter((x) => !(rm[keyOf(x)] >= x.t) && !(rm["*"] >= x.t))
                .sort((x, y) => x.t - y.t)
            return { history: all.slice(-1500), removed: rm }
        }
        let syncing = null, lastSync = 0
        function sync(force) {
            const token = settings().syncToken
            if (!token) return Promise.resolve(false)
            if (typeof fetch !== "function") {
                $storage.set("ui:syncStatus", { t: Math.floor(Date.now() / 1000), err: "Seanime lässt die Extension nicht ins Internet." })
                return Promise.resolve(false)
            }
            if (syncing) return syncing
            if (!force && Date.now() - lastSync < 60000) return Promise.resolve(false)
            lastSync = Date.now()
            const gh = (path, method, body) => fetch("https://api.github.com" + path, {
                method: method || "GET", body: body ? JSON.stringify(body) : undefined,
                headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
            }).then((r) => {
                if (r.status === 401) throw new Error("Der Schlüssel stimmt nicht oder ist abgelaufen.")
                if (r.status === 403 || r.status === 404) throw new Error("Der Schlüssel darf keine Gists bearbeiten (Häkchen bei „gist“ fehlt?).")
                if (!r.ok) throw new Error("GitHub antwortet nicht (" + r.status + ").")
                return r.json()
            })
            const findGist = () => {
                const id = $storage.get("ui:syncGist")
                if (id) return Promise.resolve(id)
                return gh("/gists?per_page=100").then((list) => {
                    const g = (list || []).filter((x) => x && x.description === GIST_DESC && x.files && x.files[GIST_FILE])[0]
                    if (g) return g.id
                    return gh("/gists", "POST", { description: GIST_DESC, public: false,
                        files: { [GIST_FILE]: { content: JSON.stringify({ history: [], removed: {} }) } } }).then((n) => n.id)
                }).then((gid) => { $storage.set("ui:syncGist", gid); return gid })
            }
            syncing = findGist().then((gid) => gh("/gists/" + gid).then((g) => {
                const f = g.files && g.files[GIST_FILE]
                if (f && f.truncated && f.raw_url) return fetch(f.raw_url).then((r) => r.text()).then((c) => [gid, c])
                return [gid, (f && f.content) || ""]
            })).then((r) => {
                let remote = {}
                try { remote = JSON.parse(r[1] || "{}") || {} } catch (e) {}
                const local = history(), lr = removed()
                const m = mergeHistory(local, remote.history || [], lr, remote.removed || {})
                const text = JSON.stringify(m)
                const changedHere = JSON.stringify(m.history) !== JSON.stringify(local)
                saveHistory(m.history)
                $storage.set("ui:removed", m.removed)
                const up = text !== JSON.stringify({ history: remote.history || [], removed: remote.removed || {} })
                return (up ? gh("/gists/" + r[0], "PATCH", { files: { [GIST_FILE]: { content: text } } }) : Promise.resolve())
                    .then(() => changedHere)
            }).then((changedHere) => {
                $storage.set("ui:syncStatus", { t: Math.floor(Date.now() / 1000), err: "" })
                return changedHere
            }, (err) => {
                $storage.set("ui:syncStatus", { t: Math.floor(Date.now() / 1000), err: String((err && err.message) || err) })
                console.warn("anime-ui: sync failed", err)
                return false
            }).then((v) => { syncing = null; return v }, () => { syncing = null; return false })
            return syncing
        }
        // Every 5 minutes, and a moment after a video is closed (see "video-terminated")
        ctx.setTimeout(() => sync(true), 10000)
        ctx.setInterval(() => sync(true), 5 * 60000)

        // Once: what Seanime itself remembers (the last episode and position per anime) goes into the
        // history, so it doesn't start empty. Never again after that.
        ctx.setTimeout(() => {
            try {
                if ($storage.get("ui:continuityImported")) return
                const wh = JSON.parse(JSON.stringify(ctx.continuity.getWatchHistory() || {}))
                const h = history()
                Object.keys(wh).forEach((k) => {
                    const it = wh[k]
                    if (!it || !it.mediaId || !it.episodeNumber) return
                    if (h.some((x) => x.k === "a" && x.m === it.mediaId && x.e === it.episodeNumber)) return
                    const entry = listEntryOf(it.mediaId)
                    const media = (entry && entry.media) || ani.get(it.mediaId, { stale: true }) || { id: it.mediaId }
                    const t = Math.floor((Date.parse(it.timeUpdated || it.timeAdded || "") || Date.now()) / 1000)
                    h.push(Object.assign(animeInfo(media), { k: "a", m: it.mediaId, e: it.episodeNumber, t: t,
                        p: Math.floor(it.currentTime || 0), d: Math.floor(it.duration || 0),
                        c: it.duration && it.currentTime / it.duration >= 0.8 ? 1 : 0 }))
                })
                saveHistory(h.sort((a, b) => a.t - b.t))
                $storage.set("ui:continuityImported", true)
            }
            catch (e) {
                console.warn("anime-ui: could not read Seanime's watch history", e)
            }
        }, 3000)

        ctx.screen.loadCurrent()

        // Your whole list with all relations in one request, at most once a day and a little after
        // the start, so the home page can put the seasons of every series together
        ctx.setTimeout(() => {
            try { ani.warm() } catch (e) { console.warn("anime-ui: could not load your list", e) }
        }, 20000)
    })
}
