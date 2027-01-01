"""Peças que seguem a carroceria: linhas e placas projetadas na superfície já subdividida."""
import numpy as np
from gaiola import placa, ak, fechar
import gaiola
from carro import curva, subdividir
class Casca:
    def __init__(s,V,F):
        t=[]
        for f in F:
            for k in range(1,len(f)-1): t.append((f[0],f[k],f[k+1]))
        s.T=np.asarray(V)[np.array(t)]
        n=np.cross(s.T[:,1]-s.T[:,0],s.T[:,2]-s.T[:,0]); s.N=n/(np.linalg.norm(n,axis=1)[:,None]+1e-9)
    def em(s,eixo,lado,a,b,fora=0.):
        """ponto da superfície mais para `lado` no eixo; a,b nas outras duas coordenadas (ordem x,y,z)"""
        o=[k for k in range(3) if k!=eixo]; A=s.T[:,:,o]; p=np.array([a,b],float)
        u=A[:,1]-A[:,0]; v=A[:,2]-A[:,0]; w=p-A[:,0]; d=u[:,0]*v[:,1]-u[:,1]*v[:,0]; ok=(np.abs(d)>1e-9)&(s.N[:,eixo]*lado>0); d=np.where(ok,d,1)
        l=(w[:,0]*v[:,1]-w[:,1]*v[:,0])/d; m=(u[:,0]*w[:,1]-u[:,1]*w[:,0])/d; e=-1e-6; ok&=(l>=e)&(m>=e)&(l+m<=1-e)
        if not ok.any(): return None
        h=s.T[:,0,eixo]+l*(s.T[:,1,eixo]-s.T[:,0,eixo])+m*(s.T[:,2,eixo]-s.T[:,0,eixo]); i=np.where(ok)[0][np.argmax(h[ok]*lado)]
        q=np.zeros(3); q[o]=p; q[eixo]=h[i]; return q+s.N[i]*fora
    def linha(s,eixo,lado,pts,fora=0.,passo=None):
        r=[s.em(eixo,lado,a,b,fora) for a,b in pts]; return [p for p in r if p is not None]
def reta(pts,n):
    """reamostra uma linha quebrada em n pontos iguais"""
    p=np.array(pts,float); d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]; q=np.linspace(0,d[-1],n); return [tuple(np.interp(v,d,p[:,k]) for k in range(2)) for v in q]
def cantos(p,r,n=4,fechado=False):
    """arredonda os cantos de uma linha: r por canto"""
    o=[];m=len(p)
    for i,c in enumerate(p):
        rr=r[i] if isinstance(r,(list,tuple)) else r
        if (not fechado and i in(0,m-1)) or not rr: o.append(tuple(c)); continue
        a=np.array(p[i-1],float);b=np.array(p[(i+1)%m],float);c=np.array(c,float); da=np.linalg.norm(a-c);db=np.linalg.norm(b-c); A=c+(a-c)*min(rr/da,.48);B=c+(b-c)*min(rr/db,.48)
        for k in range(n+1): t=k/n; o.append(tuple((1-t)**2*A+2*t*(1-t)*c+t*t*B))
    return o
def simplifica(p,tol=1.2):
    p=[np.asarray(q,float) for q in p]
    if len(p)<3: return p
    a,b=p[0],p[-1]; d=b-a; L=np.linalg.norm(d)+1e-9; h=[np.linalg.norm(np.cross(q-a,d))/L if L>1 else np.linalg.norm(q-a) for q in p]; i=int(np.argmax(h))
    if h[i]<tol: return [a,b]
    return simplifica(p[:i+1],tol)[:-1]+simplifica(p[i:],tol)
def remendo(C,eixo,lado,baixo,cima,nu,nv,fora,esp,u0=None):
    """placa grossa sobre a superfície: `baixo` e `cima` são linhas [(a,b)...] com o mesmo sentido; grade nu x nv"""
    lo=reta(baixo,nu+1); hi=reta(cima,nu+1); G=[]
    for i in range(nu+1):
        l=[]
        for j in range(nv+1):
            t=j/nv; a=lo[i][0]*(1-t)+hi[i][0]*t; b=lo[i][1]*(1-t)+hi[i][1]*t; q=C.em(eixo,lado,a,b,fora)
            if q is None: raise ValueError(f'fora da carroceria {a:.0f},{b:.0f}')
            l.append(q)
        G.append(l)
    gaiola.NIVEL[0]=1; d=[0,0,0]; d[eixo]=-lado
    return placa(G,esp,d,passos=5)
def limite(m,nivel=1):
    P,F,cr=m; S,F2,_=subdividir(P,F,{e:99 for e in cr},nivel); return S@P,F2
def tubo(p,d,lados=6):
    """prévia de varredura"""
    p=[np.asarray(q,float) for q in p]; V=[];F=[]
    for i,q in enumerate(p):
        t=p[min(i+1,len(p)-1)]-p[max(i-1,0)]; t/=np.linalg.norm(t)+1e-9; a=np.cross(t,[0,0,1]) if abs(t[2])<.9 else np.cross(t,[1,0,0]); a/=np.linalg.norm(a); b=np.cross(t,a)
        V+=[q+d/2*(np.cos(g)*a+np.sin(g)*b) for g in np.linspace(0,2*np.pi,lados,endpoint=False)]
    for i in range(len(p)-1):
        for k in range(lados): F.append([i*lados+k,i*lados+(k+1)%lados,(i+1)*lados+(k+1)%lados,(i+1)*lados+k])
    return V,F
def espelha(m):
    P,F,cr=m; return P*[-1,1,1],[f[::-1] for f in F],cr
