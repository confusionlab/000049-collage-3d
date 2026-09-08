"""Verify, extract, and index the locally acquired Anderson Rohr packs 01–06.
Usage: python3 scripts/index-mocap-library.py [search words]
No network access. Original archives stay intact; extracted paths are validated.
"""
from pathlib import Path
import csv, hashlib, json, re, sqlite3, struct, sys, zipfile, zlib

ROOT = Path(__file__).resolve().parents[1] / 'assets/source/anderson-rohr'
PACKS = [('Everyday Actions',17),('Cleaning',13),('Talking & Interacting',17),('Crowd Reactions',22),('Soccer',21),('Fitness and Workout',22)]
TICKS = 46186158000

def fbx_metadata(path):
    data = path.read_bytes()
    if not data.startswith(b'Kaydara FBX Binary'):
        raise ValueError(f'Expected binary FBX: {path}')
    version = struct.unpack_from('<I',data,23)[0]
    wide = version >= 7500
    header = '<QQQB' if wide else '<IIIB'
    size = struct.calcsize(header)
    stacks, bones, globals_, key_ranges = [], [], {}, []
    def properties(pos,count):
        result=[]
        for _ in range(count):
            kind=chr(data[pos]);pos+=1
            if kind in 'S R'.split():
                length=struct.unpack_from('<I',data,pos)[0];pos+=4
                value=data[pos:pos+length];pos+=length
                if kind=='S':value=value.decode('utf-8',errors='replace')
            elif kind in 'Y C I F D L'.split():
                fmt={'Y':'h','C':'?','I':'i','F':'f','D':'d','L':'q'}[kind]
                value=struct.unpack_from('<'+fmt,data,pos)[0];pos+=struct.calcsize(fmt)
            elif kind in 'fdlibc':
                _,_,length=struct.unpack_from('<III',data,pos);pos+=12+length;value=None
            else:raise ValueError(f'Unsupported FBX property {kind}')
            result.append(value)
        return result
    def nodes(pos,end,stack=None,global_settings=False):
        while pos+size<=end:
            stop,count,prop_size,name_size=struct.unpack_from(header,data,pos)
            if stop==0:break
            if stop<=pos or stop>len(data):raise ValueError('Invalid FBX node bounds')
            name=data[pos+size:pos+size+name_size].decode('utf-8')
            prop_start=pos+size+name_size
            child_start=prop_start+prop_size
            current=stack
            if name=='AnimationStack':
                values=properties(prop_start,count)
                current={'name':str(values[1]).split('\x00')[0]};stacks.append(current)
            elif name=='Model':
                values=properties(prop_start,count)
                if values[-1]=='LimbNode':bones.append(str(values[1]).split('\x00')[0])
            elif name=='P' and (stack is not None or global_settings):
                values=properties(prop_start,count)
                if values and values[0] in ('LocalStart','LocalStop','TimeMode','CustomFrameRate'):
                    (stack if stack is not None else globals_)[values[0]]=values[-1]
            elif name=='KeyTime' and data[prop_start:prop_start+1]==b'l':
                entries,encoding,byte_count=struct.unpack_from('<III',data,prop_start+1)
                raw=data[prop_start+13:prop_start+13+byte_count]
                if encoding:raw=zlib.decompress(raw)
                if entries:
                    key_ranges.append((struct.unpack_from('<q',raw,0)[0],struct.unpack_from('<q',raw,(entries-1)*8)[0]))
            # Skip heavy animation curve arrays; only these branches contain metadata.
            if name in ('Objects','GlobalSettings','AnimationStack','AnimationCurve','Properties70'):
                nodes(child_start,stop,current,global_settings or name=='GlobalSettings')
            pos=stop
    nodes(27,len(data))
    durations=[(s.get('LocalStop',0)-s.get('LocalStart',0))/TICKS for s in stacks]
    if key_ranges:durations.append((max(r[1] for r in key_ranges)-min(r[0] for r in key_ranges))/TICKS)
    fps={3:60,6:30,11:24,12:1000}.get(globals_.get('TimeMode'))
    if globals_.get('TimeMode')==14:fps=globals_.get('CustomFrameRate')
    return {'fbx_version':version,'duration_seconds':round(max(durations,default=0),4),'fps':fps,'bone_count':len(bones),'takes':[s['name'] for s in stacks]}

def build():
    ROOT.mkdir(parents=True,exist_ok=True)
    packs=[];clips=[];files=[]
    for number,(title,expected) in enumerate(PACKS,1):
        archive=ROOT/f'archives/pack-{number:02}.zip'
        digest=hashlib.sha256(archive.read_bytes()).hexdigest()
        destination=ROOT/f'packs/{number:02}'
        with zipfile.ZipFile(archive) as z:
            bad=z.testzip()
            if bad:raise ValueError(f'Corrupt ZIP entry: {bad}')
            for member in z.infolist():
                target=(destination/member.filename).resolve()
                if not target.is_relative_to(destination.resolve()):raise ValueError('Unsafe ZIP path')
                if member.is_dir():target.mkdir(parents=True,exist_ok=True);continue
                if not target.exists() or target.stat().st_size!=member.file_size:
                    target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(z.read(member))
        grouped={}
        for path in sorted(destination.rglob('*.fbx')):
            rel=path.relative_to(destination)
            skeleton=rel.parts[-2]
            key=re.sub(r'_(iclone|manny|ue5)$','',path.stem,flags=re.I)
            clip_id=f'{number:02}-{key}'
            meta=fbx_metadata(path)
            row={'clip_id':clip_id,'skeleton':skeleton,'path':str(path.relative_to(ROOT)),'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),**meta}
            files.append(row)
            grouped.setdefault(key,[]).append(row)
        for key,variants in grouped.items():
            preferred=next((v for v in variants if 'rokoko' in v['skeleton'].lower()),variants[0])
            label=re.sub(r'^\d+_','',key).replace('_',' ')
            clips.append({'id':preferred['clip_id'],'pack':number,'name':label,'source_name':key,'category':title,'duration_seconds':preferred['duration_seconds'],'fps':preferred['fps'],'tags':sorted(set(re.findall(r'[a-z]+',label.lower()))),'variants':variants})
        if len(grouped)!=expected:raise ValueError(f'Pack {number}: expected {expected} clips, found {len(grouped)}: {list(grouped)}')
        packs.append({'id':number,'name':title,'clip_count':len(grouped),'source_url':f'https://andersonrohr.gumroad.com/l/mocap_pack{number}','archive':str(archive.relative_to(ROOT)),'archive_bytes':archive.stat().st_size,'sha256':digest})
        print(f'Pack {number:02}: {len(grouped)} motions, {sum(len(v) for v in grouped.values())} FBX files',flush=True)
    catalog={'author':'Anderson Rohr','acquired':'2026-09-07','packs':packs,'clips':clips,'license':'Free personal and commercial project use; no attribution required. No standalone redistribution, resale, or repackaging.','retargeted':False}
    (ROOT/'catalog.json').write_text(json.dumps(catalog,indent=2)+'\n')
    with (ROOT/'clips.csv').open('w') as f:
        writer=csv.DictWriter(f,fieldnames=['id','pack','name','category','duration_seconds','fps','tags']);writer.writeheader()
        writer.writerows({k:(' '.join(c[k]) if k=='tags' else c[k]) for k in writer.fieldnames} for c in clips)
    db=sqlite3.connect(ROOT/'motions.sqlite')
    db.executescript('DROP TABLE IF EXISTS files; DROP TABLE IF EXISTS clips; DROP TABLE IF EXISTS packs; CREATE TABLE packs(id INTEGER PRIMARY KEY,name TEXT,source_url TEXT,archive TEXT,sha256 TEXT); CREATE TABLE clips(id TEXT PRIMARY KEY,pack INTEGER REFERENCES packs(id),name TEXT,category TEXT,duration_seconds REAL,fps REAL,tags TEXT); CREATE TABLE files(clip_id TEXT REFERENCES clips(id),skeleton TEXT,path TEXT,bytes INTEGER,sha256 TEXT,bone_count INTEGER,fbx_version INTEGER); CREATE INDEX clips_pack ON clips(pack); CREATE INDEX files_clip ON files(clip_id);')
    db.executemany('INSERT INTO packs VALUES(?,?,?,?,?)',[(p['id'],p['name'],p['source_url'],p['archive'],p['sha256']) for p in packs])
    db.executemany('INSERT INTO clips VALUES(?,?,?,?,?,?,?)',[(c['id'],c['pack'],c['name'],c['category'],c['duration_seconds'],c['fps'],' '.join(c['tags'])) for c in clips])
    db.executemany('INSERT INTO files VALUES(?,?,?,?,?,?,?)',[(f['clip_id'],f['skeleton'],f['path'],f['bytes'],f['sha256'],f['bone_count'],f['fbx_version']) for f in files]);db.commit();db.close()
    template=(Path(__file__).parent/'mocap-library.html').read_text()
    (ROOT/'index.html').write_text(template.replace('__CATALOG__',json.dumps(catalog).replace('<','\\u003c')))
    (ROOT/'README.md').write_text('# Anderson Rohr — Motion library\n\n112 original motions from free packs 01–06, acquired 2026-09-07. Open index.html to search by action or pack and access all skeleton versions. motions.sqlite is the queryable database; catalog.json and clips.csv are portable indexes. Archives and included import guides are preserved.\n\nOriginal FBX animations are not yet retargeted to the Renderpeople characters. Duration and bone counts were read from the FBX metadata.\n\nLicense: free personal and commercial project use, no attribution required. Standalone redistribution, resale, and repackaging are prohibited. Source URLs and archive/file SHA-256 checksums are in catalog.json.\n')
    print(f'Indexed {len(clips)} unique motions and {len(files)} skeleton variants into {ROOT / "motions.sqlite"}')

if __name__=='__main__':
    if len(sys.argv)>1:
        db=sqlite3.connect(ROOT/'motions.sqlite');db.row_factory=sqlite3.Row
        query='%'+ '%'.join(sys.argv[1:])+'%'
        for row in db.execute('SELECT id,name,category,duration_seconds FROM clips WHERE name LIKE ? OR tags LIKE ? ORDER BY pack,name',(query,query)):print(dict(row))
    else:build()
