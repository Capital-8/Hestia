from base import *
TAU=2*np.pi
def quadro(d,frente=(0,-1,0)):
    """base (e, lado, frente) perpendicular à direção d"""
    d=un(V(*d)); f=V(*frente); f=un(f-(f@d)*d); l=np.cross(d,f); return d,l,f   # d para baixo, f frente -y => l = d x f
def ik(a,c,l1,l2,polo):
    """articulação do meio de dois ossos"""
    a,c,polo=V(*a),V(*c),un(V(*polo)); d=c-a; L=min(np.linalg.norm(d),(l1+l2)*.9995); u=un(d)
    x=(l1*l1-l2*l2+L*L)/(2*L); h=np.sqrt(max(l1*l1-x*x,0)); p=un(polo-(polo@u)*u); return a+u*x+p*h
# ───────── cabeça ─────────
class Cabeca:
    def __init__(s,o,esc=1.,giro=0,inc=0,tipo='h'):
        s.o=V(*o); s.e=esc; s.R=rotx(inc)@rotz(giro) if False else rotz(giro)@rotx(inc); s.t=tipo   # o = base do queixo, no eixo
    def loc(s,P): return ((P-s.o)@s.R)/s.e
    def glo(s,Q): return (np.asarray(Q)*s.e)@s.R.T+s.o
    def cranio(s,q):
        if s.t=='c': return ell(q,(0,.016,.140),(.079,.100,.094))
        w=.076 if s.t=='h' else .073
        return smin(ell(q,(0,.014,.146),(w,.098,.086)),ell(q,(0,.040,.125),(w*.93,.070,.070)),.03)
    def rosto(s,q):
        t=s.t; h=t=='h'; c=t=='c'
        d=s.cranio(q); S=lambda x:np.c_[np.abs(q[:,0]),q[:,1],q[:,2]]; a=S(0)
        d=smin(d,ell(q,(0,-.032,.088),(.060 if not c else .060,.060,.083)),.03)
        d=smin(d,ell(a,(.028,-.046,.054),(.030,.030,.034)),.02)                           # bochecha
        # mandíbula e queixo
        g=(.0455,.004,.050) if h else (.045,.004,.054); ch=(.013,-.072,.0185) if h else (.007,-.070,.017); rj,rc=(.0155,.0185) if h else (.014,.0155)
        if c: g=(.042,.0,.060); ch=(.006,-.059,.024); rj,rc=.017,.0165
        d=smin(d,cap(a,g,ch,rj,rc),.022); d=smin(d,cap(q,(-ch[0],ch[1],ch[2]),ch,rc,rc),.012)
        d=smin(d,ell(a,(.040,-.050,.090),(.024,.026,.022)),.02)                           # maçã do rosto
        d=smin(d,cap(a,(.0,-.080,.131),(.036,-.068,.131),.010,.009),.022)                  # arcada
        d=smax(d,-ell(a,(.031,-.099,.113),(.018,.0145,.011)),.024)                         # órbita discreta
        d=smin(d,ell(q,(0,-.0800,.054) if not c else (0,-.0765,.054),(.030,.0145,.030)),.022); d=smin(d,ell(q,(0,-.030,.168),(.058,.0575 if h else .055,.046)),.03)                              # volume da boca, sem lábios
        n=(.0068,.0105,.0083) if h else (.006,.0085,.0070)
        k=1 if not c else .55
        d=smin(d,cap(q,(0,-.084,.122),(0,-.088-.019*k,.080),n[0],n[1]),.012); d=smin(d,ell(a,(.0105,-.090-.004*k,.0735),(n[2],.0105,.0078)),.008)
        return d
    def sk(s,P): return s.rosto(s.loc(P))*s.e
    def cr(s,P): return s.cranio(s.loc(P))*s.e
def malha_cabeca(C,pesc,rn,N=28):
    """pesc: (base do pescoço, raio); anéis do pescoço ao topo"""
    b=V(*pesc); top=C.glo([0,.020,.070]); 
    def f(P):
        d=C.sk(P); n=cap(P,b,top,rn*1.06,rn*.97); d=smin(d,n,.018)
        g=C.loc(P); a=np.c_[np.abs(g[:,0]),g[:,1:]]
        return d
    m=Malha(); i=np.arange(N)/N*TAU; ph=i-.60*np.sin(i); D0=np.c_[np.sin(ph),-np.cos(ph)]
    L=np.linalg.norm(C.loc(b[None])[0]); bl=C.loc(b[None])[0]
    An=[(None,0,0,0)]*0; rings=[]
    for t,inc in((0,0),(.35,6),(.62,12)): c=bl*(1-t)+V(0,.016,.012)*t; rings.append((c[2],c[1],inc))
    rings+= [(.012,.016,18),(.027,.012,23),(.038,.006,24),(.049,0,20),(.060,-.002,15),(.071,0,10),(.081,0,6),(.090,0,3),(.099,0,1),(.109,0,0),(.120,0,0),(.131,0,0),(.144,0,0),(.160,0,0),(.177,0.005,0),(.194,.01,0),(.209,.012,0),(.221,.014,0)]
    prev=None
    for z,y,inc in rings:
        d=un(np.c_[D0[:,0],D0[:,1]*np.cos(np.radians(inc)),D0[:,1]*np.sin(np.radians(inc))])
        o_=C.glo([[0,y,z]])[0]; p=raio(f,o_,d@C.R.T,tmax=.16*C.e)
        if prev is None: p=o_+(p-o_)*.80      # a base do pescoço afina para ficar dentro da gola
        r=m.add(p,f,fix=prev is None)
        if prev: m.faixa(prev,r)
        else: m.tampa(r,True)
        prev=r
    m.tampa(prev); ajusta(m,f,n=4); return m
def malha_orelha(C,s):
    m=Malha(); N=10; c=V(s*(.0715 if C.t=='h' else .069),.020,.098) if C.t!='c' else V(s*.074,.018,.095); H=.031 if C.t!='c' else .029
    R=rotz(s*-22)@rotx(-14); prev=None
    for k,(a,x,y0) in enumerate([(.50,-.014,.001),(.74,-.006,.001),(.97,.005,0),(1.0,.0105,0),(.84,.0125,.000),(.62,.0075,-.001),(.34,.0035,-.002)]):
        t=np.arange(N)/N*TAU; w=.0165*a*(1+.22*np.cos(t)); p=np.c_[np.full(N,s*x),np.sin(t)*w+y0,np.cos(t)*H*a]
        r=m.add(C.glo(p@R.T+c)); 
        if prev: m.faixa(prev,r)
        else: m.tampa(r,True)
        prev=r
    m.tampa(prev); return m
def malha_cabelo(C,linha,esp,N=36,J=10,mecha=.0016,sem=3,redem=0):
    """linha: [(az, ângulo polar)] de 0 (frente) a 180; esp(az,pol): espessura"""
    c=V(0,.010,.140); rng=np.random.default_rng(sem); m=Malha(); i=np.arange(N)/N*TAU; az=np.degrees(i); az=np.where(az>180,az-360,az)
    te=pchip(np.abs(az),[l[0] for l in linha],[l[1] for l in linha])[:,0]; R=C.R; prev=None
    fz=rng.uniform(0,TAU,4)
    def pt(az,pol,base,fun):
        a,p=np.radians(az),np.radians(pol); d=np.c_[np.sin(p)*np.sin(a),-np.sin(p)*np.cos(a),np.cos(p)]
        q=raio(lambda P:base(P),c,d,tmax=.16); return q+d*fun[:,None]
    topo_=pt(np.array([0.]),np.array([0.01]),C.cranio,np.array([esp(0,0)])); pol=m.add(C.glo(topo_))
    for j in range(1,J+1):
        t=j/J; w_=min(1,t/.55); w_=w_*w_*(3-2*w_); p=te*t**.95*w_+62*t*(1-w_)
        e=np.array([esp(a,q) for a,q in zip(az,p)])*np.where(t>.99,.55,1)*np.clip((1-t)*4+np.where(np.abs(az)<70,.30,.75),0,1)
        w=np.sin(i*6+4.2*t+fz[0])*.7+np.sin(i*8-5*t+fz[1])*.4+np.sin(i*4+7*t+fz[2])*.5
        e=e+mecha*w*min(1,(t*1.7)**2)*np.clip((1-t)*4+np.where(np.abs(az)<70,.35,.05),0,1)
        r=m.add(C.glo(pt(az,p,C.rosto,e)))
        if prev: m.faixa(prev,r)
        else:
            for k in range(N): m.f.append([pol[0],r[(k+1)%N],r[k]])
        prev=r
    r1=m.P[[q for q in m.f[0][1:]]+[f[1] for f in m.f[:N]]]; m.v[pol[0]]=r1.mean(0)+V(0,0,-.0002)
    r=m.add(C.glo(pt(az,te+1,C.rosto,np.full(N,-.004)))); m.faixa(prev,r); r2=m.add(C.glo(pt(az,te*.97,C.rosto,np.full(N,-.014)))); m.faixa(r,r2); m.tampa(r2)
    return acerta(m,5,fixa=r+r2)
def malha_cabelo_longo(C,abre,zfim,vol,N=22,J=8,mecha=.003,sem=4):
    """cabelo solto: abre [(az, z do fim da coluna)], colunas atrás de abre[-1] descem até zfim(az); vol: Loft do volume caído (local)"""
    c=V(0,.012,.140); m=Malha(); rng=np.random.default_rng(sem); fz=rng.uniform(0,TAU,4)
    i=np.arange(N)/N*TAU-np.pi+TAU/N/2; az=np.degrees(i); k=np.abs(az); az=np.sign(az)*np.interp(k,[0,45,105,180],[0,42,92,180])   # mais colunas perto do rosto
    a=np.radians(az); D=np.c_[np.sin(a),-np.cos(a),0*a]; ze=pchip(np.abs(az),[x[0] for x in abre],[x[1] for x in abre])[:,0]; ze=np.where(np.abs(az)>abre[-1][0],[zfim(v) for v in az],ze)
    e0=.017; cas=lambda q:smin(C.cranio(q)-e0,vol(q),.02)
    topo_=V(0,.014,.146+.086*(1 if C.t!='c' else 1.02)+e0*.8); pol=m.add(C.glo(topo_[None])); prev=None; zt=topo_[2]
    def em(z,fun,d=0):
        cz=np.c_[np.zeros(N),np.full(N,.012),z]; r=raio(fun,cz,D,tmax=.2); return r+D*np.broadcast_to(d,(N,))[:,None]
    def esf(t): # parte de cima: por ângulo polar até 90 graus
        pz=np.radians(t)[:,None]; d=D*np.sin(pz)+V(0,0,1)*np.cos(pz); return raio(cas,c,d,tmax=.2)
    w=lambda t:np.sin(a*6+5*t+fz[0])*.7+np.sin(a*9-4*t+fz[1])*.4+np.sin(a*4+6*t+fz[2])*.5
    for j in range(1,J+1):
        t=j/J; L1=np.minimum(90,np.where(ze>.150,np.degrees(np.arccos(np.clip((ze-.140)/.098,-1,1)))+4,90.)); L2=np.maximum(c[2]-ze,0)/.10*57; L=L1+L2; u=L*t**.92
        up=u<=L1; A=esf(np.minimum(u,L1)); z=c[2]-(u-L1)/57*.10; B=em(np.minimum(z,c[2]-1e-4),cas); q=np.where(up[:,None],A,B)
        rad=un(q-np.c_[0*a,0*a+.012,np.maximum(q[:,2],.0)*0+np.where(up,c[2],q[:,2])]); q=q+rad*(mecha*w(t)*min(1,(t*1.8)**2))[:,None]
        if j==J: q=q-rad*.006
        r=m.add(C.glo(q)); 
        if prev: m.faixa(prev,r)
        else:
            for n in range(N): m.f.append([pol[0],r[(n+1)%N],r[n]])
        prev=r; uq,ur=q,rad
    m.v[pol[0]]=m.P[[f[1] for f in m.f[:N]]].mean(0)+V(0,0,-.0002)
    for d,dz in((.016,.004),(.030,.03)): r=m.add(C.glo(uq-ur*d+V(0,0,dz))); m.faixa(prev,r); prev=r
    m.tampa(prev); return acerta(m,5,fixa=prev)
def malha_perna(q,j,t,r,ini=.35,N=8,e=1,pf=(0,-1,0)):
    """perna nua da coxa ao tornozelo. r: coxa, acima do joelho, joelho, panturrilha, tornozelo"""
    pf=un(V(*pf)); d1=un(j-q); d2=un(t-j); m1=q+(j-q)*ini; Q=lambda k,f=0:j+(t-j)*k-pf*f*e
    eixo=osso([m1,m1+(j-m1)*.5,j-d1*.05*e,j,Q(.10,.004),Q(.28,.013),Q(.50,.009),Q(.75,.002),Q(.95),t+d2*.03*e],[r[0],(r[0]+r[1])/2,r[1],r[2],r[2]*.96,r[3],r[3]*.88,r[4]*1.12,r[4],r[4]],26)
    f=lambda P:smin(eixo(P),ell(P,j+pf*(r[2]*.42),(r[2]*.64,r[2]*.62,r[2]*.85)),.02*e)
    m=Malha(); prev=None; cs=[(m1+(j-m1)*k,d1) for k in(0,.35,.72)]+[(j,un(d1+d2))]+[(j+(t-j)*k,d2) for k in(.14,.30,.48,.68,.88)]+[(t+d2*.012*e,d2)]
    for c,d in cs:
        u=un(pf-(pf@d)*d); w=np.cross(d,u); a=np.arange(N)/N*TAU; rr=m.add(raio(f,c,np.cos(a)[:,None]*u+np.sin(a)[:,None]*w,tmax=.16),f,fix=prev is None)
        if prev: m.faixa(prev,rr)
        else: m.tampa(rr,True)
        prev=rr
    m.tampa(prev); ajusta(m,f,n=3); return m
# ───────── braço e mão ─────────
class Braco:
    def __init__(s,lado,omb,cot,pun,pn,r,mao=.19,esc=1.,dedos=0.,dirm=None):
        """r: raios (ombro, bíceps, cotovelo, antebraço, punho largo, punho fino); pn: normal da palma"""
        s.l=lado; s.o,s.c,s.p=V(*omb),V(*cot),V(*pun); s.r=r; s.L=mao; s.dd=dedos
        s.d1=un(s.c-s.o); s.d2=un(s.p-s.c); s.dm=un(V(*dirm)) if dirm is not None else s.d2
        n=V(*pn); s.n=un(n-(n@s.dm)*s.dm)                    # da mão para a palma
        s.w=np.cross(s.dm,s.n)*lado                          # lado do polegar
        if s.w[1]>0: s.w=-s.w
        k=mao/.19; s.k=k; s.R=np.array([s.w,s.n,s.dm])
        s.palma=s.p+s.dm*.055*k; s.no=s.p+s.dm*.098*k; r=s.r; U=s.c-s.o; W=s.p-s.c; fr=un(V(0,-1,0)+s.d1[1]*s.d1)
        s.eixo=osso([s.o,s.o+U*.25,s.o+U*.5+fr*.004*k,s.o+U*.8,s.c,s.c+W*.25+s.w*.004*k,s.c+W*.6,s.p-s.dm*.005*k],[r[0],r[1]*1.03,r[1],r[2]*1.03,r[2],r[3],(r[3]+r[5])/2,r[5]*1.03],22)
    def sdf(s,P):
        r=s.r; k=s.k
        d=s.eixo(P)
        q=(P-s.p)@s.R.T
        d=smin(d,ell(q,(0,0,-.006*k),(r[4],r[5],.030*k)),.025)
        d=smin(d,ell(q,(-.002*k,-.002*k,.052*k),(.0405*k,.0145*k,.056*k)),.022*k)           # palma
        d=smin(d,cap(q,(.031*k,-.001*k,.094*k),(-.032*k,.001*k,.088*k),.0105*k,.0095*k),.014*k)  # nós dos dedos
        d=smin(d,cap(q,(.022*k,.008*k,.022*k),(.036*k,.014*k,.050*k),.0145*k,.0125*k),.014*k)   # base do polegar
        return d
def malha_braco(B,ini,N=10):
    """braço do meio da manga (ini: fração do úmero) até os nós dos dedos, mais dedos como partes encaixadas"""
    m=Malha(); f=B.sdf; prev=None; k=B.k
    def anel(c,d,ref):
        d=un(d); u=un(ref-(ref@d)*d); v=np.cross(d,u); t=np.arange(N)/N*TAU
        return raio(f,c,np.cos(t)[:,None]*u+np.sin(t)[:,None]*v,tmax=.12)
    cen=[]
    for t in np.linspace(ini,.84,3): cen.append((B.o+(B.c-B.o)*t,B.d1))
    cen.append((B.c,un(B.d1+B.d2)))
    for t in (.16,.34,.54,.74,.90): cen.append((B.c+(B.p-B.c)*t,B.d2))
    for t in (.0,.020,.042,.066,.088): cen.append((B.p+B.dm*t*k,B.dm))
    nc=len(cen)
    for j,(c,d) in enumerate(cen):
        r=m.add(anel(c,d,B.w),f,fix=prev is None)
        if prev: m.faixa(prev,r)
        else: m.tampa(r,True)
        prev=r
    r=m.add((m.P[prev]-cen[-1][0])*.62+cen[-1][0]+B.dm*.016*k); m.fix|=set(r); m.faixa(prev,r); m.tampa(r)
    ajusta(m,f,n=3)
    # dedos: indicador, médio, anelar, mínimo e polegar
    def dedo(p0,dirs,comp,ra,lat,Nd=6):
        prev=None; p=V(*p0); pts=[p-dirs[0]*ra*1.6]; ds=[dirs[0]]
        for d,l in zip(dirs,comp): p=p+d*l; pts.append(p); ds.append(d)
        for j,(c,d) in enumerate(zip(pts,ds)):
            d2=un(d+(ds[j+1] if j+1<len(ds) else d)); u=un(lat-(lat@d2)*d2); v=np.cross(d2,u); t=(np.arange(Nd)+.5)/Nd*TAU
            rr=ra*[1.06,1.10,1.04,.96,.80][j] if len(pts)==5 else ra*[1.1,1.12,1.02,.80][j]
            r=m.add(c+rr*1.06*(np.cos(t)[:,None]*u+np.sin(t)[:,None]*v)); 
            if prev: m.faixa(prev,r)
            else: m.tampa(r,True)
            prev=r
        r=m.add(pts[-1]+ds[-1]*ra*.75+ra*.42*(np.cos(t)[:,None]*u+np.sin(t)[:,None]*v)); m.faixa(prev,r); m.tampa(r)
    def gira(a,b=0):  # flexão para a palma (graus) e abertura
        a,b=np.radians(a),np.radians(b); v=B.dm*np.cos(a)+B.n*np.sin(a); return un(v*np.cos(b)+B.w*np.sin(b))
    X=lambda w,n,z:B.p+k*(B.w*w+B.n*n+B.dm*z); e=B.dd
    for w,z,l,ra,fl,ab in ((.0305,.094,.074,.0092,14+e,3),(.0105,.098,.083,.0095,19+e,1),(-.0095,.096,.077,.0090,24+e,-1),(-.0275,.089,.060,.0080,28+e,-4)):
        L=l*k; dedo(X(w,.000,z),[gira(fl*.7,ab),gira(fl*1.7,ab*.6),gira(fl*2.3,ab*.3),gira(fl*2.5,0)],[L*.30,L*.30,L*.22,L*.10],ra*k,B.w)
    d0=un(B.dm*.80+B.w*.42+B.n*.40); d1=un(B.dm*.93+B.w*.12+B.n*.32); d2=un(B.dm*.97-B.w*.05+B.n*.22)
    dedo(X(.030,.011,.040),[d0,d1,d2],[.026*k,.026*k,.018*k],.0108*k,un(np.cross(d0,B.w)))
    return m
# ───────── calçado ─────────
CONT=V([-.068,0],[-.056,.026],[-.02,.036],[.04,.038],[.10,.045],[.145,.0515],[.185,.047],[.216,.030],[.231,.004],[.226,-.020],[.205,-.040],[.165,-.0485],[.11,-.041],[.05,-.034],[-.01,-.034],[-.054,-.025])
def fechada(pts,n):
    P=np.vstack([pts[-2:],pts,pts[:3]]); o=[]
    for i in range(2,len(pts)+2):
        for t in np.linspace(0,1,12,endpoint=False): a,b,c,d=P[i-1],P[i],P[i+1],P[i+2]; o.append(.5*((2*b)+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
    o=np.array(o); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(np.vstack([o,o[:1]]),axis=0),axis=1))]; s=np.arange(n)/n*l[-1]; q=np.vstack([o,o[:1]])
    return np.c_[np.interp(s,l,q[:,0]),np.interp(s,l,q[:,1])]
class Pe:
    def __init__(s,lado,torn,giro,pico=0.,esc=1.,zt=.092,dedos=0.):
        """torn: tornozelo; giro: ponta para fora (graus); pico: calcanhar levantado (graus, + = ponta no chão)"""
        s.l=lado; s.o=V(*torn); s.e=esc; s.zt=zt; s.R=rotz(-90+lado*giro)@roty(pico); s.b=dedos
    def glo(s,u,w,z):
        if s.b:   # dobra na altura dos metatarsos (ponta do pé apoiada, calcanhar levantado)
            u,z=np.broadcast_arrays(np.asarray(u,float),np.asarray(z,float)); f=np.radians(s.b)*np.clip((u-.125)/.05,0,1); x=u-.125; zz=z-.004; u,z=np.where(u>.125,.125+x*np.cos(f)-zz*np.sin(f),u),np.where(u>.125,.004+x*np.sin(f)+zz*np.cos(f),z)
        Q=np.c_[u,np.broadcast_to(w,np.shape(u))*s.l,np.broadcast_to(z,np.shape(u))-s.zt]*s.e; return Q@s.R.T+s.o
def acerta(m,n=6,pas=.8,fixa=()):
    """compensa o encolhimento da subdivisão: os vértices arredondados voltam para onde a gaiola foi desenhada"""
    A=m.P; P=A.copy(); cc=CC(m.f,len(P))
    for _ in range(n):
        d=A-cc(P)[:len(P)]
        if len(fixa): d[list(fixa)]=0
        P=P+pas*d
    m.set(P); return m
def malha_tenis(Pe_,N=16):
    O=fechada(CONT,N); u,w=O[:,0],O[:,1]; c=V(.075,0)
    def an(m,f,z): o=(O-c)*(1+f/np.maximum(np.linalg.norm(O-c,axis=1),.02))[:,None]+c; return m.add(Pe_.glo(o[:,0],o[:,1],z))
    sola=Malha(); salto=lambda b:np.interp(u,[-.07,.05,.15,.235],b); vin={}
    an_=[(-.003,salto([.002,.0,.0,.012])),(.0035,salto([.004,.003,.003,.013])),(.0045,salto([.018,.015,.014,.021])),(.0025,salto([.031,.028,.024,.029])),(-.006,salto([.032,.029,.025,.030]))]; prev=None
    for f,z in an_:
        r=an(sola,f,z)
        if prev: sola.faixa(prev,r)
        else: sola.tampa(r,True)
        prev=r
    sola.tampa(prev)
    # cabedal: fatias horizontais que recuam na frente, conforme a altura do peito do pé
    cab=Malha(); prev=None
    for z,fr,tr,la in ((.022,.226,-.063,.94),(.036,.224,-.066,.97),(.050,.209,-.067,.93),(.063,.178,-.066,.84),(.075,.138,-.064,.76),(.087,.100,-.063,.76),(.099,.074,-.064,.78),(.094,.062,-.054,.66)):
        t=(u-u.min())/(u.max()-u.min()); x=tr+(fr-tr)*t**(1-.0*z); wl=w*la*np.interp(x,[-.07,0,.10,.235],[1,1,1,1]); zz=z+np.interp(x,[-.07,.0,.05,.09],[.006,-.004,.0,.004])*np.clip((z-.06)/.03,0,1)
        # largura pela posição ao longo do pé
        la_=np.interp(x,[-.068,-.056,-.02,.04,.10,.145,.185,.216,.231],[0,.026,.036,.037,.043,.050,.046,.030,0.0])
        r=cab.add(Pe_.glo(x,wl,zz))
        if prev: cab.faixa(prev,r)
        else: cab.tampa(r,True)
        prev=r
    cab.tampa(prev); return acerta(sola,4),acerta(cab,4)
def malha_cadarco(Pe_):
    m=Malha(); t=np.arange(5)/5*TAU
    for u,h in((.082,.020),(.101,.0215),(.120,.023),(.139,.024)):
        z0=np.interp(u,[.070,.078,.102,.138,.178],[.101,.0965,.0865,.0755,.0635]); prev=None
        for w,dz,k in((-h,-.0085,.8),(-h*.5,.0012,1.1),(h*.5,.0012,1.1),(h,-.0085,.8)):
            r=m.add(Pe_.glo(u+.0040*np.cos(t)*k,np.full(5,w),z0+dz+.0025*np.sin(t)*k))
            if prev: m.faixa(prev,r)
            else: m.tampa(r,True)
            prev=r
        m.tampa(prev)
    return m
# ───────── roupas ─────────
def dobras(lista):
    """cristas (+) e sulcos (−): (pontos na superfície, amplitude, sigma)"""
    if not lista: return lambda P:0
    A=[];B=[];am=[];sg=[];t0=[];dt=[];ix=[0]
    for p,a,s in lista:
        p=np.array(p); n=len(p)-1; A.append(p[:-1]); B.append(p[1:]); am.append(a); sg.append(s); t0+=list(np.arange(n)/n); dt+=[1/n]*n; ix.append(ix[-1]+n)
    A=np.vstack(A);B=np.vstack(B);t0=np.array(t0);dt=np.array(dt)
    def g(P):
        d,t=segm(P,A,B); t=t0+t*dt; o=np.zeros(len(P)); L=np.arange(len(P))
        for k,(a,s) in enumerate(zip(am,sg)):
            x=d[:,ix[k]:ix[k+1]]; j=x.argmin(1); e=x[L,j]; tt=t[L,ix[k]+j]; o+=a*np.exp(-e*e/(2*s*s))*np.clip(np.minimum(tt,1-tt)*5+.15,0,1)
        return o
    return g
def malha_camisa(f_t,f_m,f_j,cen,zbarra,zaxila,ztopo,gola,mangas,N=32,nr=14,na=4,nt=3,barra_dentro=None,nm=(8,8),e=1):
    """tronco com mangas numa malha só. f_t: tronco; f_m[lado]: manga; f_j: união; cen(z): centro; gola: função anel(t, N);
    mangas[lado]: (ombro, direção, comprimento até a boca, direção2)"""
    m=Malha(); i=np.arange(N)/N*TAU; D=np.c_[np.sin(i),-np.cos(i),np.zeros(N)]; q=N//4; h=3; sd=np.abs(np.sin(i))
    zb=zbarra if callable(zbarra) else (lambda D:np.full(len(D),zbarra))
    def anel(z,f): 
        c=np.array([cen(v) for v in z]); return raio(f,c,D,tmax=.45)
    z0=zb(D); rs=[]
    # barra virada por dentro
    p0=anel(z0,f_t); c0=np.array([cen(v) for v in z0]); de=lambda a,dz:c0+(p0-c0)*(1-a/np.linalg.norm(p0-c0,axis=1))[:,None]+V(0,0,dz)
    a=m.add(de(.016,.05),fix=True); m.tampa(a,True); b=m.add(de(.007,.004),fix=True); m.faixa(a,b); c=m.add(de(.001,-.0005),fix=True); m.faixa(b,c); prev=c
    for j in range(1,nr+1):
        t=j/nr; z=z0*(1-t)+zaxila*t; r=m.add(anel(z,f_t),f_t if j<nr else f_j); m.faixa(prev,r); prev=r
    axila=prev; furo={s:[((q if s>0 else 3*q)+k)%N for k in range(-h,h+1)] for s in(1,-1)}; lados={1:[],-1:[]}
    zt=lambda k:np.interp(abs(np.sin(i[k])),[0,.55,.8,1],[ztopo-.07*e,ztopo-.05*e,ztopo-.02*e,ztopo])
    for j in range(1,na+1):
        t=j/na; z=np.array([zaxila*(1-t)+zt(k)*t for k in range(N)]); p=anel(z,f_j); r=[None]*N
        for k in range(N):
            dentro=[s for s in(1,-1) if k in furo[s][1:-1]]
            if dentro and j<na: continue
            r[k]=m.add(p[k],f_j)[0]
        for k in range(N):
            k2=(k+1)%N
            if any(k in furo[s][:-1] for s in(1,-1)): continue
            m.f.append([prev[k],prev[k2],r[k2],r[k]])
        for s in(1,-1): lados[s].append(r)
        prev=r
    topo_=prev; G=gola(0,N)
    for j in range(1,nt+1):
        t=j/(nt+1); p=m.P[topo_]*(1-t)+G*t; r=m.add(proj(f_j,p,6),f_j); m.faixa(prev,r); prev=r
    for k in range(4): r=m.add(gola(k,N),fix=True); m.faixa(prev,r); prev=r
    m.tampa(prev); bocas={}
    for s in(1,-1):
        F=furo[s]; loop=[axila[k] for k in F]+[lados[s][j][F[-1]] for j in range(na-1)]+[topo_[k] for k in F[::-1]]+[lados[s][j][F[0]] for j in range(na-2,-1,-1)]
        om,dr,comp,dr2=mangas[s]; om=V(*om); dr=un(V(*dr)); dr2=un(V(*dr2)); M=len(loop); pl=m.P[loop]
        fr=V(0,-1,0); nm_=nm[0]; prev=loop; ang0=None
        for j in range(1,nm_+1):
            t=j/nm_; d=un(V(s,0,0)*max(0,1-t*2.2)+dr*min(1,t*2.2)) if t<.45 else dr; c=om+dr*comp*(.10+.90*t) if t>.3 else om+dr*comp*.35*t+V(s*.01,0,0)
            u=un(fr-(fr@d)*d); w=np.cross(d,u)
            if ang0 is None:
                rel=pl-pl.mean(0); a_=np.unwrap(np.arctan2(rel@w,rel@u)); sg=np.sign(a_[-1]-a_[0]); base_=np.mean(a_-sg*np.arange(M)/M*TAU); ang0=(a_,base_,sg)
            a_,base_,sg=ang0; k=min(1,t*1.6); an=(a_)*(1-k)+(base_+sg*np.arange(M)/M*TAU)*k
            fm=f_j if j<=1 else f_m[s]; p=raio(f_m[s],c,np.cos(an)[:,None]*u+np.sin(an)[:,None]*w,tmax=.16)
            r=m.add(p,fm,fix=j==nm_)
            if j==1:
                m.axil=getattr(m,'axil',[])+[loop[q_] for q_ in range(1,2*h)]+[r[q_] for q_ in range(0,2*h+1)]
                for v,x,y_ in zip(r,f_t(p),p):
                    if x<.016*e and y_[2]<om[2]-.035*e: m.sdf[v]=f_m[s]
            m.faixa(prev,r); prev=r
        for a,dz in((.0015,.002),(.007,-.004),(.016,-.05)):
            P=m.P[prev] if dz==.002 else base_p
            if dz==.002: base_p=P.copy()
            cc=base_p.mean(0); v=base_p-cc; r=m.add(cc+v*(1-a/np.linalg.norm(v,axis=1))[:,None]+dr*dz,fix=True); m.faixa(prev,r); prev=r
        m.tampa(prev); bocas[s]=prev
    return m
def malha_calca(f_p,f_l,f_j,cen,zcos,zgan,pernas,N=32,nc=3,np_=6,e=1):
    """pelve e duas pernas. pernas[lado]: lista de (centro, direção) dos anéis, da virilha à barra"""
    m=Malha(); i=np.arange(N)/N*TAU; D=np.c_[np.sin(i),-np.cos(i),np.zeros(N)]; prev=None; H=N//2
    for j in range(np_+1):
        t=j/np_; z=zcos*(1-t)+(zgan+.015)*t; f=f_p if j<np_-1 else f_j
        r=m.add(raio(f,cen(z),D,tmax=.3),f,fix=j==0)
        if prev: m.faixa(r,prev)
        else: m.tampa(r)
        prev=r
    pf,pt=m.P[prev[0]],m.P[prev[H]]; ch=[]
    for k in range(1,nc+1):
        t=k/(nc+1); p=pt*(1-t)+pf*t; p[2]=zgan-.0+(.012*(abs(2*t-1))**2); ch.append(m.add(p)[0])
    m.virilha=ch+[prev[0],prev[H]]
    for s in(1,-1):
        loop=[prev[k] for k in range(H+1)]+ch if s>0 else [prev[(-k)%N] for k in range(H+1)]+ch
        M=len(loop); pl=m.P[loop]; ant=loop; ang=None
        for j,(c,d,*rt) in enumerate(pernas[s]):
            d=un(V(*d)); fr=V(*rt[0]) if rt else V(0,-1,0); u=un(fr-(fr@d)*d); w=np.cross(d,u); c=V(*c)
            if ang is None:
                rel=pl-pl.mean(0); a_=np.unwrap(np.arctan2(rel@w,rel@u)); sg=np.sign(a_[H]-a_[0]); uni_=sg*np.arange(M)/M*TAU; ang=(a_,uni_+np.radians(0)+sg*(-(H)/M*TAU/2+np.pi/2),)
            k=min(1,(j+1)/3); a_=ang[0]*(1-k)+ang[1]*k
            f=f_j if j<2 else f_l[s]; p=raio(f_l[s],c,np.cos(a_)[:,None]*u+np.sin(a_)[:,None]*w,tmax=.2)
            ult=j==len(pernas[s])-1; r=m.add(p,f,fix=ult); (m.faixa(r,ant) if s>0 else m.faixa(ant,r)); ant=r
        for a,dz in((.0015,.001),(.007,-.006),(.014,-.05)):
            if dz==.001: bp=m.P[ant].copy()
            cc=bp.mean(0); v=bp-cc; r=m.add(cc+v*(1-a/np.linalg.norm(v,axis=1))[:,None]+d*dz,fix=True); (m.faixa(r,ant) if s>0 else m.faixa(ant,r)); ant=r
        m.tampa(ant if s<0 else ant[::-1])
    return m
