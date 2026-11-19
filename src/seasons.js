/// <reference path="./plugin.d.ts" />
/// <reference path="./app.d.ts" />

// Staffelwahl (test build)
//
// One "Staffel 2 ▾" picker right above the episode list of an anime page. It lives in Seanime's own
// plugin slot "before-anime-entry-episode-list": Seanime draws the slot itself on every anime page,
// so nothing is pushed into the page and the picker can't go missing when Seanime rebuilds it.
// The seasons come from the AniList PREQUEL/SEQUEL relations (shared cache in anilist.js).
// Picking a season opens its page. Your lists are not touched.

function init() {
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

        // Status and watched episodes per anime id, from Seanime's copy of your AniList list
        function listEntries() {
            const map = {}
            try {
                const col = JSON.parse(JSON.stringify($anilist.getAnimeCollection(false)))
                ;((col && col.MediaListCollection && col.MediaListCollection.lists) || []).forEach((list) => {
                    ;((list && list.entries) || []).forEach((e) => {
                        if (e && e.media && e.media.id) map[e.media.id] = { status: e.status, progress: e.progress || 0 }
                    })
                })
            }
            catch (e) {
                console.warn("staffelwahl: could not read your list", e)
            }
            return map
        }

        function titleOf(n) {
            const t = n.title || {}
            return t.english || t.romaji || t.native || ("#" + n.id)
        }

        function progressOf(n, entry) {
            if (!entry) return ""
            if (entry.status === "COMPLETED") return "✓"
            if (entry.progress > 0) return entry.progress + "/" + (n.episodes || "?")
            return ""
        }

        // { current, seasons: [{ id, label, title, progress }] }, or null when there is nothing to pick
        function seasonsFor(mediaId) {
            const seasons = franchise(mediaId).filter((n) => SEASON_FORMATS[n.format] || n.id === mediaId)
            if (seasons.length < 2 || !seasons.some((n) => n.id === mediaId)) return null
            const entries = listEntries()
            let number = 0
            return {
                current: mediaId,
                seasons: seasons.map((n) => ({
                    id: n.id,
                    // A movie or OVA page that is part of the chain keeps its own entry, without a number
                    label: SEASON_FORMATS[n.format] ? "Staffel " + (++number) : (n.format || "Extra"),
                    title: titleOf(n),
                    progress: progressOf(n, entries[n.id]),
                })),
            }
        }

        // ---- The picker
        const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;color:#fff;color-scheme:dark;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
#p{display:none;position:relative;width:max-content;max-width:calc(100% - 8px);margin:4px;padding:6px 12px;
  border-radius:12px;transition:background-color .15s ease}
#p.on{display:block}
#p:hover{background:rgba(255,255,255,.06)}
#p:focus-within{background:rgba(255,255,255,.06);box-shadow:0 0 0 2px rgba(255,255,255,.55)}
.h{display:flex;align-items:center;gap:8px;font-size:1.5rem;font-weight:600;line-height:1.3;white-space:nowrap}
.h svg{flex:none;width:20px;height:20px;opacity:.75}
.m{margin-top:2px;font-size:.875rem;color:rgba(255,255,255,.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:16px;border:0}
option{background:#171717;color:#fff}
@media (max-width:640px){.h{font-size:1.25rem}}
@media (prefers-reduced-motion:reduce){#p{transition:none}}
</style></head><body>
<div id="p"><div class="h"><span id="t"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></div>
<div class="m" id="m"></div><select id="s" aria-label="Staffel wählen"></select></div>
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
    document.getElementById("m").textContent=cur.title+(cur.progress?" · "+cur.progress:"");
    s.innerHTML=d.seasons.map(function(x){
      return '<option value="'+x.id+'"'+(x.id===d.current?" selected":"")+">"+
        esc(x.label+" · "+x.title+(x.progress?" · "+x.progress:""))+"</option>"}).join("");
    p.className="on";
  });
  window.webview.send("ready",{});
})();
</script></body></html>`

        const view = ctx.newWebview({ slot: "before-anime-entry-episode-list", fullWidth: true, autoHeight: true })
        view.setContent(() => HTML)

        let mediaId = 0
        function push() {
            let data = null
            try { data = mediaId ? seasonsFor(mediaId) : null }
            catch (e) { console.warn("staffelwahl: could not load the seasons", e) }
            view.channel.send("seasons", data)
        }

        ctx.screen.onNavigate((e) => {
            const id = e.pathname === "/entry" ? parseInt(String((e.searchParams || {}).id || ""), 10) || 0 : 0
            if (id === mediaId) return
            mediaId = id
            if (id) push()
        })
        // A new picker (page opened, Seanime reloaded) asks for its seasons
        view.channel.on("ready", push)
        view.channel.on("pick", (e) => {
            const id = e && parseInt(String(e.id), 10)
            if (id && id !== mediaId) ctx.screen.navigateTo("/entry", { id: String(id) })
        })
        ctx.screen.loadCurrent()
    })
}
