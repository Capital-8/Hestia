"""Gaiolas de controle (Catmull-Clark) a partir de pontos desejados na superfície. Medidas em mm; x contado do eixo da moto."""
import numpy as np
V=99
def ak(a,b): return (a,b) if a<b else (b,a)
def subd(n,faces,cr):
    """matriz (n'×n), faces e vincos do nível seguinte"""
    ar={}
    for i,f in enumerate(faces):
        for k in range(len(f)): ar.setdefault(ak(f[k],f[(k+1)%len(f)]),[]).append(i)
    ek={e:n+len(faces)+i for i,e in enumerate(ar)}
    M=np.zeros((n+len(faces)+len(ar),n))
    for i,f in enumerate(faces): M[n+i,f]=1/len(f)
    viz=[[] for _ in range(n)]; vf=[[] for _ in range(n)]; vc=[[] for _ in range(n)]
    for i,f in enumerate(faces):
        for v in f: vf[v].append(i)
    for e,fs in ar.items():
        a,b=e; viz[a].append(b); viz[b].append(a)
        if e in cr or len(fs)<2:
            M[ek[e],[a,b]]=.5; vc[a].append(b); vc[b].append(a)
        else:
            M[ek[e],[a,b]]+=.25
            for q in fs: M[ek[e]]+=M[n+q]/4
    for v in range(n):
        if len(vc[v])>2: M[v,v]=1
        elif len(vc[v])==2: M[v,v]=.75; M[v,vc[v]]+=.125
        else:
            k=len(viz[v]); M[v,v]+=(k-3)/k
            for q in vf[v]: M[v]+=M[n+q]/(k*k)
            for w in viz[v]: M[v,v]+=1/(k*k); M[v,w]+=1/(k*k)
    nf=[];nc=set()
    for i,f in enumerate(faces):
        for k in range(len(f)): nf.append([f[k],ek[ak(f[k],f[(k+1)%len(f)])],n+i,ek[ak(f[k-1],f[k])]])
    for e in cr:
        if e in ek: nc|={ak(e[0],ek[e]),ak(e[1],ek[e])}
    return M,nf,nc
NIVEL=[2]
def ajustar(pts,faces,vincos,passos=6):
    T=np.array(pts,float); n=len(T); S=np.eye(n); f,c,m=faces,set(vincos),n
    for _ in range(NIVEL[0]):
        M,f,c=subd(m,f,c); S=M@S; m=M.shape[0]
    S=S[:n]; P=T.copy()
    for _ in range(passos): P+=T-S@P
    return P
def volume(P,faces):
    s=0
    for f in faces:
        for k in range(1,len(f)-1): s+=np.dot(P[f[0]],np.cross(P[f[k]],P[f[k+1]]))
    return s/6
def fechar(pts,faces,vincos=(),passos=6):
    P=ajustar(pts,faces,vincos,passos)
    if volume(P,faces)<0: faces=[f[::-1] for f in faces]
    return P,faces,set(vincos)
def loft(est,vincos_anel=(),vincos_linha=(),passos=6):
    """est: lista de estações; cada uma lista de (x>=0,y,z) do topo ao fundo, 1º e último com x=0. Espelha em x."""
    k=len(est[0]); pts=[];ix=[]
    for e in est:
        assert len(e)==k; d=[];
        for p in e: d.append(len(pts)); pts.append(p)
        m=[d[0]]
        for p in e[1:-1]: m.append(len(pts)); pts.append((-p[0],p[1],p[2]))
        m.append(d[-1]); ix.append((d,m))
    F=[]
    for (d0,m0),(d1,m1) in zip(ix,ix[1:]):
        for i in range(k-1):
            F.append([d0[i],d0[i+1],d1[i+1],d1[i]]); F.append([m0[i+1],m0[i],m1[i],m1[i+1]])
    for (d,m),s in ((ix[0],1),(ix[-1],-1)):
        for i in range(k-1):
            q=[d[i],m[i],m[i+1],d[i+1]]; q=[v for j,v in enumerate(q) if v not in q[:j]]
            F.append(q if s>0 else q[::-1])
    cr=set()
    for a in vincos_anel:
        for L in ix[a]:
            for i in range(k-1): cr.add(ak(L[i],L[i+1]))
    for l in vincos_linha:
        for (d0,m0),(d1,m1) in zip(ix,ix[1:]): cr|={ak(d0[l],d1[l]),ak(m0[l],m1[l])}
    return fechar(pts,F,cr,passos)
NF=[None]
def placa(G,esp,direcao=None,vincos=True,passos=6,simetrica=False,linhas=(),cantos=()):
    """G[i][j]=(x,y,z) face de fora; espessura esp para dentro (normal média ou direcao). simetrica: j vai de x=0 a borda e é espelhado."""
    if simetrica: G=[[(-p[0],p[1],p[2]) for p in l[:0:-1]]+list(l) for l in G]
    A=np.array(G,float); nu,nv=A.shape[:2]
    if direcao is None:
        du=np.gradient(A,axis=0); dv=np.gradient(A,axis=1); N=np.cross(du,dv); N/=np.linalg.norm(N,axis=2)[...,None]
        B=A-N*esp
    else: B=A+np.array(direcao)*esp
    pts=list(A.reshape(-1,3))+list(B.reshape(-1,3)); o=nu*nv; id=lambda i,j:i*nv+j; F=[]; cr=set()
    for i in range(nu-1):
        for j in range(nv-1):
            F.append([id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)]); F.append([o+id(i,j),o+id(i,j+1),o+id(i+1,j+1),o+id(i+1,j)])
    b=[(i,0) for i in range(nu)]+[(nu-1,j) for j in range(1,nv)]+[(i,nv-1) for i in range(nu-2,-1,-1)]+[(0,j) for j in range(nv-2,0,-1)]
    for p,q in zip(b,b[1:]+b[:1]):
        a,c=id(*p),id(*q); F.append([c,a,o+a,o+c]); cr|={ak(a,c),ak(o+a,o+c)}
    for (i,j) in cantos: cr.add(ak(id(i,j),o+id(i,j)))
    for j in linhas:
        for i in range(nu-1): cr.add(ak(id(i,j),id(i+1,j)))
    NF[0]=(nu-1,nv-1)
    return fechar(pts,F,cr if vincos else (),passos)
def gravar(nome,m,sub=2,mats=None):
    P,F,cr=m; lo=P.min(0); d=P.max(0)-lo; N=(P-lo)/d
    num=lambda v:f'{v:.4f}'.rstrip('0').rstrip('.') if abs(v)>5e-5 else '0'
    t=f"  {nome}: {{\n    caixa: [{', '.join(num(round(v,1)) for v in [*lo,*d])}],\n    subdivisao: {sub},\n    vertices: ["
    for i in range(0,len(N),8): t+='\n      '+', '.join(num(v) for p in N[i:i+8] for v in p)+','
    t+='\n    ],\n    faces: ['
    for i in range(0,len(F),12): t+='\n      '+', '.join('['+', '.join(map(str,f))+']' for f in F[i:i+12])+','
    t+='\n    ],\n'
    if cr: t+='    vincos: { '+', '.join(f"'{a}-{b}': {V}" for a,b in sorted(cr))+' },\n'
    if mats: t+='    materiais: ['+', '.join(f"'{mats.get(i,'')}'" for i in range(len(F)))+'],\n'
    print(f'{nome:14s} caixa {lo.round()} {d.round()} faces {len(F)} tri {sum(len(f) for f in F)*(2 if sub==1 else 8 if sub==2 else 1)}')
    return t+'  },\n'
