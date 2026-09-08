"""Download the curated 100STYLE subset from links on the author's page."""
import concurrent.futures,hashlib,html,json,re,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/'assets/source/100style'
ROOT.mkdir(parents=True,exist_ok=True)
URL='https://www.ianxmason.com/100style/'
page=urllib.request.urlopen(URL).read().decode();(ROOT/'source-page.html').write_text(page)
styles={'Neutral','CrowdAvoidance','HandsInPockets','OnPhoneLeft','OnPhoneRight','LookUp','ArmsFolded','ArmsBehindBack'}
modes={'FW','BW','ID','SW','TR1','TR2','TR3'}
links=[]
for url,name in re.findall(r'<a[^>]+href="([^"]+)"[^>]*>([^<]+)</a>',page):
 if name.endswith('.bvh'):
  style,mode=name[:-4].rsplit('_',1)
  if style in styles and (mode in modes or (style=='Neutral' and mode=='FR')):links.append((html.unescape(url),name))
 elif name in ('Frame_Cuts.csv','Dataset_List.csv'):links.append((html.unescape(url),name))
links=list(dict.fromkeys(links))
def download(item):
 url,name=item;p=ROOT/'selected'/name;p.parent.mkdir(parents=True,exist_ok=True)
 if not p.exists():
  data=urllib.request.urlopen(url,timeout=120).read()
  if name.endswith('.bvh') and not data.startswith(b'HIERARCHY'):raise ValueError('Not BVH: '+name)
  p.write_bytes(data)
 return {'name':name,'url':url,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size}
records=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 for result in pool.map(download,links):records.append(result);print(result['name'],flush=True)
(ROOT/'downloads.json').write_text(json.dumps({'source':URL,'license':'CC-BY-4.0','attribution':'The 100STYLE Dataset - Ian Mason','files':records},indent=2))
print('Downloaded',len(records),'files')
