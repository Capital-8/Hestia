import numpy as np
V=lambda *a:np.array(a,float)
def un(v):
    v=np.asarray(v,float); return v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-12)
def cap(P,a,b,ra,rb):
    a,b=V(*a),V(*b); d=b-a; t=np.clip(((P-a)@d)/(d@d+1e-12),0,1)
    return np.linalg.norm(P-a-t[:,None]*d,axis=1)-(ra+(rb-ra)*t)
def segm(P,A,B):
    """distância e parâmetro de cada ponto a cada trecho: (N,S)"""
    v=B-A; q=(v*v).sum(1)+1e-12; t=np.clip((P@v.T-(A*v).sum(1))/q,0,1)
    x=P[:,None]-A[None]-t[:,:,None]*v[None]; return np.sqrt((x*x).sum(2)),t
def osso(pts,rs,n=18):
    """membro: eixo por pontos e raio que varia suave, sem engordar nas juntas"""
    p=np.array(pts,float); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]; u=np.linspace(0,l[-1],n+1)
    c=pchip(u,l,p); c=np.where(True,c,c); r=pchip(u,l,np.array(rs,float))[:,0]; A,B=c[:-1],c[1:]; ra,rb=r[:-1],r[1:]
    def f(P): d,t=segm(P,A,B); return (d-(ra+(rb-ra)*t)).min(1)
    return f
def ell(P,c,r,R=None):
    q=P-V(*c)
    if R is not None: q=q@np.asarray(R).T   # linhas de R = eixos locais
    r=V(*r); k0=np.linalg.norm(q/r,axis=1); k1=np.linalg.norm(q/r**2,axis=1)
    return k0*(k0-1)/(k1+1e-9)
def smin(a,b,k):
    h=np.maximum(k-np.abs(a-b),0)/k; return np.minimum(a,b)-h*h*k*.25
def smax(a,b,k): return -smin(-a,-b,k)
def uni(ds,k):
    o=ds[0]
    for d in ds[1:]: o=smin(o,d,k)
    return o
def rotx(g): c,s=np.cos(np.radians(g)),np.sin(np.radians(g)); return V([1,0,0],[0,c,-s],[0,s,c])
def roty(g): c,s=np.cos(np.radians(g)),np.sin(np.radians(g)); return V([c,0,s],[0,1,0],[-s,0,c])
def rotz(g): c,s=np.cos(np.radians(g)),np.sin(np.radians(g)); return V([c,-s,0],[s,c,0],[0,0,1])
def pchip(x,xp,yp):
    xp=np.asarray(xp,float); yp=np.asarray(yp,float)
    if yp.ndim==1: yp=yp[:,None]
    h=np.diff(xp); d=np.diff(yp,axis=0)/h[:,None]; m=np.zeros_like(yp); m[0]=d[0]; m[-1]=d[-1]
    for i in range(1,len(xp)-1):
        w1,w2=2*h[i]+h[i-1],h[i]+2*h[i-1]; ok=d[i-1]*d[i]>0
        m[i]=np.where(ok,(w1+w2)/(w1/np.where(ok,d[i-1],1)+w2/np.where(ok,d[i],1)),0)
    x=np.clip(x,xp[0],xp[-1]); i=np.clip(np.searchsorted(xp,x,side='right')-1,0,len(h)-1)
    t=((x-xp[i])/h[i])[:,None]; H=h[i][:,None]
    o=(2*t**3-3*t**2+1)*yp[i]+(t**3-2*t**2+t)*H*m[i]+(-2*t**3+3*t**2)*yp[i+1]+(t**3-t**2)*H*m[i+1]
    return o
class Loft:
    """tronco por estações [z, cx, rx, yf(frente, negativo), yb, n] com inclinação lateral e giro por altura"""
    def __init__(s,est,incl=None,giro=None): s.e=np.array(est,float); s.incl=incl; s.giro=giro
    def __call__(s,P):
        z=P[:,2].copy(); e=s.e
        v=pchip(z,e[:,0],e[:,1:]); x=P[:,0]-v[:,0]; y=P[:,1]
        if s.giro is not None:
            g=np.radians(pchip(z,*s.giro)[:,0]); x,y=x*np.cos(g)+y*np.sin(g),-x*np.sin(g)+y*np.cos(g)
        if s.incl is not None:
            z=z-x*np.tan(np.radians(pchip(z,*s.incl)[:,0])); v=pchip(z,e[:,0],e[:,1:])
        yc=(v[:,2]+v[:,3])/2; ry=(v[:,3]-v[:,2])/2; rx=v[:,1]; n=v[:,4]
        a=np.abs(x/rx); b=np.abs((y-yc)/ry); k=(a**n+b**n)**(1/n)+1e-9
        r=np.hypot(x,y-yc); d=r-r/k
        over=np.maximum(z-e[-1,0],e[0,0]-z); d=np.where(over>0,np.hypot(np.maximum(d,0),over)+np.minimum(d,0)*0,d)
        return d*.85
_T=np.array([[1,-1,-1],[-1,-1,1],[-1,1,-1],[1,1,1]],float)
def grad(f,P,h=1e-3):
    n=len(P); v=f((P[None]+h*_T[:,None]).reshape(-1,3)).reshape(4,n); return (_T.T@v).T/(4*h)
def proj(f,P,n=6,pas=1.0):
    P=P.copy()
    for _ in range(n):
        d=f(P); g=grad(f,P); q=np.maximum((g*g).sum(1),.15); P-=pas*(np.clip(d,-.04,.04)/q)[:,None]*g
    return P
def raio(f,c,d,tmax=.4,n=70,ult=False):
    """primeiro cruzamento de dentro para fora"""
    c=np.broadcast_to(c,d.shape); t=np.linspace(0,tmax,n); Q=(c[:,None]+d[:,None]*t[None,:,None]).reshape(-1,3)
    s=f(Q).reshape(len(d),n); cr=(s[:,:-1]<0)&(s[:,1:]>=0)
    i=np.where(cr.any(1),cr.argmax(1),0); lo=t[i]; hi=t[np.minimum(i+1,n-1)]
    for _ in range(12):
        m=(lo+hi)/2; v=f(c+d*m[:,None])<0; lo=np.where(v,m,lo); hi=np.where(v,hi,m)
    return c+d*lo[:,None]
class Malha:
    def __init__(s): s.v=[]; s.f=[]; s.fix=set(); s.sdf=[]; s.atr=[]; s.liv={}
    def add(s,P,campo=None,fix=False):
        i0=len(s.v)
        for p in np.atleast_2d(P): s.v.append(np.array(p,float)); s.sdf.append(campo)
        ids=list(range(i0,len(s.v)))
        if fix: s.fix|=set(ids)
        return ids
    def faixa(s,a,b,fecha=True):
        n=len(a)
        for i in range(n if fecha else n-1): j=(i+1)%n; s.f.append([a[i],a[j],b[j],b[i]])
    def tampa(s,a,inv=False): s.f.append(list(a)[::-1] if inv else list(a))
    @property
    def P(s): return np.array(s.v)
    def set(s,P): s.v=[p for p in P]
def volume(P,F):
    v=0
    for f in F:
        for i in range(1,len(f)-1): v+=np.dot(P[f[0]],np.cross(P[f[i]],P[f[i+1]]))
    return v/6
def topo(F,nv,vinc):
    E={}; 
    for fi,f in enumerate(F):
        for i in range(len(f)):
            a,b=f[i],f[(i+1)%len(f)]; E.setdefault((min(a,b),max(a,b)),[]).append(fi)
    return E
class CC:
    """um nível de Catmull-Clark como matrizes densas esparsas simples (listas); usa a mesma regra do motor"""
    def __init__(s,F,nv,vinc=None):
        vinc=vinc or {}; E=topo(F,nv,vinc); ks=list(E); s.ks=ks; nf=len(F); ne=len(ks); s.n=nv+nf+ne
        r,c,w=[],[],[]
        def put(i,d):
            for k,x in d.items(): r.append(i);c.append(k);w.append(x)
        def acc(d,o,k):
            for a,x in o.items(): d[a]=d.get(a,0)+x*k
        fp=[{v:1/len(f) for v in f} for f in F]
        for i,d in enumerate(fp): put(nv+i,d)
        viva={k:(len(E[k])!=2 or vinc.get(k,0)>0) for k in ks}; ve=[[] for _ in range(nv)]; vf=[[] for _ in range(nv)]
        for i,k in enumerate(ks):
            d={k[0]:.5,k[1]:.5}
            if not viva[k]:
                d={k[0]:.25,k[1]:.25}; acc(d,fp[E[k][0]],.25); acc(d,fp[E[k][1]],.25)
            put(nv+nf+i,d); ve[k[0]].append(k); ve[k[1]].append(k)
        for fi,f in enumerate(F):
            for v in f: vf[v].append(fi)
        for v in range(nv):
            vi=[k for k in ve[v] if viva[k]]; n=len(ve[v])
            if (n<3 and len(vi)<2) or len(vi)>=3: put(v,{v:1}); continue
            if len(vi)==2:
                d={v:.75}
                for k in vi: o=k[0] if k[1]==v else k[1]; d[o]=d.get(o,0)+.125
                put(v,d); continue
            d={v:(n-3)/n}
            for fi in vf[v]: acc(d,fp[fi],1/len(vf[v])/n)
            for k in ve[v]: d[k[0]]=d.get(k[0],0)+1/n/n; d[k[1]]=d.get(k[1],0)+1/n/n
            put(v,d)
        s.r,s.c,s.w=np.array(r),np.array(c),np.array(w)
        ei={k:nv+nf+i for i,k in enumerate(ks)}; G=[]
        for fi,f in enumerate(F):
            m=len(f)
            for i in range(m):
                a,b,z=f[i],f[(i+1)%m],f[i-1]; G.append([a,ei[(min(a,b),max(a,b))],nv+fi,ei[(min(a,z),max(a,z))]])
        s.F=G; s.vinc={}
        for k,x in vinc.items():
            if x>1 and k in ei: e=ei[k]; s.vinc[tuple(sorted((k[0],e)))]=x-1; s.vinc[tuple(sorted((k[1],e)))]=x-1
    def __call__(s,P):
        o=np.zeros((s.n,3)); 
        for k in range(3): o[:,k]=np.bincount(s.r,weights=s.w*P[s.c,k],minlength=s.n)
        return o
def relaxa(m,f,n=30,lam=.5,livres=None):
    """relaxa na tangente e volta para a superfície; f: função única ou por vértice (m.sdf)"""
    P=m.P; viz=[set() for _ in P]
    for q in m.f:
        for i in range(len(q)): a,b=q[i],q[(i+1)%len(q)]; viz[a].add(b); viz[b].add(a)
    mv=[i for i in range(len(P)) if i not in m.fix and (livres is None or i in livres)]
    grupos={}
    for i in mv: grupos.setdefault(m.sdf[i] or f,[]).append(i)
    for _ in range(n):
        L=np.zeros_like(P)
        for i in mv: L[i]=np.mean([P[j] for j in viz[i]],axis=0)-P[i]
        for g,ids in grupos.items():
            ids=np.array(ids); N=un(grad(g,P[ids])); l=L[ids]; l=l-(l*N).sum(1)[:,None]*N
            P[ids]=proj(g,P[ids]+lam*l,2)
    m.set(P)
def ajusta(m,f,vinc=None,n=5,pas=.7):
    """desloca a gaiola para que os pontos depois de um nível de subdivisão caiam na superfície"""
    P=m.P; cc=CC(m.f,len(P),vinc); mv=[i for i in range(len(P)) if i not in m.fix]; grupos={}
    for i in mv: grupos.setdefault(m.sdf[i] or f,[]).append(i)
    for _ in range(n):
        Q=cc(P)[:len(P)]
        for g,ids in grupos.items():
            ids=np.array(ids); d=g(Q[ids]); G=grad(g,Q[ids]); q=np.maximum((G*G).sum(1),.3); P[ids]-=pas*(np.clip(d,-.01,.01)/q)[:,None]*G
    m.set(P)
def tri(P,F,ang=40):
    """triângulos com normais suaves por canto"""
    F4=np.array([f if len(f)==4 else f+[f[-1]] for f in F]); A=P[F4]; fn=np.cross(A[:,2]-A[:,0],A[:,3]-A[:,1]); un_=un(fn)
    fac=[[] for _ in P]
    for i,f in enumerate(F):
        for v in f: fac[v].append(i)
    co=np.cos(np.radians(ang)); N=np.zeros((len(F),4,3))
    for i,f in enumerate(F):
        for k,v in enumerate(f):
            s=0
            for j in fac[v]:
                if un_[j]@un_[i]>co: s=s+fn[j]
            N[i,k]=s
    N=un(N); T=[]
    for i,f in enumerate(F):
        for a,b,c in ((0,1,2),(0,2,3)) if len(f)==4 else ((0,1,2),): T.append((A[i,[a,b,c]],N[i,[a,b,c]]))
    return T
COR=dict(pele='#a97450',cabelo='#1e1a18',jeans='#35486a',blusa='#e4e1da',cinza='#7d8389',branca='#e4e1da',preta='#292b2f',verde='#4f6a55',mostarda='#b5882f',azul='#86a2bf',bege='#b7a386')
def cena(nome,partes,sub=1):
    """partes: lista (cor, P, F, vinc) -> cena do traçador"""
    txt=[];B=[];nt=0
    for i,(c,P,F,vi,*s) in enumerate(partes):
        txt.append(f"m{i} {COR[c]} {0.7 if c in('pele','cabelo') else .93} 0 1 #000000 0 0 - - - - 1 0 0 0")
        for _ in range(s[0] if s else sub): cc=CC(F,len(P),vi); P=cc(P); F=cc.F; vi=cc.vinc
        for p,n in tri(P,F): B.append(np.concatenate([[i],p.ravel(),n.ravel()]))
    B=np.array(B,np.float32); open(f'../cenas/{nome}.txt','w').write('\n'.join(txt)+'\n'); B.tofile(f'../cenas/{nome}.bin'); print(nome,len(B),'tri')
