"""Halı Saha İstatistik - yerel sunucu (Python 3, ek paket gerekmez).

Çalıştırma:  python server.py      (Windows'ta start.bat'a çift tıkla)
Adres:       http://localhost:8000
Veritabanı:  bu klasördeki halisaha.db (SQLite)
"""
import base64, csv, hashlib, re, io, json, os, secrets, sqlite3, sys, threading, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE = os.path.dirname(os.path.abspath(__file__))
# Sunucuda veri (DB + fotoğraflar) koddan ayrı durur: DATA_DIR=/var/lib/halisaha
DATA_DIR = os.environ.get("DATA_DIR", BASE)
DB_PATH = os.path.join(DATA_DIR, "halisaha.db")
SEED_PATH = os.path.join(BASE, "seed.json")
PHOTO_DIR = os.path.join(DATA_DIR, "photos")
PORT = int(os.environ.get("PORT", "8000"))
DEFAULT_PASS = os.environ.get("ADMIN_PASSWORD", "halısaha2026")  # yalnızca DB'de şifre yoksa kullanılır
TOKENS = set()
LOCK = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  preferred_position TEXT NOT NULL CHECK (preferred_position IN ('Kaleci','Defans','Orta','Forvet'))
);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,              -- YYYY-MM-DD
  yellow_score INTEGER NOT NULL CHECK (yellow_score >= 0),
  red_score INTEGER NOT NULL CHECK (red_score >= 0),
  winner_team TEXT NOT NULL CHECK (winner_team IN ('yellow','red','draw')),
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS performances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id),
  team TEXT NOT NULL CHECK (team IN ('yellow','red')),
  position TEXT NOT NULL CHECK (position IN ('Kaleci','Defans','Orta','Forvet')),
  goals INTEGER NOT NULL DEFAULT 0 CHECK (goals >= 0),
  assists INTEGER NOT NULL DEFAULT 0 CHECK (assists >= 0),
  saves INTEGER NOT NULL DEFAULT 0 CHECK (saves >= 0),
  conceded INTEGER NOT NULL DEFAULT 0 CHECK (conceded >= 0),
  motm INTEGER NOT NULL DEFAULT 0 CHECK (motm IN (0,1)),
  own_goals INTEGER NOT NULL DEFAULT 0 CHECK (own_goals >= 0),  -- kendi kalesine; rakibin skoruna yazılır
  UNIQUE (match_id, player_id)
);
CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


def conn():
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    return c


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def save_match(c, mid, d):
    perfs = d.get("perfs") or []
    c.execute("DELETE FROM performances WHERE match_id=?", (mid,))
    c.execute(
        "INSERT INTO matches(id,date,yellow_score,red_score,winner_team,created_at) VALUES(?,?,?,?,?,?) "
        "ON CONFLICT(id) DO UPDATE SET date=excluded.date, yellow_score=excluded.yellow_score, "
        "red_score=excluded.red_score, winner_team=excluded.winner_team",
        (mid, d["date"], int(d["yellowScore"]), int(d["redScore"]), d["winnerTeam"], d.get("createdAt")),
    )
    c.executemany(
        "INSERT INTO performances(match_id,player_id,team,position,goals,assists,saves,conceded,motm,own_goals) VALUES(?,?,?,?,?,?,?,?,?,?)",
        [(mid, p["playerId"], p["team"], p["position"], int(p.get("goals", 0)), int(p.get("assists", 0)),
          int(p.get("saves", 0)), int(p.get("conceded", 0)), 1 if p.get("motm") else 0,
          int(p.get("ownGoals", 0))) for p in perfs],
    )


def delete_player(c, pid):
    """Oyuncuyu, maç performanslarını, kadro/aylık liste kayıtlarını ve fotoğrafını siler. Maç skorları korunur."""
    c.execute("DELETE FROM performances WHERE player_id=?", (pid,))
    for key in ("nextMatch", "monthly"):
        row = c.execute("SELECT value FROM config WHERE key=?", (key,)).fetchone()
        if not row:
            continue
        d = json.loads(row["value"])
        if key == "nextMatch":
            for team in ("yellow", "red"):
                for slot in d.get(team) or []:
                    if slot.get("playerId") == pid:
                        slot["playerId"] = ""
        else:
            for lst in ("aylik", "havuz"):
                if isinstance(d.get(lst), list):
                    d[lst] = [x for x in d[lst] if x != pid]
        c.execute("UPDATE config SET value=? WHERE key=?", (json.dumps(d, ensure_ascii=False), key))
    c.execute("DELETE FROM players WHERE id=?", (pid,))
    if re.fullmatch(r"[A-Za-z0-9_-]+", pid):
        fp = os.path.join(PHOTO_DIR, pid + ".jpg")
        if os.path.exists(fp):
            os.remove(fp)


def init_db():
    with conn() as c:
        c.executescript(SCHEMA)
        if "photo" not in [r[1] for r in c.execute("PRAGMA table_info(players)")]:
            c.execute("ALTER TABLE players ADD COLUMN photo TEXT")  # fotoğraf sürümü (dosya: photos/<id>.jpg)
        if "own_goals" not in [r[1] for r in c.execute("PRAGMA table_info(performances)")]:
            c.execute("ALTER TABLE performances ADD COLUMN own_goals INTEGER NOT NULL DEFAULT 0 CHECK (own_goals >= 0)")
        empty = c.execute("SELECT COUNT(*) FROM players").fetchone()[0] == 0
        if empty and os.path.exists(SEED_PATH):
            with open(SEED_PATH, encoding="utf-8") as f:
                seed = json.load(f)
            for p in seed["players"]:
                c.execute("INSERT INTO players(id,first_name,last_name,preferred_position) VALUES(?,?,?,?)", (p["id"], p["firstName"], p["lastName"], p["preferredPosition"]))
            for m in seed["matches"]:
                save_match(c, m["id"], m)
            c.execute("INSERT OR REPLACE INTO config VALUES('nextMatch',?)", (json.dumps(seed["next"], ensure_ascii=False),))
            print("Örnek veriler yüklendi (3 maç, 14 oyuncu).")


def state():
    with conn() as c:
        players = [{"id": r["id"], "firstName": r["first_name"], "lastName": r["last_name"], "preferredPosition": r["preferred_position"], "photo": r["photo"]}
                   for r in c.execute("SELECT * FROM players")]
        perfs = {}
        for r in c.execute("SELECT * FROM performances ORDER BY id"):
            perfs.setdefault(r["match_id"], []).append({
                "playerId": r["player_id"], "team": r["team"], "position": r["position"], "goals": r["goals"],
                "assists": r["assists"], "saves": r["saves"], "conceded": r["conceded"], "motm": bool(r["motm"]),
                "ownGoals": r["own_goals"]})
        matches = [{"id": r["id"], "date": r["date"], "yellowScore": r["yellow_score"], "redScore": r["red_score"],
                    "winnerTeam": r["winner_team"], "createdAt": r["created_at"], "perfs": perfs.get(r["id"], [])}
                   for r in c.execute("SELECT * FROM matches")]
        cfg = {r["key"]: json.loads(r["value"]) for r in c.execute("SELECT * FROM config WHERE key != 'auth'")}
    return {"players": players, "matches": matches, "next": cfg.get("nextMatch"), "schedule": cfg.get("schedule"), "monthly": cfg.get("monthly")}


def export_csv():
    """Tüm performansları Excel formatında (CSV, ; ayraçlı) verir."""
    out = io.StringIO()
    w = csv.writer(out, delimiter=";")
    w.writerow(["Tarih", "GORA Skor", "ZORO Skor", "Ad", "Soyad", "Takım", "Mevki", "Gol", "Asist", "Kurtarış", "Yediği Gol", "Maçın Adamı", "K.K. Gol"])
    with conn() as c:
        for r in c.execute(
            "SELECT m.date, m.yellow_score, m.red_score, p.first_name, p.last_name, f.team, f.position, f.goals, f.assists, "
            "f.saves, f.conceded, f.motm, f.own_goals FROM performances f JOIN matches m ON m.id=f.match_id JOIN players p ON p.id=f.player_id "
            "ORDER BY m.date, f.team DESC, f.id"):
            y, mo, d = r[0].split("-")
            w.writerow([f"{d}.{mo}.{y}", r[1], r[2], r[3], r[4], "GORA" if r[5] == "yellow" else "ZORO", r[6], r[7], r[8], r[9], r[10],
                        "Evet" if r[11] else "Hayır", r[12]])
    return ("﻿" + out.getvalue()).encode("utf-8")


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body=b"", ctype="application/json; charset=utf-8", extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    def authed(self):
        return self.headers.get("X-Token") in TOKENS

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            with open(os.path.join(BASE, "index.html"), "rb") as f:
                return self.send(200, f.read(), "text/html; charset=utf-8")
        m = re.fullmatch(r"/photos/([A-Za-z0-9_-]+)\.jpg", path)
        if m:
            fp = os.path.join(PHOTO_DIR, m.group(1) + ".jpg")
            if os.path.exists(fp):
                with open(fp, "rb") as f:
                    return self.send(200, f.read(), "image/jpeg")
            return self.send(404, {"error": "Fotoğraf yok"})
        if path == "/api/state":
            return self.send(200, state())
        if path == "/api/export.csv":
            return self.send(200, export_csv(), "text/csv; charset=utf-8",
                             {"Content-Disposition": 'attachment; filename="halisaha-kayitlar.csv"'})
        self.send(404, {"error": "Bulunamadı"})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            d = self.body()
        except Exception:
            return self.send(400, {"error": "Geçersiz istek"})
        with LOCK, conn() as c:
            row = c.execute("SELECT value FROM config WHERE key='auth'").fetchone()
            pass_hash = json.loads(row[0])["passHash"] if row else sha(DEFAULT_PASS)
            if path == "/api/login":
                if d.get("username") == "admin" and sha(d.get("password", "")) == pass_hash:
                    t = secrets.token_hex(16)
                    TOKENS.add(t)
                    return self.send(200, {"token": t})
                return self.send(401, {"error": "Kullanıcı adı veya şifre hatalı."})
            if path == "/api/logout":
                TOKENS.discard(self.headers.get("X-Token"))
                return self.send(200, {"ok": True})
            if path == "/api/password":
                if not self.authed():
                    return self.send(401, {"error": "Oturum süresi doldu, tekrar giriş yapın."})
                if sha(d.get("old", "")) != pass_hash:
                    return self.send(400, {"error": "Mevcut şifre hatalı."})
                if len(d.get("new", "")) < 6:
                    return self.send(400, {"error": "Yeni şifre en az 6 karakter olmalı."})
                c.execute("INSERT OR REPLACE INTO config VALUES('auth',?)", (json.dumps({"passHash": sha(d["new"])}),))
                return self.send(200, {"ok": True})
        self.send(404, {"error": "Bulunamadı"})

    def do_PUT(self):
        return self.write("PUT")

    def do_DELETE(self):
        return self.write("DELETE")

    def write(self, method):
        if not self.authed():
            return self.send(401, {"error": "Oturum süresi doldu, tekrar giriş yapın."})
        parts = urlparse(self.path).path.strip("/").split("/")  # api/<coll>/<id>
        if len(parts) == 3 and parts[:2] == ["api", "photo"] and re.fullmatch(r"[A-Za-z0-9_-]+", parts[2]):
            return self.photo(method, parts[2])
        if len(parts) != 3 or parts[0] != "api" or parts[1] not in ("players", "matches", "config"):
            return self.send(404, {"error": "Bulunamadı"})
        coll, key = parts[1], parts[2]
        try:
            d = self.body() if method == "PUT" else {}
            with LOCK, conn() as c:
                if coll == "players":
                    if method == "DELETE":
                        delete_player(c, key)
                    else:
                        c.execute("INSERT INTO players(id,first_name,last_name,preferred_position) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET first_name=excluded.first_name, "
                                  "last_name=excluded.last_name, preferred_position=excluded.preferred_position",
                                  (key, d["firstName"].strip(), d["lastName"].strip(), d["preferredPosition"]))
                elif coll == "matches":
                    if method == "DELETE":
                        c.execute("DELETE FROM matches WHERE id=?", (key,))
                    else:
                        save_match(c, key, d)
                else:
                    if key not in ("nextMatch", "schedule", "monthly"):
                        return self.send(404, {"error": "Bulunamadı"})
                    if method == "DELETE":
                        c.execute("DELETE FROM config WHERE key=?", (key,))
                    else:
                        c.execute("INSERT OR REPLACE INTO config VALUES(?,?)", (key, json.dumps(d, ensure_ascii=False)))
        except sqlite3.IntegrityError as e:
            msg = str(e)
            if "matches.date" in msg:
                msg = "Bu tarihte kayıtlı başka bir maç var."
            elif "FOREIGN KEY" in msg:
                msg = "Bu kayıt başka verilerde kullanılıyor (ör. maç performansı olan oyuncu silinemez)."
            return self.send(400, {"error": msg})
        except (KeyError, ValueError, TypeError) as e:
            return self.send(400, {"error": f"Eksik veya hatalı alan: {e}"})
        self.send(200, {"ok": True})


def _photo(self, method, pid):
    fp = os.path.join(PHOTO_DIR, pid + ".jpg")
    if method == "DELETE":
        if os.path.exists(fp):
            os.remove(fp)
        ver = None
    else:
        try:
            data = self.body().get("data", "")
            if not data.startswith("data:image/jpeg;base64,"):
                raise ValueError
            raw = base64.b64decode(data.split(",", 1)[1], validate=True)
            if len(raw) > 2_000_000 or raw[:2] != b"\xff\xd8":
                raise ValueError
        except Exception:
            return self.send(400, {"error": "Geçersiz fotoğraf."})
        os.makedirs(PHOTO_DIR, exist_ok=True)
        with open(fp, "wb") as f:
            f.write(raw)
        ver = str(int(os.path.getmtime(fp) * 1000))
    with LOCK, conn() as c:
        c.execute("UPDATE players SET photo=? WHERE id=?", (ver, pid))
    self.send(200, {"ok": True, "photo": ver})


H.photo = _photo


if __name__ == "__main__":
    init_db()
    HOST = os.environ.get("HOST", "0.0.0.0")
    srv = ThreadingHTTPServer((HOST, PORT), H)
    url = f"http://localhost:{PORT}"
    print(f"Halı Saha İstatistik çalışıyor: {url}  (kapatmak için Ctrl+C)")
    if HOST == "0.0.0.0":
        try:
            import socket
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("10.255.255.255", 1))
            print(f"Aynı ağdaki telefondan: http://{s.getsockname()[0]}:{PORT}")
            s.close()
        except OSError:
            pass
    print(f"Veritabanı: {DB_PATH}")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
