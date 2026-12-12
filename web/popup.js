const SITE ="https://site.api.espn.com/apis";
const WEB = "https://site.web.api.espn.com/apis/common/v3";
const main = document.getElementById("main");
const cache = new Map();

async function getJSON(url) {
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ESPN returned ${res.status} for this request.`);
  const data = await res.json();
  cache.set(url, data);
  return data;
}
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const loading = msg => { main.innerHTML = `<p class="status">${esc(msg)}</p>`; };
const failed = e => `<p class="status err">Couldn't load data: ${esc(e.message)} Check your internet connection and try again.</p>`;
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, "");

const STANDINGS = `${SITE}/v2/sports/basketball/nba/standings`;
const ALL_PLAYERS = `${WEB}/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&limit=1000&sort=offensive.avgPoints:desc`;
const stat = (e, n) => e.stats.find(s => s.name === n || s.type === n.toLowerCase());
const bySeed = conf => [...conf.standings.entries].sort((a, b) => stat(a, "playoffSeed").value - stat(b, "playoffSeed").value);
const ordinal = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");

/* ---------- Navigation ---------- */
// The four tabs are top-level views. Team and player pages open from lists on top of them,
// so a trail of where the viewer came from powers the Back button.
const TABS = ["scores", "standings", "myteam", "leaders"];
const views = { scores: showScores, standings: showStandings, myteam: showMyTeam, leaders: showLeaders, team: showTeam, player: showPlayer, game: showGame };
let here = ["scores"];
let trail = [];
// Each page has its own address (#/game/…), and its state sits in the browser's history. So a refresh
// stays on the page, the browser's own Back works, and a link to a page can be shared.
history.scrollRestoration = "manual";
const hashOf = ([view, arg]) => view === "scores" ? location.pathname + location.search : `#/${view}${arg ? `/${arg}` : ""}`;
const stateNow = () => ({ here: here.slice(0, 2), trail, y: scrollY });
let saveTimer = null, restoring = false;
function savePlace() {
  clearTimeout(saveTimer);
  if (!restoring) try { history.replaceState(stateNow(), ""); } catch {}
  saveChoices();
}
addEventListener("scroll", () => { clearTimeout(saveTimer); saveTimer = setTimeout(savePlace, 250); }, { passive: true });
addEventListener("pagehide", savePlace);
function go(view, arg) {
  // Remember how far down the page was, so Back returns to the same spot.
  savePlace();
  const from = [here[0], here[1], scrollY];
  const same = view === here[0] && arg === here[1];
  trail = TABS.includes(view) ? [] : same ? trail : [...trail, from];
  here = [view, arg];
  try { history[same ? "replaceState" : "pushState"]({ here, trail, y: 0 }, "", hashOf(here)); } catch {}
  render();
}
function back() { history.back(); }
addEventListener("popstate", e => { openPlace(e.state); });
function placeFromAddress() {
  const [, view, arg] = /^#\/(\w+)(?:\/(\d+))?$/.exec(location.hash) || [];
  if (TABS.includes(view)) return [view];
  return arg && Object.hasOwn(views, view || "") ? [view, arg] : null;
}
function openPlace(state) {
  clearTimeout(saveTimer);
  if (state?.here && Object.hasOwn(views, state.here[0])) {
    here = state.here; trail = state.trail || [];
    return render(state.y || 0);
  }
  // Opened from a link: put Scores behind the page, so Back has somewhere to go.
  const place = placeFromAddress() || ["scores"];
  here = ["scores"]; trail = [];
  if (TABS.includes(place[0])) { here = place; history.replaceState(stateNow(), "", hashOf(here)); return render(); }
  history.replaceState(stateNow(), "", hashOf(here));
  go(...place);
}
// Choices within pages (the day on Scores, the open tab on Standings…) last until the browser tab closes.
function saveChoices() {
  const day = scoreDate.getTime() === nbaToday().getTime() ? null : scoreDate.getTime();
  try { sessionStorage.setItem("choices", JSON.stringify({ day, standingsPane, leaderSort, myTeamId, teamSort, teamPane, schedMonth })); } catch {}
}
function loadChoices() {
  try {
    const c = JSON.parse(sessionStorage.getItem("choices"));
    if (!c) return;
    if (c.day) scoreDate = new Date(c.day);
    ({ standingsPane, leaderSort, myTeamId, teamSort, teamPane, schedMonth } = c);
  } catch {}
}
let restoreRun = 0;
function render(y = 0) {
  const [view, arg] = here;
  const tab = TABS.includes(view) ? view : trail[0]?.[0];
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === tab));
  clearTimeout(gameTimer);
  scrollTo(0, 0);
  views[view](arg);
  // Pages fill in after their data arrives (usually from cache), so keep trying until the page is
  // tall enough to scroll that far, for up to 3 seconds, unless the viewer scrolls first.
  const run = ++restoreRun;
  restoring = !!y;
  if (!y) return;
  const until = Date.now() + 5000;
  const step = () => {
    if (run !== restoreRun) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    scrollTo(0, Math.min(y, max));
    if (max < y && Date.now() < until) setTimeout(step, 30); else restoring = false;
  };
  setTimeout(step, 0);
}
for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) addEventListener(ev, () => { restoreRun++; restoring = false; }, { passive: true });
// The name in the corner always leads to today's games.
document.querySelector(".brand").onclick = () => { scoreDate = nbaToday(); go("scores"); };
const backBtn = () => trail.length ? `<button class="btn back" data-back>&larr; Back</button>` : "";
// Anything marked data-player / data-team / data-game opens that page: whole table rows and cards as well as buttons.
// The innermost link wins, so a player name inside a game card opens the player, not the game.
function wireLinks(root) {
  for (const kind of ["player", "team", "game"]) {
    root.querySelectorAll(`[data-${kind}]`).forEach(el => {
      el.onclick = e => { e.stopPropagation(); go(kind, el.dataset[kind]); };
      if (el.tagName !== "BUTTON") {
        el.tabIndex = 0;
        el.onkeydown = e => { if (e.key === "Enter" && e.target === el) go(kind, el.dataset[kind]); };
      }
    });
  }
  root.querySelectorAll("[data-back]").forEach(b => b.onclick = back);
}
document.querySelectorAll("nav button").forEach(b => b.addEventListener("click", () => go(b.dataset.tab)));

// Header button: Auto (follow the system) → Light → Dark. theme.js applies the saved choice on load.
const THEMES = {
  auto: ["Theme: auto", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" class="fill"/></svg>'],
  light: ["Theme: light", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>'],
  dark: ["Theme: dark", '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>'],
};
function setTheme(t) {
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { t === "auto" ? localStorage.removeItem("theme") : localStorage.setItem("theme", t); } catch {}
  const btn = document.getElementById("themeBtn");
  if (btn) { btn.innerHTML = THEMES[t][1]; btn.title = THEMES[t][0]; btn.setAttribute("aria-label", THEMES[t][0]); }
}
setTheme(document.documentElement.dataset.theme || "auto");
document.getElementById("themeBtn")?.addEventListener("click", () => {
  const order = ["auto", "light", "dark"];
  setTheme(order[(order.indexOf(document.documentElement.dataset.theme || "auto") + 1) % 3]);
});

/* ---------- Scores ---------- */
// NBA schedules run on US Eastern dates, so "today" follows New York (rolling over at 6am, after late games end), not the viewer's clock.
const nbaToday = () => { const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() - 6 * 3600000)).split("-"); return new Date(y, m - 1, d, 12); };
let scoreDate = nbaToday();
async function showScores() {
  const local = new Date(scoreDate.getTime() - scoreDate.getTimezoneOffset() * 60000);
  main.innerHTML = `
    <div class="toolbar">
      <h2>Scores</h2>
      <button class="btn" id="prev" aria-label="Previous day">&larr;</button>
      <input type="date" id="day" value="${local.toISOString().slice(0, 10)}">
      <button class="btn" id="next" aria-label="Next day">&rarr;</button>
      <button class="btn" id="today">Today</button>
    </div>
    <div id="games"><p class="status">Loading games…</p></div>`;
  const shift = n => { scoreDate = new Date(scoreDate.getTime() + n * 86400000); showScores(); };
  document.getElementById("prev").onclick = () => shift(-1);
  document.getElementById("next").onclick = () => shift(1);
  document.getElementById("today").onclick = () => { scoreDate = nbaToday(); showScores(); };
  document.getElementById("day").onchange = e => { const [y, m, d] = e.target.value.split("-"); scoreDate = new Date(y, m - 1, d, 12); showScores(); };

  const box = document.getElementById("games");
  try {
    const dayKey = local.toISOString().slice(0, 10).replace(/-/g, "");
    cache.delete(`${SITE}/site/v2/sports/basketball/nba/scoreboard?dates=${dayKey}`); // scores change, always refetch
    const [data, favs] = await Promise.all([getJSON(`${SITE}/site/v2/sports/basketball/nba/scoreboard?dates=${dayKey}`), favStore.get()]);
    if (!data.events?.length) { box.innerHTML = `<p class="status">No NBA games on this day.</p>`; return; }
    // Games of the teams in My Team come first, in the order the teams were picked; the rest keep ESPN's order.
    const rankOf = ev => { const r = ev.competitions[0].competitors.map(c => favs.indexOf(c.team.id)).filter(i => i >= 0); return r.length ? Math.min(...r) : Infinity; };
    const events = data.events.map((ev, i) => [ev, rankOf(ev), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    box.innerHTML = `<div class="games">${events.map(([ev, rank]) => gameCard(ev, rank < Infinity)).join("")}</div>`;
    wireLinks(box);
  } catch (e) { box.innerHTML = failed(e); }
}
function gameCard(ev, mine = false) {
  const comp = ev.competitions[0];
  const st = ev.status.type;
  const teams = [...comp.competitors].sort((a, b) => (a.homeAway === "away" ? -1 : 1));
  const done = st.state === "post";
  const scores = teams.map(t => +t.score);
  const stateLabel = st.state === "in" ? `<span class="live">${esc(st.shortDetail)}</span>` : `<span class="gs-chip">${esc(st.state === "pre" ? new Date(ev.date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : st.shortDetail)}</span>`;
  // Each team line carries a bar in the team's colour, like a broadcast score bug; the winner gets a marker.
  const lines = teams.map((t, i) => {
    const lost = done && scores[i] < scores[1 - i], won = done && scores[i] > scores[1 - i];
    return `<div class="team-line${lost ? " lost" : ""}" style="--ink:${teamInk(t.team)}">
      <img src="${esc(t.team.logo)}" alt="" loading="lazy">
      <div class="team-name">${esc(t.team.shortDisplayName)}<small>${esc(t.records?.[0]?.summary || "")}</small></div>
      <div class="score">${st.state === "pre" ? "" : esc(t.score)}${won ? `<i class="won" aria-label="Winner"></i>` : ""}</div>
    </div>`;
  }).join("");
  const leaders = teams.map(t => {
    const cat = t.leaders?.find(l => l.name === "points" || l.name === "pointsPerGame");
    const l = cat?.leaders?.[0];
    if (!l) return "";
    const unit = cat.name === "points" ? "PTS" : "PPG";
    return `<div>${esc(t.team.abbreviation)}: <button class="row-link" data-player="${esc(l.athlete.id)}">${esc(l.athlete.displayName)}</button> ${esc(l.displayValue)} ${unit}</div>`;
  }).join("");
  return `<article class="game${st.state === "in" ? " is-live" : ""}${mine ? " mine" : ""}" data-game="${esc(ev.id)}" tabindex="0">
    <div class="game-state"><span>${stateLabel}${gameTag(noteOf(ev)) ? ` <span class="pill tag">${esc(gameTag(noteOf(ev)))}</span>` : ""}${mine ? ` <span class="mine-tag">★ My Team</span>` : ""}</span><span>${esc(comp.broadcasts?.[0]?.names?.[0] || "")}</span></div>
    ${lines}
    ${leaders ? `<div class="game-leaders">${leaders}</div>` : ""}
  </article>`;
}

/* ---------- Standings ---------- */
/* ---------- Standings: League · NBA Cup · Playoffs ---------- */
let standingsPane = "league";
// A whole month of games in one request (the scoreboard accepts YYYYMM).
const monthBoard = ym => getJSON(`${SITE}/site/v2/sports/basketball/nba/scoreboard?dates=${ym}&limit=500`).catch(() => ({ events: [] }));
const noteOf = ev => ev.competitions?.[0]?.notes?.[0]?.headline || "";
// Short label for special games, shown as a tag on score cards and schedules.
function gameTag(h) {
  if (!h) return "";
  if (h === "NBA Cup - Group Play") return "NBA Cup";
  if (/NBA Cup - Quarterfinal/.test(h)) return "Cup quarterfinal";
  if (/NBA Cup - Semifinal/.test(h)) return "Cup semifinal";
  if (/NBA Cup Championship/.test(h)) return "Cup final";
  if (/Play-In/.test(h)) return "Play-in";
  const m = h.match(/^(East|West|NBA) (1st Round|Semifinals|Finals) - Game (\d+)/);
  if (m) return `${m[1] === "NBA" ? "" : m[1] + " "}${{ "1st Round": "R1", Semifinals: "semis", Finals: "finals" }[m[2]]} · G${m[3]}`.replace(/^ /, "");
  return h.replace(/^NBA /, "");
}

// Every team's colour (dark enough for white text), for the bars in standings, brackets and leaders.
// Kept here because ESPN's teams list doesn't always allow the website to read it.
const TEAM_INK = { 1:"c8102e",2:"008348",17:"000000",30:"008ca8",4:"ce1141",5:"860038",6:"0064b1",7:"0e2240",8:"1d428a",9:"1d428a",10:"ce0e2d",11:"0c2340",12:"12173f",13:"552583",29:"5d76a9",14:"98002e",15:"00471b",16:"266092",3:"0a2240",18:"1d428a",25:"007ac1",19:"0150b5",20:"1d428a",21:"29127a",22:"e03a3e",23:"5a2d81",24:"000000",28:"d91244",26:"4e008e",27:"e31837" };
const inkById = Object.fromEntries(Object.entries(TEAM_INK).map(([k, v]) => [k, "#" + v]));
const inkOf = id => inkById[id] || "var(--line)";

async function showStandings() {
  loading("Loading standings…");
  try {
    const data = await getJSON(STANDINGS);
    main.innerHTML = `
      <div class="toolbar"><h2>Standings</h2><span class="muted">${esc(data.children[0].standings.seasonDisplayName)}</span></div>
      <div class="seg" role="tablist">${[["league", "League"], ["cup", "NBA Cup"], ["playoffs", "Playoffs"]].map(([k, n]) =>
        `<button role="tab" data-spane="${k}" aria-selected="${k === standingsPane}">${n}</button>`).join("")}</div>
      <div id="stPane"></div>`;
    const pane = document.getElementById("stPane");
    main.querySelectorAll("[data-spane]").forEach(b => b.onclick = () => {
      standingsPane = b.dataset.spane;
      main.querySelectorAll("[data-spane]").forEach(x => x.setAttribute("aria-selected", x === b));
      drawStandingsPane(pane, data);
    });
    drawStandingsPane(pane, data);
  } catch (e) { main.innerHTML = failed(e); }
}

function drawStandingsPane(pane, data) {
  if (standingsPane === "cup") return drawCup(pane, data);
  if (standingsPane === "playoffs") return drawPlayoffs(pane, data);
  pane.innerHTML = `
    <div class="conf-grid">${data.children.map(confTable).join("")}</div>
    <p class="legend key"><span class="k-po">1–6 Playoffs</span><span class="k-pi">7–10 Play-in</span></p>`;
  wireLinks(pane);
}

const confOf = (data, id) => data.children.find(c => c.standings.entries.some(e => e.team.id === id))?.abbreviation || "";
const logoOf = t => t?.logos?.[0]?.href || t?.logo || "";

/* NBA Cup: group tables worked out from the Cup games themselves (ESPN labels Cup games but not their group),
   then the knockout bracket. Teams that meet in group play are in the same group. */
async function drawCup(pane, data) {
  pane.innerHTML = `<p class="status">Loading the NBA Cup…</p>`;
  const year = data.children[0].standings.season - 1;
  const boards = await Promise.all(["10", "11", "12"].map(m => monthBoard(`${year}${m}`)));
  if (standingsPane !== "cup") return;
  const events = boards.flatMap(b => b.events || []);
  const groupGames = events.filter(ev => noteOf(ev) === "NBA Cup - Group Play");
  if (!groupGames.length) { pane.innerHTML = `<p class="status">The NBA Cup schedule isn't out yet.</p>`; return; }

  const parent = {}, teams = {}, rec = {};
  const find = x => parent[x] === x ? x : (parent[x] = find(parent[x]));
  for (const ev of groupGames) {
    const cs = ev.competitions[0].competitors;
    for (const c of cs) { parent[c.team.id] ??= c.team.id; teams[c.team.id] = c.team; rec[c.team.id] ??= { w: 0, l: 0, pf: 0, pa: 0 }; }
    parent[find(cs[0].team.id)] = find(cs[1].team.id);
    if (ev.status.type.state !== "post") continue;
    for (const c of cs) {
      const o = cs.find(x => x !== c), r = rec[c.team.id];
      c.winner ? r.w++ : r.l++;
      r.pf += +c.score || 0; r.pa += +o.score || 0;
    }
  }
  const rank = (a, b) => {
    const pct = x => (x.w + x.l ? x.w / (x.w + x.l) : 0);
    return pct(rec[b]) - pct(rec[a]) || (rec[b].pf - rec[b].pa) - (rec[a].pf - rec[a].pa) || rec[b].pf - rec[a].pf;
  };
  const byRoot = {};
  for (const id of Object.keys(parent)) (byRoot[find(id)] ??= []).push(id);
  const groups = Object.values(byRoot).map(ids => ({ conf: confOf(data, ids[0]), ids: ids.sort(rank) }))
    .sort((a, b) => a.conf.localeCompare(b.conf) || [...a.ids].sort().join().localeCompare([...b.ids].sort().join()));
  // Group winners go through, plus the best second-placed team in each conference.
  const wild = {};
  for (const conf of ["East", "West"]) wild[conf] = groups.filter(g => g.conf === conf).map(g => g.ids[1]).filter(Boolean).sort(rank)[0];

  // Knockouts: quarterfinals and semifinals stay within a conference, the final is East vs West.
  const played = groupGames.filter(ev => ev.status.type.state === "post").length;
  const ko = events.filter(ev => /^NBA Cup (- (Quarter|Semi)finals|Championship)/.test(noteOf(ev))).sort((a, b) => new Date(a.date) - new Date(b.date));
  const koStarted = played === groupGames.length || ko.some(ev => ev.status.type.state !== "pre");
  const real = c => c.team?.id && !/TBD/i.test(c.team.abbreviation || "");
  const gameConf = ev => { const c = ev.competitions[0].competitors.find(real); return c ? confOf(data, c.team.id) : null; };
  const split = (list, n) => {
    const out = { West: list.filter(ev => gameConf(ev) === "West"), East: list.filter(ev => gameConf(ev) === "East") };
    const unknown = list.filter(ev => !gameConf(ev));
    for (const k of ["West", "East"]) { while (out[k].length < n && unknown.length) out[k].push(unknown.shift()); while (out[k].length < n) out[k].push(null); }
    return out;
  };
  const koCard = ev => {
    if (!ev) return emptyCard("");
    const cs = ev.competitions[0].competitors, st = ev.status.type;
    const winner = st.state === "post" ? cs.find(c => c.winner) : null;
    return miniCard(cs.map(c => real(c) ? { team: c.team, value: st.state === "pre" ? "" : c.score, won: winner === c, lost: winner && winner !== c } : { label: "TBD" }),
      ev.id, st.state === "pre" ? fmtDay(new Date(ev.date)) : st.state === "in" ? st.shortDetail : "Final");
  };
  const qf = split(ko.filter(ev => /Quarterfinal/.test(noteOf(ev))), 2);
  const sf = split(ko.filter(ev => /Semifinal/.test(noteOf(ev))), 1);
  const final = ko.find(ev => /Championship/.test(noteOf(ev)));
  const side = c => [qf[c].map(koCard), sf[c].map(koCard)];
  const bracket = ko.length ? `
    <h3>Knockout rounds</h3>
    ${mirrorBracket(side("West"), side("East"), ["Quarterfinals", "Semifinals"], koCard(final || null), "Championship", "with-foot cup")}` : "";

  const groupCard = (g, n) => `
    <section class="group">
      <h4>${esc(g.conf)} · Group ${n}</h4>
      <table><tbody>${g.ids.map((id, i) => {
        const r = rec[id], pd = r.pf - r.pa;
        const tag = i === 0 ? `<span class="pill home">Leads</span>` : id === wild[g.conf] ? `<span class="pill">Wild card</span>` : "";
        return `<tr data-team="${esc(id)}" style="--ink:${inkOf(id)}"><td class="rank">${i + 1}</td>
          <td class="left"><div class="who"><img class="logo" src="${esc(logoOf(teams[id]))}" alt=""><span class="hl">${esc(teams[id].abbreviation)}</span> ${tag}</div></td>
          <td><b>${r.w}-${r.l}</b></td><td class="${pd > 0 ? "w" : pd < 0 ? "l" : ""}">${pd > 0 ? "+" : ""}${pd}</td></tr>`;
      }).join("")}</tbody></table>
    </section>`;
  const column = conf => groups.filter(g => g.conf === conf).map((g, i) => groupCard(g, i + 1)).join("");
  const groupHtml = `
    <h3>Group play</h3>
    <div class="facts sched-sum"><span>Games played <b>${played} of ${groupGames.length}</b></span>${ko.length ? `<span>Knockouts start <b>${esc(fmtDay(new Date(ko[0].date)))}</b></span>` : ""}</div>
    <div class="groups"><div class="gcol">${column("West")}</div><div class="gcol">${column("East")}</div></div>
    <p class="legend">Group winners and the best runner-up in each conference advance. Ties split by point differential.</p>`;

  pane.innerHTML = koStarted ? bracket + groupHtml : groupHtml + bracket;
  wireLinks(pane);
}

/* ---------- Mirrored brackets (West on the left, East on the right, final in the middle) ---------- */
// Compact matchup card. sides: [{ team, seed, value, won, lost, label, link }]; foot is an optional small line under it.
function miniCard(sides, gameId, foot) {
  const row = s => s?.team?.id
    ? `<span class="mr2 ${s.won ? "win" : s.lost ? "out" : ""}" style="--ink:${inkOf(s.team.id)}"${s.link ? ` data-team="${esc(s.team.id)}"` : ""}><img src="${esc(logoOf(s.team))}" alt=""><i>${esc(s.seed || "")}</i><span>${esc(s.team.abbreviation)}</span><b>${esc(s.value ?? "")}</b></span>`
    : `<span class="mr2 tbd"><span class="dot"></span><i></i><span>${esc(s?.label || "TBD")}</span><b></b></span>`;
  const title = sides.map(s => s?.team?.displayName || s?.label || "TBD").join(" vs ") + (foot ? ` · ${foot}` : "");
  const tag = gameId ? "button" : "div";
  return `<${tag} class="mini"${gameId ? ` data-game="${esc(gameId)}"` : ""} title="${esc(title)}">${row(sides[0])}${row(sides[1])}${foot !== undefined ? `<small>${esc(foot)}</small>` : ""}</${tag}>`;
}
const emptyCard = foot => miniCard([{ label: "" }, { label: "" }], null, foot);

// rounds: arrays of card HTML, outermost round first. Pairs of cards feed the next round's card.
function bracketSide(rounds, labels, dir) {
  const cols = rounds.map((cards, i) => {
    const last = i === rounds.length - 1;
    const inner = last ? `<div class="slot">${cards[0]}</div>` : (() => {
      const pairs = [];
      for (let j = 0; j < cards.length; j += 2) pairs.push(cards.slice(j, j + 2));
      return pairs.map(p => `<div class="pair${pairs.length === 1 ? " fill" : ""}">${p.join("")}</div>`).join("");
    })();
    return `<div class="bcol ${dir}${i ? " fed" : ""}${last ? " last" : ""}"><h4>${labels[i]}</h4><div class="bgames">${inner}</div></div>`;
  });
  return (dir === "east" ? cols.reverse() : cols).join("");
}
function mirrorBracket(west, east, labels, center, centerLabel, cls = "") {
  // Fixed, card-shaped columns, centred. The outermost round holds the most (seeds, records), so it gets a little more room;
  // with fewer rounds (NBA Cup) the gaps grow instead of the cards.
  const deep = west.length >= 3;
  const [outer, inner, mid, gap] = deep ? [100, 86, 96, 12] : [104, 96, 104, 28];
  const innerCols = Array(west.length - 1).fill(`${inner}px`).join(" ");
  return `<div class="mirror-wrap ${cls}">
    <div class="mirror-head"><span>West</span><span>East</span></div>
    <div class="mirror ${cls}" style="--gap:${gap}px; grid-template-columns: ${outer}px ${innerCols} ${mid}px ${innerCols} ${outer}px">
      ${bracketSide(west, labels, "west")}
      <div class="bcol center"><h4>${centerLabel}</h4><div class="bgames"><div class="slot">${center}</div></div></div>
      ${bracketSide(east, labels, "east")}
    </div>
  </div>`;
}

// Playoff seeds 1–10 from the standings, keyed by team id.
function seedMap(data) {
  const out = {};
  for (const c of data.children) bySeed(c).forEach((e, i) => out[e.team.id] = i + 1);
  return out;
}

/* Playoffs: the real bracket once play-in or playoff games exist, otherwise "if the season ended today". */
/* Playoffs. Both the live bracket and the "if the season ended today" projection are first turned into one model:
   { West: { rounds: [[4 slots], [2], [1]], playIn: [3 slots] }, East: {…}, finals: slot, live }
   where a slot is { sides: [{ team, seed, record, value, won, lost, label, link }], gameId, status, foot } or null.
   The model is then drawn as the whole bracket, or one conference at a time with larger cards. */
let poView = (() => { try { return localStorage.getItem("poView") || "all"; } catch { return "all"; } })();
const R1_LABELS = ["First round", "Semis", "Conf. finals"];

async function drawPlayoffs(pane, data) {
  pane.innerHTML = `<p class="status">Loading the playoffs…</p>`;
  const year = data.children[0].standings.season;
  const boards = await Promise.all(["04", "05", "06"].map(m => monthBoard(`${year}${m}`)));
  if (standingsPane !== "playoffs") return;
  const events = boards.flatMap(b => b.events || []).filter(ev => /(1st Round|Semifinals|Finals|Play-In)/.test(noteOf(ev)) && !/Cup/.test(noteOf(ev)));
  renderPlayoffs(pane, events.length ? liveModel(events, data) : projectionModel(data));
}

function projectionModel(data) {
  const model = { live: false, finals: null };
  for (const c of data.children) {
    const s = bySeed(c);
    const side = i => s[i] ? { team: s[i].team, seed: i + 1, record: stat(s[i], "overall")?.displayValue, link: true } : { label: "TBD" };
    const slot = (sides, foot, status) => ({ sides, foot, status });
    model[c.abbreviation] = {
      rounds: [
        [slot([side(0), { label: "Play-in" }]), slot([side(3), side(4)]), slot([side(2), side(5)]), slot([side(1), { label: "Play-in" }])],
        [null, null], [null],
      ],
      playIn: [slot([side(6), side(7)], "7 vs 8", "Winner is the 7 seed"), slot([side(8), side(9)], "9 vs 10", "Loser is out"),
               slot([{ label: "L of 7/8" }, { label: "W of 9/10" }], "For the 8 seed", "Winner is the 8 seed")],
    };
  }
  return model;
}

function liveModel(events, data) {
  const seeds = seedMap(data);
  const records = {};
  for (const c of data.children) for (const e of c.standings.entries) records[e.team.id] = stat(e, "overall")?.displayValue;
  // One series per round and pair of teams; the latest game carries the series score.
  const series = {};
  for (const ev of [...events].sort((a, b) => new Date(a.date) - new Date(b.date))) {
    const cs = ev.competitions[0].competitors;
    const round = noteOf(ev).replace(/ - Game \d+$/, "");
    const s = series[round + ":" + cs.map(c => c.team.id).sort().join("-")] ??= { round, teams: cs.map(c => c.team), games: [] };
    s.games.push(ev);
  }
  const list = re => Object.values(series).filter(s => re.test(s.round));
  const has = (s, id) => s?.teams.some(t => t.id === id);

  const toSlot = (s, showSeeds, foot) => {
    if (!s) return foot ? { sides: [{ label: "" }, { label: "" }], foot } : null;
    const last = [...s.games].reverse().find(ev => ev.status.type.state !== "pre") || s.games[0];
    const next = s.games.find(ev => ev.status.type.state === "pre");
    const comp = last.competitions[0];
    const playIn = /Play-In/.test(s.round);
    const wins = id => playIn ? (comp.competitors.find(c => c.team.id === id)?.winner ? 1 : 0) : comp.series?.competitors?.find(c => c.id === id)?.wins ?? 0;
    const winner = s.teams.find(t => wins(t.id) === (playIn ? 1 : 4) && (!playIn || last.status.type.state === "post"));
    const value = t => playIn ? (last.status.type.state === "pre" ? "" : comp.competitors.find(c => c.team.id === t.id)?.score) : wins(t.id);
    const live = s.games.find(ev => ev.status.type.state === "in");
    const status = live ? `Live · ${live.status.type.shortDetail}`
      : winner ? (playIn ? `${winner.shortDisplayName} win` : comp.series?.summary || "")
      : next ? `${playIn ? "" : `Game ${s.games.indexOf(next) + 1} · `}${fmtDay(new Date(next.date))} ${fmtTime(new Date(next.date))}`
      : comp.series?.summary || "";
    return {
      sides: s.teams.map(t => ({ team: t, seed: showSeeds ? seeds[t.id] : "", record: records[t.id], value: value(t), won: winner?.id === t.id, lost: winner && winner.id !== t.id })),
      gameId: (live || last).id, status, foot,
    };
  };

  const model = { live: true, r1Started: events.some(ev => /1st Round/.test(noteOf(ev)) && ev.status.type.state !== "pre") };
  for (const c of ["West", "East"]) {
    const r1 = list(new RegExp(`^${c} 1st Round`)), sf = list(new RegExp(`^${c} Semifinals`)), cf = list(new RegExp(`^${c} Finals`));
    // Seed numbers are trusted only if every first-round pair adds up to 9 (1v8, 4v5, 3v6, 2v7).
    const seedOk = r1.length > 0 && r1.every(s => seeds[s.teams[0].id] + seeds[s.teams[1].id] === 9);
    let R1 = [null, null, null, null];
    if (seedOk) {
      const pos = { 1: 0, 8: 0, 4: 1, 5: 1, 3: 2, 6: 2, 2: 3, 7: 3 };
      r1.forEach(s => R1[pos[Math.min(...s.teams.map(t => seeds[t.id]))]] = s);
    } else {
      // Without trustworthy seeds, keep series that feed the same semifinal next to each other.
      const order = [];
      for (const semi of sf) for (const s of r1) if (!order.includes(s) && s.teams.some(t => has(semi, t.id))) order.push(s);
      for (const s of r1) if (!order.includes(s)) order.push(s);
      R1 = [...order, null, null, null, null].slice(0, 4);
    }
    const SF = [0, 1].map(h => sf.find(semi => [R1[h * 2], R1[h * 2 + 1]].some(s => s?.teams.some(t => has(semi, t.id)))) || null);
    sf.forEach(semi => { if (!SF.includes(semi)) { const k = SF.indexOf(null); if (k >= 0) SF[k] = semi; } });
    const playIn = [["7th Place vs 8th Place", "7 vs 8"], ["9th Place vs 10th Place", "9 vs 10"], ["8th Seed Game", "For the 8 seed"]]
      .map(([h, foot]) => toSlot(list(new RegExp(`Play-In - ${c} - ${h}`))[0] || null, false, foot));
    model[c] = { rounds: [R1.map(s => toSlot(s, seedOk)), SF.map(s => toSlot(s, seedOk)), [toSlot(cf[0] || null, seedOk)]], playIn };
  }
  model.finals = toSlot(list(/^NBA Finals/)[0] || null, false);
  return model;
}

const slotMini = sl => sl ? miniCard(sl.sides.map(s => ({ ...s, value: s.value ?? s.record })), sl.gameId, sl.foot) : emptyCard();

// Larger card for the one-conference view: full names, seeds, records and the series status.
function bigCard(sl) {
  if (!sl) sl = { sides: [{ label: "TBD" }, { label: "TBD" }] };
  const row = s => s?.team?.id
    ? `<span class="br ${s.won ? "win" : s.lost ? "out" : ""}" style="--ink:${inkOf(s.team.id)}"${s.link ? ` data-team="${esc(s.team.id)}"` : ""}>
        <img src="${esc(logoOf(s.team))}" alt="">${s.seed ? `<i>${esc(s.seed)}</i>` : ""}
        <span class="bn2">${esc(s.team.shortDisplayName || s.team.displayName)}<small>${esc(s.record || "")}</small></span>
        <b>${esc(s.value ?? "")}</b></span>`
    : `<span class="br tbd"><span class="dot"></span><span class="bn2">${esc(s?.label || "TBD")}</span><b></b></span>`;
  const tag = sl.gameId ? "button" : "div";
  return `<${tag} class="mini big"${sl.gameId ? ` data-game="${esc(sl.gameId)}"` : ""}>
    ${row(sl.sides[0])}${row(sl.sides[1])}
    <small class="bstat">${esc([sl.foot, sl.status].filter(Boolean).join(" · "))}</small>
  </${tag}>`;
}

function renderPlayoffs(pane, model) {
  const views = [["all", "All"], ["West", "West"], ["East", "East"]];
  const head = `
    <div class="po-head">
      <div class="seg sm" role="tablist">${views.map(([k, n]) => `<button role="tab" data-po="${k}" aria-selected="${k === poView}">${n}</button>`).join("")}</div>
      ${model.live ? "" : `<div class="facts"><span><b>If the season ended today</b></span><span>Playoffs start <b>mid-April</b></span></div>`}
    </div>`;
  const playInOpen = !model.live || !model.r1Started;
  let body;
  if (poView === "all") {
    body = `
      ${mirrorBracket(model.West.rounds.map(r => r.map(slotMini)), model.East.rounds.map(r => r.map(slotMini)), R1_LABELS, slotMini(model.finals), "NBA Finals")}
      ${playInBlock(model.West.playIn.map(slotMini), model.East.playIn.map(slotMini), playInOpen)}`;
  } else {
    const c = model[poView], dir = poView === "West" ? "west" : "east";
    body = `
      <div class="mirror-head"><span>${poView === "West" ? "Western Conference" : ""}</span><span>${poView === "East" ? "Eastern Conference" : ""}</span></div>
      <div class="mirror conf-view">${bracketSide(c.rounds.map(r => r.map(bigCard)), R1_LABELS, dir)}</div>
      <details class="playin-wrap"${playInOpen ? " open" : ""}>
        <summary>Play-in tournament</summary>
        <div class="playin-row">${c.playIn.map(bigCard).join("")}</div>
      </details>`;
  }
  pane.innerHTML = `${head}${body}
    ${model.live ? `<p class="legend">Series wins shown. Click a series for its latest game.</p>` : ""}`;
  pane.querySelectorAll("[data-po]").forEach(b => b.onclick = () => {
    poView = b.dataset.po;
    try { localStorage.setItem("poView", poView); } catch {}
    renderPlayoffs(pane, model);
  });
  wireLinks(pane);
}

function playInBlock(west, east, open) {
  return `<details class="playin-wrap"${open ? " open" : ""}>
    <summary>Play-in tournament</summary>
    <div class="playin-grid"><div><h4>West</h4>${west.join("")}</div><div><h4>East</h4>${east.join("")}</div></div>
  </details>`;
}



function confTable(conf) {
  const rows = bySeed(conf);
  return `<section><h3>${esc(conf.name)}</h3><div class="table-wrap"><table>
    <thead><tr><th>#</th><th class="left">Team</th><th>W</th><th>L</th><th>PCT</th><th>GB</th><th>Home</th><th>Road</th><th>L10</th><th>Strk</th><th>Diff</th></tr></thead>
    <tbody>${rows.map((e, i) => {
      const diff = stat(e, "differential")?.value ?? 0;
      const strk = stat(e, "streak")?.displayValue || "";
      return `<tr class="${i === 5 ? "cutoff" : i === 9 ? "cutoff out" : ""}${i < 6 ? " po" : i < 10 ? " pi" : ""}" data-team="${esc(e.team.id)}" style="--ink:${inkOf(e.team.id)}">
        <td class="rank">${i + 1}</td>
        <td><div class="who"><img class="logo" src="${esc(e.team.logos?.[0]?.href)}" alt="" loading="lazy"><span class="hl">${esc(e.team.shortDisplayName)}</span></div></td>
        <td>${esc(stat(e, "wins")?.displayValue)}</td><td>${esc(stat(e, "losses")?.displayValue)}</td>
        <td>${esc(stat(e, "winPercent")?.displayValue)}</td><td>${esc(stat(e, "gamesBehind")?.displayValue)}</td>
        <td>${esc(stat(e, "Home")?.displayValue)}</td><td>${esc(stat(e, "Road")?.displayValue)}</td>
        <td>${esc(stat(e, "Last Ten Games")?.displayValue)}</td>
        <td class="${strk.startsWith("W") ? "w" : "l"}">${esc(strk)}</td>
        <td class="${diff >= 0 ? "w" : "l"}">${diff > 0 ? "+" : ""}${diff.toFixed(1)}</td>
      </tr>`;
    }).join("")}</tbody></table></div></section>`;
}

/* ---------- Leaders ---------- */
const LEADER_CATS = [
  ["offensive.avgPoints", "Points"], ["general.avgRebounds", "Rebounds"], ["offensive.avgAssists", "Assists"],
  ["defensive.avgSteals", "Steals"], ["defensive.avgBlocks", "Blocks"], ["offensive.avgThreePointFieldGoalsMade", "3-pointers made"],
  ["offensive.fieldGoalPct", "Field goal %"], ["offensive.threePointFieldGoalPct", "3-point %"], ["offensive.freeThrowPct", "Free throw %"],
];
const LEADER_COLS = [
  ["general.gamesPlayed", "GP"], ["general.avgMinutes", "MIN"], ["offensive.avgPoints", "PTS"], ["general.avgRebounds", "REB"],
  ["offensive.avgAssists", "AST"], ["defensive.avgSteals", "STL"], ["defensive.avgBlocks", "BLK"], ["offensive.avgTurnovers", "TO"],
  ["offensive.fieldGoalPct", "FG%"], ["offensive.avgThreePointFieldGoalsMade", "3PM"], ["offensive.threePointFieldGoalPct", "3P%"], ["offensive.freeThrowPct", "FT%"],
];
let leaderSort = "offensive.avgPoints";
async function showLeaders() {
  main.innerHTML = `
    <div class="toolbar">
      <h2>League leaders</h2>
      <label for="cat" class="muted">Rank by</label>
      <span class="select"><select id="cat">${LEADER_CATS.map(([k, n]) => `<option value="${k}"${k === leaderSort ? " selected" : ""}>${n}</option>`).join("")}</select></span>
    </div>
    <div id="lt"><p class="status">Loading leaders…</p></div>
    <p class="legend">Qualified players only. Click a column to re-rank.</p>`;
  document.getElementById("cat").onchange = e => { leaderSort = e.target.value; showLeaders(); };
  const box = document.getElementById("lt");
  try {
    const data = await getJSON(`${WEB}/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=true&page=1&limit=50&sort=${leaderSort}:desc`);
    const idx = {};
    data.categories.forEach((c, ci) => c.names.forEach((n, ni) => idx[`${c.name}.${n}`] = [ci, ni]));
    const val = (a, key) => {
      const [ci, ni] = idx[key] || [];
      const cat = a.categories.find(c => c.name === data.categories[ci]?.name);
      return cat?.totals?.[ni] ?? "";
    };
    box.innerHTML = `<div class="table-wrap leaders"><table>
      <thead><tr><th>#</th><th class="left">Player</th><th class="left">Team</th>
        ${LEADER_COLS.map(([k, n]) => `<th class="sortable${k === leaderSort ? " sorted" : ""}" data-k="${k}">${n}</th>`).join("")}</tr></thead>
      <tbody>${data.athletes.map((a, i) => `<tr data-player="${esc(a.athlete.id)}" style="--ink:${inkOf(a.athlete.teamId)}"${i < 3 ? ` class="top3"` : ""}>
        <td class="rank">${i + 1}</td>
        <td><div class="who"><img src="${esc(a.athlete.headshot?.href)}" alt="" loading="lazy"><span class="hl">${esc(a.athlete.displayName)}</span></div></td>
        <td class="left muted">${esc(a.athlete.teamShortName)}</td>
        ${LEADER_COLS.map(([k]) => `<td class="${k === leaderSort ? "col-on" : ""}">${esc(val(a, k))}</td>`).join("")}
      </tr>`).join("")}</tbody></table></div>`;
    box.querySelectorAll("th.sortable").forEach(th => th.onclick = () => { leaderSort = th.dataset.k; showLeaders(); });
    wireLinks(box);
  } catch (e) { box.innerHTML = failed(e); }
}

/* ---------- Game ---------- */
const COMPARE = [
  ["fieldGoalPct", "FG%", true], ["threePointFieldGoalPct", "3P%", true], ["freeThrowPct", "FT%", true],
  ["totalRebounds", "REB"], ["assists", "AST"], ["steals", "STL"], ["blocks", "BLK"],
  ["totalTurnovers", "TO", false, true], ["pointsInPaint", "Paint"], ["fastBreakPoints", "Fast break"],
];
// A team colour dark enough to carry white text: ESPN's main colour, else its alternate, else charcoal.
const luma = h => { const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const teamInk = t => { for (const c of [t.color, t.alternateColor]) if (/^[0-9a-f]{6}$/i.test(c || "") && luma(c) < 0.5) return "#" + c; return "#2b2724"; };
const periodName = i => i < 4 ? String(i + 1) : i === 4 ? "OT" : `${i - 3}OT`;
// Spots on a half court: [across, seen with the basket at the top; out from the baseline], as fractions.
const SPOTS = { 1: [0.42, 0.80], 2: [0.84, 0.60], 3: [0.13, 0.20], 4: [0.80, 0.20], 5: [0.36, 0.41] };
let courtMode = "lineup", shotFilter = "", courtGame = null; // kept while a live game refreshes
let gameTimer = null;

// Highlights of a finished game: a YouTube search for the full recap, and ESPN's short clips. Both open
// on those sites. Website only for now: the Windows app has no way to open outside links yet.
function highlights(data, sides) {
  if (!document.documentElement.classList.contains("web")) return "";
  const day = new Date(data.header.competitions[0].date).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });
  const q = `${sides.map(s => s.t.name || s.t.displayName).join(" vs ")} full game highlights ${day}`;
  const isRecap = v => /game highlights/i.test(v.headline);
  const clips = (data.videos || []).filter(v => /^https:\/\/www\.espn\.com\//.test(v.links?.web?.href || "") && v.thumbnail)
    .sort((a, b) => isRecap(b) - isRecap(a)).slice(0, 12);
  const len = n => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;
  return `
    <section class="hl-box">
      <div class="hl-head">
        <h3>Highlights</h3>
        <a class="yt-btn" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z"/></svg>Full recap on YouTube</a>
      </div>
      ${clips.length ? `<div class="clips">${clips.map(v => `
        <a class="clip" href="${esc(v.links.web.href)}" target="_blank" rel="noopener noreferrer" title="${esc(v.headline)}">
          <span class="clip-img"><img src="${esc(v.thumbnail)}" alt="" loading="lazy">${v.duration ? `<b>${len(v.duration)}</b>` : ""}</span>
          <span class="clip-t">${esc(isRecap(v) ? "Game highlights" : v.headline)}</span></a>`).join("")}</div>
      <p class="hl-src">Clips open on ESPN</p>` : ""}
    </section>`;
}

async function showGame(id) {
  clearTimeout(gameTimer);
  if (!main.querySelector(".game-hero")) loading("Loading game…");
  const url = `${SITE}/site/v2/sports/basketball/nba/summary?event=${id}`;
  cache.delete(url); // live games change every few seconds
  try {
    const data = await getJSON(url);
    if (here[0] !== "game" || here[1] !== id) return; // viewer moved on while this loaded
    const comp = data.header.competitions[0];
    const st = comp.status.type;
    const sides = ["away", "home"].map(ha => {
      const c = comp.competitors.find(x => x.homeAway === ha);
      const box = data.boxscore?.players?.find(p => p.team.id === c.team.id)?.statistics?.[0];
      const teamStats = data.boxscore?.teams?.find(t => t.team.id === c.team.id)?.statistics || [];
      return { ha, c, t: c.team, box, keys: box?.keys || [], athletes: box?.athletes || [], teamStats };
    });

    const live = st.state === "in";
    const lineupLabel = live ? "On court now" : "Starting lineups";
    const heights = st.state === "pre" ? {} : await loadHeights(sides);
    if (here[0] !== "game" || here[1] !== id) return;
    sides.forEach(s => { s.five = st.state === "pre" ? [] : onCourt(s, data.plays || [], live, heights); });
    const hasCourt = sides.every(s => s.five.length === 5);

    const shots = readShots(data.plays || [], sides), fts = readFreeThrows(data.plays || [], sides);
    if (courtGame !== id) { courtGame = id; courtMode = "lineup"; shotFilter = ""; }
    const stateText = live ? `<span class="live">${esc(st.shortDetail)}</span>` : esc(st.state === "pre" ? new Date(data.header.competitions[0].date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : st.shortDetail);
    const inks = sides.map(s => teamInk(s.t));
    const lines = sides.map(s => s.c.linescores || []);
    const periods = Math.max(...lines.map(l => l.length));
    main.innerHTML = `
      <div class="toolbar">${backBtn()}</div>
      <section class="game-hero" style="--away:${inks[0]};--home:${inks[1]}">
        ${sides.map((s, i) => `
          <button class="gh-team ${i ? "right" : ""}" data-team="${esc(s.t.id)}">
            <img src="${esc(s.t.logos?.[0]?.href)}" alt="">
            <span class="gh-name">${esc(s.t.name || s.t.displayName)}<small>${s.c.record?.[0]?.displayValue ? `${esc(s.c.record[0].displayValue)} · ` : ""}${s.ha === "home" ? "Home" : "Away"}</small></span>
          </button>
          ${i === 0 ? `<div class="gh-score">
            <div class="gh-nums"><span class="${st.state === "post" && !s.c.winner ? "dim" : ""}">${st.state === "pre" ? "" : esc(s.c.score)}</span><span class="gh-dash">${st.state === "pre" ? "vs" : "–"}</span><span class="${st.state === "post" && !sides[1].c.winner ? "dim" : ""}">${st.state === "pre" ? "" : esc(sides[1].c.score)}</span></div>
            <div class="gh-state">${stateText}</div>
          </div>` : ""}`).join("")}
      </section>

      ${periods ? `<div class="table-wrap flat"><table class="linescore">
        <thead><tr><th></th>${lines[0].map((_, i) => `<th>${periodName(i)}</th>`).join("")}<th>T</th></tr></thead>
        <tbody>${sides.map((s, i) => `<tr><td><i style="background:${inks[i]}"></i>${esc(s.t.abbreviation)}</td>${Array.from({ length: periods }, (_, p) => `<td>${esc(lines[i][p]?.displayValue ?? "")}</td>`).join("")}<td class="tot">${esc(s.c.score)}</td></tr>`).join("")}</tbody>
      </table></div>` : ""}

      ${st.completed ? highlights(data, sides) : ""}

      ${st.state !== "pre" && sides[0].teamStats.length ? `
        <h3>Team stats</h3>
        <section class="compare" style="--away:${inks[0]};--home:${inks[1]}">${COMPARE.map(([key, label, pct, lowerIsBetter]) => compareRow(sides, key, label, pct, lowerIsBetter)).join("")}</section>` : ""}

      ${hasCourt || shots.length ? courtSection(sides, shots, fts, inks, hasCourt, lineupLabel) : st.state === "pre" ? `<p class="status">Lineups at tip-off.</p>` : ""}

      ${sides[0].athletes.length ? `
        <h3>Box score</h3>
        ${sides.map((s, i) => boxScore(s, live, inks[i])).join("")}` : ""}`;
    wireLinks(main);
    wireCourt(sides, shots, fts, inks);
    // Live games refresh every 30 seconds, but not under an open player card or the player list.
    const refresh = () => {
      if (here[0] !== "game" || here[1] !== id) return;
      if (main.querySelector(".court.peek, #shotWho:focus")) { gameTimer = setTimeout(refresh, 2000); return; }
      showGame(id);
    };
    if (live) gameTimer = setTimeout(refresh, 30000);
  } catch (e) { main.innerHTML = `<div class="toolbar">${backBtn()}</div>${failed(e)}`; wireLinks(main); }
}

// During a live game ESPN flags the five on court as "active". If that flag isn't usable,
// start from the starters and replay every substitution ("X enters the game for Y").
function onCourt(side, plays, live, heights) {
  const byId = Object.fromEntries(side.athletes.map(a => [a.athlete.id, a]));
  const active = side.athletes.filter(a => a.active);
  if (live && active.length === 5) return assignSlots(active, side.keys, heights);
  let five = side.athletes.filter(a => a.starter).map(a => a.athlete.id);
  if (live) {
    for (const p of plays) {
      if (p.team?.id !== side.t.id || !/substitution/i.test(p.type?.text || "")) continue;
      const [inId, outId] = (p.participants || []).map(x => x.athlete?.id);
      if (!inId || five.includes(inId)) continue;
      const i = five.indexOf(outId);
      if (i >= 0) five[i] = inId; else if (five.length < 5) five.push(inId);
    }
  }
  return assignSlots(five.map(id => byId[id]).filter(Boolean), side.keys, heights);
}

// Heights in inches for the starters. ESPN's box score only says G, F or C, which is too coarse to
// tell who plays center (it lists Wembanyama as F). Anyone since traded isn't on the roster, so ask for him alone.
async function loadHeights(sides) {
  const heights = {};
  await Promise.all(sides.map(async s => {
    const roster = await getJSON(`${SITE}/site/v2/sports/basketball/nba/teams/${s.t.id}/roster`).catch(() => null);
    for (const p of roster?.athletes || []) heights[p.id] = p.height;
    await Promise.all(s.athletes.filter(a => (a.starter || a.active) && !heights[a.athlete.id]).map(async a => {
      const bio = await getJSON(`${WEB}/sports/basketball/nba/athletes/${a.athlete.id}`).catch(() => null);
      const [, ft, inch] = /(\d+)'\s*(\d+)/.exec(bio?.athlete?.displayHeight || "") || [];
      if (ft) heights[a.athlete.id] = ft * 12 + +inch;
    }));
  }));
  return heights;
}

// Put the five on 1–5 spots: the guard with the most assists runs the point, then the biggest
// player is the center and the rest line up by size. Size is height, nudged by the listed position.
function assignSlots(players, keys, heights) {
  const pos = a => a.athlete.position?.abbreviation || "";
  const ast = a => +(a.stats?.[keys.indexOf("assists")] || 0);
  const size = a => {
    const p = pos(a), usual = /C/.test(p) ? 83 : /F/.test(p) ? 80 : 76;
    return (heights[a.athlete.id] || usual) + (p === "C" ? 4 : /C/.test(p) ? 2 : /F/.test(p) ? 1 : -2);
  };
  const left = [...players].sort((a, b) => size(b) - size(a) || ast(a) - ast(b));
  const guards = left.filter(a => /G/.test(pos(a)));
  const point = (guards.length ? guards : left.slice(1)).reduce((m, a) => !m || ast(a) >= ast(m) ? a : m, null);
  const bigs = left.filter(a => a !== point);
  return [...bigs.map((a, i) => ({ a, slot: 5 - i })), ...(point ? [{ a: point, slot: 1 }] : [])];
}

function compareRow(sides, key, label, pct, lowerIsBetter) {
  const vals = sides.map(s => s.teamStats.find(x => x.name === key));
  if (!vals[0] || !vals[1]) return "";
  const [a, b] = vals.map(v => parseFloat(v.displayValue) || 0);
  const total = a + b || 1;
  const better = a === b ? -1 : (a > b) !== !!lowerIsBetter ? 0 : 1;
  const shown = vals.map(v => v.displayValue + (pct ? "%" : ""));
  return `<div class="cmp">
    <span class="cv ${better === 0 ? "win" : ""}">${esc(shown[0])}</span>
    <div class="cbar left"><i style="width:${(a / total * 100).toFixed(1)}%" class="${better === 0 ? "win" : ""}"></i></div>
    <span class="cl">${esc(label)}</span>
    <div class="cbar"><i style="width:${(b / total * 100).toFixed(1)}%" class="${better === 1 ? "win" : ""}"></i></div>
    <span class="cv ${better === 1 ? "win" : ""}">${esc(shown[1])}</span>
  </div>`;
}

// Box score, one table per team: starters, then the bench. Team highs in points, rebounds and
// assists are bold; during a live game a dot marks the five on court.
const BOX = [["minutes", "MIN"], ["points", "PTS"], ["rebounds", "REB"], ["assists", "AST"], ["steals", "STL"], ["blocks", "BLK"],
  ["fieldGoalsMade-fieldGoalsAttempted", "FG"], ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "3PT"],
  ["freeThrowsMade-freeThrowsAttempted", "FT"], ["turnovers", "TO"], ["plusMinus", "+/-"]];
function boxScore(s, live, ink) {
  const onIds = new Set(live ? s.five.map(o => o.a.athlete.id) : []);
  const col = BOX.map(([key]) => s.keys.indexOf(key));
  const played = s.athletes.filter(a => a.stats?.length && !a.didNotPlay);
  const high = Object.fromEntries(["points", "rebounds", "assists"].map(key => {
    const i = s.keys.indexOf(key);
    return [key, Math.max(0, ...played.map(a => +a.stats[i] || 0))];
  }));
  const cell = (a, j) => {
    const v = a.stats[col[j]] ?? "";
    const key = BOX[j][0];
    const top = high[key] && +v === high[key];
    return top ? `<td class="top" title="Team high"><b>${esc(v)}</b></td>` : `<td>${esc(v)}</td>`;
  };
  const row = a => `<tr data-player="${esc(a.athlete.id)}">
      <td class="pl"><img src="${esc(a.athlete.headshot?.href)}" alt="" loading="lazy"><span class="hl">${onIds.has(a.athlete.id) ? `<span class="oc-dot" title="On court"></span>` : ""}${esc(a.athlete.shortName || a.athlete.displayName)}</span><small>${esc(a.athlete.position?.abbreviation || "")}</small></td>
      ${a.didNotPlay || !a.stats?.length ? `<td colspan="${BOX.length}" class="dnp-row">DNP${a.reason ? ` · ${esc(a.reason.toLowerCase())}` : ""}</td>` : BOX.map((_, j) => cell(a, j)).join("")}
    </tr>`;
  const group = (label, list) => list.length ? `<tr class="grp"><td colspan="${BOX.length + 1}">${label}</td></tr>${list.map(row).join("")}` : "";
  return `<div class="box" style="--ink:${ink}">
    <button class="box-head" data-team="${esc(s.t.id)}"><img src="${esc(s.t.logos?.[0]?.href)}" alt="">${esc(s.t.displayName)}</button>
    <div class="table-wrap flat"><table>
      <thead><tr><th class="left">Player</th>${BOX.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead>
      <tbody>${group("Starters", s.athletes.filter(a => a.starter))}${group("Bench", s.athletes.filter(a => !a.starter))}</tbody>
    </table></div>
  </div>`;
}

/* ---------- Court: starters, and where every shot came from ---------- */
// The court lies on its side, 94 x 50 ft drawn at 10 units a foot: away team at the left basket, home at
// the right. Narrow screens get the same drawing turned upright, and player pages get half of it.
// A half-court spot (fractions, as in SPOTS) to a point on the full court.
const courtXY = (side, across, out) => {
  const d = Math.max(10, Math.min(930, out * 470)), l = Math.max(10, Math.min(490, across * 500));
  return side === 0 ? [d, 500 - l] : [940 - d, l];
};
const isFreeThrow = p => /free throw/i.test(p.type?.text || "");
// ESPN gives each shot in feet from the basket: x 0–50 across (rim at 25), y out from the rim.
// Missed end-of-quarter heaves are left out, as in the official box score.
function readShots(plays, sides) {
  return plays.filter(p => p.shootingPlay && !isFreeThrow(p) && !(/heave/i.test(p.type?.text || "") && !p.scoringPlay) && p.coordinate && Math.abs(p.coordinate.x) < 100 && Math.abs(p.coordinate.y) < 100).map(p => {
    const side = sides.findIndex(s => s.t.id === p.team?.id);
    const [x, y] = courtXY(side, p.coordinate.x / 50, (p.coordinate.y + 5.25) / 47);
    const three = p.pointsAttempted === 3 || /three point/i.test(p.text || "");
    return { side, x, y, made: !!p.scoringPlay, three, zone: zoneOf(side === 0 ? x : 940 - x, y, three), who: p.participants?.[0]?.athlete?.id, text: p.text || "", when: `${p.period?.number > 4 ? periodName(p.period.number - 1) : `Q${p.period?.number}`} ${p.clock?.displayValue || ""}` };
  }).filter(s => s.side >= 0);
}
// Free throws have no spot on the floor, so they're only counted.
const readFreeThrows = (plays, sides) => plays.filter(isFreeThrow).map(p => ({ side: sides.findIndex(s => s.t.id === p.team?.id), made: !!p.scoringPlay, who: p.participants?.[0]?.athlete?.id })).filter(s => s.side >= 0);

// Hot zones: rings around the rim cut into wedges 18 and 54 degrees off the straight-on line.
// Each has the league's FG% there, counted from 127 games in November and December 2026.
const RIM = [52.5, 250], ARC = 237.5, FAR = 309;
const polar = (rad, deg) => [RIM[0] + rad * Math.cos(deg * Math.PI / 180), RIM[1] + rad * Math.sin(deg * Math.PI / 180)];
function zoneOf(x, y, three) {
  const dx = x - RIM[0], dy = y - RIM[1], rad = Math.hypot(dx, dy), deg = Math.atan2(dy, dx) * 180 / Math.PI;
  const off = Math.abs(deg), wedge = off <= 18 ? "C" : `${off <= 54 ? "W" : "S"}${deg < 0 ? "a" : "b"}`;
  if (three) return rad > FAR ? "deep" : `3${wedge}`;
  return rad <= 40 ? "rim" : (dx > 0 ? rad <= 80 : Math.abs(dy) <= 80) ? "near" : `2${wedge}`;
}
// name: [league FG%, outline on the left half, where its label sits]
const ZONES = (() => {
  const P = (rad, deg) => polar(rad, deg).map(n => n.toFixed(1)).join(" ");
  const band = (r1, r2, d1, d2) => `M${P(r2, d1)}A${r2} ${r2} 0 0 1 ${P(r2, d2)}L${P(r1, d2)}A${r1} ${r1} 0 0 0 ${P(r1, d1)}Z`;
  const z = {
    rim: [66.4, "M12.5 250A40 40 0 1 1 92.5 250A40 40 0 1 1 12.5 250Z", [52.5, 250]],
    near: [44.5, "M0 170H52.5A80 80 0 0 1 52.5 330H0ZM12.5 250A40 40 0 1 0 92.5 250A40 40 0 1 0 12.5 250Z", [114, 250]],
    "2C": [45.1, band(80, ARC, -18, 18), [212, 250]],
    "3C": [33.7, band(ARC, FAR, -18, 18), [326, 250]],
    deep: [28.9, `M${P(FAR, -54).split(" ")[0]} 0H470V500H${P(FAR, 54).split(" ")[0]}A${FAR} ${FAR} 0 0 0 ${P(FAR, -54)}Z`, [387, 250]],
  };
  for (const [k, sign] of [["a", -1], ["b", 1]]) {
    const at = (x, y) => [x, 250 + sign * (250 - y)], wedge = (r1, r2) => sign < 0 ? band(r1, r2, -54, -18) : band(r1, r2, 18, 54);
    const edge = sign < 0 ? 0 : 500, line = sign < 0 ? 30 : 470, top = 250 + sign * 80, cw = sign < 0 ? 1 : 0;
    z["2W" + k] = [42.4, wedge(80, ARC), at(192, 152)];
    z["3W" + k] = [35.6, wedge(ARC, FAR), at(275, 86)];
    z["2S" + k] = [40.3, `M0 ${line}H140A${ARC} ${ARC} 0 0 ${cw} ${P(ARC, sign * 54)}L${P(80, sign * 54)}A80 80 0 0 ${1 - cw} 52.5 ${top}H0Z`, at(85, 100)];
    z["3S" + k] = [36.5, `M0 ${edge}H${P(FAR, sign * 54).split(" ")[0]}L${P(ARC, sign * 54)}A${ARC} ${ARC} 0 0 ${1 - cw} 140 ${line}H0Z`, at(160, 24)];
  }
  return z;
})();
// Dark floor, one colour a team: near black 15 points under the league's average there, bright 15 over.
const DIM = [38, 42, 54], css = c => `rgb(${c.map(Math.round).join(" ")})`;
// The team's colour lifted until it glows on the dark floor; black teams get silver.
function glow(ink) {
  const c = [1, 3, 5].map(i => parseInt(ink.slice(i, i + 2), 16) / 255), hi = Math.max(...c), lo = Math.min(...c);
  if (hi - lo < .08) return [186, 194, 210];
  const pure = c.map(v => (v - lo) / (hi - lo)), light = v => .2126 * v[0] + .7152 * v[1] + .0722 * v[2];
  const base = pure.map(v => .06 + v * .9), at = light(base);
  const out = at > .5 ? base.map(v => v * .5 / at) : base.map(v => v + (1 - v) * Math.max(0, (.38 - at) / (1 - at)));
  return out.map(v => v * 255);
}
function heat(diff, ink) {
  const t = Math.max(0, Math.min(1, (diff + 15) / 30)), to = glow(ink), c = DIM.map((m, i) => m + (to[i] - m) * t);
  return { fill: css(c), light: (.2126 * c[0] + .7152 * c[1] + .0722 * c[2]) / 255 > .56 };
}
const madeOf = list => `${list.filter(s => s.made).length}/${list.length}`;
// Every area on a side with shots is filled in; one nobody shot from reads 0/0.
function paintZones(court, list, inks) {
  court.querySelectorAll("[data-z]").forEach(el => {
    const [side, key] = el.dataset.z.split("|"), used = list.some(s => s.side === +side);
    const here = list.filter(s => s.side === +side && s.zone === key), pct = here.filter(s => s.made).length / here.length * 100;
    const { fill, light } = here.length ? heat(pct - ZONES[key][0], inks[side]) : { fill: "#1d2028", light: false };
    if (el.tagName === "path") { el.style.display = used ? "" : "none"; el.style.fill = fill; return; }
    el.hidden = !used;
    el.classList.toggle("on-light", light);
    el.classList.toggle("none", !here.length);
    el.innerHTML = here.length ? `<b>${Math.round(pct)}%</b>${madeOf(here)}` : "0/0";
  });
}
// layout: "wide" (full court), "upright" (full court for phones) or "half" (one basket, at the bottom)
function courtSvg(shots, layout) {
  const half = `
    <rect x="0" y="170" width="190" height="160" class="paint"/><path d="M0 170H190V330H0"/>
    <path d="M190 190A60 60 0 0 1 190 310"/><path d="M190 190A60 60 0 0 0 190 310" stroke-dasharray="9 9" class="dash"/>
    <path d="M0 30H140A237.5 237.5 0 0 1 140 470H0"/>
    <path d="M40 210H52.5A40 40 0 0 1 52.5 290H40" class="ra"/>
    <path d="M40 220V280" class="board"/><circle cx="52.5" cy="250" r="8" class="rim"/>`;
  const [box, turn] = { wide: ["0 0 940 500", ""], upright: ["0 0 500 940", "translate(500 0) rotate(90)"], half: ["0 0 500 470", "translate(0 470) rotate(-90)"] }[layout];
  const X = "M-5.5 -5.5L5.5 5.5M-5.5 5.5L5.5 -5.5";
  return `<svg class="${layout}" viewBox="${box}" aria-hidden="true"><g transform="${turn}">
    <g class="zones">${(layout === "half" ? [0] : [0, 1]).map(i => `<g${i ? ` transform="translate(940 0) scale(-1 1)"` : ""}>${Object.entries(ZONES).map(([z, [, path]]) => path ? `<path d="${path}" data-z="${i}|${z}" fill-rule="evenodd"/>` : "").join("")}</g>`).join("")}</g>
    <g class="lines"><rect x="2" y="2" width="936" height="496" class="edge"/><path d="M470 0V500"/>
      <circle cx="470" cy="250" r="60"/><circle cx="470" cy="250" r="20"/>
      <g>${half}</g><g transform="translate(940 0) scale(-1 1)">${half}</g></g>
    <g class="shots">${shots.map((s, i) => `<g class="shot ${s.made ? "made" : "miss"} s${s.side}" data-shot="${i}" transform="translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})"><circle r="13" class="hit"/>${s.made ? `<circle r="7.5"/>` : `<path d="${X}"/>`}</g>`).join("")}</g>
  </g></svg>`;
}
const zoneLabels = sides => sides.map(i => Object.entries(ZONES).map(([z, [, , [x, y]]]) => `<span class="zone" data-z="${i}|${z}" style="--x:${((i ? 940 - x : x) / 9.4).toFixed(1)}%;--y:${y / 5}%;--hx:${y / 5}%;--hy:${(100 - x / 4.7).toFixed(1)}%" hidden></span>`).join("")).join("");
// Single shots or hot zones: the viewer's pick, remembered for game and player pages alike.
let shotView = (() => { try { return localStorage.getItem("shotView") === "zones" ? "zones" : "marks"; } catch { return "marks"; } })();
// Single shots can be narrowed to the makes or the misses, also remembered.
let shotShow = (() => { try { const v = localStorage.getItem("shotShow"); return ["made", "miss"].includes(v) ? v : "all"; } catch { return "all"; } })();
const viewSeg = () => `<div class="seg show-pick"${shotView === "marks" ? "" : " hidden"}>${[["all", "All"], ["made", "Made"], ["miss", "Missed"]].map(([k, l]) => `<button data-show="${k}" aria-selected="${k === shotShow}">${l}</button>`).join("")}</div><div class="seg view-pick"><button data-view="marks" aria-selected="${shotView === "marks"}">Shots</button><button data-view="zones" aria-selected="${shotView === "zones"}">Hot zones</button></div>`;
const shotKey = inks => `<div class="court-key"><span class="k-marks"><svg viewBox="-9 -9 18 18" class="k-made"><circle r="7"/></svg>Made<svg viewBox="-9 -9 18 18" class="k-miss"><path d="M-5.5 -5.5L5.5 5.5M-5.5 5.5L5.5 -5.5"/></svg>Missed</span><span class="k-zones">FG% vs league average <b>−15</b>${inks.map(c => `<i style="background:linear-gradient(90deg, ${css(DIM)}, ${css(glow(c))})"></i>`).join("")}<b>+15</b></span></div>`;
function wireView(root, court) {
  root.querySelectorAll("button[data-view]").forEach(b => b.onclick = () => {
    shotView = court.dataset.view = b.dataset.view;
    try { localStorage.setItem("shotView", shotView); } catch {}
    root.querySelectorAll("button[data-view]").forEach(x => x.setAttribute("aria-selected", x === b));
    root.querySelector(".show-pick").hidden = shotView !== "marks";
  });
  root.querySelectorAll("button[data-show]").forEach(b => b.onclick = () => {
    shotShow = court.dataset.show = b.dataset.show;
    try { localStorage.setItem("shotShow", shotShow); } catch {}
    root.querySelectorAll("button[data-show]").forEach(x => x.setAttribute("aria-selected", x === b));
  });
}
// Pointing at (or tapping) a shot: what it was and when.
function wireDots(court, shots, card, place = () => {}) {
  court.querySelectorAll("[data-shot]").forEach(d => {
    const s = shots[d.dataset.shot];
    const open = () => {
      if (court.dataset.mode !== "shots") return;
      place(s);
      card.innerHTML = `<small>${esc(s.when)}</small>${esc(s.text)}`;
      card.hidden = false;
    };
    d.onpointerenter = open;
    d.onclick = open;
    d.onpointerleave = e => { if (e.pointerType === "mouse") card.hidden = true; };
  });
}
function courtSection(sides, shots, fts, inks, hasCourt, label) {
  const mode = !hasCourt || (courtMode === "shots" && shots.length) ? "shots" : "lineup";
  const shooters = sides.map((s, i) => s.athletes.filter(a => [...shots, ...fts].some(x => x.side === i && x.who === a.athlete.id)));
  return `
    <section class="court-box" data-mode="${mode}">
    <div class="court-bar">
      <div class="seg">${hasCourt ? `<button data-court="lineup" aria-selected="${mode === "lineup"}">${label}</button>` : ""}${shots.length ? `<button data-court="shots" aria-selected="${mode === "shots"}">Shot chart</button>` : ""}</div>
      <div class="shot-tools">${viewSeg()}
        <span class="select"><select id="shotWho" aria-label="Whose shots"><option value="">All players</option>${sides.map((s, i) => `<optgroup label="${esc(s.t.displayName)}">${shooters[i].map(a => `<option value="${esc(a.athlete.id)}"${a.athlete.id === shotFilter ? " selected" : ""}>${esc(a.athlete.displayName)}</option>`).join("")}</optgroup>`).join("")}</select></span></div>
    </div>
    <div class="court" data-mode="${mode}" data-view="${shotView}" data-show="${shotShow}" style="--away:${inks[0]};--home:${inks[1]}">
      ${courtSvg(shots, "wide")}${courtSvg(shots, "upright")}${zoneLabels([0, 1])}
      ${sides.map((s, i) => s.five.map(({ a, slot }) => {
        const [x, y] = courtXY(i, ...SPOTS[slot]);
        return `<button class="on-court" data-player="${esc(a.athlete.id)}" style="--x:${(x / 9.4).toFixed(1)}%;--y:${(y / 5).toFixed(1)}%;--ring:${inks[i]}">
          <img src="${esc(a.athlete.headshot?.href)}" alt=""><span>${esc(a.athlete.shortName || a.athlete.displayName)}${a.stats?.length ? ` <b>${esc(a.stats[s.keys.indexOf("points")])}</b>` : ""}</span></button>`;
      }).join("")).join("")}
      <div class="court-card" hidden></div>
    </div>
    <div class="court-sum">${sides.map((s, i) => `<span><i style="background:${inks[i]}"></i><b>${esc(s.t.abbreviation)}</b><em></em></span>`).join("")}${shotKey(inks)}</div>
    </section>`;
}
function wireCourt(sides, shots, fts, inks) {
  const box = main.querySelector(".court-box");
  if (!box) return;
  const court = box.querySelector(".court"), card = box.querySelector(".court-card"), pick = document.getElementById("shotWho");
  const dots = [...court.querySelectorAll("[data-shot]")];
  wireView(box, court);
  // Show one player's shots, or everyone's, and count them under the court.
  const show = who => {
    const mine = list => list.filter(s => !who || s.who === who);
    court.classList.toggle("many", !who);
    for (const d of dots) d.classList.toggle("off", !!who && shots[d.dataset.shot].who !== who);
    box.querySelectorAll(".court-sum > span").forEach((el, i) => {
      const fg = mine(shots).filter(s => s.side === i), ft = mine(fts).filter(s => s.side === i);
      el.hidden = box.querySelectorAll(".k-zones i")[i].hidden = !fg.length && !ft.length;
      el.querySelector("em").textContent = `FG ${madeOf(fg)} · 3PT ${madeOf(fg.filter(s => s.three))} · FT ${madeOf(ft)}`;
    });
    paintZones(court, mine(shots), inks);
  };
  const hide = () => { card.hidden = true; card.removeAttribute("style"); court.classList.remove("peek"); show(shotFilter); };
  box.querySelectorAll("[data-court]").forEach(b => b.onclick = () => {
    courtMode = box.dataset.mode = court.dataset.mode = b.dataset.court;
    box.querySelectorAll("[data-court]").forEach(x => x.setAttribute("aria-selected", x === b));
    hide();
  });
  if (pick) pick.onchange = () => { shotFilter = pick.value; pick.blur(); hide(); };
  // Resting on a starter (or holding a finger on him) fills a ring round his photo, then his frame grows
  // into a card: his line for the game and his own shots. It stays while the pointer is on him or the card.
  let timer, opened = null;
  const close = () => { clearTimeout(timer); opened = null; court.querySelectorAll(".holding").forEach(e => e.classList.remove("holding")); if (court.classList.contains("peek")) hide(); };
  const leave = () => { clearTimeout(timer); court.querySelectorAll(".holding").forEach(e => e.classList.remove("holding")); if (opened) timer = setTimeout(close, 150); };
  court.querySelectorAll(".on-court").forEach(el => {
    const i = sides.findIndex(s => s.athletes.some(a => a.athlete.id === el.dataset.player));
    const a = sides[i].athletes.find(a => a.athlete.id === el.dataset.player);
    const val = key => a.stats?.[sides[i].keys.indexOf(key)] ?? "–";
    const open = () => {
      const his = shots.filter(s => s.side === i && s.who === a.athlete.id).map(s => i ? { ...s, side: 0, x: 940 - s.x, y: 500 - s.y } : s);
      el.classList.remove("holding");
      opened = el;
      card.className = "court-card player-card";
      card.style.setProperty("--ink", i ? "var(--home)" : "var(--away)");
      card.innerHTML = `<div class="cc-head"><img src="${esc(a.athlete.headshot?.href)}" alt=""><h4>${esc(a.athlete.displayName)}<small>${esc([a.athlete.position?.displayName, `${val("minutes")} min`].filter(Boolean).join(" · "))}</small></h4></div>
        <div class="cc-big">${[["points", "PTS"], ["rebounds", "REB"], ["assists", "AST"], ["steals", "STL"], ["blocks", "BLK"]].map(([k, l]) => `<span><b>${esc(val(k))}</b>${l}</span>`).join("")}</div>
        <div class="cc-more"><div class="cc-row">${BOX.slice(6).map(([k, l]) => `<span>${l} <b>${esc(val(k))}</b></span>`).join("")}</div>${his.length ? `<div class="cc-court">${courtSvg(his, "half")}</div>` : ""}</div>`;
      card.hidden = false;
      // Centred on him, kept inside the court, and growing out of the spot he stands on.
      const w = card.offsetWidth, h = card.offsetHeight, fit = (at, size, room) => Math.max(size / 2 + 8, Math.min(room - size / 2 - 8, at));
      const x = fit(el.offsetLeft, w, court.clientWidth), y = fit(el.offsetTop, h, court.clientHeight);
      card.style.left = `${x}px`; card.style.top = `${y}px`;
      card.style.transformOrigin = `${el.offsetLeft - x + w / 2}px ${el.offsetTop - y + h / 2}px`;
      court.classList.add("peek");
    };
    const hold = () => { clearTimeout(timer); if (opened === el) return; if (opened) close(); el.classList.add("holding"); timer = setTimeout(open, 600); };
    let held = false;
    el.onpointerenter = e => { if (e.pointerType === "mouse") hold(); };
    el.onpointerleave = e => { if (e.pointerType === "mouse") leave(); };
    el.onpointerdown = e => { if (e.pointerType === "mouse") return; held = false; hold(); };
    el.onpointerup = el.onpointercancel = e => { if (e.pointerType === "mouse") return; if (opened === el) held = e.type === "pointerup"; else leave(); };
    el.oncontextmenu = e => { if (opened === el || el.classList.contains("holding")) e.preventDefault(); };
    // Letting go after a hold shouldn't also open his page; a plain click or tap still does.
    el.addEventListener("click", e => { clearTimeout(timer); if (held) { held = false; e.stopImmediatePropagation(); } }, true);
    el.onfocus = () => { if (el.matches(":focus-visible")) open(); };
    el.onblur = () => { if (opened === el) close(); };
  });
  card.onpointerenter = () => { if (opened) clearTimeout(timer); };
  card.onpointerleave = e => { if (opened && e.pointerType === "mouse") leave(); };
  card.onclick = () => { if (opened) go("player", opened.dataset.player); };
  box.onpointerdown = e => { if (opened && !card.contains(e.target) && !opened.contains(e.target)) close(); };
  wireDots(court, shots, card, s => {
    card.className = `court-card shot-card ${s.side ? "on-away" : "on-home"}`;
    card.style.setProperty("--ink", s.side ? "var(--home)" : "var(--away)");
  });
  show(shotFilter);
}

/* ---------- Shot chart on player pages ---------- */
// Built from the play-by-play of his recent games; only his own shots are kept from each.
const playerGames = new Map(); // "player|game" -> { shots, fts }
let playerSpan = 5;
async function gameShots(player, game) {
  const key = `${player}|${game}`;
  if (!playerGames.has(key)) {
    const res = await fetch(`${SITE}/site/v2/sports/basketball/nba/summary?event=${game}`);
    if (!res.ok) throw new Error(`ESPN returned ${res.status}`);
    const plays = ((await res.json()).plays || []).filter(p => p.participants?.[0]?.athlete?.id === player);
    const sides = [{ t: { id: plays[0]?.team?.id } }];
    playerGames.set(key, { shots: readShots(plays, sides), fts: readFreeThrows(plays, sides) });
  }
  return playerGames.get(key);
}
async function playerShots(id, box, ink) {
  const log = await getJSON(`${WEB}/sports/basketball/nba/athletes/${id}/gamelog`).catch(() => null);
  const games = [...new Set((log?.seasonTypes || []).filter(t => !/preseason/i.test(t.displayName)).flatMap(t => t.categories || []).filter(c => c.type === "event").flatMap(c => c.events || []).map(e => e.eventId))]
    .sort((a, b) => new Date(log.events[b]?.gameDate || 0) - new Date(log.events[a]?.gameDate || 0));
  if (!games.length || !box.isConnected) return;
  const spans = [5, 10].filter(n => n < games.length);
  const draw = async () => {
    const span = playerSpan && playerSpan < games.length ? playerSpan : 0, list = span ? games.slice(0, span) : games;
    box.innerHTML = `<h3>Shot chart</h3>
      <div class="court-bar"><div class="seg">${spans.map(n => `<button data-span="${n}" aria-selected="${n === span}">Last ${n}</button>`).join("")}<button data-span="0" aria-selected="${!span}">Season</button></div><div class="shot-tools">${viewSeg()}</div></div>
      <div class="p-shots"><p class="status">Loading shots…</p></div>`;
    box.querySelectorAll("[data-span]").forEach(b => b.onclick = () => { playerSpan = +b.dataset.span; draw(); });
    const body = box.querySelector(".p-shots"), got = [];
    let next = 0, done = 0, missed = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < list.length && body.isConnected) {
        const game = list[next++];
        try { got.push({ ...await gameShots(id, game), day: `${fmtDay(new Date(log.events[game]?.gameDate))} ${log.events[game]?.atVs || "vs"} ${log.events[game]?.opponent?.abbreviation || ""}` }); } catch { missed++; }
        if (body.isConnected) body.firstElementChild.textContent = `Loading shots… ${++done} of ${list.length} games`;
      }
    }));
    if (!body.isConnected) return;
    const shots = got.flatMap(g => g.shots.map(s => ({ ...s, when: `${g.day} · ${s.when}` }))), fts = got.flatMap(g => g.fts);
    if (!shots.length) { body.innerHTML = `<p class="status">${missed ? "Couldn't load his shots. Try again later." : "No shots in these games."}</p>`; return; }
    const rows = [["At the rim", s => s.zone === "rim", 66.4], ["Close, to 8 ft", s => s.zone === "near", 44.5], ["Mid-range", s => s.zone[0] === "2", 42.5], ["3-pointers", s => s.three, 35.5]];
    const row = (name, l, avg) => { const p = l.length ? l.filter(s => s.made).length / l.length * 100 : null; return `<tr><td class="left">${name}</td><td>${madeOf(l)}</td><td class="pct">${p === null ? "–" : `${p.toFixed(1)}%`}</td><td class="${p === null || avg === null ? "" : p >= avg ? "w" : "l"}">${p === null || avg === null ? "" : `${p >= avg ? "+" : "−"}${Math.abs(p - avg).toFixed(1)}`}</td></tr>`; };
    body.innerHTML = `
      <div><div class="court half many" data-mode="shots" data-view="${shotView}" data-show="${shotShow}" style="--away:${ink}">${courtSvg(shots, "half")}${zoneLabels([0])}<div class="court-card shot-card" hidden></div></div>${shotKey([ink])}</div>
      <div class="table-wrap flat"><table><thead><tr><th class="left">${list.length} game${list.length > 1 ? "s" : ""}</th><th>FG</th><th>FG%</th><th title="Compared with the league's average">vs avg</th></tr></thead>
        <tbody>${rows.map(([n, f, avg]) => row(n, shots.filter(f), avg)).join("")}${row("All shots", shots, 46.1)}${row("Free throws", fts, null)}</tbody></table>${missed ? `<p class="legend">${missed} game${missed > 1 ? "s" : ""} couldn't be loaded.</p>` : ""}</div>`;
    const court = body.querySelector(".court");
    paintZones(court, shots, [ink]);
    wireView(box, court);
    wireDots(court, shots, court.querySelector(".court-card"));
  };
  draw();
}

/* ---------- My Team ---------- */
// Favourite teams live in Chrome's synced extension storage, so they follow the viewer to other computers.
// Opened as a plain web page (no extension APIs), this browser's local storage stands in.
const favStore = {
  async get() {
    try {
      if (globalThis.chrome?.storage?.sync) return (await chrome.storage.sync.get("favTeams")).favTeams || [];
      return JSON.parse(localStorage.getItem("favTeams") || "[]");
    } catch { return []; }
  },
  async set(ids) {
    try {
      if (globalThis.chrome?.storage?.sync) await chrome.storage.sync.set({ favTeams: ids });
      else localStorage.setItem("favTeams", JSON.stringify(ids));
    } catch {}
  },
};
const teamIndex = standings => Object.fromEntries(standings.children.flatMap(c => c.standings.entries.map(e => [e.team.id, e.team])));
let myTeamId = null;

async function showMyTeam(mode) {
  loading("Loading your team…");
  try {
    const [favs, standings] = await Promise.all([favStore.get(), getJSON(STANDINGS)]);
    if (mode === "edit" || !favs.length) return showPicker(favs, standings);
    if (!favs.includes(myTeamId)) myTeamId = favs[0];
    const teams = teamIndex(standings);
    main.innerHTML = `
      <div class="toolbar">
        <h2>My Team</h2>
        ${favs.length > 1 ? `<div class="fav-switch">${favs.map(id => `
          <button class="${id === myTeamId ? "on" : ""}" data-fav="${esc(id)}"><img src="${esc(teams[id]?.logos?.[0]?.href)}" alt="">${esc(teams[id]?.abbreviation || "")}</button>`).join("")}</div>` : ""}
        <button class="btn" id="editTeams">Edit teams</button>
      </div>
      <div id="teamBody"></div>`;
    main.querySelectorAll("[data-fav]").forEach(b => b.onclick = () => { myTeamId = b.dataset.fav; showMyTeam(); });
    document.getElementById("editTeams").onclick = () => showMyTeam("edit");
    renderTeam(myTeamId, document.getElementById("teamBody"));
  } catch (e) { main.innerHTML = failed(e); }
}

function showPicker(favs, standings) {
  const picked = new Set(favs);
  main.innerHTML = `
    <div class="toolbar">
      <h2>${favs.length ? "Edit your teams" : "Pick your teams"}</h2>
      ${favs.length ? `<button class="btn" id="cancelPick">Cancel</button>` : ""}
      <button class="btn primary" id="savePick">Done</button>
    </div>
    <p class="intro">Pick the teams you follow.</p>
    ${standings.children.map(conf => `
      <section class="conf">
        <h3>${esc(conf.name)}</h3>
        <div class="team-grid">${[...conf.standings.entries].sort((a, b) => a.team.displayName.localeCompare(b.team.displayName)).map(e => `
          <button class="team-card pick" data-pick="${esc(e.team.id)}" aria-pressed="${picked.has(e.team.id)}">
            <img src="${esc(e.team.logos?.[0]?.href)}" alt="" loading="lazy">
            <span class="tn">${esc(e.team.shortDisplayName)}<small>${esc(e.team.location)}</small></span>
            <span class="check" aria-hidden="true"></span>
          </button>`).join("")}
        </div>
      </section>`).join("")}`;
  const save = document.getElementById("savePick");
  const sync = () => { save.disabled = !picked.size; save.textContent = picked.size ? `Done · ${picked.size}` : "Done"; };
  main.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => {
    const id = b.dataset.pick;
    picked.has(id) ? picked.delete(id) : picked.add(id);
    b.setAttribute("aria-pressed", picked.has(id));
    sync();
  });
  // Keep the order teams were first chosen in, so the first pick stays the default.
  save.onclick = async () => {
    const ordered = [...favs.filter(id => picked.has(id)), ...[...picked].filter(id => !favs.includes(id))];
    await favStore.set(ordered);
    myTeamId = ordered[0];
    showMyTeam();
  };
  document.getElementById("cancelPick")?.addEventListener("click", () => showMyTeam());
  sync();
}

/* ---------- Team ---------- */
const TEAM_COLS = [
  ["general.gamesPlayed", "GP"], ["general.avgMinutes", "MIN"], ["offensive.avgPoints", "PTS"], ["general.avgRebounds", "REB"],
  ["offensive.avgAssists", "AST"], ["defensive.avgSteals", "STL"], ["defensive.avgBlocks", "BLK"], ["offensive.avgTurnovers", "TO"],
  ["offensive.fieldGoalPct", "FG%"], ["offensive.threePointFieldGoalPct", "3P%"], ["offensive.freeThrowPct", "FT%"],
];
let teamSort = "offensive.avgPoints";
let teamPane = "players";
const fmtDay = d => d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const fmtTime = d => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function showTeam(id) {
  main.innerHTML = `<div class="toolbar">${backBtn()}</div><div id="teamBody"></div>`;
  wireLinks(main);
  renderTeam(id, document.getElementById("teamBody"));
}

// One schedule game, seen from this team's side.
function teamGame(ev, id, liveById) {
  const comp = ev.competitions[0];
  const us = comp.competitors.find(c => c.id === id), them = comp.competitors.find(c => c.id !== id);
  const st = comp.status.type;
  const live = liveById[ev.id];
  const score = c => live ? live.find(x => x.id === c.id)?.score : c.score?.displayValue;
  const top = us?.leaders?.find(l => l.name === "points")?.leaders?.[0];
  return {
    id: ev.id, date: new Date(ev.date), state: st.state, detail: live?.detail || st.shortDetail,
    home: us?.homeAway === "home", opp: them?.team || {},
    ours: score(us), theirs: score(them), won: us?.winner,
    // Records on finished games are as they stood after that game.
    ourRecord: us?.record?.find(r => r.type === "total")?.displayValue,
    oppRecordThen: them?.record?.find(r => r.type === "total")?.displayValue,
    topScorer: top ? { id: top.athlete?.id, name: top.athlete?.shortName, pts: top.displayValue } : null,
    city: comp.venue?.address?.city, tv: (comp.broadcasts || []).map(b => b.media?.shortName).filter(Boolean),
    tag: gameTag(comp.notes?.[0]?.headline),
  };
}

// Each team's current form, for the opponent column of upcoming games.
function teamForm(standings) {
  const out = {};
  for (const c of standings.children) {
    bySeed(c).forEach((e, i) => out[e.team.id] = {
      record: stat(e, "overall")?.displayValue, pct: stat(e, "winPercent")?.value ?? 0,
      seed: i + 1, conf: c.abbreviation, streak: stat(e, "streak")?.displayValue, last10: stat(e, "Last Ten Games")?.displayValue,
    });
  }
  return out;
}

async function renderTeam(id, root) {
  root.innerHTML = `<p class="status">Loading team…</p>`;
  try {
    const [standings, roster, all, schedule] = await Promise.all([
      getJSON(STANDINGS),
      getJSON(`${SITE}/site/v2/sports/basketball/nba/teams/${id}/roster`),
      getJSON(ALL_PLAYERS),
      getJSON(`${SITE}/site/v2/sports/basketball/nba/teams/${id}/schedule`),
    ]);
    let entry, conf;
    for (const c of standings.children) {
      const hit = c.standings.entries.find(e => e.team.id === id);
      if (hit) { entry = hit; conf = c; }
    }
    if (!entry) throw new Error("This team wasn't found in the current standings.");
    const t = entry.team;
    const seed = bySeed(conf).indexOf(entry) + 1;
    const diff = stat(entry, "differential")?.value ?? 0;

    // The schedule feed has no live score, so take it from today's scoreboard.
    const liveById = {};
    if ((schedule.events || []).some(ev => ev.competitions[0].status.type.state === "in")) {
      const url = `${SITE}/site/v2/sports/basketball/nba/scoreboard?dates=${ymd(new Date(nbaToday().getTime() - nbaToday().getTimezoneOffset() * 60000))}`;
      cache.delete(url);
      const board = await getJSON(url).catch(() => ({ events: [] }));
      for (const ev of board.events || []) {
        if (ev.status.type.state !== "in") continue;
        liveById[ev.id] = ev.competitions[0].competitors.map(c => ({ id: c.team.id, score: c.score }));
        liveById[ev.id].detail = ev.status.type.shortDetail;
      }
    }
    const games = (schedule.events || []).map(ev => teamGame(ev, id, liveById));
    const played = games.filter(g => g.state === "post");
    const upcoming = games.filter(g => g.state !== "post");
    const strip = [...played.slice(-3), ...upcoming.slice(0, 3)];

    // The whole page takes the team's colour: header band, tabs, table highlights.
    root.classList.add("team-view");
    root.style.setProperty("--ink", teamInk(roster.team || schedule.team || t));
    root.innerHTML = `
      <section class="team-hero">
        <img src="${esc(t.logos?.[0]?.href)}" alt="">
        <div>
          <h2>${esc(t.displayName)}</h2>
          <div class="th-sub">${esc(ordinal(seed))} in the ${esc(conf.name)}</div>
          <div class="facts">
            <span>Home <b>${esc(stat(entry, "Home")?.displayValue)}</b></span>
            <span>Road <b>${esc(stat(entry, "Road")?.displayValue)}</b></span>
            <span>Streak <b>${esc(stat(entry, "streak")?.displayValue)}</b></span>
          </div>
        </div>
        <div class="th-rec"><b>${esc(stat(entry, "overall")?.displayValue)}</b><small>${esc(conf.abbreviation || "")} #${seed}</small></div>
      </section>
      <div class="tiles">
        <div class="tile"><div class="v">${esc(stat(entry, "avgPointsFor")?.displayValue)}</div><div class="k">PPG</div></div>
        <div class="tile"><div class="v">${esc(stat(entry, "avgPointsAgainst")?.displayValue)}</div><div class="k">Opp PPG</div></div>
        <div class="tile"><div class="v ${diff >= 0 ? "w" : "l"}">${diff > 0 ? "+" : ""}${diff.toFixed(1)}</div><div class="k">Diff</div></div>
        <div class="tile"><div class="v">${esc(stat(entry, "Last Ten Games")?.displayValue)}</div><div class="k">Last 10</div></div>
      </div>
      ${coachCard(roster.coach?.[0])}
      ${strip.length ? `<h3>Recent and next</h3><div class="strip">${strip.map(stripCard).join("")}</div>` : ""}
      <div class="seg" role="tablist">
        <button role="tab" data-pane="players" aria-selected="${teamPane === "players"}">Players</button>
        <button role="tab" data-pane="schedule" aria-selected="${teamPane === "schedule"}">Schedule</button>
      </div>
      <div id="pane"></div>`;
    wireLinks(root);
    fillCoach(root, roster.coach?.[0], standings.children[0].standings.season);

    const pane = root.querySelector("#pane");
    const statsById = playerStats(all, id);
    const players = (roster.athletes || []).map(p => ({ p, s: statsById[p.id] }));
    const drawPane = () => {
      root.querySelectorAll("[data-pane]").forEach(b => b.setAttribute("aria-selected", b.dataset.pane === teamPane));
      if (teamPane === "schedule") drawSchedule(pane, played, upcoming, teamForm(standings));
      else drawRoster(pane, players);
    };
    root.querySelectorAll("[data-pane]").forEach(b => b.onclick = () => { teamPane = b.dataset.pane; drawPane(); });
    drawPane();
  } catch (e) { root.innerHTML = failed(e); }
}

// Head coach. ESPN's team roster names him; his age, hometown and college come from a second, slower lookup,
// so the card shows straight away and fills in. ESPN has no assistant coaches.
const ordinalSeason = n => `${ordinal(n)} season as an NBA head coach`;
function coachCard(c) {
  if (!c) return "";
  const name = `${c.firstName || ""} ${c.lastName || ""}`.trim();
  const initials = name.split(" ").map(w => w[0]).join("").slice(0, 2);
  return `<section class="coach">
    <span class="coach-badge" aria-hidden="true">${esc(initials)}</span>
    <div>
      <div class="coach-role">Head coach</div>
      <div class="coach-name">${esc(name)}</div>
    </div>
    <div class="facts coach-facts">${c.experience ? `<span><b>${esc(ordinalSeason(c.experience))}</b></span>` : ""}</div>
  </section>`;
}
async function fillCoach(root, c, season) {
  if (!c?.id) return;
  try {
    const https = u => u?.replace(/^http:/, "https:");
    const d = await getJSON(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/seasons/${season}/coaches/${c.id}?lang=en&region=us`);
    const college = d.college?.$ref ? await getJSON(https(d.college.$ref)).catch(() => null) : null;
    const age = d.dateOfBirth ? Math.floor((Date.now() - new Date(d.dateOfBirth)) / (365.25 * 864e5)) : null;
    const from = [d.birthPlace?.city, d.birthPlace?.state || d.birthPlace?.country].filter(Boolean).join(", ");
    const box = root.querySelector(".coach-facts");
    if (!box) return;
    box.insertAdjacentHTML("beforeend", [
      age && `<span>Age <b>${age}</b></span>`,
      college?.name && `<span>College <b>${esc(college.name)}</b></span>`,
      from && `<span>From <b>${esc(from)}</b></span>`,
    ].filter(Boolean).join(""));
  } catch {}
}

// Season averages for one team's players, keyed by player id.
function playerStats(all, teamId) {
  const idx = {};
  all.categories.forEach((c, ci) => c.names.forEach((n, ni) => idx[`${c.name}.${n}`] = [ci, ni]));
  const out = {};
  for (const a of all.athletes) {
    if (a.athlete.teamId !== teamId) continue;
    out[a.athlete.id] = Object.fromEntries(TEAM_COLS.map(([k]) => {
      const [ci, ni] = idx[k] || [];
      return [k, a.categories.find(c => c.name === all.categories[ci]?.name)?.totals?.[ni] ?? ""];
    }));
  }
  return out;
}

function stripCard(g) {
  const where = g.home ? "vs" : "@";
  const body = g.state === "post"
    ? `<span class="res ${g.won ? "w" : "l"}">${g.won ? "W" : "L"}</span> ${esc(g.ours)}–${esc(g.theirs)}`
    : g.state === "in"
      ? `<span class="live">${esc(g.ours ?? "")}–${esc(g.theirs ?? "")}</span>`
      : esc(fmtTime(g.date));
  return `<button class="strip-card ${g.state}" data-game="${esc(g.id)}">
    <span class="sc-date">${g.state === "in" ? esc(g.detail) : esc(fmtDay(g.date))}</span>
    <span class="sc-opp"><img src="${esc(g.opp.logos?.[0]?.href)}" alt="">${where} ${esc(g.opp.abbreviation || "")}</span>
    <span class="sc-res">${body}</span>
  </button>`;
}

// Schedule, one month at a time. Months follow the viewer's own calendar, like the dates shown on each row.
let schedMonth = null;
const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthName = key => new Date(+key.slice(0, 4), +key.slice(5) - 1, 1).toLocaleDateString([], { month: "short" });

function drawSchedule(pane, played, upcoming, form) {
  const games = [...played, ...upcoming];
  if (!games.length) { pane.innerHTML = `<p class="status">No games scheduled.</p>`; return; }
  // A game the day after another one is a back-to-back, which matters for rest and lineups.
  const b2b = new Set(games.filter((g, i) => i && g.date - games[i - 1].date < 36 * 3600000).map(g => g.id));
  const months = [...new Set(games.map(g => monthKey(g.date)))];
  if (!months.includes(schedMonth)) {
    const now = monthKey(new Date());
    schedMonth = months.includes(now) ? now : now < months[0] ? months[0] : months[months.length - 1];
  }
  const wl = list => `${list.filter(g => g.won).length}-${list.filter(g => g.won === false).length}`;
  const inMonth = games.filter(g => monthKey(g.date) === schedMonth);
  const done = inMonth.filter(g => g.state === "post"), ahead = inMonth.filter(g => g.state === "pre");

  const row = g => {
    const f = form[g.opp.id] || {};
    const oppSub = g.state === "post"
      ? (g.oppRecordThen ? `${esc(g.oppRecordThen)} after this game` : "")
      : esc([f.record, f.seed && `${ordinal(f.seed)} ${f.conf}`, f.streak].filter(Boolean).join(" · "));
    const margin = (+g.ours || 0) - (+g.theirs || 0);
    const result = g.state === "post"
      ? `<span class="res ${g.won ? "w" : "l"}">${g.won ? "W" : "L"}</span> <b class="big">${esc(g.ours)}–${esc(g.theirs)}</b><span class="sub">${margin > 0 ? "+" : ""}${margin} · ${esc(g.ourRecord || "")}</span>`
      : g.state === "in"
        ? `<b class="big live">${esc(g.ours ?? "")}–${esc(g.theirs ?? "")}</b><span class="sub">${esc(g.detail)}</span>`
        : `<span class="tv">${esc(g.tv[0] || "")}</span><span class="sub">${g.tv.length > 1 ? `+${g.tv.length - 1} more` : ""}</span>`;
    const extra = g.state === "post" && g.topScorer
      ? `<span class="hl" data-player="${esc(g.topScorer.id)}">${esc(g.topScorer.name)}</span><span class="sub">${esc(g.topScorer.pts)} PTS · top scorer</span>`
      : `<span class="pill ${g.home ? "home" : ""}">${g.home ? "Home" : "Away"}</span><span class="sub">${esc(g.city || "")}</span>`;
    return `<tr data-game="${esc(g.id)}" class="${g.state}">
      <td class="left"><b class="d">${esc(fmtDay(g.date))}</b>${b2b.has(g.id) ? ` <span class="pill">B2B</span>` : ""}${g.tag ? ` <span class="pill tag">${esc(g.tag)}</span>` : ""}
        <span class="sub">${g.state === "post" ? "Final" : g.state === "in" ? `<span class="live">Live</span>` : esc(fmtTime(g.date))}</span></td>
      <td class="left"><div class="who"><img class="logo" src="${esc(g.opp.logos?.[0]?.href)}" alt="" loading="lazy">
        <span><span class="hl">${g.home ? "vs" : "@"} ${esc(g.opp.shortDisplayName || g.opp.displayName || "")}</span><span class="sub">${oppSub}</span></span></div></td>
      <td>${result}</td>
      <td>${extra}</td>
    </tr>`;
  };
  // "Today" divider between what has been played and what's next.
  const firstAhead = inMonth.findIndex(g => g.state !== "post");
  const rows = inMonth.map((g, i) => (i === firstAhead && i > 0 ? `<tr class="today-line"><td colspan="4"><span>Today</span></td></tr>` : "") + row(g)).join("");

  const oppPct = ahead.length ? ahead.reduce((s, g) => s + (form[g.opp.id]?.pct || 0), 0) / ahead.length : null;
  const chips = [
    done.length && ["Record", wl(done)],
    ["Games", `${inMonth.filter(g => g.home).length} home · ${inMonth.filter(g => !g.home).length} away`],
    ["Back-to-backs", String(inMonth.filter(g => b2b.has(g.id)).length)],
    oppPct !== null && ["Opponents' win %", oppPct.toFixed(3).replace(/^0/, "")],
  ].filter(Boolean);

  pane.innerHTML = `
    <div class="months" role="tablist">${months.map(m => {
      // Months with results show the record; months still to come show how many games they hold.
      const mg = games.filter(g => monthKey(g.date) === m), mp = mg.filter(g => g.state === "post");
      return `<button role="tab" data-month="${m}" aria-selected="${m === schedMonth}">${monthName(m)}<small>${mp.length ? wl(mp) : `${mg.length} games`}</small></button>`;
    }).join("")}</div>
    <div class="facts sched-sum">${chips.map(([k, v]) => `<span>${k} <b>${esc(v)}</b></span>`).join("")}</div>
    <div class="table-wrap sched"><table><tbody>${rows}</tbody></table></div>`;
  pane.querySelectorAll("[data-month]").forEach(b => b.onclick = () => { schedMonth = b.dataset.month; drawSchedule(pane, played, upcoming, form); });
  wireLinks(pane);
}

function drawRoster(pane, players) {
  const num = v => (v === "" || v == null ? -1 : parseFloat(v));
  const rows = [...players].sort((a, b) => num(b.s?.[teamSort]) - num(a.s?.[teamSort]));
  pane.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th class="left">Player</th>
      ${TEAM_COLS.map(([k, n]) => `<th class="sortable${k === teamSort ? " sorted" : ""}" data-k="${k}">${n}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(({ p, s }) => {
      const injury = p.injuries?.[0]?.status;
      return `<tr data-player="${esc(p.id)}">
        <td><div class="who"><img src="${esc(p.headshot?.href)}" alt="" loading="lazy">
          <span><span class="hl">${esc(p.displayName)}</span>${injury ? ` <span class="badge-out">${esc(injury)}</span>` : ""}
          <span class="sub">${esc([p.jersey && "#" + p.jersey, p.position?.abbreviation].filter(Boolean).join(" · "))}</span></span></div></td>
        ${TEAM_COLS.map(([k]) => `<td class="${k === teamSort ? "col-on" : ""}">${s ? esc(s[k]) : "–"}</td>`).join("")}
      </tr>`;
    }).join("")}</tbody></table></div>`;
  pane.querySelectorAll("th.sortable").forEach(th => th.onclick = () => { teamSort = th.dataset.k; drawRoster(pane, players); });
  wireLinks(pane);
}

/* ---------- Player ---------- */
async function showPlayer(id) {
  loading("Loading player…");
  try {
    const [bio, stats] = await Promise.all([
      getJSON(`${WEB}/sports/basketball/nba/athletes/${id}`),
      getJSON(`${WEB}/sports/basketball/nba/athletes/${id}/stats`).catch(() => null),
    ]);
    const a = bio.athlete;
    const avg = stats?.categories?.find(c => c.name === "averages");
    // ESPN lists a traded player's season as one row per team plus a "Totals" row (no teamId).
    // Show one row per season with the totals; the per-team rows open underneath on click.
    const abbr = s => stats.teams?.[s.teamSlug]?.abbreviation || "";
    const bySeason = [];
    for (const s of avg?.statistics || []) {
      let g = bySeason.find(x => x.year === s.season.year);
      if (!g) bySeason.push(g = { year: s.season.year, parts: [], total: null });
      if (s.teamId) g.parts.push(s); else g.total = s;
    }
    const seasons = bySeason.map(g => {
      if (g.parts.length < 2) return { ...(g.parts[0] || g.total), label: g.parts[0] ? abbr(g.parts[0]) : "", parts: [] };
      const t = g.parts.map(abbr);
      return { ...(g.total || g.parts.at(-1)), label: t.length > 2 ? `${t[0]}–…–${t.at(-1)}` : t.join("–"), parts: g.parts };
    }).reverse();
    const latest = seasons[0];
    const pick = (row, label) => row?.stats?.[avg.labels.indexOf(label)] ?? "–";
    const fact = (k, v) => v ? `<span>${k} <b>${esc(v)}</b></span>` : "";
    const team = a.team?.id ? `<button class="row-link" data-team="${esc(a.team.id)}">${esc(a.team.displayName)}</button>` : "";
    main.innerHTML = `
      <div class="toolbar">${backBtn()}</div>
      <div class="team-view player-view" style="--ink:${a.team ? teamInk(a.team) : "#2b2724"}">
      <section class="profile">
        <img src="${esc(a.headshot?.href)}" alt="${esc(a.displayName)}">
        <div>
          <h2>${a.jersey ? `<span class="jersey">#${esc(a.jersey)}</span>` : ""}${esc(a.displayName)}</h2>
          <div class="muted">${[esc(a.position?.displayName), team].filter(Boolean).join(" · ")}</div>
          <div class="facts">${fact("Age", a.age)}${fact("Height", a.displayHeight)}${fact("Weight", a.displayWeight)}${fact("Draft", a.displayDraft)}${fact("College", a.college?.name)}${fact("Experience", a.displayExperience)}</div>
        </div>
      </section>
      ${latest ? `
        <h3>${esc(latest.season.displayName)} per game</h3>
        <div class="tiles">${["PTS", "REB", "AST", "STL", "BLK", "FG%", "3P%", "MIN"].map(l => `<div class="tile"><div class="v">${esc(pick(latest, l))}</div><div class="k">${l}</div></div>`).join("")}</div>
        <section id="playerShots"></section>
        <h3>Season by season</h3>
        <div class="table-wrap"><table>
          <thead><tr><th class="left">Season</th><th class="left">Team</th>${avg.labels.map(l => `<th>${esc(l)}</th>`).join("")}</tr></thead>
          <tbody>
            ${seasons.map((s, i) => `<tr${s.parts.length ? ` class="traded" data-split="${i}" tabindex="0" title="Show each team"` : ""}><td class="hl">${esc(s.season.displayName)}${s.parts.length ? `<span class="caret">▸</span>` : ""}</td><td class="left muted">${s.parts.length ? `<small>${esc(s.label)}</small>` : esc(s.label)}</td>${s.stats.map(v => `<td>${esc(v)}</td>`).join("")}</tr>${s.parts.map(p => `<tr class="split" data-of="${i}" hidden><td></td><td class="left muted">${esc(abbr(p))}</td>${p.stats.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}`).join("")}
            ${avg.totals ? `<tr class="career"><td>Career</td><td></td>${avg.totals.map(v => `<td>${esc(v)}</td>`).join("")}</tr>` : ""}
          </tbody></table></div>` : `<p class="status">No NBA regular-season stats yet for this player.</p>`}
      </div>`;
    main.querySelectorAll("tr[data-split]").forEach(tr => {
      const toggle = () => {
        const open = tr.classList.toggle("open");
        main.querySelectorAll(`tr[data-of="${tr.dataset.split}"]`).forEach(r => { r.hidden = !open; });
      };
      tr.onclick = toggle;
      tr.onkeydown = e => { if (e.key === "Enter") toggle(); };
    });
    const shotBox = document.getElementById("playerShots");
    if (shotBox) playerShots(String(id), shotBox, a.team ? teamInk(a.team) : "#2b2724").catch(() => {});
    wireLinks(main);
  } catch (e) { main.innerHTML = `<div class="toolbar">${backBtn()}</div>${failed(e)}`; wireLinks(main); }
}

loadChoices();
openPlace(history.state);

// Opening the popup counts as seeing the games that are live right now, so the toolbar badge clears.
if (globalThis.chrome?.action) {
  chrome.storage.local.get(["liveNow", "seenLive"]).then(({ liveNow = [], seenLive = [] }) => {
    chrome.storage.local.set({ seenLive: [...new Set([...seenLive, ...liveNow])].slice(-60) });
    chrome.action.setBadgeText({ text: "" });
  }).catch(() => {});
}

// Show the installed version in the footer, so friends can tell whether they have the latest one.
try { document.getElementById("ver").textContent = "v" + chrome.runtime.getManifest().version; } catch {}
