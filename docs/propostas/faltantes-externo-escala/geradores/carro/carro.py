"""Gaiola da carroceria: grade de linhas que seguem janelas, arcos e vidros. mm; x do eixo, y=0 frente, z do chão."""
import numpy as np, sys
from gaiola import subd, ak
def curva(pts):
    """monótona (Fritsch-Carlson)"""
    p=np.array(pts,float); x,v=p[:,0],p[:,1]; h=np.diff(x); d=np.diff(v)/h; m=np.zeros(len(x)); m[0]=d[0]; m[-1]=d[-1]
    for i in range(1,len(x)-1): m[i]=0 if d[i-1]*d[i]<=0 else (h[i-1]+h[i])*3/((2*h[i]+h[i-1])/d[i-1]+(h[i]+2*h[i-1])/d[i])
    def f(q):
        q=float(np.clip(q,x[0],x[-1])); i=min(np.searchsorted(x,q,side='right')-1,len(x)-2); i=max(i,0); t=(q-x[i])/h[i]
        return (2*t**3-3*t*t+1)*v[i]+(t**3-2*t*t+t)*h[i]*m[i]+(-2*t**3+3*t*t)*v[i+1]+(t**3-t*t)*h[i]*m[i+1]
    return f
M=4; NR=13
def carroceria(c):
    topo,belt,rail,W,base=[curva(c[k]) for k in('topo','belt','rail','larg','base')]; perf=curva(c['perfil']); n=len(c['cols']); T=np.zeros((n,NR,3))
    for i,(a4,y8,y9,yc) in enumerate(c['cols']):
        arco=isinstance(a4,tuple)
        z8=belt(y8); x8=W(y8)*perf(1)
        if arco:
            yw,g=a4; R=c['R']; rz=c['rr']; cg,sg=np.cos(np.radians(g)),np.sin(np.radians(g)); y4=yw+R*cg; z4=max(rz+R*sg,base(yw))
            if g in(200,-20): z4=base(y4)
            R5=R+c.get('aba',70); y5=yw+R5*cg; z5=max(rz+R5*sg,z4+55)
        else: y4=a4; z4=base(y4); y5=y4*.8+y8*.2; z5=z4+c.get('saia',130)
        z7=z8-c.get('ombro',95)
        z7=max(z7,z5+.55*(z8-z5)); y7=.25*y5+.75*y8; z6=z5+.5*(z7-z5); y6=.6*y5+.4*y7
        if not arco: z6=z5+.52*(z7-z5)
        zb=base(y8); X=lambda y,z: W(y)*perf(np.clip((z-zb)/(z8-zb),0,1))
        T[i,4]=(X(y4,z4),y4,z4); T[i,5]=(X(y5,z5),y5,z5); T[i,6]=(X(y6,z6),y6,z6); T[i,7]=(X(y7,z7),y7,z7); T[i,8]=(x8,y8,z8)
        z9=rail(y9); x9=x8*W(y9)/W(y8)-c.get('degrau',16)-c['incl']*(z9-z8); zt=topo(yc); cab=np.clip((z9-z8-60)/200,0,1)
        x10=x9-(c['capoW']*(1-cab)+c['pilar']*cab); T[i,9]=(x9,y9,z9)
        T[i,10]=(x10,.7*y9+.3*yc,z9+c.get('beira',.58)*(zt-z9)); T[i,11]=(.5*x10,.25*y9+.75*yc,zt-.10*(zt-z9)); T[i,12]=(0,yc,zt)
        x4=T[i,4,0]
        if arco:
            zi=rz+(R+25)*sg if g not in(200,-20) else base(y4)+6
            T[i,3]=(x4-42,y4,z4); T[i,2]=(x4-275,y4,max(zi,base(y4)+6)); T[i,1]=(x4-300,y4,base(y4)+5); T[i,0]=(0,y4,base(y4)+5)
        else:
            k=c.get('fim',{}).get(i,0); q=[0,.25*x4,.5*x4,.75*x4]; r=[0,x4-300,x4-275,x4-60]
            for j in range(4): T[i,j]=(q[j]*k+r[j]*(1-k),y4,z4+(0 if j==3 else 5))
    # anéis da frente e de trás
    for (i,an) in ((0,c['anelF']),(n-1,c['anelT'])):
        for j,p in an.items():
            if j!='y0': T[i,j]=p
        x4=T[i,4,0]
        for j in range(4): T[i,j]=(x4*j/4,an['y0'](x4*j/4),T[i,4,2])
    pts=[];ix={}
    def v(i,j,s):
        k=(i,j,1 if j in(0,12) else s)
        if k not in ix: ix[k]=len(pts); p=T[i,j]; pts.append((p[0]*k[2] if j not in(0,12) else 0,p[1],p[2]))
        return ix[k]
    F=[];mt=[];cr={}
    for i in range(n-1):
        for j in range(NR-1):
            m=c['mat'](i,j)
            F.append([v(i,j,1),v(i+1,j,1),v(i+1,j+1,1),v(i,j+1,1)]); F.append([v(i,j+1,-1),v(i+1,j+1,-1),v(i+1,j,-1),v(i,j,-1)]); mt+=[m,m]
    # faces da frente e de trás: grade 4 x 4 entre a borda de baixo (r0..r4), o lado (r4..r8) e a de cima (r12..r8)
    def tampa(i,prof,nome,inv):
        g={}
        def b(a,k,s):
            if k==0: return v(i,a,s)
            if k==4: return v(i,12-a,s)
            if a==4: return v(i,4+k,s)
            q=(a,k,1 if a==0 else s)
            if q not in g:
                lo=T[i,a]; hi=T[i,12-a]; side=T[i,4+k]; u=a/4; z=lo[2]+(hi[2]-lo[2])*c[nome+'K'][k]; z=z*(1-u*u)+side[2]*u*u; x=side[0]*u*(1-.02*(1-u)); g[q]=len(pts); pts.append((x*q[2],prof(x,z),z))
            return g[q]
        for a in range(4):
            for k in range(4):
                for s in(1,-1):
                    f=[b(a,k,s),b(a+1,k,s),b(a+1,k+1,s),b(a,k+1,s)]
                    if (s<0)!=inv: f=f[::-1]
                    F.append(f); mt.append(c['matF'](nome,a,k))
    tampa(0,c['frente'],'frente',False); tampa(n-1,c['tras'],'tras',True)
    for (i0,j0,i1,j1,w) in c.get('vincos',()):
        for s in(1,-1):
            if j0==j1:
                for i in range(i0,i1): cr[ak(v(i,j0,s),v(i+1,j0,s))]=w
            else:
                for j in range(j0,j1): cr[ak(v(i0,j,s),v(i0,j+1,s))]=w
    return np.array(pts),F,mt,cr,T
def subdividir(P,F,cr,nivel):
    """vincos inteiros, como no motor: aresta viva enquanto a nitidez for > 0"""
    S=np.eye(len(P)); c=dict(cr); orig=list(range(len(F))); m=len(P)
    for _ in range(nivel):
        viva={e for e,w in c.items() if w>0}; n0=m; M,nf,nc=subd(m,F,viva); S=M@S
        ar={}
        for i,f in enumerate(F):
            for k in range(len(f)): ar.setdefault(ak(f[k],f[(k+1)%len(f)]),len(ar))
        c2={}
        for e,w in c.items():
            k=n0+len(F)+ar[e]
            if w>1: c2[ak(e[0],k)]=w-1; c2[ak(e[1],k)]=w-1
        orig=[orig[i] for i,f in enumerate(F) for _ in f]; F=nf; c=c2; m=M.shape[0]
    return S,F,orig
def ajusta(P,F,cr,passos=5,nivel=2):
    S,_,_=subdividir(P,F,cr,nivel); S=S[:len(P)]; Q=P.copy()
    for _ in range(passos): Q+=.9*(P-S@Q)
    return Q
MATS={'prata':('#b9bec4',.28,.8),'grafite':('#3c4046',.48,0),'':('#9a1c15',.22,.1),'preto':('#26282b',.7,0),'vidro':('#171c21',.06,0),'plast':('#2b2e33',.6,0),'pneu':('#1d1e20',.86,0),'aro':('#b9bec4',.3,.9),'lente':('#dfe6ea',.06,0),'led':('#ffffff',.2,0),'verm':('#8f1414',.12,0),'espelho':('#d2d6dc',.05,1)}
def cena(nome,partes,D='./saida/'):
    """partes: [(V,faces,mats por face)] em mm → cena do traçador"""
    ids=list(MATS); arr=[]
    for V,F,mt in partes:
        V=np.asarray(V); N=np.zeros_like(V); tri=[]
        for f,m in zip(F,mt):
            for k in range(1,len(f)-1): tri.append((f[0],f[k],f[k+1],ids.index(m)))
        t=np.array(tri); a,b,c=V[t[:,0]],V[t[:,1]],V[t[:,2]]; g=np.cross(b-a,c-a)
        for k in range(3): np.add.at(N,t[:,k],g)
        N/=np.linalg.norm(N,axis=1)[:,None]+1e-9
        q=np.zeros((len(t),19),np.float32); q[:,0]=t[:,3]; q[:,1:4]=a/1000; q[:,4:7]=b/1000; q[:,7:10]=c/1000
        for k in range(3): q[:,10+3*k:13+3*k]=N[t[:,k]]
        arr.append(q)
    np.concatenate(arr).tofile(D+f'cenas/{nome}.bin')
    open(D+f'cenas/{nome}.txt','w').write('\n'.join(f'{i or "cor"} {c} {r} {m} 1 #000000 0 0 - - - - 1 0 0 0' for i,(c,r,m) in MATS.items())+'\n')
def roda(y,rr,larg,s,xf,raro):
    """pneu e disco simples para a prévia"""
    a=np.linspace(0,2*np.pi,49)[:-1]; P=[];F=[];mt=[]
    pr=[(raro-4,.62),(raro+2,1.0),(raro+18,1.0),(rr-22,1.0),(rr-4,.86),(rr,.6),(rr,-.6),(rr-4,-.86),(rr-22,-1),(raro,-1)]
    for r,u in pr: P+= [(s*(xf-larg/2+u*larg/2),y+r*np.cos(t),rr+r*np.sin(t)) for t in a]
    for k in range(len(pr)-1):
        for i in range(48): q=[k*48+i,k*48+(i+1)%48,(k+1)*48+(i+1)%48,(k+1)*48+i]; F.append(q if s<0 else q[::-1]); mt.append('pneu')
    o=len(P); P+=[(s*(xf-30),y+(raro-2)*np.cos(t),rr+(raro-2)*np.sin(t)) for t in a]+[(s*(xf-45),y,rr)]
    for i in range(48): q=[o+48,o+i,o+(i+1)%48]; F.append(q if s>0 else q[::-1]); mt.append('aro')
    return P,F,mt
