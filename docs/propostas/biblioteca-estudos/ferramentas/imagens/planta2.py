# planta2.py antes.json depois.json saida ids  : duas linhas (antes, depois)
import json,sys
from PIL import Image,ImageDraw,ImageFont
A,D=json.load(open(sys.argv[1])),json.load(open(sys.argv[2])); ids=[x.split('=') for x in sys.argv[4].split(',')]
W,H,E=330,300,3; F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',15*E); B=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',17*E)
im=Image.new('RGB',((W*len(ids)+90)*E,(H*2+30)*E),'white'); dr=ImageDraw.Draw(im)
def col(c,a=1):
    r=[int(c[i:i+2],16) for i in (1,3,5)] if isinstance(c,str) and c.startswith('#') else [90,90,90]
    a=1 if a is None else a; return tuple(int(x*a+255*(1-a)) for x in r)
for li,(nome,d) in enumerate((('Antes',A),('Depois',D))):
    dr.text((8*E,(li*H+H/2)*E),nome,fill='#222',font=B)
    for i,(k,rot) in enumerate(ids):
        o=d.get(k)
        if not o: continue
        P=[q for s in o['strokes'] for q in s['pts']]+[q for f in o['fills'] for pl in f['p'] for r in pl for q in r]
        x0,x1=min(q['x'] for q in P),max(q['x'] for q in P);y0,y1=min(q['y'] for q in P),max(q['y'] for q in P); s=min((W-40)/(x1-x0),(H-50)/(y1-y0))*E
        ox,oy=(90+i*W+W/2)*E,(li*H+H/2)*E; T=lambda q:(ox+(q['x']-(x0+x1)/2)*s,oy-(q['y']-(y0+y1)/2)*s)
        for f in o['fills']:
            for pl in f['p']:
                if len(pl[0])>2: dr.polygon([T(q) for q in pl[0]],fill=col(f['col'],f['a']))
        for st in o['strokes']:
            p=[T(q) for q in st['pts']]; p=p+[p[0]] if st['c'] else p; dr.line(p,fill=(40,40,40),width=max(1,int((st['w'] or 1)*E*0.8)))
        if li==1: dr.text((ox-dr.textlength(rot,font=F)/2,(2*H+4)*E),rot,fill='#333',font=F)
im.resize((im.width//2,im.height//2),Image.LANCZOS).save(sys.argv[3])
