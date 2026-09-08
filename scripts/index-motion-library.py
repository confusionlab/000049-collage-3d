"""Rebuild the queryable indices from prepared, validated captures."""
import csv,json,sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'assets/library'
catalog=json.loads((root/'catalog.json').read_text())
fields=['id','name','source','category','featured','duration','travel_meters','tags','source_path','preview_url','license']
rows=[(c['id'],c['name'],c['source'],c['category'],int(c['featured']),c['duration'],c['travelMeters'],json.dumps(c['tags']),c['sourcePath'],c['previewUrl'],c['license']['name']) for c in catalog['clips']]
with sqlite3.connect(root/'motions.sqlite') as db:
 db.execute('DROP TABLE IF EXISTS motions')
 db.execute('CREATE TABLE motions(id TEXT PRIMARY KEY,name TEXT,source TEXT,category TEXT,featured INTEGER,duration REAL,travel_meters REAL,tags TEXT,source_path TEXT,preview_url TEXT,license TEXT)')
 db.executemany('INSERT INTO motions VALUES (?,?,?,?,?,?,?,?,?,?,?)',rows)
 db.execute('CREATE INDEX motion_source ON motions(source)');db.execute('CREATE INDEX motion_category ON motions(category)')
with (root/'clips.csv').open('w',newline='') as f:
 writer=csv.writer(f);writer.writerow(fields);writer.writerows(rows)
(root/'README.md').write_text((root.parents[1]/'docs/MOTION-LIBRARY.md').read_text())
print(f'Indexed {len(rows)} captures; {sum(r[4] for r in rows)} in the everyday selection.')
