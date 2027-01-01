"""Peças de acabamento do carro. Cada item: dict(t='malha'|'linha', id, nome, mat, par(bool), ...)"""
from detalhe import *
from gaiola import placa, loft
def bordas(V,F,mt,alvo):
    """laços entre vidro e lata, no lado x>=0 (ou centrais inteiros)"""
    ar={}
    for f,m in zip(F,mt):
        for k in range(len(f)): ar.setdefault(ak(f[k],f[(k+1)%len(f)]),[]).append(m)
    viz={}
    for (a,b),m in ar.items():
        if len(m)==2 and (m[0] in alvo)!=(m[1] in alvo): viz.setdefault(a,[]).append(b); viz.setdefault(b,[]).append(a)
    l=[];vis=set()
    for s in viz:
        if s in vis: continue
        p=[s];vis.add(s);ant=None;c=s
        while True:
            q=[w for w in viz[c] if w!=ant and (w not in vis or (w==s and len(p)>2))]
            if not q or q[0]==s: break
            ant,c=c,q[0]; vis.add(c); p.append(c)
        l.append([V[i] for i in p])
    return l
def laco(p,tol):
    """simplifica laço fechado: parte em dois trechos"""
    n=len(p); i=max(range(n),key=lambda k:np.linalg.norm(p[k]-p[0])); return simplifica(p[:i+1],tol)[:-1]+simplifica(p[i:]+[p[0]],tol)[:-1]
def acabamento(K,V,F,mt,e):
    o=[]
    M=lambda id,nome,mat,m,par=True,sub=1:o.append(dict(t='malha',id=id,nome=nome,mat=mat,m=m,par=par,sub=sub))
    L=lambda id,nome,mat,d,p,par=True,fecha=False:o.append(dict(t='linha',id=id,nome=nome,mat=mat,d=d,p=p,par=par,fecha=fecha))
    R=lambda *a:remendo(K,*a)
    # vidros: borracha em volta
    for l in bordas(V,F,mt,('vidro','preto_v')):
        xs=[p[0] for p in l]
        if min(xs)>0: L('borrachaLado','Borracha das janelas','preto',9,laco(l,1.5),True,True)
        elif min(xs)<-1 and max(xs)>1:
            y=np.mean([p[1] for p in l]); L('borrachaF' if y<2000 else 'borrachaT','Borracha do para-brisa' if y<2000 else 'Borracha do vidro traseiro','preto',9,laco(l,1.5),False,True)
    f=e['farol']; M('farol','Farol','vidro',R(1,-1,f['b'],f['c'],8,2,3,16))
    M('luzDia','Luz diurna do farol','led',R(1,-1,f['db'],f['dc'],8,1,6,8))
    for k,(x,z,r) in enumerate(f['proj']):
        p=K.em(1,-1,x,z,3); o.append(dict(t='lente',id=f'projetor{k+1}',nome='Projetor do farol',mat='lente',p=p,r=r,par=True))
    for k,(id,nome,mat,b,c,nu,nv,fo) in enumerate(e['frenteP']): M(id,nome,mat,R(1,-1,b,c,nu,nv,fo,12),b[0][0]>=0)
    for k,(id,nome,mat,d,p) in enumerate(e['frenteL']): L(id,nome,mat,d,simplifica(K.linha(1,-1,reta(p,25),2),1),min(q[0] for q in p)>=0)
    for (id,nome,mat,b,c,nu,nv,fo) in e['trasP']: M(id,nome,mat,R(1,1,b,c,nu,nv,fo,12),b[0][0]>=0)
    for (id,nome,mat,d,p) in e['trasL']: L(id,nome,mat,d,simplifica(K.linha(1,1,reta(p,40),0),1),min(q[0] for q in p)>=0)
    for (id,nome,mat,d,p) in e['ladoL']: L(id,nome,mat,d,simplifica(K.linha(0,1,reta(p,60),0),1),True)
    for (id,nome,mat,b,c,nu,nv,fo,es) in e['ladoP']: M(id,nome,mat,R(0,1,b,c,nu,nv,fo,es))
    for (id,nome,mat,d,p,par) in e['topoL']: L(id,nome,mat,d,simplifica(K.linha(2,1,reta(p,50),e.get('ft',0) if 'limp' not in id else 9),1),par)
    # trilhos do teto: barra sobre pés
    if e.get('trilho'):
        ys=[y for y,_ in e['trilho']]; xt=e.get('xt',590); q=[K.em(2,1,xt,y,0) for y in np.linspace(ys[0]+60,ys[-1]-60,7)]
        fim=[K.em(2,1,xt,ys[0],-4),K.em(2,1,xt,ys[-1],-4)]; o.append(dict(t='tubo',id='trilho',nome='Trilho do teto',mat='prata',d=24,p=[fim[0]]+[k+[0,0,e.get("altTrilho",52)] for k in q]+[fim[1]],par=True))
        o.append(dict(t='tubo',id='peTrilho',nome='Pé do trilho do teto',mat='prata',d=22,p=[q[3]+[0,0,-4],q[3]+[0,0,e.get("altTrilho",52)]],par=True))
    # maçanetas: cava escura e puxador
    for k,(y,z) in enumerate(e['macaneta']):
        M(f'cava{k+1}','Cava da maçaneta','preto',R(0,1,cantos([(y-70,z-17),(y+70,z-17)],0),[(y-62,z+19),(y+62,z+19)],4,1,1.5,10))
        M(f'macaneta{k+1}','Maçaneta','cor',R(0,1,[(y-88,z-4),(y+92,z-4)],[(y-86,z+16),(y+90,z+16)],6,1,17,17))
    for s_,nome in(('f','Placa dianteira'),('t','Placa traseira')):
        x,z=e['placa'][s_]; l=-1 if s_=='f' else 1; a=K.em(1,l,0,z+12,0)[1]; b=K.em(1,l,0,z+118,0)[1]; o.append(dict(t='placa',id='placa'+s_.upper(),nome=nome,y=(a,b),z=z,lado=l))
    # retrovisor: concha, espelho e haste
    x,y,z=e['retro']; a,b,h=e.get('retroT',(112,62,70))
    est=[]
    for t,s,q in((-1,.45,.5),(-.72,.86,.85),(-.1,1,1),(.45,1,1),(1,.97,.97)):
        est.append([(h*q*np.cos(g)*1.0,t*b,a*s*np.sin(g)) for g in np.radians([90,62,34,8,-20,-52,-90])])
    est=[[(0 if i in(0,6) else p[0],p[1],p[2]) for i,p in enumerate(l)] for l in est]
    P,F2,cr=loft(est,vincos_anel=(4,),passos=4); P=np.c_[P[:,2]*1.0,P[:,1],P[:,0]]  # deita: largura em x
    F2=[q[::-1] for q in F2]; P=P+[x,y,z]; P[:,1]+=(P[:,0]-x)*.22
    M('retrovisor','Concha do retrovisor','cor',(P,F2,cr),True,2)
    g=[[(x+u*(a-14),y+b+3+u*(a-14)*.22,z+w*(h-20)) for w in(-.9,0,.9)] for u in np.linspace(-.82,.82,5)]
    import gaiola; gaiola.NIVEL[0]=1; M('espelho','Espelho retrovisor','espelho',placa(g,4,[0,-1,0]))
    p=K.em(0,1,y+18,z-h*.72,-6); o.append(dict(t='tubo',id='hasteRetro',nome='Haste do retrovisor',mat='preto',d=34,p=[p,np.array([x-a*.45,y+14,z-h*.6])],par=True))
    return o
def previa(o):
    r=[]
    for i in o:
        if i['t']=='placa':
            a,b=i['y'];l=i['lado'];z=i['z']; V=np.array([(x,y+l*q,h) for q in(1,10) for x,y,h in((-200,a-(b-a)*.1,z),(200,a-(b-a)*.1,z),(200,b+(b-a)*.1,z+130),(-200,b+(b-a)*.1,z+130))]); r.append((V,[[4,5,6,7][::-l],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]],['lente']*5)); continue
        if i['t']=='malha': v,f=limite(i['m'],i['sub'])
        elif i['t']=='linha': v,f=tubo(i['p']+([i['p'][0]] if i['fecha'] else []),i['d']); v=np.array(v)
        elif i['t']=='tubo': v,f=tubo(i['p'],i['d'],10); v=np.array(v)
        else: v,f=tubo([i['p']+[0,6,0],i['p']-[0,7,0]],2*i['r'],20); v=np.array(v); f=f+[list(range(20,40))]
        m='' if i['mat']=='cor' else i['mat']; r.append((v,f,[m]*len(f)))
        if i['par']: r.append((v*[-1,1,1],[q[::-1] for q in f],[m]*len(f)))
    return r
