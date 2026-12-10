import json, os, sqlite3, time
DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "halisaha.db")
SARI = [("Namık", "", "Kaleci"), ("Koğuz", "", "Defans"), ("Anıl", "", "Defans"), ("Cenk", "", "Defans"), ("Enes", "", "Orta"), ("Barış", "", "Orta"), ("Oğuz", "", "Forvet")]
KIRMIZI = [("Metin", "", "Kaleci"), ("Ilker", "", "Defans"), ("Yasin", "", "Defans"), ("Murat", "A.", "Defans"), ("Bilal", "", "Orta"), ("Fındık", "", "Orta"), ("Haluk", "", "Forvet")]
def key(f, l): return " ".join(f"{f} {l}".split()).casefold()
c = sqlite3.connect(DB)
existing = {key(f, l): pid for pid, f, l in c.execute("SELECT id, first_name, last_name FROM players")}
added = 0
def lineup(rows, tag):
    global added
    out = []
    for n, (f, l, pos) in enumerate(rows):
        k = key(f, l)
        if k not in existing:
            pid = f"p{tag}{n}{int(time.time()) % 100000}"
            c.execute("INSERT INTO players(id, first_name, last_name, preferred_position) VALUES (?,?,?,?)", (pid, f, l, pos))
            existing[k] = pid; added += 1
        out.append({"playerId": existing[k], "position": pos})
    return out
nxt = {"date": None, "formation": "3-2-1", "yellow": lineup(SARI, "s"), "red": lineup(KIRMIZI, "k"), "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
c.execute("INSERT OR REPLACE INTO config(key, value) VALUES ('nextMatch', ?)", (json.dumps(nxt, ensure_ascii=False),))
c.commit()
print(f"{added} yeni oyuncu eklendi, gelecek maç kadrosu 1-3-2-1 olarak kaydedildi.")
