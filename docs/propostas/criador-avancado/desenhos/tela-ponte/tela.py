import json,subprocess,math,os,sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageDraw,ImageFont
S=os.environ.get('CRIADOR_SAIDA','test-results/criador')+'/'; spp=sys.argv[1]; K=2; W,H=1600,930
I='/usr/share/fonts/opentype/inter/Inter-'; f=lambda w,s:ImageFont.truetype(f'{I}{w}.otf',int(s*K))
AZ=(33,108,212); LAR=(214,108,20); INK=(28,30,34); CZ=(96,100,108); BD=(214,217,222); BG=(250,250,251)
J=json.load(open(S+'cenas/st_sofa.json')); cx=J['caixa']; q=J['quadros'][3]; 
def setup(w,h,az,el,z,alvo,raio): 
    alvo=[a/1000 for a in alvo]; a,e=math.radians(az),math.radians(el); fr=(-math.sin(a)*math.cos(e),math.cos(a)*math.cos(e),-math.sin(e)); n=math.hypot(fr[0],fr[1]); di=(fr[1]/n,-fr[0]/n,0.0); ci=(di[1]*fr[2]-di[2]*fr[1],di[2]*fr[0]-di[0]*fr[2],di[0]*fr[1]-di[1]*fr[0])
    def pj(p):
        D=raio*5; o=[alvo[k]-fr[k]*D for k in range(3)]; v=[p[k]/1000-o[k] for k in range(3)]; d=sum(v[k]*fr[k] for k in range(3)); fo=(min(w,h)/2)/(raio/D)*.92*z
        return (w/2+sum(v[k]*di[k] for k in range(3))/d*fo, h/2-sum(v[k]*ci[k] for k in range(3))/d*fo)
    return pj,alvo
def rend(n,w,h,az,el,z,alvo,raio):
    T=f'{S}out/tela_{n}.ppm'; pj,al=setup(w,h,az,el,z,alvo,raio)
    subprocess.run([S+'pts',q['cena'],T,str(w),str(h),spp,str(az),str(el),str(z)]+[str(x) for x in al],env={**os.environ,'RAIO':str(raio),'PISO':'0'},capture_output=True)
    return Image.open(T).convert('RGB').resize((w*K,h*K),Image.LANCZOS),pj
R=math.sqrt(2.1**2+.85**2+.84**2)/2; C=[1050,425,400]
X0,Y0,VW,VH=196,64,1124,640; vw,vh=366,196
main,pj=rend('m',VW,VH,-32,20,1.62,[960,400,350],R)
sm=[rend('f',vw,vh,0,2,1.5,C,R),rend('l',vw,vh,-90,2,1.9,C,R),rend('p',vw,vh,0,88,1.5,C,R)]
o=Image.new('RGB',(W*K,H*K),BG); d=ImageDraw.Draw(o)
T=lambda x,y,t,w='Regular',s=16,c=INK,a='lm':d.text((x*K,y*K),t,font=f(w,s),fill=c,anchor=a)
def box(x,y,w,h,r=8,fill=None,out=BD,lw=1.3): d.rounded_rectangle([x*K,y*K,(x+w)*K,(y+h)*K],r*K,fill=fill,outline=out,width=int(lw*K))
d.rectangle([0,0,W*K,64*K],fill='white'); T(24,32,'Sofá de três lugares','SemiBold',19)
box(650,13,300,38,19,(238,240,243),None); box(802,15,146,34,17,AZ,None); T(726,32,'Fácil','Medium',17,CZ,'mm'); T(875,32,'Avançado','SemiBold',17,'white','mm')
box(1238,13,146,38,8,'white'); T(1311,32,'Testar medidas','Medium',16,INK,'mm'); box(1396,13,180,38,8,'white'); T(1486,32,'Conferir e produzir','Medium',16,INK,'mm')
d.line([0,64*K,W*K,64*K],fill=BD,width=K)
d.rectangle([0,65*K,X0*K,H*K],fill='white'); y=96
for g,it in [('DESENHAR',['Linha e curva','Puxar','Barra e tubo','Girar perfil']),('MONTAR',['Mover e encostar','Repetir e espelhar','Cortar','Unir']),('FORMA LIVRE',['Casca','Estofar','Pano','Malha']),('PRONTOS',['Meus blocos','Armário do Fácil'])]:
    T(20,y,g,'SemiBold',12.5,CZ); y+=30
    for t in it:
        s=t=='Puxar'
        if s: box(12,y-17,X0-24,34,8,(232,241,253),AZ)
        T(24,y,t,'SemiBold' if s else 'Regular',17,AZ if s else INK); y+=36
    y+=16
# 3D
v=main.copy(); dv=ImageDraw.Draw(v,'RGBA'); P=lambda p:tuple(c*K for c in pj(p))
for n in q['anot']:
    if n['t']=='plano': dv.polygon([P(p) for p in n['pts']],fill=(79,147,236,46),outline=AZ+(190,))
    if n['t']=='linha': ps=[P(p) for p in n['pts']]; dv.line(ps+[ps[0]],fill=AZ,width=4*K,joint='curve')
    if n['t']=='alca': p=P(n['p']); r=6*K; dv.ellipse([p[0]-r,p[1]-r,p[0]+r,p[1]+r],fill='white',outline=AZ,width=3*K)
def seta(a,b):
    dv.line([a,b],fill=LAR,width=5*K); n=math.hypot(b[0]-a[0],b[1]-a[1]); u=((b[0]-a[0])/n,(b[1]-a[1])/n); s=17*K; dv.polygon([(b[0]+u[0]*6*K,b[1]+u[1]*6*K),(b[0]-u[0]*s-u[1]*s*.5,b[1]-u[1]*s+u[0]*s*.5),(b[0]-u[0]*s+u[1]*s*.5,b[1]-u[1]*s-u[0]*s*.5)],fill=LAR)
def rot(t,x,y,bd,s=17):
    ft=f('SemiBold',s); w=dv.textlength(t,font=ft)/2+11*K; dv.rounded_rectangle([x-w,y-17*K,x+w,y+17*K],8*K,fill=(255,255,255,240),outline=bd,width=int(1.6*K)); dv.text((x,y),t,font=ft,fill=INK,anchor='mm')
a,b=P([90,138,610]),P([90,578,610]); a=(a[0],a[1]-16*K); b=(b[0],b[1]-16*K); seta(a,b); rot('430 mm',a[0]+62*K,a[1]-14*K,LAR)
p=P([180,430,300]); c=(p[0]+150*K,p[1]+118*K); 
dv.rounded_rectangle([18*K,18*K,420*K,54*K],8*K,fill=(255,255,255,225)); dv.text((32*K,36*K),'Puxe, ou digite a medida durante o gesto',font=f('Regular',16),fill=CZ,anchor='lm')
o.paste(v,(X0*K,Y0*K+K))
# vistas
yv=Y0+VH+14
for i,((im,_),t) in enumerate(zip(sm,['Frente, onde o braço foi desenhado','Lado','Planta'])):
    x=X0+i*(vw+13); m=Image.new('L',im.size,0); ImageDraw.Draw(m).rounded_rectangle([0,0,im.size[0]-1,im.size[1]-1],8*K,fill=255); o.paste(im,(x*K,yv*K),m); box(x,yv,vw,vh,8,None,AZ if i==0 else BD,2.4 if i==0 else 1.3); T(x+12,yv+18,t,'SemiBold',14.5,AZ if i==0 else CZ)
# painel
px=X0+VW; d.rectangle([px*K,65*K,W*K,H*K],fill='white'); d.line([px*K,65*K,px*K,H*K],fill=BD,width=K); d.line([X0*K,65*K,X0*K,H*K],fill=BD,width=K); px+=20; y=98
T(px,y,'Braço esquerdo','SemiBold',19); y+=28; T(px,y,'Estofado, espuma e tecido','Regular',15.5,CZ); y+=40
T(px,y,'MEDIDAS','SemiBold',12.5,CZ); y+=30
for a,b in [('Largura','180'),('Profundidade','430'),('Altura','448')]: T(px,y,a,'Regular',16.5); box(px+150,y-16,86,32,7,'white'); T(px+224,y,b,'Medium',16.5,INK,'rm'); y+=40
y+=12; T(px,y,'RELAÇÕES','SemiBold',12.5,CZ); y+=30
for a,b in [('Estrutura','encostado'),('Assento','encostado'),('Outro braço','espelhado')]: T(px,y,a,'Regular',16.5); box(px+118,y-15,118,30,15,(232,241,253),AZ); T(px+177,y,b,'Medium',15,AZ,'mm'); y+=38
y+=12; T(px,y,'VIRA OPÇÃO NO FÁCIL','SemiBold',12.5,CZ); y+=30
for a,s in [('Largura do braço',1),('Cor do tecido',1),('Desenho do braço',0)]:
    box(px,y-10,20,20,5,AZ if s else 'white',AZ if s else CZ,1.5)
    if s: d.line([(px+5)*K,y*K,(px+9)*K,(y+4.5)*K,(px+15.5)*K,(y-5)*K],fill='white',width=int(2.4*K),joint='curve')
    T(px+32,y,a,'Regular',16.5); y+=34
y+=12; T(px,y,'SAI NO FIM','SemiBold',12.5,CZ); y+=28; T(px,y,'Barras, espuma e tecido','Regular',16.5)
o=o.resize((W,H),Image.LANCZOS); o.save(S+'fig/tela.jpg',quality=90)
