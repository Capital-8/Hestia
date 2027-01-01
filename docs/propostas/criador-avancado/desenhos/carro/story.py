# uso: python3 story.py nome [amostras] [colunas]  -> test-results/criador/fig/nome.png
import json,sys,subprocess,math,os
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageDraw,ImageFont
S=os.environ.get('CRIADOR_SAIDA','test-results/criador')+'/'; nome=sys.argv[1]; spp=sys.argv[2] if len(sys.argv)>2 else '40'; cols=int(sys.argv[3]) if len(sys.argv)>3 else 2
J=json.load(open(f'{S}cenas/st_{nome}.json')); cx=J['caixa']; Q=J['quadros']
W,H=660,430; TOP=92; GAP=28; M=20; K=2
I='/usr/share/fonts/opentype/inter/Inter-'; f=lambda w,s:ImageFont.truetype(f'{I}{w}.otf',s*K)
AZUL=(33,108,212); LAR=(214,108,20); INK=(28,30,34); CZ=(96,100,108); BORDA=(203,206,212)
L,P,A=cx['L']/1000,cx['P']/1000,cx['A']/1000; raio=math.sqrt(L*L+P*P+A*A)/2; alvo0=(L/2,P/2,A/2); alvo=alvo0
def cam(az,el):
    a,e=math.radians(az),math.radians(el); fr=(-math.sin(a)*math.cos(e),math.cos(a)*math.cos(e),-math.sin(e)); n=math.hypot(fr[0],fr[1]); di=(fr[1]/n,-fr[0]/n,0.0); ci=(di[1]*fr[2]-di[2]*fr[1],di[2]*fr[0]-di[0]*fr[2],di[0]*fr[1]-di[1]*fr[0]); return fr,di,ci
def proj(p,az,el,z):
    fr,di,ci=cam(az,el); dist=raio*5; o=[alvo[k]-fr[k]*dist for k in range(3)]; v=[p[k]/1000-o[k] for k in range(3)]; d=sum(v[k]*fr[k] for k in range(3)); foco=(min(W,H)/2)/(raio/dist)*0.92*z
    return (W/2+sum(v[k]*di[k] for k in range(3))/d*foco, H/2-sum(v[k]*ci[k] for k in range(3))/d*foco)
def rend(q):
    az,el=q.get('az',cx.get('az',-32)),q.get('el',cx.get('el',20)); z=q.get('zoom',cx.get('zoom',1.15)); alvo=[v/1000 for v in q['alvo']] if q.get('alvo') else alvo0; T=f"{S}out/{q['cena']}.ppm"
    r=subprocess.run([S+'pts',q['cena'],T,str(W),str(H),spp,str(az),str(el),str(z)]+[str(x) for x in alvo],env={**os.environ,'RAIO':str(raio),'PISO':'0'},capture_output=True,text=True)
    if r.stderr: print(q['cena'],r.stderr[:200])
    return Image.open(T).convert('RGB').resize((W*K,H*K),Image.LANCZOS)
ims=[rend(q) for q in Q]
rows=(len(Q)+cols-1)//cols; TW=(M*2+cols*W+(cols-1)*GAP)*K; TH=(M*2+rows*(H+TOP)+(rows-1)*GAP)*K
out=Image.new('RGB',(TW,TH),'white'); d=ImageDraw.Draw(out)
def chip(x,y,t,bg,fg,ft,borda=None):
    w=d.textlength(t,font=ft)/K; d.rounded_rectangle([x*K,y*K,(x+w+20)*K,(y+28)*K],14*K,fill=bg,outline=borda,width=K); d.text(((x+10)*K,(y+14)*K),t,font=ft,fill=fg,anchor='lm'); return w+20
for i,q in enumerate(Q):
    x0=M+(i%cols)*(W+GAP); y0=M+(i//cols)*(H+TOP+GAP); az,el=q.get('az',cx.get('az',-32)),q.get('el',cx.get('el',20)); z=q.get('zoom',cx.get('zoom',1.15)); alvo=[v/1000 for v in q['alvo']] if q.get('alvo') else alvo0
    tit=f"{i+1}. {q['titulo']}"; 
    if d.textlength(tit,font=f('SemiBold',25))/K>W: print('TITULO LONGO',tit)
    d.text((x0*K,(y0+14)*K),tit,font=f('SemiBold',25),fill=INK,anchor='lm')
    w=chip(x0,y0+42,q['ferramenta'],(232,241,253),AZUL,f('SemiBold',19),AZUL); md=q['modo']; chip(x0+w+10,y0+42,'modela' if md=='modelar' else 'configura',(244,245,247) if md!='modelar' else (233,246,236),CZ if md!='modelar' else (24,112,54),f('Medium',19))
    yv=y0+TOP-10; v=Image.new('RGBA',(W*K,H*K)); v.paste(ims[i]); v.putalpha(255); dv=ImageDraw.Draw(v,'RGBA'); pj=lambda p:tuple(c*K for c in proj(p,az,el,z))
    def rot(txt,x,y,bg=(255,255,255,235),fg=INK,bd=AZUL,ft=f('SemiBold',19)):
        w=dv.textlength(txt,font=ft); hw=w/2+9*K; hh=15*K; x=min(max(x,hw+4*K),W*K-hw-4*K); y=min(max(y,hh+4*K),H*K-hh-4*K); dv.rounded_rectangle([x-hw,y-hh,x+hw,y+hh],8*K,fill=bg,outline=bd,width=int(1.5*K)); dv.text((x,y),txt,font=ft,fill=fg,anchor='mm')
    def tr(a,b,cor,lw,dash=None):
        if not dash: dv.line([a,b],fill=cor,width=int(lw*K)); return
        n=math.hypot(b[0]-a[0],b[1]-a[1]); k=0
        while k<n: e=min(k+dash*K,n); dv.line([(a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n),(a[0]+(b[0]-a[0])*e/n,a[1]+(b[1]-a[1])*e/n)],fill=cor,width=int(lw*K)); k+=dash*K*2
    def ponta(a,b,cor):
        n=math.hypot(b[0]-a[0],b[1]-a[1]) or 1; ux,uy=(b[0]-a[0])/n,(b[1]-a[1])/n; s=13*K; dv.polygon([b,(b[0]-ux*s-uy*s*.5,b[1]-uy*s+ux*s*.5),(b[0]-ux*s+uy*s*.5,b[1]-uy*s-ux*s*.5)],fill=cor)
    def caixa(mn,mx,cor=(120,125,135,210),dash=7):
        c=[(mn[0] if not(b&1) else mx[0],mn[1] if not(b&2) else mx[1],mn[2] if not(b&4) else mx[2]) for b in range(8)]
        for a_,b_ in [(0,1),(1,3),(3,2),(2,0),(4,5),(5,7),(7,6),(6,4),(0,4),(1,5),(2,6),(3,7)]: tr(pj(c[a_]),pj(c[b_]),cor,1.6,dash)
    tarde=[]
    for n in q.get('anot') or []:
        t=n['t']
        if t=='caixa': caixa(n['min'],n['max'])
        elif t=='plano':
            ov=Image.new('RGBA',v.size,(0,0,0,0)); do=ImageDraw.Draw(ov); do.polygon([pj(p) for p in n['pts']],fill=(79,147,236,48)); do.line([pj(p) for p in n['pts']+n['pts'][:1]],fill=AZUL+(150,),width=int(1.5*K)); v.alpha_composite(ov)
        elif t=='linha':
            c=LAR if n.get('cor')=='laranja' else AZUL; ps=[pj(p) for p in n['pts']]; ps2=ps+[ps[0]] if n.get('fechada') else ps; dv.line(ps2,fill=c,width=int(n.get('esp',4)*K),joint='curve')
            if n.get('pontos'):
                for p in ps: r=n.get('raio',6.5)*K; dv.ellipse([p[0]-r,p[1]-r,p[0]+r,p[1]+r],fill='white',outline=c,width=3*K)
        elif t=='perfil':
            bx,by,bw,bh=[c*K for c in n['caixa']]; dv.rounded_rectangle([bx,by,bx+bw,by+bh],10*K,fill=(255,255,255,240),outline=AZUL,width=int(1.5*K)); ez,es=n['esc']*K,0
            oy=by+bh-30*K; ox=bx+n.get('dx',20)*K; q2=lambda p:(ox+p[1]*ez,oy-p[0]*ez); k=bx+10*K
            while k<bx+bw-10*K: dv.line([(k,oy),(min(k+10*K,bx+bw-10*K),oy)],fill=(120,125,135),width=int(1.6*K)); k+=16*K
            dv.text((bx+bw/2,oy+14*K),n['eixo'],font=f('Medium',16),fill=CZ,anchor='mm'); dv.text((bx+bw/2,by+16*K),n['texto'],font=f('SemiBold',17),fill=INK,anchor='mm')
            pf=[q2(p) for p in n['pts']]; dv.polygon(pf,fill=(248,222,199)); dv.line(pf,fill=LAR,width=3*K,joint='curve')
            for p in n['nos']: p=q2(p); r=4.5*K; dv.ellipse([p[0]-r,p[1]-r,p[0]+r,p[1]+r],fill='white',outline=LAR,width=int(2.5*K))
        elif t=='alca': p=pj(n['p']); r=8*K; dv.ellipse([p[0]-r,p[1]-r,p[0]+r,p[1]+r],fill='white',outline=AZUL,width=3*K)
        elif t=='seta': a,b=pj(n['de']),pj(n['ate']); tr(a,b,LAR,4); ponta(a,b,LAR); n.get('texto') and tarde.append((n['texto'],b[0]+(b[0]-a[0])*.18,b[1]+(b[1]-a[1])*.18+ (22*K if b[1]>=a[1] else -22*K),LAR))
        elif t=='cota': a,b=pj(n['de']),pj(n['ate']); tr(a,b,INK,2); ponta(a,b,INK); ponta(b,a,INK); tarde.append((n['texto'],(a[0]+b[0])/2,(a[1]+b[1])/2,INK))
        elif t=='selo': p=pj(n['p']); ld=n.get('lado','cima'); o={'cima':(0,-40),'baixo':(0,40),'esq':(-90,-6),'dir':(90,-6)}[ld]; c=(p[0]+o[0]*K,p[1]+o[1]*K); tr(p,c,AZUL,2); r=5*K; dv.ellipse([p[0]-r,p[1]-r,p[0]+r,p[1]+r],fill=AZUL); tarde.append((n['texto'],c[0],c[1],AZUL))
    for tx,x,y,c in tarde: rot(tx,x,y,bd=c)
    mask=Image.new('L',(W*K,H*K),0); ImageDraw.Draw(mask).rounded_rectangle([0,0,W*K-1,H*K-1],12*K,fill=255); out.paste(v.convert('RGB'),(x0*K,yv*K),mask); d.rounded_rectangle([x0*K,yv*K,(x0+W)*K-1,(yv+H)*K-1],12*K,outline=BORDA,width=2*K)
out=out.resize((TW//K,TH//K),Image.LANCZOS) ; out.save(f'{S}fig/{nome}.png'); out.convert('RGB').save(f'{S}fig/{nome}.jpg',quality=88); print(out.size,os.path.getsize(f'{S}fig/{nome}.jpg')//1024,'KB')
