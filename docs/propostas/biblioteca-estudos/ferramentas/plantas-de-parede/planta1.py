# planta1.py planta.json saida.png "id=Rótulo,..."
import json,sys
from PIL import Image,ImageDraw,ImageFont
D=json.load(open(sys.argv[1])); ids=[x.split('=') for x in sys.argv[3].split(',')]
W,H,E=330,300,3; F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14*E)
C=min(4,len(ids)); R=(len(ids)+C-1)//C
im=Image.new('RGB',(W*C*E,(H+26)*R*E),'white'); dr=ImageDraw.Draw(im)
def col(c,a=1):
    r=[int(c[i:i+2],16) for i in (1,3,5)] if isinstance(c,str) and c.startswith('#') else [90,90,90]
    a=1 if a is None else a; return tuple(int(x*a+255*(1-a)) for x in r)
for i,(k,rot) in enumerate(ids):
    o=D.get(k)
    if not o: print('sem',k); continue
    P=[q for s in o['strokes'] for q in s['pts']]+[q for f in o['fills'] for pl in f['p'] for r in pl for q in r]
    x0,x1=min(q['x'] for q in P),max(q['x'] for q in P);y0,y1=min(q['y'] for q in P),max(q['y'] for q in P); s=min((W-40)/max(x1-x0,1e-6),(H-40)/max(y1-y0,1e-6))*E
    ox,oy=((i%C)*W+W/2)*E,((i//C)*(H+26)+H/2)*E; T=lambda q:(ox+(q['x']-(x0+x1)/2)*s,oy-(q['y']-(y0+y1)/2)*s)
    for f in o['fills']:
        for pl in f['p']:
            if len(pl[0])>2: dr.polygon([T(q) for q in pl[0]],fill=col(f['col'],f['a']))
    for st in o['strokes']:
        p=[T(q) for q in st['pts']]; p=p+[p[0]] if st['c'] else p; dr.line(p,fill=(40,40,40),width=max(1,int((st['w'] or 1)*E*0.8)))
    t=rot+(' · '+'|'.join(o['labels']) if o['labels'] else ''); dr.text((ox-dr.textlength(t,font=F)/2,((i//C)*(H+26)+H+2)*E),t,fill='#333',font=F)
im.resize((im.width//2,im.height//2),Image.LANCZOS).save(sys.argv[2])
