# Gera os dados estáticos da malha de controle do tanque (600 x 550 x 300), normalizados. Uso: malha_tanque.py saida.ts
import sys
L,P,A=600.,550.,300.
def ring(x0,x1,y0,y1,z,r,f=.17):
    w,h=x1-x0,y1-y0
    c=r*.29
    a=f; pts=[]
    pts+=[(x0+c,y0+c),(x0+w*a,y0),(x0+w*.5,y0),(x1-w*a,y0)]
    pts+=[(x1-c,y0+c),(x1,y0+h*a),(x1,y0+h*.5),(x1,y1-h*a)]
    pts+=[(x1-c,y1-c),(x1-w*a,y1),(x0+w*.5,y1),(x0+w*a,y1)]
    pts+=[(x0+c,y1-c),(x0,y1-h*a),(x0,y0+h*.5),(x0,y0+h*a)]
    return [(x,y,z) for x,y in pts]
def aba(r,x0,x1):
    # abas laterais até a parede, com vão no meio das costas para o ponto de água
    z=r[0][2]; r=list(r); r[7]=(x1,482,z); r[8]=(x1-2,548,z); r[9]=(x1-44,548,z); r[11]=(x0+44,548,z); r[12]=(x0+2,548,z); r[13]=(x0,482,z); return r
R=[ring(98,502,140,375,0,30),
   aba(ring(80,520,112,430,10,34),80,520),
   aba(ring(54,546,62,440,96,36),54,546),
   aba(ring(30,570,26,452,196,30),30,570),
   aba(ring(14,586,11,456,246,24,.12),14,586),
   ring(5,595,4,546,251,18,.10),
   ring(0,600,0,550,258,16,.10),
   ring(0,600,0,550,292,16,.10),
   ring(7,593,7,543,300,18,.10),
   ring(24,576,24,452,300,22,.11),
   ring(31,569,31,442,292,24,.12),
   ring(54,546,60,432,200,30,.15),
   ring(78,522,88,416,110,34),
   ring(106,494,124,392,46,34),
   ring(140,460,158,362,27,30)]
V=[];F=[]
for r in R: V+=r
N=16
for k in range(len(R)-1):
    for i in range(N):
        j=(i+1)%N; F.append([k*N+i,k*N+j,(k+1)*N+j,(k+1)*N+i])
def cap(k,z,up):
    # grade 5x5 com o anel k no contorno
    r=[k*N+i for i in range(N)]; g=[[None]*5 for _ in range(5)]
    for i in range(5): g[0][i]=r[i]
    for i in range(1,5): g[i][4]=r[4+i]
    for i in range(1,5): g[4][4-i]=r[8+i] if 8+i<N else r[0]
    for i in range(1,4): g[4-i][0]=r[12+i]
    for a in range(1,4):
        for b in range(1,4):
            p,q,s,t=V[g[a][0]],V[g[a][4]],V[g[0][b]],V[g[4][b]]
            g[a][b]=len(V); V.append((s[0]*(1-a/4)+t[0]*a/4,p[1]*(1-b/4)+q[1]*b/4,z if not(a==2 and b==2) else z))
    for a in range(4):
        for b in range(4):
            f=[g[a][b],g[a][b+1],g[a+1][b+1],g[a+1][b]]
            F.append(f if up else f[::-1])
cap(0,0,False); cap(len(R)-1,23,True)
q=lambda v:('%.4f'%v).rstrip('0').rstrip('.') or '0'
vs=[q(c/s) for p in V for c,s in zip(p,(L,P,A))]
def linhas(a,n): return ',\n'.join('  '+', '.join(a[i:i+n]) for i in range(0,len(a),n))
open(sys.argv[1],'w').write('''/*
 * Malha de controle da louça do tanque (cuba, borda e mesa da torneira), em dado pronto: vértices divididos por largura, profundidade
 * e altura, e faces de quatro lados. O motor a arredonda com `subdivisao`; no criador ela abre como malha editável. Desenho próprio.
 */
export const TANQUE_VERTICES: number[] = [
'''+linhas(vs,18)+',\n];\n\nexport const TANQUE_FACES: number[][] = [\n'+linhas(['['+', '.join(map(str,f))+']' for f in F],8)+',\n];\n')
print(len(V),len(F))
