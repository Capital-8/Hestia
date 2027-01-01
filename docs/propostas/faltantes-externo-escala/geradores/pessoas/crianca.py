from monta import *
def crianca(andando=False):
    qx,inq,incp=(-.010,-3,2) if not andando else (0,2.5,-1.5); e=.70
    dz=-.043 if andando else 0; dy=[(.5,0),(.66,-.003),(.94,-.020),(1.15,-.032)] if andando else [(0,0),(2,0)]; yz=lambda z:np.interp(z,[a[0] for a in dy],[a[1] for a in dy]); Z=lambda v:[x+dz for x in v]
    d=dict(e=e,inq=inq,incp=incp,a_quad=.060,perna=(.285,.288),braco=(.213,.170),mao=.135,r_braco=(.0300,.0262,.0228,.0232,.0200,.0162),palma={s:(-s*.9,.42,0) for s in(1,-1)},pesc=((.001,.018+yz(.96),1.010+dz),.0365),e_pe=.72,cor_tenis='cinza')
    if not andando:
        d.update(quadril=(qx,0,.647),torn={-1:V(-.056,.020,.0663),1:V(.090,-.040,.0663)},pg={-1:8,1:20},pi={-1:0,1:0},ombro=(.112,.012,.982),dbr={1:(.20,-.02,-1),-1:(-.25,.06,-1)},dan={1:(.03,-.34,-1),-1:(.04,-.22,-1)},dmao={s:(-s*.04,.10,-.35) for s in(1,-1)},dedos={1:6,-1:2})
    else:
        d.update(quadril=(0,0,.604),gq=-8,go=9,torn={1:V(.046,-.212,.0782),-1:V(-.050,.216,.1085)},pg={1:4,-1:6},pi={1:-16,-1:32},pd={-1:30},ombro=(.112,.012+yz(.94),.982+dz),c_omb=(0,0,0),
          dbr={1:(.19,.42,-1),-1:(-.19,-.38,-1)},dan={1:(.06,.06,-1),-1:(.10,-.80,-1)},dmao={1:(-.04,-.05,-.35),-1:(.06,.02,-.35)},dedos={1:8,-1:8},polo={1:(.06,-1,0),-1:(-.06,-1,.3)})
    d=esqueleto(d); ti=np.tan(np.radians(inq)); gq=np.radians(d.get('gq',0)); gs=d.get('go',0)
    pl_=Loft(desloca([[.53,qx,.085,-.045,.042,2.2],[.575,qx,.108,-.064,.062,2.2],[.62,qx,.116,-.077,.078,2.3],[.66,qx,.115,-.082,.080,2.3],[.70,qx,.110,-.084,.072,2.3],[.75,qx*.5,.104,-.082,.064,2.3]],dz,dy),([.5,.8],[inq]*2),([.5,.8],[np.degrees(gq)]*2))
    gz=.612+dz; glu=lambda P:smin(ell(P,(qx+.048,.032+.048*np.sin(gq),gz+.048*ti),(.056,.050,.060)),ell(P,(qx-.048,.032-.048*np.sin(gq),gz-.048*ti),(.056,.050,.060)),.02)
    gk=dict(e=e,quad=d['quad'],joe=d['joe'],torn=d['torn'],pel=lambda P:smin(pl_(P),glu(P),.025),r=(.0580,.0600,.0600,.05,.05),cx=qx,zcos=.675+dz,zgan=.555+dz,N=24)
    est=desloca([[.56,qx,.124,-.088,.092,2.3],[.63,qx,.124,-.094,.098,2.3],[.68,qx,.119,-.097,.090,2.3],[.74,-.004,.111,-.096,.076,2.3],[.80,.0,.108,-.091,.070,2.4],[.86,.002,.110,-.086,.073,2.4],[.91,.003,.112,-.082,.080,2.5],[.95,.002,.106,-.070,.083,2.4],[.985,.002,.092,-.050,.076,2.3],[1.015,.001,.066,-.030,.066,2.1],[1.05,.0,.043,-.016,.056,2]],dz,dy)
    def g3(c): return tuple(rotz(gs)@V(*c)+V(0,yz(c[2]+dz),dz))
    A,B=g3((.052,.058,.93)),g3((-.052,.058,.93))
    zc=lambda z:V(np.interp(z-dz,[.56,.7,.8,1.05],[qx,qx*.8,.0,.001]),np.interp(z-dz,[.56,.90,.97,1.01,1.05],[.004,.0,.012,.020,.023])+yz(z),z); zb=.600+dz
    gc=dict(e=e,est=est,incl=(Z([.56,.7,.8,.92,1.05]),[inq,inq*.8,0,incp,incp*.5]),giro=(Z([.56,.66,.80,.92,1.05]),[d.get('gq',0)]*2+[0,gs,gs*.5]),omb=d['omb'],db=d['db'],r_manga=(.0410,.0425,.0470),comp=.145,nuca=(0,.033+yz(.99),1.030+dz),trap=(.028,.0210),
      extra=[(lambda P:smin(ell(P,A,(.050,.030,.07)),ell(P,B,(.050,.030,.07)),.02),.03)],cen=zc,zbarra=zb,fbarra=lambda D:zb+.004*D[:,1]+D[:,0]*.12*ti*.6,zd=.890+dz,zax=.935+dz,ztopo=1.006+dz,gola=gola_(.001,.023+yz(1.0),1.020+dz,1.052+dz,.0445,.051,.039),sob=sob_calca(gk,.007),dobras_t=DOB_T,dobras_m=DOB_M,amp=.72)
    C=Cabeca((.0,-.012+yz(1.02),1.060+dz),giro=-7,esc=.895,tipo='c')
    esp=lambda a,q:np.interp(q,[0,20,45,62,80,110,150],[.017,.019,.022,.019,.013,.009,.005])*np.interp(abs(a),[0,50,100,180],[1.0,.95,.95,1])
    lin=[(0,66),(18,65),(36,67),(52,71),(64,84),(73,106),(83,108),(91,90),(110,93),(124,116),(150,134),(180,136)]
    return dict(comum(d,C),blusa=[lambda:('verde',*orienta('camisa',camisa(gc)))],calca=[lambda:('jeans',*orienta('bermuda',calca(gk,curta=.92)))],
      pernas=[(lambda s=s:('pele',*orienta('perna',malha_perna(d['quad'][s],d['joe'][s],d['torn'][s],(.0440,.0375,.0335,.0355,.0240),ini=.45,e=e)))) for s in(1,-1)],
      cabelo=[lambda:('cabelo',*orienta('cabelo',malha_cabelo(C,lin,esp,N=20,J=7,mecha=.0045,sem=8)))])
if __name__=='__main__': vai('g_c',crianca)
