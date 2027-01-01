from partes import *
import multiprocessing as mp
mp.set_start_method('fork',force=True)
def orienta(nome,m,vin=None):
    F=m.f; comp=list(range(len(m.v)))
    def ac(a):
        while comp[a]!=a: comp[a]=comp[comp[a]]; a=comp[a]
        return a
    for f in F:
        for v in f[1:]: comp[ac(v)]=ac(f[0])
    P=m.P; g={}
    for f in F: g.setdefault(ac(f[0]),[]).append(f)
    out=[]
    for k,fs in g.items(): out+= [f[::-1] for f in fs] if volume(P,fs)<0 else fs
    E={}
    for f in out:
        for i in range(len(f)): e=(f[i],f[(i+1)%len(f)]); E[e]=E.get(e,0)+1
    ruim=sum(1 for (a,b),n in E.items() if n!=1 or E.get((b,a),0)!=1)
    if ruim: print('ATENÇÃO',nome,'arestas ruins',ruim)
    usados=sorted({v for f in out for v in f}); mp_={v:i for i,v in enumerate(usados)}
    return (P[usados],[[mp_[v] for v in f] for f in out],vin)
def _roda(a): k,i=a; return k,_TAR[k][i]()
def executa(tarefas,so=None):
    """tarefas: {parte: [função que devolve (cor,P,F,vin)]}"""
    global _TAR; _TAR=tarefas; L=[(k,i) for k in tarefas for i in range(len(tarefas[k])) if so is None or k in so]
    with mp.Pool(4) as p: R=p.map(_roda,L,chunksize=1)
    o={}
    for k,r in R: o.setdefault(k,[]).append(r)
    return o
def sob(v): return lambda P:v(P)
def espalha(pts,n=5):
    q=[]
    for i,(a,b) in enumerate(zip(pts,pts[1:])):
        for t in np.linspace(0,1,n)[:None if i==len(pts)-2 else -1]: q.append([a[k]+(b[k]-a[k])*t for k in range(len(a))])
    return np.array(q)
def alisa(m,ids,n,lam=.55):
    P=m.P; viz={i:set() for i in ids}
    for q in m.f:
        for i in range(len(q)):
            a,b=q[i],q[(i+1)%len(q)]
            if a in viz: viz[a].add(b)
            if b in viz: viz[b].add(a)
    for _ in range(n):
        Q=P.copy()
        for i,v in viz.items(): Q[i]+=lam*(P[list(v)].mean(0)-P[i])
        P=Q
    m.set(P)
# ───────── camiseta / vestido ─────────
def camisa(g):
    """g: dict com est, incl, omb, db, r_manga, comp, trap, extra (funções), zbarra, zax, ztopo, gola, cen, dobras_t, dobras_m, amp"""
    tr=Loft(g['est'],g['incl'],g.get('giro')); omb,db=g['omb'],g['db']; ra,rb,rc=g['r_manga']; cm=g['comp']; e=g.get('e',1)
    sg_=g.get('fmod')
    manga={s:(lambda P,s=s:smin(cap(P,omb[s]+V(s*-.006,0,-.004)*e,omb[s]+db[s]*cm*.5,ra,rb),cap(P,omb[s]+db[s]*cm*.4,omb[s]+db[s]*cm*1.25,rb,rc),.02*e)) for s in(1,-1)}
    nk=V(*g['nuca']); xt,rt=g['trap']
    trap=lambda P:smin(cap(P,nk+V(xt,0,0),omb[1]+V(-.012,.006,.012)*e,rt,rt*.92),cap(P,nk-V(xt,0,0),omb[-1]+V(.012,.006,.012)*e,rt,rt*.92),.02*e)
    def base(P):
        d=smin(tr(P),trap(P),.045*e)
        if 'sob' in g: d=smin(d,np.maximum(g['sob'](P),.80*e-P[:,2]),.025*e)
        for f,k in g.get('extra',[]): d=smin(d,f(P),k)
        return d
    cen=g['cen']; z0,z1=g['zbarra'],g['zax']; zu=lambda u:z0+(g.get('zd',z1)-z0)*u
    def sup(pts):
        q=espalha(pts); a=np.radians(q[:,0]); d=np.c_[np.sin(a),-np.cos(a),0*a]; return raio(base,np.array([cen(zu(u)) for u in q[:,1]]),d,tmax=.4)
    def supm(s,pts):
        q=espalha(pts); o=[]
        for a,t in q:
            a=np.radians(a); u=un(V(0,-1,0)+db[s]*db[s][1]); l=un(np.cross(u,db[s])); l=l*np.sign(l[0]*s); o.append(raio(manga[s],omb[s]+db[s]*t*cm,(u*np.cos(a)+l*np.sin(a))[None],tmax=.2)[0])
        return np.array(o)
    am=g.get('amp',1)*1.25; dt=dobras([(sup(p),a*am,s*e) for p,a,s in g['dobras_t']]); dm={s:dobras([(supm(s,p),a*am,q*e) for p,a,q in g['dobras_m']]) for s in(1,-1)}
    mod=g.get('mod',lambda P:0)
    f_t=lambda P:base(P)-dt(P)-mod(P); f_m0={s:(lambda P,s=s:manga[s](P)-dm[s](P)) for s in(1,-1)}
    f_m={s:(lambda P,s=s:smax(f_m0[s](P),.0035*e-f_t(P),.014*e)) for s in(1,-1)}   # a manga encosta no tronco sem entrar nele
    f_j=lambda P:smin(smin(f_t(P),f_m0[1](P),.04*e),f_m0[-1](P),.04*e)
    M={s:(omb[s],db[s],cm,db[s]) for s in(1,-1)}
    m=malha_camisa(f_t,f_m,f_j,cen,g.get('fbarra',z0),z1,g['ztopo'],g['gola'],M,N=g.get('N',32),nr=g.get('nr',13),na=4,nt=3,nm=(g.get('nm',7),0),e=e)
    relaxa(m,f_j,g.get('rel',8)); ajusta(m,f_j,n=4); alisa(m,m.axil,5); return m
DOB_T=[([(62,1.0),(42,.83),(18,.70)],-.006,.013),([(-62,.98),(-44,.78),(-22,.62)],-.006,.013),
 ([(74,.80),(50,.60),(18,.52)],-.008,.013),([(78,.70),(52,.50),(12,.43)],.008,.013),([(70,.56),(46,.40),(14,.36)],-.007,.012),
 ([(-82,.62),(-50,.48),(-16,.42)],-.008,.013),([(-80,.52),(-45,.38),(-4,.36)],.008,.013),([(-74,.42),(-46,.28),(-14,.27)],-.006,.012),
 ([(100,.66),(130,.50),(168,.46)],-.009,.014),([(95,.54),(140,.39),(182,.35)],.008,.014),([(98,.42),(140,.28),(175,.26)],-.007,.013),
 ([(-100,.64),(-135,.52),(-172,.42)],-.009,.014),([(-98,.50),(-140,.37),(-178,.31)],.008,.014),
 ([(34,.36),(37,.18),(35,-.04)],.008,.015),([(12,.32),(7,.16),(10,-.04)],-.007,.014),([(-30,.34),(-35,.17),(-31,-.04)],.008,.015),([(-58,.30),(-62,.15),(-58,-.04)],-.008,.015),([(64,.30),(60,.12),(66,-.04)],-.008,.015),
 ([(115,.26),(111,.12),(115,-.04)],.008,.015),([(-118,.26),(-111,.12),(-116,-.04)],.008,.015),([(150,.24),(146,.1),(150,-.04)],-.006,.015),([(-148,.24),(-152,.1),(-148,-.04)],-.006,.015),
 ([(150,1.14),(140,.90),(122,.72)],.006,.016),([(-150,1.14),(-140,.90),(-122,.72)],.006,.016)]
DOB_M=[([(-70,.60),(-20,.72),(30,.78)],-.005,.011),([(-60,.42),(-10,.55),(40,.60)],.005,.012),([(20,.95),(70,.90),(120,.80)],-.005,.011),([(200,.62),(150,.76),(100,.82)],-.005,.011),([(190,.45),(150,.58),(110,.66)],.005,.012)]
# ───────── calça ─────────
DOB_C=[(1,[(120,-.02),(180,.03),(240,0)],-.008,.012),(1,[(110,.07),(175,.10),(235,.06)],.006,.013),(0,[(125,.93),(180,.90),(235,.94)],.006,.013),(1,[(60,.14),(20,.07),(-30,.03)],-.004,.012),(0,[(70,.90),(20,.95),(-40,.99)],.003,.013),
 (1,[(-60,.86),(-10,.80),(40,.83)],-.0055,.011),(1,[(-60,.91),(10,.865),(80,.90)],.007,.011),(1,[(-85,.95),(0,.925),(70,.965)],-.0075,.010),
 (1,[(100,.93),(170,.87),(240,.91)],-.0065,.011),(1,[(95,.86),(160,.81),(220,.85)],.006,.012),(1,[(60,.72),(110,.66),(150,.70)],-.004,.013),(1,[(-50,.70),(-90,.62),(-130,.60)],.0035,.014),
 (0,[(-85,.10),(-45,.16),(-5,.14)],-.008,.013),(0,[(-85,.19),(-40,.25),(10,.20)],.006,.013),(0,[(-80,.28),(-45,.33),(0,.30)],-.005,.013),(0,[(40,.05),(75,.16),(110,.20)],-.005,.014),
 (0,[(250,.16),(215,.20),(180,.18)],-.008,.013),(0,[(250,.25),(215,.28),(185,.26)],.005,.013),(0,[(60,.45),(95,.58),(120,.75)],.004,.017),(0,[(-60,.60),(-30,.72),(0,.84)],.0035,.016)]
def sob_calca(g,folga):
    """volume da calça que a barra da camiseta precisa cobrir"""
    q,j,r,e=g['quad'],g['joe'],g['r'],g.get('e',1)
    return lambda P:smin(g['pel'](P),smin(cap(P,q[1]+V(-.008,0,-.05)*e,j[1],r[0],r[2]),cap(P,q[-1]+V(.008,0,-.05)*e,j[-1],r[0],r[2]),.06*e),.045*e)-folga
def calca(g,curta=None):
    """g: quad, joe, torn (por lado), pel (Loft), r (coxa, meio, joelho, panturrilha, barra), giro"""
    quad,joe,torn=g['quad'],g['joe'],g['torn']; pel=g['pel']; r=g['r']; e=g.get('e',1); am=g.get('amp',1)*1.35; fim=g.get('fim',1.0)
    def perna(s):
        q,j,t=quad[s],joe[s],torn[s]; ft=V(0,-1,0); k=q+(j-q)*.45+V(0,-.006,0)*e; w=j+(t-j)*.33+V(0,.013,0)*e; d1=un(j-q); d2=un(t-j)
        pf=un(np.cross(d1,V(1,0,0)))    # frente do joelho
        if pf[1]>0: pf=-pf
        top=q+V(-s*.008,0,-.05)*e; P1=lambda k:top+(j-top)*k+pf*.006*e*np.sin(np.pi*k); P2=lambda k:j+(t-j)*k-pf*.013*e*np.sin(np.pi*min(1,k*1.15))
        pts=[top,P1(.33),P1(.7),j]; rs=[r[0],(r[0]*.45+r[1]*.55),(r[1]+r[2])/2,r[2]]
        if curta is None: pts+=[P2(.3),P2(.65),t+V(0,.004,-.03)*e]; rs+=[r[3],(r[3]+r[4])/2,r[4]]
        ex=osso(pts,rs,24); f=lambda P:smin(ex(P),cap(P,q+V(-s*.036,.004,-.085)*e,q+(j-q)*.42+V(-s*.012,0,0)*e,r[0]*.76,r[1]*.80),.02*e)
        def pt(seg,a,tt):
            A,B=(q,j) if seg==0 else (j,t); c=A+(B-A)*tt; d=un(B-A); u=un(ft-(ft@d)*d); l=np.cross(u,d); l=l*np.sign(l[0]*s+1e-9); a=np.radians(a); return raio(f,c,(u*np.cos(a)+l*np.sin(a))[None],tmax=.18)[0]
        D=dobras([(np.array([pt(seg,a,tt) for a,tt in espalha(p)]),a_*am,sg*e) for seg,p,a_,sg in g.get('dobras',DOB_C) if (curta is None or (seg==0 and max(x[1] for x in p)<.5))])
        return lambda P:f(P)-D(P)
    fl={s:perna(s) for s in(1,-1)}; fj=lambda P:smin(smin(fl[1](P),fl[-1](P),.03*e),pel(P),.045*e); per={}
    for s in(1,-1):
        q,j,t=quad[s],joe[s],torn[s]; d1=un(j-q); d2=un(t-j); A=[]; pf=un(np.cross(d1,V(1,0,0))); pf=pf*(-np.sign(pf[1]))
        if curta is None:
            for k in(.20,.28,.37,.47,.58,.69,.80,.90): A.append((q+(j-q)*k,d1))
            A.append((j,un(d1+d2)))
            for k in(.09,.19,.31,.44,.57,.68,.76,.82,.87,.915,.955): A.append((j+(t-j)*k*fim-pf*.010*min(1,k*5)*e,d2))
            A.append((j+(t-j)*1.0*fim-pf*.006*e,un(d2-pf*.26)))
        else:
            for k in np.linspace(.20,1,7): A.append((q+(j-q)*(.2+(curta-.2)*(k-.2)/.8),d1))
        per[s]=A
    m=malha_calca(pel,fl,fj,lambda z:V(g['cx'],.005,z),g['zcos'],g['zgan'],per,N=g.get('N',28),np_=3,e=e)
    relaxa(m,fj,8); ajusta(m,fj,n=4)
    viz=set(m.virilha)
    for q in m.f:
        if any(v in m.virilha[:-2] for v in q): viz|=set(q)
    alisa(m,sorted(viz),4); return m
