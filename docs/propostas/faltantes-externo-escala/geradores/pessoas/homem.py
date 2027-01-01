from monta import *
def homem(andando=False):
    qx,inq,incp=(-.018,-4,2.5) if not andando else (.0,2.5,-1.5)
    dz=-.050 if andando else 0; dy=[(.7,0),(.95,-.004),(1.35,-.030),(1.6,-.045)] if andando else [(0,0),(2,0)]; yz=lambda z:np.interp(z,[a[0] for a in dy],[a[1] for a in dy])
    d=dict(e=1,inq=inq,incp=incp,a_quad=.090,perna=(.424,.425),braco=(.315,.252),mao=.19,r_braco=(.048,.0415,.0345,.0350,.0280,.0235),e_pe=1,palma={s:(-s*.9,.42,0) for s in(1,-1)},pesc=((.001,.027+yz(1.39),1.440+dz),.0560))
    if not andando:
        d.update(quadril=(qx,0,.936),torn={-1:V(-.090,.030,.092),1:V(.140,-.050,.092)},pg={-1:9,1:24},pi={-1:0,1:0},ombro=(.174,.020,1.400),dbr={1:(.17,-.02,-1),-1:(-.215,.08,-1)},dan={1:(.05,-.34,-1),-1:(.04,-.20,-1)},dmao={s:(-s*.04,.10,-.35) for s in(1,-1)},dedos={1:8,-1:-2})
    else:
        d.update(quadril=(qx,0,.884),gq=-7,go=9,torn={1:V(.072,-.330,.1086),-1:V(-.078,.335,.1507)},pg={1:5,-1:7},pi={1:-16,-1:32},pd={-1:30},ombro=(.174,.020+yz(1.35),1.400+dz),
          dbr={1:(.17,.40,-1),-1:(-.17,-.36,-1)},dan={1:(.05,.10,-1),-1:(.10,-.72,-1)},dmao={1:(-.04,-.05,-.35),-1:(.06,.02,-.35)},dedos={1:8,-1:8},polo={1:(.06,-1,0),-1:(-.06,-1,.3)})
    d=esqueleto(d); ti=np.tan(np.radians(inq)); gq=np.radians(d.get('gq',0))
    pl_=Loft(desloca([[.77,qx,.120,-.060,.060,2.2],[.83,qx,.155,-.086,.085,2.2],[.90,qx,.166,-.103,.104,2.3],[.95,qx,.164,-.106,.106,2.3],[1.0,qx,.155,-.106,.098,2.3],[1.08,qx*.4,.145,-.102,.086,2.3]],dz,dy),([.78+dz,1.08+dz],[inq]*2),([.7,1.1],[np.degrees(gq)]*2))
    gz=.888+dz; glu=lambda P:smin(ell(P,(qx+.072,.052+.072*np.sin(gq),gz+.072*ti),(.082,.074,.088)),ell(P,(qx-.072,.052-.072*np.sin(gq),gz-.072*ti),(.082,.074,.088)),.03)
    gk=dict(quad=d['quad'],joe=d['joe'],torn=d['torn'],pel=lambda P:smin(pl_(P),glu(P),.035),r=(.0805,.0755,.0615,.0590,.0570),cx=qx,zcos=.965+dz,zgan=.815+dz,fim=1.03 if not andando else 1.0)
    est=desloca([[.80,qx,.182,-.112,.130,2.3],[.90,qx,.183,-.118,.140,2.3],[.97,qx*.9,.177,-.121,.128,2.3],[1.05,qx*.4,.163,-.119,.103,2.3],[1.13,-.002,.158,-.118,.092,2.4],[1.22,.003,.165,-.122,.102,2.5],[1.30,.006,.172,-.124,.116,2.6],[1.36,.005,.166,-.110,.121,2.5],[1.41,.003,.145,-.080,.110,2.3],[1.45,.002,.105,-.045,.095,2.1],[1.50,.0,.066,-.022,.085,2]],dz,dy)
    zc=lambda z:V(np.interp(z-dz,[.8,1.0,1.15,1.5],[qx,qx*.8,.0,.002]),np.interp(z-dz,[.8,1.28,1.38,1.44,1.51],[.008,.0,.018,.028,.032])+yz(z),z); zb=.872+dz; Z=lambda v:[x+dz for x in v]
    go=np.radians(d.get('go',0)); g3=lambda c,s:tuple(rotz(s)@V(*c)+V(0,yz(c[2]+dz),dz)); gs=d.get('go',0)
    def par3(c,r): a,b=g3(c,gs),g3((-c[0],)+tuple(c[1:]),gs); return lambda P:smin(ell(P,a,r),ell(P,b,r),.02)
    gc=dict(est=est,incl=(Z([.80,1.0,1.15,1.30,1.5]),[inq,inq*.8,0,incp,incp*.5]),giro=(Z([.8,.95,1.15,1.3,1.5]),[d.get('gq',0)]*2+[0]+[gs]+[gs*.5]),omb=d['omb'],db=d['db'],r_manga=(.0595,.061,.066),comp=.215,nuca=(0,.045+yz(1.42),1.467+dz),trap=(.042,.030),
      extra=[(par3((.085,.085,1.33),(.075,.042,.10)),.045),(par3((.078,-.072,1.285),(.083,.050,.062)),.03)],cen=zc,zbarra=zb,fbarra=lambda D:zb+.006*D[:,1]+D[:,0]*.18*ti*.6,
      zd=1.272+dz,zax=1.332+dz,ztopo=1.440+dz,gola=gola_(.001,.031+yz(1.43),1.463+dz,1.507+dz,.064,.073,.054),sob=sob_calca(gk,.009),dobras_t=DOB_T,dobras_m=DOB_M)
    C=Cabeca((.0,-.018+yz(1.48),1.527+dz),giro=7)
    esp=lambda a,q:np.interp(q,[0,20,45,62,80,110,150],[.0165,.019,.024,.018,.009,.005,.003])*np.interp(abs(a),[0,50,100,180],[1.1,.92,.85,1])
    lin=[(0,55),(18,57),(36,63),(52,67),(64,80),(73,108),(83,111),(91,88),(110,91),(124,116),(150,135),(180,138)]
    return dict(comum(d,C),blusa=[lambda:('azul',*orienta('camisa',camisa(gc)))],calca=[lambda:('jeans',*orienta('calça',calca(gk)))],
      cabelo=[lambda:('cabelo',*orienta('cabelo',malha_cabelo(C,lin,esp,N=20,J=7,mecha=.0042)))])
if __name__=='__main__': vai('g_h',homem)
