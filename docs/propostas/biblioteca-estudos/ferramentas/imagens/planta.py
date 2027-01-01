import json; from PIL import Image,ImageDraw,ImageFont
d=json.load(open(__import__('sys').argv[1])); W,H,C,E=300,250,4,3
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13*E)
im=Image.new('RGB',(W*C*E,H*((len(d)+C-1)//C)*E),'white'); dr=ImageDraw.Draw(im)
def col(c,a=1):
    if isinstance(c,str) and c.startswith('#'): r=[int(c[i:i+2],16) for i in (1,3,5)]
    else: r=[90,90,90]
    a=1 if a is None else a; return tuple(int(x*a+255*(1-a)) for x in r)
for i,(k,o) in enumerate(d.items()):
    P=[q for s in o['strokes'] for q in s['pts']]+[q for f in o['fills'] for pl in f['p'] for r in pl for q in r]
    if not P: continue
    x0,x1=min(q['x'] for q in P),max(q['x'] for q in P);y0,y1=min(q['y'] for q in P),max(q['y'] for q in P); s=min((W-40)/max(x1-x0,1e-3),(H-60)/max(y1-y0,1e-3),160)*E
    ox,oy=(i%C)*W*E+W*E/2,(i//C)*H*E+(H-24)*E/2; T=lambda q:(ox+(q['x']-(x0+x1)/2)*s,oy-(q['y']-(y0+y1)/2)*s)
    for f in o['fills']:
        for pl in f['p']:
            if len(pl[0])>2: dr.polygon([T(q) for q in pl[0]],fill=col(f['col'],f['a']))
            for r in pl[1:]:
                if len(r)>2: dr.polygon([T(q) for q in r],fill='white')
    for st in o['strokes']:
        p=[T(q) for q in st['pts']]; p=p+[p[0]] if st['c'] else p; dr.line(p,fill=(40,40,40),width=max(1,int((st['w'] or 1)*E*0.7)))
    dr.text(((i%C)*W*E+6*E,((i//C)+1)*H*E-20*E),k,fill='#222',font=F)
im.resize((im.width//E*1,im.height//E*1),Image.LANCZOS).save(__import__('sys').argv[2])
