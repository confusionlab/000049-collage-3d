"""Isolate real scan marks into sparse local-use overlay atlases.
Requires Pillow and numpy; originals remain unchanged. See source README terms.
"""
from pathlib import Path
from PIL import Image, ImageFilter, ImageChops
import hashlib, io, json, zipfile
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT/'assets/source/film-imperfections'
SCANS=SOURCE/'new/spoongraphics'
OUTPUT=ROOT/'public/textures/imperfections'
SIZE=512

def components(a, threshold):
    mask=a>threshold; height,width=mask.shape; ys,xs=np.where(mask); result=[]
    for y,x in zip(ys,xs):
        if not mask[y,x]:continue
        pending=[(int(x),int(y))];mask[y,x]=False;points=[]
        while pending:
            px,py=pending.pop();points.append((px,py))
            for dy in (-1,0,1):
                for dx in (-1,0,1):
                    nx,ny=px+dx,py+dy
                    if 0<=nx<width and 0<=ny<height and mask[ny,nx]:
                        mask[ny,nx]=False;pending.append((nx,ny))
        if len(points)>=4:
            xx,yy=zip(*points);box=(min(xx),min(yy),max(xx)+1,max(yy)+1)
            if min(box[:2])>2 and box[2]<width-2 and box[3]<height-2:
                result.append((points,box))
    return result

def isolate(a, component, black, white):
    points,box=component;x,y,r,b=box
    x=max(0,x-3);y=max(0,y-3);r=min(a.shape[1],r+3);b=min(a.shape[0],b+3)
    select=Image.new('L',(r-x,b-y));pixels=select.load()
    for px,py in points:pixels[px-x,py-y]=255
    select=select.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(.45))
    levels=Image.fromarray(np.uint8(np.clip((a[y:b,x:r].astype(float)-black)/(white-black),0,1)*255))
    return ImageChops.multiply(levels,select),[x,y,r,b]

def load(kind,index):
    if kind=='smudges':
        archive=SOURCE/'SurfaceImperfections001_4K-JPG.zip'
        member='SurfaceImperfections001_4K_var1.jpg'
        with zipfile.ZipFile(archive) as z:data=z.read(member)
        source=str(archive.relative_to(ROOT))+'#'+member
    else:
        name=f'Film-Dust-Textures/{20+index}.jpg' if kind=='dust' else [
            'Dust-Scratches-Textures/2.jpg','Dust-Scratches-Textures/3.jpg',
            'Dust-Scratches-Textures/4.jpg','Dust-Scratches-Textures/5.jpg',
            'Film-Dust-Textures/30.jpg','Dust-Scratches-Textures/2.jpg',
            'Dust-Scratches-Textures/3.jpg','Dust-Scratches-Textures/4.jpg'][index]
        file=SCANS/name;data=file.read_bytes();source=str(file.relative_to(ROOT))
    image=Image.open(io.BytesIO(data)).convert('L');image.thumbnail((1536,1536),Image.Resampling.LANCZOS)
    return np.array(image),source,hashlib.sha256(data).hexdigest()

OUTPUT.mkdir(parents=True,exist_ok=True)
manifest={'processing':'Real scan components isolated by threshold/connectivity; original luminance retained with black-point/contrast adjustment, small edge dilation, crop/resampling and sparse placement. No generated specks or drawn hair curves.',
'credit':'Dust and fibre scans by Chris Spooner / Spoon Graphics; smudge surface scans from CC0 Textures.',
'scope':'Derived artwork for this local project. Original Spoon Graphics downloads are not offered as a public texture library; consult retained creator/license snapshots before distribution.',
'atlas':{'columns':4,'rows':2,'tileSize':SIZE},'layers':{}}
contact=Image.new('RGB',(SIZE*4,SIZE*6))
for layer,kind in enumerate(['dust','smudges','hair']):
    atlas=Image.new('L',(SIZE*4,SIZE*2));variants=[]
    for index in range(8):
        a,source,digest=load(kind,index);found=components(a,110 if kind=='smudges' else 10)
        def extent(c):return max(c[1][2]-c[1][0],c[1][3]-c[1][1])
        if kind=='dust':
            found=[c for c in found if 4<=len(c[0])<=100 and extent(c)<=22]
            found.sort(key=lambda c:max(int(a[y,x]) for x,y in c[0]),reverse=True)
            chosen=found[index:index+5];targetSizes=[14,18,10,16,12]
            places=[(.44,.19),(.58,.37),(.48,.57),(.59,.77),(.36,.44)]
        elif kind=='hair':
            found=[c for c in found if extent(c)>65 and len(c[0])<extent(c)*18]
            found.sort(key=extent,reverse=True);chosen=found[1:2] if index>=5 else found[:1];targetSizes=[110]
            places=[(.47+index%3*.045,.29+index%4*.13)]
        else:
            found=[c for c in found if 60<len(c[0])<14000 and 15<extent(c)<180]
            found.sort(key=lambda c:len(c[0]),reverse=True)
            chosen=found[index*2:index*2+1];targetSizes=[90];places=[(.45+index%2*.11,.36+index%3*.13)]
        if len(chosen)!=len(targetSizes):raise RuntimeError(f'Not enough genuine {kind} marks in {source}')
        tile=Image.new('L',(SIZE,SIZE));marks=[]
        for number,component in enumerate(chosen):
            mark,crop=isolate(a,component,40 if kind=='smudges' else 4,190 if kind=='smudges' else 80)
            ratio=targetSizes[number]/max(mark.size)
            mark=mark.resize((max(1,round(mark.width*ratio)),max(1,round(mark.height*ratio))),Image.Resampling.LANCZOS)
            cx,cy=places[number];x=round(cx*SIZE-mark.width/2);y=round(cy*SIZE-mark.height/2)
            tile.paste(ImageChops.lighter(tile.crop((x,y,x+mark.width,y+mark.height)),mark),(x,y))
            marks.append({'cropAt1536':crop,'placed':[x,y,mark.width,mark.height]})
        atlas.paste(tile,((index%4)*SIZE,(index//4)*SIZE))
        pixels=np.array(tile);variants.append({'source':source,'sourceSha256':digest,'sourceWorkingSize':[a.shape[1],a.shape[0]],'marks':marks,'coverageAbove16':float((pixels>16).mean()),'peak':int(pixels.max()),'tileSha256':hashlib.sha256(tile.tobytes()).hexdigest()})
    file=OUTPUT/f'{kind}-atlas.png';atlas.save(file,optimize=True)
    manifest['layers'][kind]={'file':str(file.relative_to(ROOT)),'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'variants':variants}
    contact.paste(atlas.convert('RGB'),(0,layer*SIZE*2))
(SOURCE/'derived/manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
contact.thumbnail((1024,1536));contact.save('/tmp/film-overlay-atlases.jpg')
print(json.dumps({key:[round(v['coverageAbove16'],5) for v in value['variants']] for key,value in manifest['layers'].items()}))
