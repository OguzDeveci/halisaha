import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { createRoot } from "react-dom/client";
import {
  Trophy, Users, CalendarDays, Shield, Star, LogOut, Lock, Trash2, Eye, Plus, X, Save,
  Pencil, ChevronUp, ChevronDown, ArrowLeft, Target, Hand, AlertTriangle,
  CheckCircle2, Swords, Home, KeyRound, ClipboardList, Minus, Download, Camera,
} from "lucide-react";

/* ---------- sabitler ---------- */
const POS = ["Kaleci", "Defans", "Orta", "Forvet"];
const FORMATION = ["Kaleci", "Defans", "Defans", "Defans", "Orta", "Orta", "Forvet"]; // 3-2-1 + kaleci
const NEED = { Kaleci: 1, Defans: 3, Orta: 2, Forvet: 1 };
const formationOf = (list) => POS.map((k) => list.filter((x) => x.position === k).length);
const is321 = (list) => POS.every((k, i) => formationOf(list)[i] === NEED[k]);
const TEAMS = {
  yellow: { label: "Sarı", color: "#FDB913", text: "text-sari", bg: "bg-sari" },
  red: { label: "Kırmızı", color: "#E63946", text: "text-kirmizi", bg: "bg-kirmizi" },
};
/* ---------- yardımcılar ---------- */
const norm = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
const fullName = (p) => (p ? `${p.firstName} ${p.lastName}` : "Bilinmeyen oyuncu");
const initials = (p) => (p ? `${p.firstName[0] || ""}${p.lastName[0] || ""}`.toLocaleUpperCase("tr") : "?");
const fmtDate = (iso) => { const [y, m, d] = String(iso).split("-"); return d ? `${d}.${m}.${y}` : iso; };
const pct = (n) => `%${Math.round(n || 0)}`;
const dec = (n) => (n || 0).toFixed(2).replace(".", ",");
const newId = (pfx) => pfx + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const resultOf = (m, team) => (m.winnerTeam === "draw" ? "B" : m.winnerTeam === team ? "G" : "M");
const winnerOf = (y, r) => (y > r ? "yellow" : r > y ? "red" : "draw");
const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} },
};
/* ---------- istatistik (runtime) ---------- */
function emptyStats() {
  return {
    totalMatches: 0, totalGoals: 0, totalAssists: 0, motmCount: 0, wins: 0, draws: 0, losses: 0,
    yellowTeamMatches: 0, yellowWins: 0, redTeamMatches: 0, redWins: 0,
    positionBreakdown: { Kaleci: 0, Defans: 0, Orta: 0, Forvet: 0 },
    totalSaves: 0, totalConceded: 0, cleanSheets: 0, history: [],
  };
}
function computeAllStats(matches) {
  const map = new Map();
  const sorted = [...matches].sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const m of sorted) {
    for (const pf of m.perfs || []) {
      if (!map.has(pf.playerId)) map.set(pf.playerId, emptyStats());
      const s = map.get(pf.playerId);
      const r = resultOf(m, pf.team);
      s.totalMatches++; s.totalGoals += pf.goals; s.totalAssists += pf.assists;
      if (pf.motm) s.motmCount++;
      if (r === "G") s.wins++; else if (r === "B") s.draws++; else s.losses++;
      if (pf.team === "yellow") { s.yellowTeamMatches++; if (r === "G") s.yellowWins++; }
      else { s.redTeamMatches++; if (r === "G") s.redWins++; }
      if (s.positionBreakdown[pf.position] != null) s.positionBreakdown[pf.position]++;
      if (pf.position === "Kaleci") { s.totalSaves += pf.saves || 0; s.totalConceded += pf.conceded || 0; if (!(pf.conceded > 0)) s.cleanSheets++; }
      s.history.push({ matchId: m.id, date: m.date, team: pf.team, position: pf.position, goals: pf.goals, assists: pf.assists, motm: pf.motm, result: r });
    }
  }
  for (const s of map.values()) {
    const n = s.totalMatches || 1, gk = s.positionBreakdown.Kaleci || 1;
    s.avgGoalsPerMatch = s.totalGoals / n;
    s.avgAssistsPerMatch = s.totalAssists / n;
    s.motmRate = (s.motmCount / n) * 100;
    s.winRate = (s.wins / n) * 100;
    s.yellowTeamWinRate = s.yellowTeamMatches ? (s.yellowWins / s.yellowTeamMatches) * 100 : 0;
    s.redTeamWinRate = s.redTeamMatches ? (s.redWins / s.redTeamMatches) * 100 : 0;
    s.avgSavesPerMatch = s.totalSaves / gk;
    s.avgConcededPerMatch = s.totalConceded / gk;
    s.savePct = s.totalSaves + s.totalConceded ? (s.totalSaves / (s.totalSaves + s.totalConceded)) * 100 : 0;
  }
  return map;
}

/* ---------- veri katmanı (yerel SQLite sunucusu) ---------- */
async function apiReq(method, path, data) {
  let r;
  try {
    r = await fetch("/api/" + path, { method, headers: { "Content-Type": "application/json", "X-Token": ss.get("adminAuth") || "" }, body: data ? JSON.stringify(data) : undefined });
  } catch { throw { message: "Sunucuya ulaşılamadı. server.py penceresi açık mı?" }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401) ss.set("adminAuth", null); throw { code: r.status, message: j.error || "İşlem başarısız." }; }
  return j;
}
function useStore() {
  const [st, setSt] = useState({ status: "loading", players: [], matches: [], next: null });
  const reload = useCallback(async () => {
    try { const r = await fetch("/api/state", { cache: "no-store" }); const j = await r.json(); setSt({ ...j, status: "ready" }); }
    catch { setSt((s) => ({ ...s, status: "offline" })); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const db = useMemo(() => {
    const mk = (path) => ({ set: async (d) => { await apiReq("PUT", path, d); await reload(); }, delete: async () => { await apiReq("DELETE", path); await reload(); } });
    return { current: { collection: (c) => ({ doc: (id) => mk(c + "/" + id) }), doc: (p) => mk(p), reload } };
  }, [reload]);
  return { ...st, db, reload };
}
function errText(e) { return (e && e.message) || "Beklenmeyen hata."; }
/* ---------- küçük bileşenler ---------- */
function useHash() {
  const [h, setH] = useState(() => location.hash.slice(1));
  useEffect(() => { const f = () => { setH(location.hash.slice(1)); window.scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h || "ana-sayfa";
}
const go = (h) => { location.hash = h; };

function Avatar({ p, size = 40, team }) {
  const c = team ? TEAMS[team].color : "#0F3460";
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold"
      style={{ width: size, height: size, fontSize: size * 0.38, overflow: "hidden", background: team ? c : "#0F3460", color: team === "yellow" ? "#1A1A2E" : "#EAEAEA", boxShadow: `0 0 0 2px ${c}55` }}>
      {p && (p.photoData || p.photo) ? <img src={p.photoData || `/photos/${p.id}.jpg?v=${encodeURIComponent(p.photo)}`} alt="" className="h-full w-full rounded-full object-cover" /> : initials(p)}
    </span>
  );
}
function StatCard({ title, value, sub, icon: Icon, accent }) {
  return (
    <div className="card relative overflow-hidden p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm text-ink/70">{title}</div>
        {Icon && <Icon size={20} className="text-ink/50" style={accent ? { color: accent } : null} />}
      </div>
      <div className="mt-1 font-display text-5xl font-bold leading-none tabular-nums" style={accent ? { color: accent } : null}>{value}</div>
      {sub && <div className="mt-2 text-sm text-ink/60">{sub}</div>}
    </div>
  );
}
function PlayerCard({ p, stats, label, icon: Icon, onClick }) {
  const s = stats || emptyStats();
  return (
    <button onClick={onClick} className="card group w-full p-5 text-left transition hover:-translate-y-0.5 hover:ring-2 hover:ring-sari/60 focus-visible:ring-2 focus-visible:ring-sari">
      <div className="mb-3 flex items-center gap-2 text-sm text-sari"><Icon size={16} /> {label}</div>
      <div className="flex items-center gap-3">
        <Avatar p={p} size={48} />
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{fullName(p)}</div>
          <div className="text-sm text-ink/60">{p?.preferredPosition} · {s.totalMatches} maç</div>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[["Gol", s.totalGoals], ["Asist", s.totalAssists], ["M. Adamı", s.motmCount]].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-bg/60 py-2"><div className="font-display text-2xl font-bold tabular-nums">{v}</div><div className="text-xs text-ink/60">{k}</div></div>
        ))}
      </div>
    </button>
  );
}
function Score({ m, big }) {
  const w = m.winnerTeam;
  const cls = big ? "text-6xl sm:text-7xl" : "text-3xl";
  return (
    <div className="flex items-center justify-center gap-3 font-display font-bold tabular-nums">
      <span className={`${cls} text-sari ${w === "red" ? "opacity-50" : ""}`}>{m.yellowScore}</span>
      <span className={`${big ? "text-4xl" : "text-xl"} text-ink/40`}>–</span>
      <span className={`${cls} text-kirmizi ${w === "yellow" ? "opacity-50" : ""}`}>{m.redScore}</span>
    </div>
  );
}
function WinnerBadge({ m }) {
  if (m.winnerTeam === "draw") return <span className="badge bg-ink/15 text-ink">Berabere</span>;
  const t = TEAMS[m.winnerTeam];
  return <span className="badge" style={{ background: t.color, color: m.winnerTeam === "yellow" ? "#1A1A2E" : "#fff" }}>{t.label} kazandı</span>;
}
function MatchCard({ m, onDetail, hero }) {
  return (
    <div className={`card pitch relative overflow-hidden ${hero ? "p-6 sm:p-8" : "p-5"}`}>
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-ink/70"><CalendarDays size={16} /> {fmtDate(m.date)}</div>
        <WinnerBadge m={m} />
      </div>
      <div className="relative my-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="text-right font-display text-lg font-semibold uppercase tracking-wide text-sari sm:text-2xl">Sarı</div>
        <Score m={m} big={hero} />
        <div className="font-display text-lg font-semibold uppercase tracking-wide text-kirmizi sm:text-2xl">Kırmızı</div>
      </div>
      {onDetail && <div className="relative text-center"><button className="btn btn-ghost" onClick={onDetail}><Eye size={16} /> Maç detayı</button></div>}
    </div>
  );
}
function SortTh({ k, label, sort, setSort, align = "right" }) {
  const active = sort.key === k;
  return (
    <th className={`th cursor-pointer select-none ${align === "left" ? "text-left" : "text-right"}`} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button className="inline-flex items-center gap-1 hover:text-sari" onClick={() => setSort({ key: k, dir: active && sort.dir === "desc" ? "asc" : "desc" })}>
        {label}{active ? (sort.dir === "desc" ? <ChevronDown size={14} /> : <ChevronUp size={14} />) : <span className="w-[14px]" />}
      </button>
    </th>
  );
}
function Modal({ title, onClose, children, wide }) {
  useEffect(() => { const f = (e) => e.key === "Escape" && onClose(); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className={`card max-h-[92vh] w-full overflow-y-auto p-5 sm:p-6 ${wide ? "max-w-4xl" : "max-w-md"}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-display text-2xl font-bold">{title}</h3>
          <button className="btn-icon" onClick={onClose} aria-label="Kapat"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Confirm({ text, onYes, onNo, yes = "Sil" }) {
  return (
    <Modal title="Emin misiniz?" onClose={onNo}>
      <p className="mb-5 text-ink/80">{text}</p>
      <div className="flex justify-end gap-2"><button className="btn btn-ghost" onClick={onNo}>Vazgeç</button><button className="btn btn-danger" onClick={onYes}><Trash2 size={16} /> {yes}</button></div>
    </Modal>
  );
}
function Empty({ children }) { return <div className="card p-8 text-center text-ink/60">{children}</div>; }
function SectionTitle({ children, right }) {
  return <div className="mb-3 mt-10 flex flex-wrap items-end justify-between gap-2"><h2 className="font-display text-3xl font-bold">{children}</h2>{right}</div>;
}
function ResultPill({ r }) {
  const c = r === "G" ? "bg-emerald-500/20 text-emerald-300" : r === "M" ? "bg-kirmizi/20 text-red-300" : "bg-ink/15 text-ink/80";
  return <span className={`inline-flex h-7 w-7 items-center justify-center rounded-md font-bold ${c}`} title={r === "G" ? "Galibiyet" : r === "M" ? "Mağlubiyet" : "Beraberlik"}>{r}</span>;
}
function TeamDot({ team }) { return <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: TEAMS[team].color }} />{TEAMS[team].label}</span>; }

/* ---------- USER: ana sayfa ---------- */
function Dashboard({ players, matches, stats, pmap, next }) {
  const [sort, setSort] = useState({ key: "goals", dir: "desc" });
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...matches].sort((a, b) => (a.date < b.date ? 1 : -1)), [matches]);
  const last = sorted[0];
  const rows = useMemo(() => {
    const val = (p, s) => ({ name: fullName(p), matches: s.totalMatches, goals: s.totalGoals, assists: s.totalAssists, motm: s.motmCount, winRate: s.winRate });
    const list = players.map((p) => { const s = stats.get(p.id) || emptyStats(); return { p, s, v: val(p, s) }; });
    const k = sort.key, d = sort.dir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (k === "name") return d * a.v.name.localeCompare(b.v.name, "tr");
      return d * (a.v[k] - b.v[k]) || b.v.goals - a.v.goals || b.v.assists - a.v.assists || a.v.name.localeCompare(b.v.name, "tr");
    });
    return list;
  }, [players, stats, sort]);
  const totalGoals = matches.reduce((t, m) => t + m.yellowScore + m.redScore, 0);
  const top = (f) => players.reduce((b, p) => { const s = stats.get(p.id); return s && (!b || f(s) > f(stats.get(b.id))) ? p : b; }, null);
  const leaders = [
    { label: "Gol kralı", icon: Target, p: top((s) => s.totalGoals * 1000 + s.totalAssists) },
    { label: "Asist kralı", icon: Swords, p: top((s) => s.totalAssists * 1000 + s.totalGoals) },
    { label: "En çok maçın adamı", icon: Star, p: top((s) => s.motmCount * 1000 + s.winRate) },
  ].filter((x) => x.p);
  const shown = all ? rows : rows.slice(0, 10);

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {last ? <MatchCard m={last} hero onDetail={() => go("son-mac")} /> : <Empty>Henüz maç kaydı yok. Admin panelindeki "Maç Gir" ekranından ilk maçı girin.</Empty>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <StatCard title="Oynanan maç" value={matches.length} sub={last ? `Son maç ${fmtDate(last.date)}` : "Kayıt bekleniyor"} icon={CalendarDays} />
          <StatCard title="Kayıtlı oyuncu" value={players.length} sub={`Maç başı ${matches.length ? dec(totalGoals / matches.length).replace(/,00$/, "") : 0} gol atılıyor`} icon={Users} />
        </div>
      </div>

      {leaders.length > 0 && (
        <>
          <SectionTitle>Öne çıkanlar</SectionTitle>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {leaders.map((l) => <PlayerCard key={l.label} {...l} stats={stats.get(l.p.id)} onClick={() => go("oyuncu-" + l.p.id)} />)}
          </div>
        </>
      )}

      <SectionTitle right={rows.length > 10 && <button className="btn btn-ghost" onClick={() => setAll(!all)}>{all ? "İlk 10'u göster" : `Tümünü göster (${rows.length})`}</button>}>Lider tablosu</SectionTitle>
      {rows.length ? (
        <div className="card overflow-x-auto">
          <table className="tbl min-w-[640px]">
            <thead><tr>
              <th className="th w-12 text-left">Sıra</th>
              <SortTh k="name" label="Oyuncu" sort={sort} setSort={setSort} align="left" />
              <SortTh k="matches" label="Maç" sort={sort} setSort={setSort} />
              <SortTh k="goals" label="Gol" sort={sort} setSort={setSort} />
              <SortTh k="assists" label="Asist" sort={sort} setSort={setSort} />
              <SortTh k="motm" label="Maçın Adamı" sort={sort} setSort={setSort} />
              <SortTh k="winRate" label="Kazanma" sort={sort} setSort={setSort} />
            </tr></thead>
            <tbody>
              {shown.map(({ p, v }, i) => (
                <tr key={p.id} className="row cursor-pointer" onClick={() => go("oyuncu-" + p.id)}>
                  <td className="td"><span className={`rank ${i < 3 ? ["bg-sari text-bg", "bg-slate-300 text-bg", "bg-amber-700 text-ink"][i] : ""}`}>{i + 1}</span></td>
                  <td className="td"><a href={"#oyuncu-" + p.id} className="flex items-center gap-3 font-medium hover:text-sari" onClick={(e) => e.stopPropagation()}><Avatar p={p} size={32} />{v.name}</a></td>
                  <td className="td text-right tabular-nums">{v.matches}</td>
                  <td className="td text-right font-semibold tabular-nums">{v.goals}</td>
                  <td className="td text-right tabular-nums">{v.assists}</td>
                  <td className="td text-right tabular-nums">{v.motm}</td>
                  <td className="td text-right tabular-nums">{v.matches ? pct(v.winRate) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>Henüz oyuncu yok.</Empty>}

      <SectionTitle>Kaleciler</SectionTitle>
      <p className="-mt-2 mb-3 text-sm text-ink/60">Sadece kalede oynadığı maçlar sayılır. Kurtarış % = kurtarış / (kurtarış + yediği gol).</p>
      <KeeperTable players={players} stats={stats} />

      {next && (next.yellow?.length || next.red?.length) ? (
        <>
          <SectionTitle right={<a className="btn btn-ghost" href="#gelecek-mac">Kadroyu aç</a>}>Gelecek maç {next.date ? `· ${fmtDate(next.date)}` : ""}</SectionTitle>
          <Lineup next={next} pmap={pmap} compact />
        </>
      ) : null}
    </>
  );
}


/* ---------- kaleci tablosu ---------- */
function KeeperTable({ players, stats }) {
  const [sort, setSort] = useState({ key: "saves", dir: "desc" });
  const rows = useMemo(() => {
    const list = players.map((p) => ({ p, s: stats.get(p.id) })).filter((r) => r.s && r.s.positionBreakdown.Kaleci > 0)
      .map(({ p, s }) => ({ p, v: { name: fullName(p), gk: s.positionBreakdown.Kaleci, saves: s.totalSaves, avgSaves: s.avgSavesPerMatch, conceded: s.totalConceded, avgConceded: s.avgConcededPerMatch, savePct: s.savePct, clean: s.cleanSheets } }));
    const k = sort.key, d = sort.dir === "asc" ? 1 : -1;
    list.sort((a, b) => (k === "name" ? d * a.v.name.localeCompare(b.v.name, "tr") : d * (a.v[k] - b.v[k]) || b.v.saves - a.v.saves));
    return list;
  }, [players, stats, sort]);
  if (!rows.length) return <Empty>Henüz kalede oynayan oyuncu yok.</Empty>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl min-w-[760px]">
        <thead><tr>
          <th className="th w-12 text-left">Sıra</th>
          <SortTh k="name" label="Kaleci" sort={sort} setSort={setSort} align="left" />
          <SortTh k="gk" label="Kalede maç" sort={sort} setSort={setSort} />
          <SortTh k="saves" label="Kurtarış" sort={sort} setSort={setSort} />
          <SortTh k="avgSaves" label="Maç başı" sort={sort} setSort={setSort} />
          <SortTh k="savePct" label="Kurtarış %" sort={sort} setSort={setSort} />
          <SortTh k="conceded" label="Yediği gol" sort={sort} setSort={setSort} />
          <SortTh k="avgConceded" label="Maç başı" sort={sort} setSort={setSort} />
          <SortTh k="clean" label="Gol yemediği" sort={sort} setSort={setSort} />
        </tr></thead>
        <tbody>{rows.map(({ p, v }, i) => (
          <tr key={p.id} className="row cursor-pointer" onClick={() => go("oyuncu-" + p.id)}>
            <td className="td"><span className={`rank ${i === 0 ? "bg-sari text-bg" : ""}`}>{i + 1}</span></td>
            <td className="td"><a href={"#oyuncu-" + p.id} className="flex items-center gap-3 font-medium hover:text-sari" onClick={(e) => e.stopPropagation()}><Avatar p={p} size={32} />{v.name}</a></td>
            <td className="td text-right tabular-nums">{v.gk}</td>
            <td className="td text-right font-semibold tabular-nums">{v.saves}</td>
            <td className="td text-right tabular-nums">{dec(v.avgSaves)}</td>
            <td className="td text-right tabular-nums">{pct(v.savePct)}</td>
            <td className="td text-right tabular-nums">{v.conceded}</td>
            <td className="td text-right tabular-nums">{dec(v.avgConceded)}</td>
            <td className="td text-right tabular-nums">{v.clean}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- USER: oyuncu detayı ---------- */
function PlayerDetail({ id, pmap, stats }) {
  const p = pmap.get(id);
  if (!p) return <Empty>Oyuncu bulunamadı. <a className="text-sari underline" href="#ana-sayfa">Ana sayfaya dön</a></Empty>;
  const s = stats.get(id) || emptyStats();
  const last5 = [...s.history].reverse().slice(0, 5);
  const maxPos = Math.max(1, ...Object.values(s.positionBreakdown));
  return (
    <>
      <a href="#ana-sayfa" className="btn btn-ghost mb-4"><ArrowLeft size={16} /> Lider tablosu</a>
      <div className="card pitch relative mb-4 flex flex-wrap items-center gap-5 overflow-hidden p-6">
        <Avatar p={p} size={84} />
        <div className="relative">
          <h1 className="font-display text-4xl font-bold leading-none sm:text-5xl">{fullName(p)}</h1>
          <div className="mt-2 text-ink/70">Tercih ettiği mevki: <b className="text-ink">{p.preferredPosition}</b></div>
          <div className="mt-1 text-ink/70">{s.wins} G · {s.draws} B · {s.losses} M</div>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard title="Toplam maç" value={s.totalMatches} sub={`Kazanma oranı ${pct(s.winRate)}`} icon={CalendarDays} />
        <StatCard title="Toplam gol" value={s.totalGoals} sub={`Maç başı ${dec(s.avgGoalsPerMatch)}`} icon={Target} accent="#FDB913" />
        <StatCard title="Toplam asist" value={s.totalAssists} sub={`Maç başı ${dec(s.avgAssistsPerMatch)}`} icon={Swords} />
        <StatCard title="Maçın adamı" value={s.motmCount} sub={`Maçın adamı oranı ${pct(s.motmRate)}`} icon={Star} accent="#FDB913" />
        <StatCard title="Genel kazanma oranı" value={pct(s.winRate)} sub={`${s.wins} galibiyet / ${s.totalMatches} maç`} icon={Trophy} />
        <div className="card p-5">
          <div className="mb-3 text-sm text-ink/70">Takım bazlı performans</div>
          {[["yellow", s.yellowTeamMatches, s.yellowTeamWinRate], ["red", s.redTeamMatches, s.redTeamWinRate]].map(([t, n, w]) => (
            <div key={t} className="mb-3 last:mb-0">
              <div className="flex justify-between text-sm"><TeamDot team={t} /><span className="tabular-nums">{n} maç · {n ? pct(w) : "–"} kazanma</span></div>
              <div className="mt-1 h-2 rounded-full bg-bg"><div className="h-2 rounded-full" style={{ width: `${n ? w : 0}%`, background: TEAMS[t].color }} /></div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-3 text-sm text-ink/70">Mevki dağılımı</div>
          {POS.map((k) => (
            <div key={k} className="mb-2 grid grid-cols-[70px_1fr_56px] items-center gap-3 text-sm">
              <span>{k}</span>
              <div className="h-3 rounded bg-bg"><div className="h-3 rounded bg-vurgu ring-1 ring-sky-400/40" style={{ width: `${(s.positionBreakdown[k] / maxPos) * 100}%` }} /></div>
              <span className="text-right tabular-nums">{s.positionBreakdown[k]} maç</span>
            </div>
          ))}
        </div>
        {s.positionBreakdown.Kaleci > 0 ? (
          <div className="card p-5">
            <div className="mb-3 flex items-center gap-2 text-sm text-ink/70"><Hand size={16} /> Kaleci istatistikleri ({s.positionBreakdown.Kaleci} maç)</div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[["Toplam kurtarış", s.totalSaves], ["Maç başı kurtarış", dec(s.avgSavesPerMatch)], ["Kurtarış yüzdesi", pct(s.savePct)], ["Toplam yediği gol", s.totalConceded], ["Maç başı yediği gol", dec(s.avgConcededPerMatch)], ["Gol yemediği maç", s.cleanSheets]].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-bg/60 p-3"><div className="font-display text-3xl font-bold tabular-nums">{v}</div><div className="text-xs text-ink/60">{k}</div></div>
              ))}
            </div>
          </div>
        ) : (
          <div className="card flex items-center p-5 text-sm text-ink/60"><Hand size={16} className="mr-2" /> Bu oyuncu henüz kalede oynamadı.</div>
        )}
      </div>

      <SectionTitle>Son 5 maç</SectionTitle>
      {last5.length ? (
        <div className="card overflow-x-auto">
          <table className="tbl min-w-[520px]">
            <thead><tr><th className="th text-left">Tarih</th><th className="th text-left">Takım</th><th className="th text-left">Mevki</th><th className="th text-right">Gol</th><th className="th text-right">Asist</th><th className="th text-center">Sonuç</th></tr></thead>
            <tbody>{last5.map((h) => (
              <tr key={h.matchId} className="row cursor-pointer" onClick={() => go("mac-" + h.matchId)}>
                <td className="td whitespace-nowrap">{fmtDate(h.date)} {h.motm && <Star size={14} className="ml-1 inline text-sari" aria-label="Maçın adamı" />}</td>
                <td className="td"><TeamDot team={h.team} /></td><td className="td">{h.position}</td>
                <td className="td text-right tabular-nums">{h.goals}</td><td className="td text-right tabular-nums">{h.assists}</td>
                <td className="td text-center"><ResultPill r={h.result} /></td>
              </tr>))}
            </tbody>
          </table>
        </div>
      ) : <Empty>Bu oyuncu henüz maç oynamadı.</Empty>}
    </>
  );
}

/* ---------- saha dizilişi (kadro görünümü) ---------- */
const ROWS_TOP = ["Kaleci", "Defans", "Orta", "Forvet"];          // kırmızı: üst yarı, kaleden ortaya
const ROWS_BOTTOM = ["Forvet", "Orta", "Defans", "Kaleci"];       // sarı: alt yarı, ortadan kaleye
function PitchLines() {
  return (
    <svg viewBox="0 0 68 105" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <pattern id="mow" width="68" height="21" patternUnits="userSpaceOnUse"><rect width="68" height="10.5" fill="#2f7d3b" /><rect y="10.5" width="68" height="10.5" fill="#2a7235" /></pattern>
        <radialGradient id="lite" cx="50%" cy="50%" r="70%"><stop offset="0" stopColor="#fff" stopOpacity=".10" /><stop offset="1" stopColor="#000" stopOpacity=".25" /></radialGradient>
      </defs>
      <rect width="68" height="105" fill="url(#mow)" /><rect width="68" height="105" fill="url(#lite)" />
      <g fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth=".35">
        <rect x="2" y="2" width="64" height="101" rx=".5" />
        <line x1="2" y1="52.5" x2="66" y2="52.5" /><circle cx="34" cy="52.5" r="9.15" />
        <rect x="13.85" y="2" width="40.3" height="16.5" /><rect x="24.85" y="2" width="18.3" height="5.5" />
        <rect x="13.85" y="86.5" width="40.3" height="16.5" /><rect x="24.85" y="97.5" width="18.3" height="5.5" />
        <path d="M26.7 18.5a9.15 9.15 0 0 0 14.6 0M26.7 86.5a9.15 9.15 0 0 1 14.6 0" />
      </g>
      <g fill="#fff" fillOpacity=".6"><circle cx="34" cy="52.5" r=".5" /><circle cx="34" cy="13" r=".4" /><circle cx="34" cy="92" r=".4" /></g>
    </svg>
  );
}
function PitchPlayer({ x, team, p, stats, onClick }) {
  const surname = p ? p.lastName : "?";
  const Tag = onClick ? "button" : "a";
  const props = onClick ? { type: "button", onClick } : { href: "#oyuncu-" + x.playerId };
  return (
    <Tag {...props} className="group flex w-[72px] flex-col items-center gap-1 text-center sm:w-[92px]" title={fullName(p)}>
      <span className="relative">
        <span className="block rounded-full p-[3px] shadow-lg shadow-black/40 transition group-hover:scale-105" style={{ background: TEAMS[team].color }}>
          <span className="block rounded-full ring-2 ring-black/30"><Avatar p={p} size={48} team={team} /></span>
        </span>
        {stats && x.motm && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-sari text-bg shadow" aria-label="Maçın adamı"><Star size={12} fill="currentColor" /></span>}
        {stats && x.goals > 0 && <span className="absolute -bottom-1 -left-2 flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full bg-white px-1 text-[11px] font-bold text-bg shadow"><Ball />{x.goals > 1 ? x.goals : ""}</span>}
        {stats && x.assists > 0 && <span className="absolute -bottom-1 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-vurgu px-1 text-[11px] font-bold text-ink shadow ring-1 ring-white/30">A{x.assists > 1 ? x.assists : ""}</span>}
      </span>
      <span className="max-w-full truncate rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-white sm:text-xs">{surname}</span>
      {stats && x.position === "Kaleci" && (x.saves > 0 || x.conceded > 0) && <span className="-mt-0.5 rounded bg-black/40 px-1 text-[10px] text-white/80">{x.saves} kurtarış</span>}
    </Tag>
  );
}
function Ball() {
  return (
    <svg viewBox="0 0 20 20" width="11" height="11" aria-label="gol"><circle cx="10" cy="10" r="9" fill="#fff" stroke="#1A1A2E" strokeWidth="1.5" /><path d="M10 5.5l3.3 2.4-1.3 3.9H8l-1.3-3.9z" fill="#1A1A2E" /></svg>
  );
}
function Pitch({ yellow = [], red = [], pmap, stats, onPick, score }) {
  const half = (team, list, order) => {
    const rows = order.map((pos) => list.map((x, i) => ({ x, i })).filter(({ x }) => x.position === pos)).filter((r) => r.length);
    return (
      <div className={`relative z-10 flex flex-1 flex-col justify-around ${team === "red" ? "pb-6 pt-2" : "pb-2 pt-6"}`}>
        {rows.map((r, k) => (
          <div key={k} className="flex justify-evenly py-1">
            {r.map(({ x, i }) => <PitchPlayer key={x.playerId} x={x} team={team} p={pmap.get(x.playerId)} stats={stats} onClick={onPick ? () => onPick(team, i) : null} />)}
          </div>
        ))}
        {!rows.length && <div className="text-center text-sm text-white/70">{TEAMS[team].label} takımda oyuncu yok</div>}
      </div>
    );
  };
  return (
    <div className="mx-auto w-full max-w-[620px]">
      <div className="relative flex aspect-[68/105] w-full flex-col rounded-2xl ring-1 ring-white/10 shadow-2xl shadow-black/50">
        <div className="absolute inset-0 overflow-hidden rounded-2xl"><PitchLines /></div>
        <div className="absolute left-3 top-3 z-20 rounded-md px-2 py-0.5 font-display text-sm font-bold" style={{ background: TEAMS.red.color, color: "#fff" }}>Kırmızı{score ? ` · ${score.red}` : ""}</div>
        <div className="absolute bottom-3 left-3 z-20 rounded-md px-2 py-0.5 font-display text-sm font-bold" style={{ background: TEAMS.yellow.color, color: "#1A1A2E" }}>Sarı{score ? ` · ${score.yellow}` : ""}</div>
        <div className="absolute right-3 top-3 z-20 rounded-md bg-black/50 px-2 py-0.5 text-xs font-semibold text-white">{formationOf(red).slice(1).join("-")}</div>
        <div className="absolute bottom-3 right-3 z-20 rounded-md bg-black/50 px-2 py-0.5 text-xs font-semibold text-white">{formationOf(yellow).slice(1).join("-")}</div>
        {half("red", red, ROWS_TOP)}
        {half("yellow", yellow, ROWS_BOTTOM)}
      </div>
    </div>
  );
}

/* ---------- USER: maç detayı ---------- */
function Roster({ m, team, pmap }) {
  const list = (m.perfs || []).filter((p) => p.team === team).sort((a, b) => POS.indexOf(a.position) - POS.indexOf(b.position));
  const t = TEAMS[team];
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3 font-display text-xl font-bold" style={{ background: t.color, color: team === "yellow" ? "#1A1A2E" : "#fff" }}>
        <span>{t.label} takım</span><span className="tabular-nums">{team === "yellow" ? m.yellowScore : m.redScore}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="tbl min-w-[400px]">
          <thead><tr><th className="th text-left">Oyuncu</th><th className="th text-left">Mevki</th><th className="th text-right">Gol</th><th className="th text-right">Asist</th></tr></thead>
          <tbody>{list.map((pf) => {
            const p = pmap.get(pf.playerId);
            return (
              <tr key={pf.playerId} className={`row ${pf.motm ? "!bg-sari/15" : ""}`}>
                <td className="td"><a href={"#oyuncu-" + pf.playerId} className="flex items-center gap-3 hover:text-sari"><Avatar p={p} size={40} team={team} /><span className="font-medium">{fullName(p)}</span>{pf.motm && <span className="badge bg-sari text-bg"><Star size={12} /> Maçın adamı</span>}</a></td>
                <td className="td">{pf.position}</td><td className="td text-right tabular-nums">{pf.goals}</td><td className="td text-right tabular-nums">{pf.assists}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
function MotmCard({ m, pmap }) {
  const list = (m.perfs || []).filter((x) => x.motm);
  if (!list.length) return null;
  return (
    <div className="card mt-4 p-4">
      <div className="mb-3 flex items-center gap-2 text-sm text-sari"><Star size={16} /> Maçın adamı</div>
      <div className="flex flex-wrap gap-4">
        {list.map((x) => { const p = pmap.get(x.playerId); return (
          <a key={x.playerId} href={"#oyuncu-" + x.playerId} className="flex items-center gap-4 hover:text-sari">
            <span className="relative block rounded-full p-[3px]" style={{ background: TEAMS[x.team].color }}><Avatar p={p} size={72} team={x.team} /></span>
            <span className="min-w-0">
              <span className="block font-display text-2xl font-bold leading-tight">{fullName(p)}</span>
              <span className="block text-sm text-ink/60">{TEAMS[x.team].label} · {x.position} · {x.goals} gol · {x.assists} asist</span>
            </span>
          </a>); })}
      </div>
    </div>
  );
}
function Scorers({ m, pmap }) {
  const all = m.perfs || [];
  if (!all.some((x) => x.goals > 0 || x.assists > 0)) return null;
  return (
    <div className="card mt-4 grid gap-4 p-4 sm:grid-cols-2">
      {["yellow", "red"].map((t) => {
        const list = all.filter((x) => x.team === t && (x.goals > 0 || x.assists > 0)).sort((a, b) => b.goals - a.goals || b.assists - a.assists);
        return (
          <div key={t}>
            <div className={`mb-2 font-display text-lg font-bold uppercase tracking-wide ${t === "yellow" ? "text-sari" : "text-kirmizi"}`}>{TEAMS[t].label} · goller & asistler</div>
            {list.length ? (
              <ul className="grid gap-2">{list.map((x) => { const p = pmap.get(x.playerId); return (
                <li key={x.playerId}><a href={"#oyuncu-" + x.playerId} className="flex items-center gap-3 rounded-lg bg-bg/60 px-2 py-2 hover:text-sari">
                  <Avatar p={p} size={40} team={t} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{fullName(p)}</span>
                  {x.goals > 0 && <span className="flex items-center gap-1 text-sm tabular-nums"><Ball /> {x.goals}</span>}
                  {x.assists > 0 && <span className="text-sm text-ink/60 tabular-nums">A {x.assists}</span>}
                </a></li>); })}</ul>
            ) : <div className="text-sm text-ink/50">Gol yok</div>}
          </div>
        );
      })}
    </div>
  );
}
function MatchDetail({ m, pmap, title }) {
  if (!m) return <Empty>Henüz maç kaydı yok.</Empty>;
  return (
    <>
      <h1 className="mb-4 font-display text-4xl font-bold">{title}</h1>
      <MatchCard m={m} hero />
      <MotmCard m={m} pmap={pmap} />
      <Scorers m={m} pmap={pmap} />
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Pitch yellow={(m.perfs || []).filter((x) => x.team === "yellow")} red={(m.perfs || []).filter((x) => x.team === "red")} pmap={pmap} stats score={{ yellow: m.yellowScore, red: m.redScore }} />
        <div className="grid gap-4"><Roster m={m} team="yellow" pmap={pmap} /><Roster m={m} team="red" pmap={pmap} /></div>
      </div>
    </>
  );
}

/* ---------- USER: gelecek maç ---------- */
function Lineup({ next, pmap, compact }) {
  return (
    <div className={`grid gap-4 ${compact ? "md:grid-cols-2" : ""}`}>
      {["yellow", "red"].map((t) => {
        const list = [...(next[t] || [])].sort((a, b) => POS.indexOf(a.position) - POS.indexOf(b.position));
        return (
          <div key={t} className="card overflow-hidden">
            <div className="px-5 py-3 font-display text-xl font-bold" style={{ background: TEAMS[t].color, color: t === "yellow" ? "#1A1A2E" : "#fff" }}>{TEAMS[t].label} takım · {list.length} oyuncu</div>
            <ul className={compact ? "grid grid-cols-1 sm:grid-cols-2" : ""}>
              {list.map((x) => { const p = pmap.get(x.playerId); return (
                <li key={x.playerId} className="flex items-center gap-3 border-b border-white/5 px-5 py-2.5">
                  <Avatar p={p} size={30} team={t} /><a className="flex-1 font-medium hover:text-sari" href={"#oyuncu-" + x.playerId}>{fullName(p)}</a><span className="text-sm text-ink/60">{x.position}</span>
                </li>); })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
function NextMatchPage({ next, pmap }) {
  if (!next || !(next.yellow?.length || next.red?.length)) return <Empty>Gelecek maç kadrosu henüz açıklanmadı.</Empty>;
  return (<><h1 className="mb-1 font-display text-4xl font-bold">Gelecek maç kadrosu</h1><p className="mb-4 text-ink/60">{next.date ? fmtDate(next.date) : "Tarih belirtilmedi"} · Kendini sahada bul!</p><div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><Pitch yellow={next.yellow || []} red={next.red || []} pmap={pmap} /><Lineup next={next} pmap={pmap} /></div></>);
}

/* ---------- ADMIN: login ---------- */
function Login({ onOk }) {
  const [u, setU] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    try { const j = await apiReq("POST", "login", { username: u.trim(), password: pw }); ss.set("adminAuth", j.token); onOk(); }
    catch (er) { setErr(errText(er)); }
  };
  return (
    <form onSubmit={submit} className="card mx-auto mt-6 max-w-sm p-6">
      <div className="mb-4 flex items-center gap-2"><Lock className="text-sari" /><h1 className="font-display text-3xl font-bold">Admin girişi</h1></div>
      <label className="lbl" htmlFor="lu">Kullanıcı adı</label>
      <input id="lu" className="inp mb-3" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} />
      <label className="lbl" htmlFor="lp">Şifre</label>
      <input id="lp" type="password" className="inp mb-3" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      {err && <div className="mb-3 text-sm text-red-300">{err}</div>}
      <button className="btn btn-primary w-full justify-center">Giriş yap</button>
    </form>
  );
}

/* ---------- ADMIN: maç girişi (oyuncuya tıkla, istatistik gir) ---------- */
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const blankPerf = (playerId, position) => ({ playerId, position, goals: 0, assists: 0, saves: 0, conceded: 0, motm: false });
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
function Stepper({ label, value, onChange, id }) {
  return (
    <div>
      <label className="lbl" htmlFor={id}>{label}</label>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-icon text-xl" aria-label={label + " azalt"} onClick={() => onChange(Math.max(0, value - 1))}><Minus size={18} /></button>
        <input id={id} inputMode="numeric" className="inp w-16 text-center font-display text-2xl font-bold" value={value}
          onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, "") || "0", 10); onChange(Math.min(99, n)); }} />
        <button type="button" className="btn-icon text-xl" aria-label={label + " artır"} onClick={() => onChange(value + 1)}><Plus size={18} /></button>
      </div>
    </div>
  );
}
function MatchEntry({ players, matches, next, edit, db, toast, onDone }) {
  const DRAFT = "macTaslak";
  const [f, setF] = useState(() => edit
    ? { id: edit.id, date: edit.date, yellow: edit.perfs.filter((p) => p.team === "yellow").map((p) => ({ ...p })), red: edit.perfs.filter((p) => p.team === "red").map((p) => ({ ...p })) }
    : ls.get(DRAFT) || { id: null, date: todayLocal(), yellow: [], red: [] });
  const [sel, setSel] = useState(null);       // {team, idx}
  const [adding, setAdding] = useState(null); // {team, playerId, position, first, last}
  const [errs, setErrs] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!edit) ls.set(DRAFT, f); }, [f, edit]);
  const pmap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const used = new Set([...f.yellow, ...f.red].map((x) => x.playerId));
  const sum = (t, k) => f[t].reduce((a, x) => a + (x[k] || 0), 0);
  const ys = sum("yellow", "goals"), rs = sum("red", "goals");
  const updSel = (patch) => setF((s) => {
    let st = { ...s, [sel.team]: s[sel.team].map((x, j) => (j === sel.idx ? { ...x, ...patch } : x)) };
    if (patch.motm) for (const t of ["yellow", "red"]) st[t] = st[t].map((x, j) => (t === sel.team && j === sel.idx ? x : { ...x, motm: false }));
    return st;
  });
  const cur = sel && f[sel.team][sel.idx];
  const fromNext = () => setF((s) => ({ ...s, date: next.date || s.date, yellow: next.yellow.map((x) => blankPerf(x.playerId, x.position)), red: next.red.map((x) => blankPerf(x.playerId, x.position)) }));
  const addPlayer = async () => {
    let pid = adding.playerId;
    if (pid === "__new") {
      const fn = (adding.first || "").trim(), ln = (adding.last || "").trim();
      if (!fn || !ln) return setAdding({ ...adding, err: "Ad ve soyad gerekli." });
      if (players.some((p) => norm(fullName(p)) === norm(fn + " " + ln))) return setAdding({ ...adding, err: "Bu isimde oyuncu zaten var, listeden seçin." });
      pid = newId("p");
      try { await db.current.collection("players").doc(pid).set({ firstName: fn, lastName: ln, preferredPosition: adding.position }); }
      catch (e) { return setAdding({ ...adding, err: errText(e) }); }
    }
    if (!pid) return setAdding({ ...adding, err: "Bir oyuncu seçin." });
    const t = adding.team, idx = f[t].length;
    setF((s) => ({ ...s, [t]: [...s[t], blankPerf(pid, adding.position)] }));
    setAdding(null); setSel({ team: t, idx });
  };
  const save = async () => {
    const e = [];
    if (!f.date) e.push("Maç tarihi seçin.");
    if (!f.yellow.length || !f.red.length) e.push("Her iki takıma da en az bir oyuncu ekleyin.");
    if (matches.some((m) => m.date === f.date && m.id !== f.id)) e.push(`${fmtDate(f.date)} tarihinde kayıtlı başka bir maç var. Maç Geçmişi'nden düzenleyebilirsiniz.`);
    setErrs(e); if (e.length) return;
    setBusy(true);
    try {
      const id = f.id || "m" + f.date.replace(/-/g, "");
      await db.current.collection("matches").doc(id).set({
        date: f.date, yellowScore: ys, redScore: rs, winnerTeam: winnerOf(ys, rs), createdAt: edit?.createdAt || new Date().toISOString(),
        perfs: [...f.yellow.map((x) => ({ ...x, team: "yellow" })), ...f.red.map((x) => ({ ...x, team: "red" }))],
      });
      toast(edit ? "Maç güncellendi." : `${fmtDate(f.date)} maçı kaydedildi (${ys}-${rs}).`);
      if (!edit) ls.set(DRAFT, null);
      onDone();
    } catch (er) { toast(errText(er), true); }
    setBusy(false);
  };
  const warn = [];
  if ((f.yellow.length || f.red.length) && (f.yellow.length !== 7 || f.red.length !== 7)) warn.push(`Kadro ${f.yellow.length}+${f.red.length} oyuncu (genelde 7+7).`);
  for (const t of ["yellow", "red"]) if (f[t].length && !is321(f[t])) { const [k, d, o, fw] = formationOf(f[t]); warn.push(`${TEAMS[t].label} takım 1+3-2-1 dizilişinde değil (Kaleci ${k}, Defans ${d}, Orta ${o}, Forvet ${fw}).`); }
  if (ys + rs > 0 && ![...f.yellow, ...f.red].some((x) => x.motm)) warn.push("Maçın adamı seçilmedi.");

  return (
    <div>
      <div className="card pitch relative mb-4 overflow-hidden p-5">
        <div className="relative flex flex-wrap items-end gap-3">
          <div><label className="lbl" htmlFor="md">Maç tarihi</label><input id="md" type="date" className="inp" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          {!edit && next && (next.yellow?.length || 0) > 0 && <button className="btn btn-ghost" onClick={fromNext}><ClipboardList size={16} /> Gelecek maç kadrosundan doldur</button>}
          <div className="ml-auto flex gap-2">
            {edit ? <button className="btn btn-ghost" onClick={onDone}>Vazgeç</button>
              : <button className="btn btn-ghost" onClick={() => { setF({ id: null, date: todayLocal(), yellow: [], red: [] }); setErrs([]); }}><X size={16} /> Temizle</button>}
            <button className="btn btn-primary disabled:opacity-40" disabled={busy} onClick={save}><Save size={16} /> {edit ? "Değişiklikleri Kaydet" : "Maçı Kaydet"}</button>
          </div>
        </div>
        <div className="relative mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="text-right font-display text-xl font-semibold uppercase text-sari">Sarı</div>
          <Score m={{ yellowScore: ys, redScore: rs, winnerTeam: winnerOf(ys, rs) }} big />
          <div className="font-display text-xl font-semibold uppercase text-kirmizi">Kırmızı</div>
        </div>
        <p className="relative mt-2 text-center text-sm text-ink/60">Skor, oyuncuların gollerinden otomatik hesaplanır. Bir oyuncuya tıklayıp istatistiklerini girin.</p>
      </div>
      {errs.map((e) => <div key={e} className="alert mb-2 border-kirmizi/60 bg-kirmizi/10"><AlertTriangle size={18} className="shrink-0 text-kirmizi" />{e}</div>)}
      {warn.map((e) => <div key={e} className="alert mb-2 border-sari/50 bg-sari/10"><AlertTriangle size={18} className="shrink-0 text-sari" />{e}</div>)}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="lg:sticky lg:top-20"><Pitch yellow={f.yellow} red={f.red} pmap={pmap} stats onPick={(team, idx) => setSel({ team, idx })} score={{ yellow: ys, red: rs }} /><p className="mt-2 text-center text-sm text-ink/60">Sahadaki oyuncuya tıklayarak da istatistik girebilirsin.</p></div>
      <div className="grid gap-4">
        {["yellow", "red"].map((t) => (
          <div key={t} className="card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 font-display text-xl font-bold" style={{ background: TEAMS[t].color, color: t === "yellow" ? "#1A1A2E" : "#fff" }}>
              <span>{TEAMS[t].label} takım</span><span className="tabular-nums">{f[t].length} oyuncu</span>
            </div>
            <ul>
              {f[t].map((x, i) => { const p = pmap.get(x.playerId); return (
                <li key={x.playerId}>
                  <button className="flex w-full items-center gap-3 border-b border-white/5 px-4 py-3 text-left transition hover:bg-vurgu/50" onClick={() => setSel({ team: t, idx: i })}>
                    <Avatar p={p} size={34} team={t} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{fullName(p)}</span><span className="text-xs text-ink/60">{x.position}</span></span>
                    {x.motm && <Star size={16} className="text-sari" aria-label="Maçın adamı" />}
                    <span className="badge bg-white/5 tabular-nums">{x.goals} G</span><span className="badge bg-white/5 tabular-nums">{x.assists} A</span>
                    {x.position === "Kaleci" && <span className="badge bg-white/5 tabular-nums">{x.saves} K</span>}
                    <Pencil size={16} className="text-ink/40" />
                  </button>
                </li>); })}
            </ul>
            <div className="p-4"><button className="btn btn-ghost w-full justify-center" onClick={() => setAdding({ team: t, playerId: "", position: POS.find((k) => f[t].filter((x) => x.position === k).length < NEED[k]) || "Orta" })}><Plus size={16} /> Oyuncu Ekle</button></div>
          </div>
        ))}
      </div>
      </div>

      {cur && (
        <Modal title={fullName(pmap.get(cur.playerId))} onClose={() => setSel(null)}>
          <div className="mb-4 flex items-center gap-2 text-sm"><TeamDot team={sel.team} /> takım</div>
          <label className="lbl" htmlFor="sp">Mevki</label>
          <select id="sp" className="inp mb-4" value={cur.position} onChange={(e) => updSel({ position: e.target.value })}>{POS.map((p) => <option key={p}>{p}</option>)}</select>
          <div className="grid grid-cols-2 gap-4">
            <Stepper id="sg" label="Gol" value={cur.goals} onChange={(v) => updSel({ goals: v })} />
            <Stepper id="sa" label="Asist" value={cur.assists} onChange={(v) => updSel({ assists: v })} />
            {cur.position === "Kaleci" && <Stepper id="sk" label="Kurtarış" value={cur.saves} onChange={(v) => updSel({ saves: v })} />}
            {cur.position === "Kaleci" && <Stepper id="sy" label="Yediği Gol" value={cur.conceded} onChange={(v) => updSel({ conceded: v })} />}
          </div>
          <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl bg-white/5 px-4">
            <input type="checkbox" className="h-5 w-5 accent-[#FDB913]" checked={cur.motm} onChange={(e) => updSel({ motm: e.target.checked })} />
            <Star size={18} className="text-sari" /> Maçın adamı
          </label>
          <div className="mt-5 flex justify-between gap-2">
            <button className="btn btn-danger" onClick={() => { setF((s) => ({ ...s, [sel.team]: s[sel.team].filter((_, j) => j !== sel.idx) })); setSel(null); }}><Trash2 size={16} /> Takımdan çıkar</button>
            <button className="btn btn-primary" onClick={() => setSel(null)}><CheckCircle2 size={16} /> Tamam</button>
          </div>
        </Modal>
      )}
      {adding && (
        <Modal title={`${TEAMS[adding.team].label} takıma oyuncu ekle`} onClose={() => setAdding(null)}>
          <form onSubmit={(e) => { e.preventDefault(); addPlayer(); }}>
            <label className="lbl" htmlFor="ap">Oyuncu</label>
            <select id="ap" className="inp mb-3" value={adding.playerId} onChange={(e) => setAdding({ ...adding, playerId: e.target.value, err: "" })}>
              <option value="">Oyuncu seç…</option>
              {[...players].filter((p) => !used.has(p.id)).sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")).map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
              <option value="__new">+ Yeni oyuncu</option>
            </select>
            {adding.playerId === "__new" && (
              <div className="mb-3 grid grid-cols-2 gap-2">
                <div><label className="lbl" htmlFor="nf">Ad</label><input id="nf" className="inp" value={adding.first || ""} onChange={(e) => setAdding({ ...adding, first: e.target.value, err: "" })} /></div>
                <div><label className="lbl" htmlFor="nl">Soyad</label><input id="nl" className="inp" value={adding.last || ""} onChange={(e) => setAdding({ ...adding, last: e.target.value, err: "" })} /></div>
              </div>
            )}
            <label className="lbl" htmlFor="apos">Bu maçtaki mevki</label>
            <select id="apos" className="inp mb-3" value={adding.position} onChange={(e) => setAdding({ ...adding, position: e.target.value })}>{POS.map((p) => <option key={p}>{p}</option>)}</select>
            {adding.err && <div className="mb-3 text-sm text-red-300">{adding.err}</div>}
            <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={() => setAdding(null)}>İptal</button><button className="btn btn-primary"><Plus size={16} /> Ekle ve istatistik gir</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/* ---------- ADMIN: maç geçmişi ---------- */
function PerfTable({ m, pmap }) {
  return (
    <div className="overflow-x-auto">
      <table className="tbl min-w-[720px] text-sm">
        <thead><tr>{["Oyuncu", "Takım", "Mevki", "Gol", "Asist", "Kurtarış", "Yediği Gol", "M. Adamı"].map((h, i) => <th key={h} className={`th ${i > 2 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
        <tbody>{[...(m.perfs || [])].sort((a, b) => a.team.localeCompare(b.team) || POS.indexOf(a.position) - POS.indexOf(b.position)).map((pf) => (
          <tr key={pf.playerId} className="row">
            <td className="td font-medium">{fullName(pmap.get(pf.playerId))}</td><td className="td"><TeamDot team={pf.team} /></td><td className="td">{pf.position}</td>
            <td className="td text-right tabular-nums">{pf.goals}</td><td className="td text-right tabular-nums">{pf.assists}</td><td className="td text-right tabular-nums">{pf.saves}</td><td className="td text-right tabular-nums">{pf.conceded}</td>
            <td className="td text-right">{pf.motm ? <Star size={16} className="ml-auto text-sari" /> : "–"}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}
function MatchHistory({ matches, pmap, db, toast, onEdit }) {
  const [detail, setDetail] = useState(null); const [del, setDel] = useState(null);
  const list = [...matches].sort((a, b) => (a.date < b.date ? 1 : -1));
  const doDelete = async () => {
    const m = del; setDel(null); setDetail(null);
    try { await db.current.collection("matches").doc(m.id).delete(); toast(`${fmtDate(m.date)} maçı silindi.`); } catch (e) { toast(errText(e), true); }
  };
  if (!list.length) return <Empty>Kayıtlı maç yok.</Empty>;
  return (
    <>
      <div className="card overflow-x-auto">
        <table className="tbl min-w-[560px]">
          <thead><tr><th className="th text-left">Tarih</th><th className="th text-center">Skor</th><th className="th text-right">Oyuncu</th><th className="th text-right">İşlemler</th></tr></thead>
          <tbody>{list.map((m) => (
            <tr key={m.id} className="row">
              <td className="td whitespace-nowrap">{fmtDate(m.date)}</td>
              <td className="td text-center font-display text-xl font-bold tabular-nums"><span className="text-sari">{m.yellowScore}</span> – <span className="text-kirmizi">{m.redScore}</span></td>
              <td className="td text-right tabular-nums">{(m.perfs || []).length}</td>
              <td className="td"><div className="flex justify-end gap-2"><button className="btn btn-ghost" onClick={() => setDetail(m)}><Eye size={16} /> Detay Gör</button><button className="btn btn-ghost" onClick={() => onEdit(m)}><Pencil size={16} /> Düzenle</button><button className="btn btn-danger" onClick={() => setDel(m)}><Trash2 size={16} /> Sil</button></div></td>
            </tr>))}
          </tbody>
        </table>
      </div>
      {detail && (
        <Modal wide title={`${fmtDate(detail.date)} · ${detail.yellowScore}–${detail.redScore}`} onClose={() => setDetail(null)}>
          <div className="mb-3"><WinnerBadge m={detail} /></div>
          <PerfTable m={detail} pmap={pmap} />
          <div className="mt-4 flex justify-end gap-2"><button className="btn btn-ghost" onClick={() => { const m = detail; setDetail(null); onEdit(m); }}><Pencil size={16} /> Oyuncu istatistiklerini düzenle</button><button className="btn btn-danger" onClick={() => setDel(detail)}><Trash2 size={16} /> Bu maçı sil</button></div>
        </Modal>
      )}
      {del && <Confirm text={`${fmtDate(del.date)} tarihli maç ve ${(del.perfs || []).length} performans kaydı kalıcı olarak silinecek. İstatistikler yeniden hesaplanır.`} onYes={doDelete} onNo={() => setDel(null)} />}
    </>
  );
}

/* ---------- ADMIN: kadro oluşturucu ---------- */
function toSlots(list) {
  const pool = (list || []).map((x) => ({ ...x }));
  const slots = FORMATION.map((pos) => { const k = pool.findIndex((x) => x.position === pos); return { position: pos, playerId: k >= 0 ? pool.splice(k, 1)[0].playerId : "" }; });
  for (const sl of slots) if (!sl.playerId && pool.length) sl.playerId = pool.shift().playerId;
  return slots;
}
function LineupBuilder({ players, next, db, toast }) {
  const lbPmap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const [f, setF] = useState(() => ({ date: next?.date || "", yellow: toSlots(next?.yellow), red: toSlots(next?.red) }));
  const [errs, setErrs] = useState([]);
  const sortedPlayers = useMemo(() => [...players].sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")), [players]);
  const upd = (t, i, playerId) => setF((s) => ({ ...s, [t]: s[t].map((x, j) => (j === i ? { ...x, playerId } : x)) }));
  const used = new Map(); ["yellow", "red"].forEach((t) => f[t].forEach((x) => x.playerId && used.set(x.playerId, (used.get(x.playerId) || 0) + 1)));
  const validate = () => {
    const e = [];
    for (const t of ["yellow", "red"]) {
      const empty = f[t].filter((x) => !x.playerId).map((x) => x.position);
      if (empty.length) e.push(`${TEAMS[t].label} takımda boş yuva var: ${empty.join(", ")}.`);
    }
    const dups = [...used.entries()].filter(([, n]) => n > 1).map(([id]) => fullName(lbPmap.get(id)));
    if (dups.length) e.push(`Aynı oyuncu birden fazla kez seçilmiş: ${dups.join(", ")}.`);
    return e;
  };
  const save = async () => {
    const e = validate(); setErrs(e); if (e.length) return;
    try { await db.current.doc("config/nextMatch").set({ date: f.date || null, formation: "3-2-1", yellow: f.yellow, red: f.red, updatedAt: new Date().toISOString() }); toast("Gelecek maç kadrosu kaydedildi ve yayında."); }
    catch (er) { toast(errText(er), true); }
  };
  const unpublish = async () => { try { await db.current.doc("config/nextMatch").delete(); toast("Kadro yayından kaldırıldı."); } catch (er) { toast(errText(er), true); } };
  const autoFill = (t) => setF((s) => {
    const taken = new Set([...s.yellow, ...s.red].map((x) => x.playerId).filter(Boolean));
    const slots = s[t].map((x) => ({ ...x }));
    for (const sl of slots) {
      if (sl.playerId) continue;
      const cand = sortedPlayers.find((p) => !taken.has(p.id) && p.preferredPosition === sl.position) || sortedPlayers.find((p) => !taken.has(p.id));
      if (cand) { sl.playerId = cand.id; taken.add(cand.id); }
    }
    return { ...s, [t]: slots };
  });
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div><label className="lbl" htmlFor="nd">Maç tarihi (opsiyonel)</label><input id="nd" type="date" className="inp" value={f.date || ""} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <span className="badge mb-3 bg-vurgu text-ink">Diziliş: 1 kaleci + 3-2-1</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn btn-ghost" onClick={() => { setF({ date: "", yellow: toSlots([]), red: toSlots([]) }); setErrs([]); }}><X size={16} /> Temizle</button>
          {next && <button className="btn btn-ghost" onClick={unpublish}><Trash2 size={16} /> Yayından kaldır</button>}
          <button className="btn btn-primary" onClick={save}><Save size={16} /> Kadroyu Kaydet</button>
        </div>
      </div>
      {errs.length > 0 && <div className="mb-4 space-y-2">{errs.map((e) => <div key={e} className="alert border-kirmizi/60 bg-kirmizi/10"><AlertTriangle size={18} className="shrink-0 text-kirmizi" />{e}</div>)}</div>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-20"><Pitch yellow={f.yellow.filter((x) => x.playerId)} red={f.red.filter((x) => x.playerId)} pmap={lbPmap} onPick={() => {}} /></div>
        <div className="grid gap-4">
          {["yellow", "red"].map((t) => (
            <div key={t} className="card overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3 font-display text-xl font-bold" style={{ background: TEAMS[t].color, color: t === "yellow" ? "#1A1A2E" : "#fff" }}>
                <span>{TEAMS[t].label} takım</span><span className="tabular-nums">{f[t].filter((x) => x.playerId).length}/7</span>
              </div>
              <div className="space-y-2 p-4">
                {f[t].map((x, i) => (
                  <div key={i} className="grid grid-cols-[76px_minmax(0,1fr)_44px] items-center gap-2">
                    <span className="badge justify-center bg-white/5 text-ink/80">{x.position}</span>
                    <select aria-label={`${x.position} oyuncusu`} className={`inp ${x.playerId && used.get(x.playerId) > 1 ? "!border-kirmizi" : ""}`} value={x.playerId} onChange={(e) => upd(t, i, e.target.value)}>
                      <option value="">Oyuncu seç…</option>
                      {sortedPlayers.map((p) => <option key={p.id} value={p.id}>{fullName(p)}{p.preferredPosition === x.position ? " ★" : ""}{used.has(p.id) && p.id !== x.playerId ? " (seçili)" : ""}</option>)}
                    </select>
                    <button className="btn-icon" aria-label="Yuvayı boşalt" onClick={() => upd(t, i, "")}><X size={18} /></button>
                  </div>
                ))}
                <button className="btn btn-ghost w-full justify-center" onClick={() => autoFill(t)}><Users size={16} /> Boş yuvaları tercih edilen mevkiye göre doldur</button>
                <p className="text-xs text-ink/50">★ oyuncunun tercih ettiği mevki.</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- ADMIN: oyuncu yönetimi ---------- */
function PlayerAdmin({ players, stats, db, toast }) {
  const [edit, setEdit] = useState(null);
  const [q, setQ] = useState("");
  const list = [...players].filter((p) => norm(fullName(p)).includes(norm(q))).sort((a, b) => fullName(a).localeCompare(fullName(b), "tr"));
  const save = async () => {
    const fn = edit.firstName.trim(), ln = edit.lastName.trim();
    if (!fn || !ln) return setEdit({ ...edit, err: "Ad ve soyad boş olamaz." });
    if (players.some((p) => p.id !== edit.id && norm(fullName(p)) === norm(fn + " " + ln))) return setEdit({ ...edit, err: "Bu isimde bir oyuncu zaten var." });
    try {
      const id = edit.id || newId("p");
      await db.current.collection("players").doc(id).set({ firstName: fn, lastName: ln, preferredPosition: edit.preferredPosition });
      if (edit.photoData) await apiReq("PUT", "photo/" + id, { data: edit.photoData });
      else if (edit.removePhoto) await apiReq("DELETE", "photo/" + id);
      if (edit.photoData || edit.removePhoto) await db.current.reload();
      toast(edit.id ? "Oyuncu güncellendi." : "Oyuncu eklendi."); setEdit(null);
    } catch (e) { setEdit({ ...edit, err: errText(e) }); }
  };
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <input className="inp max-w-xs" placeholder="Oyuncu ara…" aria-label="Oyuncu ara" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-primary ml-auto" onClick={() => setEdit({ firstName: "", lastName: "", preferredPosition: "Orta" })}><Plus size={16} /> Oyuncu Ekle</button>
      </div>
      <div className="card overflow-x-auto">
        <table className="tbl min-w-[520px]">
          <thead><tr><th className="th text-left">Ad Soyad</th><th className="th text-left">Tercih ettiği mevki</th><th className="th text-right">Toplam maç</th><th className="th text-right"></th></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id} className="row">
              <td className="td"><span className="flex items-center gap-2"><Avatar p={p} size={30} /><span className="font-medium">{fullName(p)}</span></span></td>
              <td className="td">{p.preferredPosition}</td>
              <td className="td text-right tabular-nums">{stats.get(p.id)?.totalMatches || 0}</td>
              <td className="td text-right"><button className="btn btn-ghost" onClick={() => setEdit({ ...p })}><Pencil size={16} /> Düzenle</button></td>
            </tr>))}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal title={edit.id ? "Oyuncuyu düzenle" : "Yeni oyuncu"} onClose={() => setEdit(null)}>
          <form onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div className="mb-4 flex items-center gap-4">
              <Avatar p={{ ...edit, firstName: edit.firstName || "?", lastName: edit.lastName || "", photo: edit.removePhoto ? null : edit.photo }} size={88} />
              <div className="flex flex-wrap gap-2">
                <label className="btn btn-ghost cursor-pointer"><Camera size={16} /> {edit.photo || edit.photoData ? "Fotoğrafı değiştir" : "Fotoğraf ekle"}
                  <input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const f = e.target.files[0]; if (!f) return; try { setEdit({ ...edit, photoData: await resizeImage(f), removePhoto: false, err: "" }); } catch { setEdit({ ...edit, err: "Bu görsel okunamadı. JPG veya PNG deneyin." }); } }} />
                </label>
                {(edit.photo && !edit.removePhoto) || edit.photoData ? <button type="button" className="btn btn-danger" onClick={() => setEdit({ ...edit, photoData: null, removePhoto: !!edit.photo })}><Trash2 size={16} /> Kaldır</button> : null}
              </div>
            </div>
            <label className="lbl" htmlFor="pf">Ad</label><input id="pf" className="inp mb-3" value={edit.firstName} onChange={(e) => setEdit({ ...edit, firstName: e.target.value, err: "" })} />
            <label className="lbl" htmlFor="pl">Soyad</label><input id="pl" className="inp mb-3" value={edit.lastName} onChange={(e) => setEdit({ ...edit, lastName: e.target.value, err: "" })} />
            <label className="lbl" htmlFor="pp">Tercih ettiği mevki</label>
            <select id="pp" className="inp mb-3" value={edit.preferredPosition} onChange={(e) => setEdit({ ...edit, preferredPosition: e.target.value })}>{POS.map((p) => <option key={p}>{p}</option>)}</select>
            {edit.err && <div className="mb-3 text-sm text-red-300">{edit.err}</div>}
            <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>İptal</button><button className="btn btn-primary"><Save size={16} /> Kaydet</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

/* fotoğrafı ortadan kare kırpıp 320px JPEG'e küçültür */
function resizeImage(file, size = 320) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height), c = document.createElement("canvas");
      c.width = c.height = size;
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("img")); };
    img.src = url;
  });
}

/* ---------- ADMIN: şifre ---------- */
function PasswordChange({ toast }) {
  const [a, setA] = useState(""); const [b, setB] = useState(""); const [c, setC] = useState(""); const [err, setErr] = useState("");
  const submit = async (e) => {
    e.preventDefault(); setErr("");
    if (b !== c) return setErr("Yeni şifreler eşleşmiyor.");
    try { await apiReq("POST", "password", { old: a, new: b }); toast("Şifre değiştirildi."); setA(""); setB(""); setC(""); } catch (er) { setErr(errText(er)); }
  };
  return (
    <form onSubmit={submit} className="card max-w-sm p-5">
      <label className="lbl" htmlFor="o1">Mevcut şifre</label><input id="o1" type="password" className="inp mb-3" value={a} onChange={(e) => setA(e.target.value)} />
      <label className="lbl" htmlFor="o2">Yeni şifre</label><input id="o2" type="password" className="inp mb-3" value={b} onChange={(e) => setB(e.target.value)} />
      <label className="lbl" htmlFor="o3">Yeni şifre (tekrar)</label><input id="o3" type="password" className="inp mb-3" value={c} onChange={(e) => setC(e.target.value)} />
      {err && <div className="mb-3 text-sm text-red-300">{err}</div>}
      <button className="btn btn-primary"><KeyRound size={16} /> Şifreyi değiştir</button>
    </form>
  );
}

function Admin({ store, stats, pmap, toast }) {
  const [authed, setAuthed] = useState(() => !!ss.get("adminAuth"));
  const [tab, setTab] = useState("mac");
  const [edit, setEdit] = useState(null);
  if (!authed || !ss.get("adminAuth")) return <Login onOk={() => setAuthed(true)} />;
  const tabs = [["mac", edit ? "Maçı Düzenle" : "Maç Gir", Pencil], ["gecmis", "Maç Geçmişi", ClipboardList], ["kadro", "Kadro Oluştur", Shield], ["oyuncular", "Oyuncular", Users], ["sifre", "Şifre", KeyRound]];
  const common = { db: store.db, toast };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-4xl font-bold">Admin paneli</h1>
        <div className="flex gap-2">
          <a className="btn btn-ghost" href="/api/export.csv"><Download size={16} /> Kayıtları indir (Excel/CSV)</a>
          <button className="btn btn-ghost" onClick={async () => { await apiReq("POST", "logout").catch(() => {}); ss.set("adminAuth", null); setAuthed(false); }}><LogOut size={16} /> Çıkış</button>
        </div>
      </div>
      <div className="scroll-x mb-5 flex gap-1 overflow-x-auto rounded-xl bg-card p-1" role="tablist">
        {tabs.map(([k, l, I]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (k !== "mac") setEdit(null); }} className={`flex flex-none items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition ${tab === k ? "bg-vurgu text-ink ring-1 ring-sari/50" : "text-ink/70 hover:text-ink"}`}><I size={16} />{l}</button>
        ))}
      </div>
      {tab === "mac" && <MatchEntry key={edit?.id || "yeni"} players={store.players} matches={store.matches} next={store.next} edit={edit} {...common} onDone={() => { setEdit(null); setTab("gecmis"); }} />}
      {tab === "gecmis" && <MatchHistory matches={store.matches} pmap={pmap} onEdit={(m) => { setEdit(m); setTab("mac"); }} {...common} />}
      {tab === "kadro" && <LineupBuilder key={store.next?.updatedAt || "yeni"} players={store.players} next={store.next} {...common} />}
      {tab === "oyuncular" && <PlayerAdmin players={store.players} stats={stats} {...common} />}
      {tab === "sifre" && <PasswordChange toast={toast} />}
    </>
  );
}

/* ---------- uygulama ---------- */
function App() {
  const store = useStore();
  const route = useHash();
  const [toastMsg, setToastMsg] = useState(null);
  const toast = useCallback((text, bad) => { setToastMsg({ text, bad, t: Date.now() }); }, []);
  useEffect(() => { if (!toastMsg) return; const t = setTimeout(() => setToastMsg(null), 4000); return () => clearTimeout(t); }, [toastMsg]);
  const stats = useMemo(() => computeAllStats(store.matches), [store.matches]);
  const pmap = useMemo(() => new Map(store.players.map((p) => [p.id, p])), [store.players]);
  const lastMatch = useMemo(() => [...store.matches].sort((a, b) => (a.date < b.date ? 1 : -1))[0], [store.matches]);

  const nav = [["ana-sayfa", "Ana Sayfa", Home], ["son-mac", "Son Maç", Trophy], ["gelecek-mac", "Gelecek Maç", CalendarDays], ["admin", "Admin", Lock]];
  const active = route.startsWith("oyuncu-") ? "ana-sayfa" : route.startsWith("mac-") ? "son-mac" : route;
  let page;
  if (store.status === "loading") page = <div className="card p-10 text-center text-ink/60">Veriler yükleniyor…</div>;
  else if (store.status === "offline") page = <Empty>Sunucuya bağlanılamadı. Klasördeki start.bat (veya python server.py) çalışıyor mu?</Empty>;
  else if (route === "admin") page = <Admin store={store} stats={stats} pmap={pmap} toast={toast} />;
  else if (route.startsWith("oyuncu-")) page = <PlayerDetail id={route.slice(7)} pmap={pmap} stats={stats} />;
  else if (route.startsWith("mac-")) page = <MatchDetail m={store.matches.find((m) => m.id === route.slice(4))} pmap={pmap} title="Maç detayı" />;
  else if (route === "son-mac") page = <MatchDetail m={lastMatch} pmap={pmap} title="Son maç" />;
  else if (route === "gelecek-mac") page = <NextMatchPage next={store.next} pmap={pmap} />;
  else page = <Dashboard players={store.players} matches={store.matches} stats={stats} pmap={pmap} next={store.next} />;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/10 bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <a href="#ana-sayfa" className="flex items-center gap-2 font-display text-2xl font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-sari to-kirmizi text-bg"><Trophy size={18} /></span>
            Halı Saha <span className="text-sari">İstatistik</span>
          </a>
          <nav className="grid w-full grid-cols-4 gap-1 sm:ml-auto sm:flex sm:w-auto">
            {nav.map(([h, l, I]) => <a key={h} href={"#" + h} className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-2 text-xs font-medium sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm ${active === h ? "bg-vurgu text-ink" : "text-ink/70 hover:text-ink"}`}><I size={16} />{l}</a>)}
          </nav>
        </div>
      </header>
      {false && <div className="mx-auto mt-3 max-w-[1240px] px-4"><div className="alert border-sari/50 bg-sari/10"><AlertTriangle size={18} className="text-sari" />Veriler gecikiyor, gösterilenler güncel olmayabilir.</div></div>}
      <main className="mx-auto max-w-[1240px] px-4 py-6 sm:py-8">{page}</main>
      <footer className="mx-auto max-w-[1240px] px-4 pb-10 text-xs text-ink/40">Veriler bu bilgisayardaki halisaha.db (SQLite) dosyasında tutulur. İlk açılıştaki 3 maç ve 14 oyuncu örnek veridir; Maç Geçmişi'nden silinebilir.</footer>
      {toastMsg && <div role="status" className={`fixed bottom-4 left-1/2 z-[60] w-[min(92vw,480px)] -translate-x-1/2 rounded-xl px-4 py-3 shadow-2xl ${toastMsg.bad ? "bg-kirmizi text-white" : "bg-emerald-600 text-white"}`}>{toastMsg.text}</div>}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
