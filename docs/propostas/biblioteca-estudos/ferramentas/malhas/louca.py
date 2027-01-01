# louca.py <pasta da biblioteca> : gera loucasMalha.ts (dado fixo) com as malhas de controle da cuba de apoio e do bidê.
# Anel x coluna, fechado nos dois sentidos (por fora, borda, por dentro, furo do ralo, base). Ajusta o controle para a superfície
# lisa (Catmull-Clark) passar pelos pontos desenhados.
import math,sys
def ajustar(T):
    R,C=len(T),len(T[0]); P=[[list(p) for p in a] for a in T]
    def lim(r,c,k):
        g=lambda i,j:P[i%R][j%C][k]
        return (16*g(r,c)+4*(g(r-1,c)+g(r+1,c)+g(r,c-1)+g(r,c+1))+g(r-1,c-1)+g(r-1,c+1)+g(r+1,c-1)+g(r+1,c+1))/36
    for _ in range(80):
        L=[[[lim(r,c,k) for k in range(3)] for c in range(C)] for r in range(R)]
        for r in range(R):
            for c in range(C):
                for k in range(3): P[r][c][k]+=T[r][c][k]-L[r][c][k]
    # leva a superfície lisa (B-spline bicúbica, igual ao Catmull-Clark em malha regular) para caber justo em 0..1
    B=lambda t:((1-t)**3/6,(3*t**3-6*t*t+4)/6,(-3*t**3+3*t*t+3*t+1)/6,t**3/6)
    lo=[9]*3; hi=[-9]*3
    for r in range(R):
        for c in range(C):
            for a in (0,.25,.5,.75):
                for b in (0,.25,.5,.75):
                    U,V=B(a),B(b)
                    for k in range(3):
                        x=sum(U[i]*V[j]*P[(r-1+i)%R][(c-1+j)%C][k] for i in range(4) for j in range(4)); lo[k]=min(lo[k],x); hi[k]=max(hi[k],x)
    return [[[(p[k]-lo[k])/(hi[k]-lo[k]) for k in range(3)] for p in a] for a in P]
def saida(nome,doc,P):
    R,C=len(P),len(P[0]); f=lambda x:('%.4f'%x).rstrip('0').rstrip('.') if abs(x)>5e-5 else '0'
    v=[f(x) for a in P for p in a for x in p]; faces=[]
    for r in range(R):
        for c in range(C):
            faces.append([r*C+c,r*C+(c+1)%C,((r+1)%R)*C+(c+1)%C,((r+1)%R)*C+c])
    o=f'/** {doc} */\nexport const {nome}_VERTICES: number[] = [\n'
    for i in range(0,len(v),24): o+='  '+', '.join(v[i:i+24])+',\n'
    o+=f'];\n\nexport const {nome}_FACES: number[][] = [\n'
    for i in range(0,len(faces),10): o+='  '+', '.join('['+', '.join(map(str,q))+']' for q in faces[i:i+10])+',\n'
    return o+'];\n'
# ---------- cuba de apoio: medida de desenho 400 x 400 x 140, parede de 9 ----------
A=140.0; e=9.0; zF=16.0; RALO=22.0
# parede quase em pé, como nas cubas de apoio de borda fina à venda (Deca Slim)
fora=[(0,.70,0),(5,.775,0),(14,.85,0),(34,.925,0),(70,.968,0),(108,.988,0),(A-7,1,0),(A-2.2,1,1.0),(A,1,4.5)]
dentro=[(A-2.2,1,8.0),(A-9,1,9.4),(98,.985,9),(62,.955,8.6),(38,.90,6),(24,.755,0),(17.5,.49,0)]
fR=[(0,.835,0),(6,.885,0),(16,.92,0),(36,.955,0),(70,.978,0),(108,.991,0),(A-7,1,0),(A-2.2,1,1.0),(A,1,4.5)]
dR=[(A-2.2,1,8.0),(A-9,1,9.4),(98,.987,9),(62,.968,8.6),(38,.925,6),(24,.82,0),(17.5,.57,0)]
def oval(h):  # h = meia medida
    n=16; return [(h*math.cos(2*math.pi*k/n),h*math.sin(2*math.pi*k/n)) for k in range(n)]
def ret(h,raio):
    s=h-raio; pts=[]
    for q in range(4):
        a0=q*math.pi/2; loc=[(h,0),(h,s*.62)]+[(s+raio*math.cos(t),s+raio*math.sin(t)) for t in (math.radians(8),math.radians(45),math.radians(82))]+[(s*.62,h)]
        pts+=[(x*math.cos(a0)-y*math.sin(a0),x*math.sin(a0)+y*math.cos(a0)) for x,y in loc]
    return pts
def furo(n,ang): return [(RALO*math.cos(a),RALO*math.sin(a)) for a in ang]
def cuba(fo,de,cont):
    T=[]
    base=cont(200.0); ang=[math.atan2(y,x) for x,y in base]
    for z,f,r in fo+de: T.append([(x/400+.5,y/400+.5,z/A) for x,y in cont(200*f-r)])
    for z,k in ((zF,1.35),(zF-3.5,1.0),(3.5,1.0),(0,1.5)): T.append([(RALO*k*math.cos(a)/400+.5,RALO*k*math.sin(a)/400+.5,z/A) for a in ang])
    T.append([(x/400+.5,y/400+.5,0) for x,y in cont(200*fo[0][1]*.62)])
    return ajustar(T)
o=cuba(fora,dentro,oval); r=cuba(fR,dR,lambda h:ret(h,max(26.0,68-(200-h)*1.0)))
# ---------- bidê: medida de desenho 370 x 560 x 390 ----------
OVO=[(1,.46),(.957,.7767),(.8249,.9054),(.5865,.9768),(0,1),(-.5865,.9768),(-.8249,.9054),(-.957,.7767),(-1,.46),(-.929,.2718),(-.7244,.1268),(-.4092,.0327),(0,0),(.4092,.0327),(.7244,.1268),(.929,.2718)]
Lb,Pb,Ab=370.0,560.0,390.0
lb=[(.012,.66,.235,.97,0),(.07,.638,.244,.969,0),(.2,.60,.262,.965,0),(.36,.612,.25,.9655,0),(.5,.69,.198,.970,0),(.64,.82,.115,.98,0),(.78,.93,.043,.991,0),(.9,.988,.006,.999,0),(1-13/Ab,1,0,1,0),(1-3.6/Ab,1,0,1,4),(1,1,0,1,13)]
cb=[(1,.89,.046,.90,0),(1,.79,.073,.727,0),(1-3.6/Ab,.757,.097,.703,0),(1-14/Ab,.745,.104,.698,0),(.88,.73,.114,.690,0),(.75,.672,.152,.668,0),(.67,.575,.21,.633,0),(.625,.44,.28,.587,0),(.607,.29,.35,.542,0)]
def ovo(w,v0,v1,rec): return [((Lb/2*w-rec)*u+Lb/2,Pb*v0+rec+(Pb*(v1-v0)-2*rec)*v) for u,v in OVO]
T=[[(x/Lb,y/Pb,z) for x,y in ovo(w,a,b,q)] for z,w,a,b,q in lb+cb]
cy=.45*Pb; ang=[math.atan2(y-cy,x-Lb/2) for x,y in ovo(.29,.35,.542,0)]
for z,k in ((.6,28),(.59,21),(.4,21),(.06,21),(0,34)): T.append([((Lb/2+k*math.cos(a))/Lb,(cy+k*math.sin(a))/Pb,z) for a in ang])
T.append([(x/Lb,y/Pb,0) for x,y in ovo(.40,.33,.80,0)]); T.append([(x/Lb,y/Pb,0) for x,y in ovo(.60,.255,.945,0)])
b=ajustar(T)
txt="""/*
 * Malhas de controle da louça da cuba de apoio e do bidê (dado fixo, em frações de L, P e A): anéis que sobem por fora, viram na
 * borda, descem por dentro e fecham pelo furo do ralo. Desenho próprio; abrem e editam no criador como malha editável, e o motor
 * só arredonda com `subdivisao`, sem recorte.
 */

"""
txt+='\n'.join([saida('CUBA_OVAL','Cuba de apoio redonda ou oval: 16 vértices por anel.',o),saida('CUBA_RET','Cuba de apoio quadrada ou retangular: 24 vértices por anel.',r),saida('BIDE','Bidê: 16 vértices por anel.',b)])
open(sys.argv[1]+'/loucasMalha.ts','w').write(txt); print(len(o)*16,len(r)*24,len(b)*16)
