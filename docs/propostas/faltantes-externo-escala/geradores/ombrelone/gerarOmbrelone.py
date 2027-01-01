# Gera ombreloneMalha.gerado.ts: gaiolas normalizadas do tecido do ombrelone (aberto, respiro, aba e fechado).
import math,sys
pi=math.pi; HC=500.0; E=2.6/HC
g=lambda t:1-t+0.035*math.sin(pi*t)
def pontas(f):
    out=[]
    for k in range(8):
        a=k*pi/4; c,s=math.cos(a),math.sin(a)
        if f=='quad': c,s=[max(-1,min(1,1.41421356*v)) for v in (c,s)]
        out.append((c,s))
    return out
class M:
    def __init__(s): s.v=[];s.f=[];s.c={}
    def p(s,x,y,z): s.v.append((x,y,z)); return len(s.v)-1
    def q(s,*f): s.f.append(list(f))
    def viva(s,a,b): s.c[f"{min(a,b)}-{max(a,b)}"]=99
S=4
def casca(f,t0,t1,linhas,puxa,puxadentro,z,esp=E):
    """Tecido de dupla face entre as varetas: linhas radiais t, S divisões por gomo."""
    m=M(); P=pontas(f); n=8*S; idx=[[],[]]
    for lado in (0,1):
        for t in linhas:
            fila=[]
            tn=(t-t0)/(t1-t0)
            for k in range(8):
                for i in range(S):
                    s=i/S; b=4*s*(1-s)
                    u=t-puxa*b*tn**3*t1+puxadentro*b*(1-tn)**4*t1
                    x=(P[k][0]*(1-s)+P[(k+1)%8][0]*s)*u; y=(P[k][1]*(1-s)+P[(k+1)%8][1]*s)*u
                    fila.append(m.p(.5+x/2,.5+y/2,z(u,b,tn)-(esp if lado else 0)))
            idx[lado].append(fila)
    R=len(linhas)
    for j in range(R-1):
        for i in range(n):
            i2=(i+1)%n
            m.q(idx[0][j][i],idx[0][j+1][i],idx[0][j+1][i2],idx[0][j][i2])
            m.q(idx[1][j][i2],idx[1][j+1][i2],idx[1][j+1][i],idx[1][j][i])
            if i%S==0:
                for l in (0,1): m.viva(idx[l][j][i],idx[l][j+1][i])
    for i in range(n):
        i2=(i+1)%n
        m.q(idx[0][R-1][i],idx[1][R-1][i],idx[1][R-1][i2],idx[0][R-1][i2])
        m.q(idx[0][0][i2],idx[1][0][i2],idx[1][0][i],idx[0][0][i])
        for l in (0,1): m.viva(idx[l][0][i],idx[l][0][i2]); m.viva(idx[l][R-1][i],idx[l][R-1][i2])
    return m
def cobertura(f):
    return casca(f,.14,1,[.14,.28,.46,.64,.82,1],.035,.02,lambda u,b,tn:g(u)-.022*b*math.sin(pi*tn))
def respiro(f,t1,alto,folga):
    # Encosta nas varetas na borda e fica solto entre elas: é por ali que o vento sai.
    t0=.02; L=[t0,t0+(t1-t0)*.35,t0+(t1-t0)*.7,t1]
    return casca(f,t0,t1,L,.045,0,lambda u,b,tn:g(u)+alto/HC*(1-tn)+7/HC+folga/HC*b*tn**2)
def aba(f):
    m=M(); P=pontas(f); n=8*S; id=[]
    for z0 in (1,.5,0):
        for d in (0,1):
            fila=[]
            for k in range(8):
                for i in range(S):
                    s=i/S;b=4*s*(1-s);u=1-.035*b
                    x=(P[k][0]*(1-s)+P[(k+1)%8][0]*s)*u;y=(P[k][1]*(1-s)+P[(k+1)%8][1]*s)*u
                    e=(1-d*.002)
                    fila.append(m.p(.5+x*e/2,.5+y*e/2,z0+(g(u))*HC/150))
            id.append(fila)
    f0=lambda j,d:id[2*j+d]
    for i in range(n):
        i2=(i+1)%n
        for j in (0,1):
            m.q(f0(j,0)[i],f0(j+1,0)[i],f0(j+1,0)[i2],f0(j,0)[i2]); m.q(f0(j,1)[i2],f0(j+1,1)[i2],f0(j+1,1)[i],f0(j,1)[i])
            if i%S==0:
                for d in (0,1): m.viva(f0(j,d)[i],f0(j+1,d)[i])
        m.q(f0(2,0)[i],f0(2,1)[i],f0(2,1)[i2],f0(2,0)[i2]); m.q(f0(0,0)[i2],f0(0,1)[i2],f0(0,1)[i],f0(0,0)[i])
        for j in (0,2):
            for d in (0,1): m.viva(f0(j,d)[i],f0(j,d)[i2])
    return m
def inter(tab,v):
    for (a,x),(b,y) in zip(tab,tab[1:]):
        if v<=b: w=(v-a)/(b-a); w=w*w*(3-2*w); return x+(y-x)*w
    return tab[-1][1]
def fechado(f,D=320.0,H=1480.0):
    m=M(); n=56; V=[0,.025,.06,.2,.36,.5,.58,.62,.66,.75,.87,1]
    rb=[(0,36),(.025,56),(.06,66),(.36,68),(.62,61),(1,70)]; fo=[(0,0),(.06,6),(.2,16),(.36,26),(.5,28),(.62,7),(.75,30),(1,50)]
    id=[[],[]]
    for d in (0,1):
        for v in V:
            fila=[]
            for i in range(n):
                th=2*pi*i/n; k=th/(pi/4); fr=k-math.floor(k); ki=int(math.floor(k))%8
                comp=lambda q:1.0 if f=='oct' or q%2==1 else .7071
                fund=(comp(ki)*(1-fr)+comp(ki+1)*fr)-.055*math.sin(pi*fr)**2
                var=1+.35*math.sin(ki*2.4+1)            # dobras desiguais, como pano amarrado
                fi=2*pi*fr; onda=(1-math.cos(fi-.9*math.sin(fi)))/2
                r=inter(rb,v)+inter(fo,v)*(onda*var)-(3 if d else 0)
                tor=.55*v*onda                            # dobra deitada para um lado
                # a barra acompanha o comprimento de cada gomo, sem descer além da vareta
                Lc=.97 if f=='oct' else .85; w=max(0,(v-.66)/.34)
                vv=v*Lc*(1-w)+v*fund*w
                x=r*math.cos(th+tor);y=r*math.sin(th+tor)
                fila.append(m.p(.5+x/D,.5+y/D,1-vv))
            id[d].append(fila)
    R=len(V)
    for i in range(n):
        i2=(i+1)%n
        for j in range(R-1):
            m.q(id[0][j][i],id[0][j+1][i],id[0][j+1][i2],id[0][j][i2]); m.q(id[1][j][i2],id[1][j+1][i2],id[1][j+1][i],id[1][j][i])
        m.q(id[0][R-1][i],id[1][R-1][i],id[1][R-1][i2],id[0][R-1][i2]); m.q(id[0][0][i2],id[1][0][i2],id[1][0][i],id[0][0][i])
        for d in (0,1): m.viva(id[d][R-1][i],id[d][R-1][i2]); m.viva(id[d][0][i],id[d][0][i2])
    return m
PE={}
for f in ('oct','quad'):
    PE[f'COBERTURA_{f.upper()}']=cobertura(f); PE[f'RESPIRO_{f.upper()}']=respiro(f,.22,26,20); PE[f'RESPIRO_LARGO_{f.upper()}']=respiro(f,.43,70,26)
    PE[f'ABA_{f.upper()}']=aba(f); PE[f'FECHADO_{f.upper()}']=fechado(f)
o=["/* DADO GERADO: gaiolas do tecido do ombrelone, normalizadas pela caixa do corpo. Não edite à mão; a forma é ajustada no criador. */",
"export interface MalhaTecido { vertices: number[]; faces: number[][]; vincos: Record<string, number> }",""]
r=lambda v:('%.4f'%v).rstrip('0').rstrip('.').replace('-0.','-0.') or '0'
for k,m in PE.items():
    o.append(f"export const {k}: MalhaTecido = {{\n  vertices: [{','.join(r(c) for v in m.v for c in v)}],\n  faces: [{','.join('['+','.join(map(str,f))+']' for f in m.f)}],\n  vincos: {{{','.join(chr(39)+a+chr(39)+':'+str(b) for a,b in m.c.items())}}},\n}};")
open(sys.argv[1],'w').write('\n'.join(o)+'\n'); print({k:(len(m.v),len(m.f)) for k,m in PE.items()})
