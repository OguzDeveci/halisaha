import sqlite3, json
c = sqlite3.connect('halisaha.db')
order = {'Defans': 0, 'Orta': 1, 'Forvet': 2}
slots = ['Defans', 'Defans', 'Defans', 'Orta', 'Orta', 'Forvet']
changed = 0
for (mid,) in c.execute('select id from matches').fetchall():
    for team in ('yellow', 'red'):
        gk = c.execute("select count(*) from performances where match_id=? and team=? and position='Kaleci'", (mid, team)).fetchone()[0]
        rows = c.execute("select id, position from performances where match_id=? and team=? and position!='Kaleci' order by id", (mid, team)).fetchall()
        if gk != 1 or len(rows) != 6:
            continue
        rows.sort(key=lambda r: order[r[1]])
        for (pid, _), pos in zip(rows, slots):
            c.execute('update performances set position=? where id=?', (pos, pid)); changed += 1
row = c.execute("select value from config where key='nextMatch'").fetchone()
if row:
    n = json.loads(row[0])
    for t in ('yellow', 'red'):
        lst = n.get(t) or []
        keep = [x for x in lst if x['position'] == 'Kaleci']
        rest = sorted([x for x in lst if x['position'] != 'Kaleci'], key=lambda x: order[x['position']])
        if len(keep) == 1 and len(rest) == 6:
            for x, pos in zip(rest, slots):
                x['position'] = pos
            n[t] = keep + rest
    n['formation'] = '3-2-1'
    c.execute("update config set value=? where key='nextMatch'", (json.dumps(n, ensure_ascii=False),))
c.commit()
print('guncellenen performans:', changed)
