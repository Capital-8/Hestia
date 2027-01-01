# grade.py saida.jpg w h spp filtro(regex no rótulo) [--so-exportar RAIZ]  : grade Antes | Depois | Por dentro a partir de final_*.json
import sys,json,glob,re,subprocess,os
from PIL import Image,ImageDraw,ImageFont
from concurrent.futures import ThreadPoolExecutor
F='/tmp/oficina/ferr/'
def itens():
    o=[]
    for f in sorted(glob.glob(F+'final_*.json')): o+=json.load(open(f))
    for k,x in enumerate(o): x['k']=k
    return o
QUATRO='--quatro' in sys.argv
if '--exportar' in sys.argv:
    raiz=sys.argv[-1]; its=itens(); d=[]; a=[]
    for x in its:
        for c in('depois','dentro'): d.append({**x[c],'nome':f"{x['k']}_{c}"})
        ant={k:v for k,v in x['depois'].items() if k in('id','tipo')}; a.append({**ant,'nome':f"{x['k']}_antes"}); a.append({**ant,'nome':f"{x['k']}_antesd",'semPapeis':['porta','frente_gaveta'],'semIds':x['dentro'].get('semIds',[])})
    json.dump(d,open('/tmp/fin_d.json','w')); json.dump(a,open('/tmp/fin_a.json','w'))
    ps=[subprocess.Popen(['npx','vite-node','../ferr/exp.mts','--',r,'z_',j],cwd=r) for r,j in((raiz,'/tmp/fin_d.json'),('/tmp/oficina/hestia','/tmp/fin_a.json'))]
    sys.exit(max(p.wait() for p in ps))
s,w,h,spp,rx=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5]
B=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',24); T=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',21)
sel=[x for x in itens() if re.search(rx,x['rotulo'])]; sel.sort(key=lambda x:[i for i,p in enumerate(rx.split('|')) if re.search(p,x['rotulo'])][0])
C=[('Antes','antes'),('Antes, por dentro','antesd'),('Depois','depois'),('Depois, por dentro','dentro')] if QUATRO else [('Antes','antes'),('Depois','depois'),('Por dentro','dentro')]
im=Image.new('RGB',(len(C)*w+10*(len(C)-1),44+len(sel)*(h+42)),'white'); d=ImageDraw.Draw(im)
for i,c in enumerate([a for a,_ in C]): d.text((i*(w+10)+8,8),c,fill='#222',font=B)
for r,x in enumerate(sel):
    y=44+r*(h+42)
    for i,c in enumerate([b for _,b in C]):
        az,el=(x.get('azDentro',x['az']),x.get('elDentro',x['el'])) if c in('dentro','antesd') else (x['az'],x['el']); t=f'/tmp/g{os.getpid()}.ppm'
        q=subprocess.run([F+'pt',f"z_{x['k']}_{c}",t,str(w),str(h),spp,str(az),str(el),str(x['zoom'])],capture_output=True,text=True)
        if q.stderr: print(x['rotulo'],c,q.stderr[:200]); continue
        im.paste(Image.open(t),(i*(w+10),y))
    d.text((8,y+h+7),re.sub(r' \(.*alvo.*','',x['rotulo']),fill='#333',font=T)
im.save(s,quality=88)
