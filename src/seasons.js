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
                // Continue watching: drop seasons you are already past. A series counts as far as its
                // latest season that is completed or started (e.g. Food Wars: season 5 completed, so
                // season 3 stuck at episode 5 goes). A rewatch (REPEATING) always stays.
                if (lc.continueWatchingList && lc.continueWatchingList.length) {
                    const furthest = {}, status = {}
                    const note = (m, ld) => {
                        if (!m || !m.id || !ld || !(m.startDate && m.startDate.year)) return
                        status[m.id] = ld.status
                        const on = ld.status === "COMPLETED" || ((ld.status === "CURRENT" || ld.status === "PAUSED" || ld.status === "REPEATING") && ld.progress > 0)
                        const r = find(m.id)
                        if (on && !(furthest[r] >= dateKey(m))) furthest[r] = dateKey(m)
                    }
                    try {
                        const col = JSON.parse(JSON.stringify($anilist.getAnimeCollection(false)))
                        ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) =>
                            ((list && list.entries) || []).forEach((en) => { if (en && en.media) note(en.media, en) }))
                    }
                    catch (err) { console.warn("anime-ui: could not read your list", err) }
                    ;(lc.lists || []).forEach((list) => (list.entries || []).forEach((en) => { if (en) note(en.media, en.listData) }))
                    lc.continueWatchingList = lc.continueWatchingList.filter((ep) => {
                        const m = ep && ep.baseAnime
                        if (!m || !m.id || status[m.id] === "REPEATING") return true
                        const f = furthest[find(m.id)]
                        return !(f > dateKey(m))
                    })
                }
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
.i{all:unset;box-sizing:border-box;width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;
  cursor:pointer;background:rgba(255,255,255,.08);transition:background-color .15s ease}
.i:hover{background:rgba(255,255,255,.16)}
.i:focus-visible{box-shadow:0 0 0 2px rgba(255,255,255,.7)}
.i[disabled]{opacity:.3;cursor:default;background:rgba(255,255,255,.08)}
.i svg{width:18px;height:18px}
#sw{display:none;align-items:center;gap:4px}
#sw.on{display:inline-flex}
#hb svg{width:16px;height:16px}
#hb{gap:8px;margin:4px}
#hb[aria-expanded=true]{background:rgba(255,255,255,.16)}
#h{display:none;box-sizing:border-box;margin:4px 4px 12px;padding:4px 0}
#h.on{display:block}
.hs{padding:12px 0;border-top:1px solid rgba(255,255,255,.08)}
.hs:first-child{border-top:0}
.hh{display:flex;align-items:baseline;justify-content:space-between;gap:12px;font-weight:600;font-size:.9375rem}
.hh .cs{flex:none;margin:0;font-weight:500}
.hs.cur .hh>span:first-child{color:rgb(var(--acc))}
.bar{height:4px;margin-top:8px;border-radius:2px;background:rgba(255,255,255,.1);overflow:hidden}
.bar i{display:block;height:100%;background:rgb(var(--acc))}
.he{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.ep{all:unset;box-sizing:border-box;min-height:32px;padding:0 10px;display:inline-flex;align-items:center;border-radius:8px;font-size:.8125rem;
  cursor:pointer;background:rgba(255,255,255,.06);transition:background-color .15s ease}
.ep:hover{background:rgba(255,255,255,.14)}
.ep:focus-visible{box-shadow:0 0 0 2px rgba(255,255,255,.7)}
.ep b{font-weight:600;margin-right:6px}
.b:focus-visible{box-shadow:0 0 0 2px #0c0c0c,0 0 0 4px rgb(var(--acc))}
#r{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap}
#w{gap:8px;margin:4px}
#w[hidden]{display:none}
#w svg{width:16px;height:16px}
@media (max-width:640px){.h{font-size:1rem}.rw{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (prefers-reduced-motion:reduce){#p,.rc,.b,.i,.ep{transition:none}}
</style></head><body>
<div id="c" role="region" aria-label="Wie geht es weiter" aria-live="polite"></div>
<div id="r"><div id="p"><div class="h"><span id="t"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></div>
<select id="s" aria-label="Staffel wählen"></select></div>
<span id="sw"><button class="i" id="pv" aria-label="Vorherige Staffel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button><button class="i" id="nv"
 aria-label="Nächste Staffel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"
 stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></span>
<button class="b p" id="w" hidden><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg><span id="wt"></span></button>
<button class="b" id="hb" aria-expanded="false" aria-controls="h"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>Verlauf</button></div>
<div id="h" role="region" aria-label="Verlauf"></div>
<script>
(function(){
  var p=document.getElementById("p"),s=document.getElementById("s"),current=0;
  function esc(x){return String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
  s.addEventListener("change",function(){var id=+s.value;if(id&&id!==current)window.webview.send("pick",{id:id})});
  window.webview.on("seasons",function(d){
    hb.setAttribute("aria-expanded","false");h.className="";
    if(!d||!d.seasons){p.className="";document.getElementById("sw").className="";return}
    current=d.current;
    var cur=d.seasons.filter(function(x){return x.id===d.current})[0]||d.seasons[0];
    document.getElementById("t").textContent=cur.title;
    var i=d.seasons.indexOf(cur),pv=document.getElementById("pv"),nv=document.getElementById("nv");
    pv.disabled=i<=0;nv.disabled=i>=d.seasons.length-1;
    pv.onclick=function(){if(i>0)window.webview.send("pick",{id:d.seasons[i-1].id})};
    nv.onclick=function(){if(i<d.seasons.length-1)window.webview.send("pick",{id:d.seasons[i+1].id})};
    document.getElementById("sw").className="on";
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
    var c=d.rgb,l=(.299*c[0]+.587*c[1]+.114*c[2])/255;
    document.documentElement.style.setProperty("--acc",c.join(" "));
    document.documentElement.style.setProperty("--on",l>.6?"#000":"#fff");
  });
  // History: what you watched of this series, season by season. Click an episode to watch it again.
  var hb=document.getElementById("hb"),h=document.getElementById("h");
  function pad(n){return(n<10?"0":"")+n}
  function when(t){var d=new Date(t*1000),n=new Date(),y=new Date(n.getFullYear(),n.getMonth(),n.getDate()-1),
    hm=pad(d.getHours())+":"+pad(d.getMinutes());
    if(d.toDateString()===n.toDateString())return "heute "+hm;
    if(d.toDateString()===y.toDateString())return "gestern "+hm;
    return d.getDate()+"."+(d.getMonth()+1)+"."+(d.getFullYear()!==n.getFullYear()?d.getFullYear():"")}
  hb.addEventListener("click",function(){
    var open=hb.getAttribute("aria-expanded")!=="true";
    hb.setAttribute("aria-expanded",open);h.className=open?"on":"";
    if(open){h.innerHTML='<div class="cs">Lädt…</div>';window.webview.send("history",{})}
  });
  window.webview.on("history",function(d){
    if(hb.getAttribute("aria-expanded")!=="true")return;
    if(!d||!d.seasons.length){h.innerHTML='<div class="cs">Von dieser Serie hast du noch nichts geschaut.</div>';return}
    h.innerHTML=d.seasons.map(function(x){
      var tot=x.total||0,w=x.done&&tot?tot:x.watched,pct=tot?Math.min(100,Math.round(w*100/tot)):0;
      return '<div class="hs'+(x.id===d.current?" cur":"")+'"><div class="hh"><span>'+esc(x.title)+'</span><span class="cs">'+
        (x.done?"Fertig · ":"")+w+(tot?" von "+tot:"")+' gesehen</span></div>'+
        (tot?'<div class="bar"><i style="width:'+pct+'%"></i></div>':"")+
        (x.eps.length?'<div class="he">'+x.eps.slice(0,12).map(function(e){
          return '<button class="ep" data-id="'+x.id+'" data-ep="'+e.e+'" aria-label="Folge '+e.e+' nochmal ansehen"><b>Folge '+e.e+'</b>'+when(e.t)+'</button>'}).join("")+'</div>'
        :'<div class="cs" style="margin-top:8px">Stand laut AniList, einzelne Folgen merkt sich die Extension ab jetzt.</div>')+'</div>'}).join("");
    Array.prototype.forEach.call(h.querySelectorAll(".ep"),function(b){b.onclick=function(){
      window.webview.send("play",{id:+b.getAttribute("data-id"),episode:+b.getAttribute("data-ep")})}});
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

        // ---- History: every episode you watched (80 % seen, like Seanime counts it), newest last.
        // Kept by the plugin itself, so it also knows episodes AniList hasn't counted.
        const HISTORY_KEY = "ui:history"
        function history() {
            try { return $storage.get(HISTORY_KEY) || [] } catch (e) { return [] }
        }
        function remember(id, episode) {
            if (!id || !episode) return
            const h = history().filter((x) => !(x.m === id && x.e === episode))
            h.push({ m: id, e: episode, t: Math.floor(Date.now() / 1000) })
            $storage.set(HISTORY_KEY, h.slice(-1000))
            listTime = 0
        }
        function watchedUpTo(id) {
            const entry = listEntryOf(id)
            let n = (entry && entry.progress) || 0
            history().forEach((x) => { if (x.m === id && x.e > n) n = x.e })
            return n
        }

        // The episode to watch next on this page: after the last one you watched, if it is out
        function nextEpisodeOf(id) {
            if (!id) return null
            const entry = listEntryOf(id)
            const media = (entry && entry.media) || ani.get(id, { stale: true }) || {}
            if (media.status === "NOT_YET_RELEASED") return null
            const next = watchedUpTo(id) + 1
            if (media.episodes && next > media.episodes) return null
            if (media.nextAiringEpisode && next >= media.nextAiringEpisode.episode) return null
            return { episode: next }
        }

        // What you watched of this series, season by season: { seasons: [{ id, title, watched,
        // total, eps: [{ e, t }] newest first }] }. Seasons you haven't started are left out.
        function historyFor(id) {
            const s = seasonsFor(id)
            const ids = s ? s.seasons.map((x) => x.id) : [id]
            const h = history()
            const seasons = ids.map((sid) => {
                const entry = listEntryOf(sid)
                const node = ani.get(sid, { stale: true }) || (entry && entry.media) || { id: sid }
                const eps = h.filter((x) => x.m === sid).map((x) => ({ e: x.e, t: x.t })).reverse()
                return {
                    id: sid, title: s ? s.seasons.filter((x) => x.id === sid)[0].title : titleOf(node),
                    watched: watchedUpTo(sid), total: node.episodes || (entry && entry.media && entry.media.episodes) || 0,
                    done: !!entry && entry.status === "COMPLETED", eps: eps,
                }
            }).filter((x) => x.watched > 0 || x.done)
            return { current: id, seasons: seasons }
        }

        // The theme colour (Seanime's own setting or a theme extension), for the buttons
        function sendTheme() {
            ctx.dom.queryOne("body").then((b) => b && b.getComputedStyle("--color-brand-500")).then((v) => {
                const rgb = String(v || "").trim().split(/[\s,]+/).map(Number)
                if (rgb.length === 3 && rgb.every((n) => n >= 0 && n <= 255)) view.channel.send("theme", { rgb: rgb })
            }).catch(() => {})
        }

        ctx.screen.onNavigate((e) => {
            if (pendingPlay && e.pathname !== "/entry") playNow()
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
        // The history panel asks for its list when you open it
        view.channel.on("history", () => {
            let data = null
            try { data = mediaId ? historyFor(mediaId) : null }
            catch (e) { console.warn("anime-ui: could not build the history", e) }
            view.channel.send("history", data)
        })
        view.channel.on("play", (e) => {
            const id = e && parseInt(String(e.id), 10), ep = e && parseInt(String(e.episode), 10)
            if (id && ep) play(id, ep)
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
        // A dark screen with a spinner hides the detour, until the video loads (at most 8 s): one
        // attribute on <body>, drawn by the plugin's style sheet (see STYLE). No iframe, so it is
        // there at once; an earlier floating webview loaded too late to hide anything.
        let coverToken = 0
        function showCover() {
            const token = ++coverToken
            ctx.setTimeout(() => { if (coverToken === token) hideCover() }, 8000)
            return ctx.dom.queryOne("body").then((b) => { if (b && coverToken === token) b.setAttribute("data-anime-ui-loading", "1") })
        }
        function hideCover() {
            coverToken++
            ctx.dom.queryOne("body").then((b) => { if (b) b.removeAttribute("data-anime-ui-loading") }).catch(() => {})
        }

        let pendingPlay = null
        function play(id, episode) {
            const q = { id: String(id), tab: "onlinestream", episode: String(episode) }
            pendingPlay = q
            let went = false
            const go = () => {
                if (went || pendingPlay !== q) return
                went = true
                ctx.screen.navigateTo("/entry", {})
                // If Seanime doesn't go home by itself, open the episode anyway
                ctx.setTimeout(() => { if (pendingPlay === q) playNow() }, 1500)
            }
            // Leave the page only once the dark screen is up (or after 300 ms anyway)
            showCover().then(go, go)
            ctx.setTimeout(go, 300)
        }
        function playNow() {
            const q = pendingPlay
            pendingPlay = null
            if (q) ctx.screen.navigateTo("/entry", q)
        }

        // In the "Folgen" tab only the episode grid, without Seanime's big episode carousel above it.
        // Plain CSS on Seanime's own class names, put on the page once (again after a reload).
        const STYLE = "[data-anime-entry-page-plugin-episode-tab-view] .UI-Carousel__root{display:none}" +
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
                showCard({ kind: "next", id: next.id, title: titleOf(next), cover: next.cover || "", seconds: 10 })
                return
            }
            const items = recommendations(media.id)
            if (items.length) showCard({ kind: "recs", items: items, seconds: 20 })
        }

        try {
            vc.addEventListener("video-ended", () => {
                try { onEnded() } catch (e) { console.warn("staffelwahl: end of episode", e) }
            })
            // 80 % seen: into the history
            vc.addEventListener("video-completed", () => {
                try {
                    const info = JSON.parse(JSON.stringify(vc.getCurrentPlaybackInfo() || null))
                    const ep = info && info.episode
                    if (info && info.media && ep) remember(info.media.id, ep.progressNumber || ep.episodeNumber)
                }
                catch (e) { console.warn("anime-ui: could not save the history", e) }
            })
            vc.addEventListener("video-loaded", () => {
                hideCover()
                playing = true
                view.channel.send("next", null)
            })
            vc.addEventListener("video-terminated", () => {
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
        ctx.screen.loadCurrent()

        // Your whole list with all relations in one request, at most once a day and a little after
        // the start, so the home page can put the seasons of every series together
        ctx.setTimeout(() => {
            try { ani.warm() } catch (e) { console.warn("anime-ui: could not load your list", e) }
        }, 20000)
    })
}
