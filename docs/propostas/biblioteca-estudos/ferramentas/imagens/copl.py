import numpy as np,json,sys,math,collections
r=json.load(open('/tmp/oficina/cenas/_resumo.json')); out=[]
for x in r:
    a=np.fromfile(f"/tmp/oficina/cenas/{x['nome']}.bin",dtype='<f4').reshape(-1,19).astype(float)
    if len(a)==0 or len(a)>30000: continue
    m=a[:,0].astype(int);P=a[:,1:10].reshape(-1,3,3);n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]);A=np.linalg.norm(n,axis=1);ok=A>2e-7
    m,P,n,A=m[ok],P[ok],n[ok]/A[ok][:,None],A[ok]/2; d=(n*P[:,0]).sum(1)
    k=collections.defaultdict(list)
    for i in range(len(m)): k[(round(n[i,0],2)+0.0,round(n[i,1],2)+0.0,round(n[i,2],2)+0.0,round(d[i]*1e4))].append(i)
    tot=0;par=set();mats=x['mats']
    for key,ix in k.items():
        if len(set(m[ix]))<2: continue
        ix=np.array(ix);ax=int(np.argmax(np.abs(key[:3])));uv=[c for c in range(3) if c!=ax];Q=P[ix][:,:,uv]
        for mm in set(m[ix]):
            s=ix[m[ix]==mm];o=ix[m[ix]!=mm]
            if len(o)==0: continue
            # amostras dentro de cada triangulo menor
            bar=np.array([[1/3,1/3,1/3],[.6,.2,.2],[.2,.6,.2],[.2,.2,.6]])
            pts=np.einsum('bk,tkc->tbc',bar,P[s][:,:,uv]).reshape(-1,2);ar=np.repeat(A[s]/4,4);hit=np.zeros(len(pts),bool)
            for j in o:
                t=P[j][:,uv];c=lambda p,q:(q[0]-p[0])*(pts[:,1]-p[1])-(q[1]-p[1])*(pts[:,0]-p[0]);w=np.stack([c(t[0],t[1]),c(t[1],t[2]),c(t[2],t[0])]);h=(w>1e-9).all(0)|(w<-1e-9).all(0)
                if (h&~hit).any(): par.add(tuple(sorted((mats[mm],mats[m[j]]))))
                hit|=h
            tot+=ar[hit].sum()
    if tot>2e-5: out.append((tot*1e4/2,x['nome'],sorted(par)))
out.sort(reverse=True)
for t,n,p in out: print(f'{t:9.1f} cm2',n,p[:4])
print(len(out),'de',len(r))
