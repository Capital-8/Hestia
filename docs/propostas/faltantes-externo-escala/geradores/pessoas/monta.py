from figura import *
import sys,pickle
def esqueleto(d):
    """completa articulações a partir de medidas e pose"""
    qx,qy,qz=d['quadril']; ti=np.tan(np.radians(d['inq'])); tp=np.tan(np.radians(d['incp'])); a=d['a_quad']; gq=np.radians(d.get('gq',0)); go=np.radians(d.get('go',0))
    d['quad']={s:V(qx+s*a*np.cos(gq),qy+s*a*np.sin(gq),qz+s*a*ti) for s in(1,-1)}
    d['joe']={s:ik(d['quad'][s],d['torn'][s],*d['perna'],d.get('polo',{}).get(s,(s*.25,-1,0))) for s in(1,-1)}
    ox,oy,oz=d['ombro']; c=V(*d.get('c_omb',(.004,0,0)))
    d['omb']={s:c+V(s*ox*np.cos(go),oy+s*ox*np.sin(go),oz+s*ox*tp) for s in(1,-1)}
    d['db']={s:un(V(*d['dbr'][s])) for s in(1,-1)}; d['da']={s:un(V(*d['dan'][s])) for s in(1,-1)}
    d['cot']={s:d['omb'][s]+d['db'][s]*d['braco'][0] for s in(1,-1)}; d['pun']={s:d['cot'][s]+d['da'][s]*d['braco'][1] for s in(1,-1)}
    return d
def desloca(est,dz,dy):
    """desce o tronco dz e inclina para a frente: dy = [(z, recuo em y)]"""
    o=[]
    for l in est: y=np.interp(l[0]+dz,[a[0] for a in dy],[a[1] for a in dy]); o.append([l[0]+dz,l[1],l[2],l[3]+y,l[4]+y,l[5]])
    return o
def par(c,r): return lambda P:smin(ell(P,c,r),ell(P,(-c[0],)+tuple(c[1:]),r),.02)
def gola_(cx,cy,zf,zt,rx,ryf,ryb):
    def g(k,N):
        i=np.arange(N)/N*TAU; r=[1.0,.985,.90,.86][k]; dz=[0,.004,.0015,-.030][k]; c=np.cos(i)
        return np.c_[np.sin(i)*rx*r+cx,cy-c*np.where(c>0,ryf,ryb)*r,zf+dz+(zt-zf)*((1-c)/2)**.8]
    return g
def comum(d,C):
    e=d['e']
    def pe(s): return Pe(s,d['torn'][s],d['pg'][s],d['pi'][s],esc=d['e_pe'],zt=.092,dedos=d.get('pd',{}).get(s,0))
    def bra(s): return Braco(s,d['omb'][s],d['cot'][s],d['pun'][s],d['palma'][s],d['r_braco'],mao=d['mao'],dedos=d['dedos'][s],dirm=d['da'][s]+V(*d['dmao'][s]))
    return dict(cabeca=[lambda:('pele',*orienta('cabeça',malha_cabeca(C,*d['pesc'])))]+[(lambda s=s:('pele',*orienta('orelha',malha_orelha(C,s)))) for s in(1,-1)],
      bracos=[(lambda s=s:('pele',*orienta('braço',malha_braco(bra(s),d.get('ini_braco',.42))))) for s in(1,-1)],
      sola=[(lambda s=s:('branca',*orienta('sola',malha_tenis(pe(s))[0]))) for s in(1,-1)],
      tenis=[(lambda s=s:(d.get('cor_tenis','cinza'),*orienta('cabedal',malha_tenis(pe(s))[1]))) for s in(1,-1)],
      cadarco=[(lambda s=s:('branca',*orienta('cadarço',malha_cadarco(pe(s))))) for s in(1,-1)])
SUB=dict(cabelo=2,pernas=2)
def vai(nome,f,a=None):
    a=a if a is not None else sys.argv; so=a[1].split(',') if len(a)>1 else None
    try: old=pickle.load(open(f'/tmp/{nome}.pkl','rb')) if so else {}
    except Exception: old={}
    T=f(); o=executa(T,so); old.update(o); old={k:old[k] for k in T if k in old}; pickle.dump(old,open(f'/tmp/{nome}.pkl','wb')); cena(nome,[(*q,SUB.get(k,1)) for k,v in old.items() for q in v])
