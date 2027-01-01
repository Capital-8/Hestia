import sys,numpy as np; sys.path.insert(0,'/home/user/s_moto/gerador')
from gaiola import *
from math import sin,cos,radians as R
T=[]
class n1:
    def __enter__(s): NIVEL[0]=1
    def __exit__(s,*a): NIVEL[0]=2
add=lambda n,m,s=None,mats=None:T.append(gravar(n,m,s or NIVEL[0],mats))
# TANQUE: estação (y, topo, fundo, meia-largura, altura relativa da maior largura, recuo do joelho embaixo)
def anel(y,zt,zb,w,f=.5,ombro=.9,pe=.86,cant=.6):
    h=zt-zb; return [(0,y,zt),(w*cant,y,zt-h*.06),(w*ombro,y,zt-h*.25),(w,y,zb+h*f),(w*pe,y,zb+h*.16),(w*.5,y,zb),(0,y,zb)]
tq=[anel(666,846,780,66,.5),anel(690,878,756,108,.5),anel(760,921,735,138,.5),anel(850,950,722,148,.52),anel(940,952,712,146,.54),anel(1020,922,704,128,.56,.9,.8),anel(1085,868,700,108,.55,.9,.84),anel(1128,812,702,92,.5),anel(1146,776,714,74,.5)]
add('tanque',loft(tq,passos=8))
# BANCO em dois níveis: topo abaulado, costura lateral viva
def ban(y,zt,zb,w,c=10):
    h=zt-zb; return [(0,y,zt),(w*.6,y,zt-c*.4),(w*.93,y,zt-c-h*.12),(w,y,zb+h*.45),(w*.95,y,zb+4),(0,y,zb)]
bc=[ban(1094,802,712,60,6),ban(1108,808,698,84),ban(1180,801,694,100),ban(1260,795,702,122),ban(1350,804,720,135),ban(1430,830,740,133),ban(1492,868,757,124),ban(1535,888,768,118),ban(1620,899,790,110),ban(1710,907,815,98),ban(1775,909,838,82),ban(1795,897,850,70,6)]
with n1(): add('banco',loft(bc,vincos_linha=(4,),passos=8))
# RABETA
def rab(y,zt,zb,w,f=.5): 
    h=zt-zb; return [(0,y,zt),(w*.7,y,zt),(w*.97,y,zt-h*.14),(w,y,zb+h*f),(w*.8,y,zb+h*.12),(0,y,zb)]
rb=[rab(1398,728,694,112),rab(1420,746,684,128),rab(1500,774,680,140,.55),rab(1600,808,704,138,.55),rab(1700,838,744,124,.55),rab(1790,876,788,106,.55),rab(1860,906,822,86,.5),rab(1905,921,850,70,.5),rab(1912,917,856,62,.5)]
with n1(): add('rabeta',loft(rb,vincos_linha=(2,),passos=8),mats={k:'comp_preto_fosco' for k in [*range(70,80),*range(85,90)]})
# TAMPA LATERAL (lado esquerdo, x>0; a direita é espelho): vinco ao longo da linha do meio e cantos vivos
with n1(): add('tampaLateral',placa([[(98,1034,696),(108,1016,650),(110,1030,600),(104,1052,540)],[(110,1100,698),(128,1086,646),(130,1098,580),(116,1120,486)],[(116,1200,700),(136,1190,650),(135,1204,594),(118,1222,496)],[(119,1330,704),(133,1324,672),(131,1330,628),(117,1342,566)],[(113,1438,708),(120,1440,692),(119,1442,672),(110,1447,648)]],8,(-1,0,0),linhas=(1,),cantos=((0,0),(0,3),(4,0),(4,3),(1,3))),1,mats={2*(i*3):'cor' for i in range(4)})
# ALETA do tanque (carenagem pintada): quina viva na linha de cima e faixa de plástico escuro embaixo, na tomada de ar
with n1(): m=placa([[(84,562,800),(106,566,780),(108,578,758),(94,596,734)],[(120,650,838),(168,660,796),(164,676,738),(140,704,662)],[(146,750,846),(190,758,790),(186,772,722),(160,800,614)],[(148,850,814),(184,858,772),(180,866,726),(158,884,656)],[(140,946,774),(158,950,750),(155,955,730),(142,966,702)],[(120,1030,736),(127,1031,729),(126,1032,722),(120,1034,712)]],7,(-1,0,0),linhas=(1,),cantos=((0,0),(0,3),(5,0),(5,3)))
add('aleta',m,1,mats={2*(i*3+2):'comp_preto_fosco' for i in range(5)})
# CAIXA DO FAROL: escudo de cantos redondos, mais largo em cima, inclinado para trás
def far(y,zt,zb,w,g=1): 
    h=zt-zb; return [(0,y,zt+3*g),(w*.6,y,zt+1),(w*.93,y,zt-h*.12),(w,y,zb+h*.62),(w*.82,y,zb+h*.22),(w*.48,y,zb+h*.03),(0,y,zb)]
def incl(e,k): return [(x,y+(z-800)*k,z) for x,y,z in e]
K=.3
cx=[incl(far(362,876,728,92),K),incl(far(368,884,720,102),K),incl(far(416,892,722,108),K),incl(far(470,884,742,95),K),incl(far(506,866,770,68),K)]
add('caixaFarol',loft(cx,vincos_anel=(0,),passos=8))
with n1(): add('refletor',loft([incl(far(357,864,743,78),K),incl(far(368,868,738,84),K)],vincos_anel=(0,1),passos=4))
add('lente',loft([incl(far(342,852,760,58),K),incl(far(351,865,742,81),K),incl(far(364,869,737,86),K)],vincos_anel=(2,),passos=6),1)
# VISOR (escudo escuro) acima do farol, cobrindo a frente do painel
with n1(): add('visor',placa([[(0,398,892),(48,408,891),(88,432,884)],[(0,414,930),(50,426,929),(94,456,918)],[(0,440,976),(46,451,975),(86,480,962)],[(0,468,1012),(36,477,1010),(64,498,998)]],5,(0,.9,.3),simetrica=True))
# PAINEL
add('painel',loft([
 [(0,478,1012),(66,480,1010),(82,486,1003),(80,496,985),(58,502,974),(0,503,972)],
 [(0,510,1036),(70,511,1033),(90,516,1024),(88,530,1002),(64,540,986),(0,542,984)],
 [(0,566,1028),(68,567,1026),(86,569,1018),(84,575,1003),(62,580,992),(0,581,990)]],vincos_anel=(2,),passos=6))
# PARA-LAMA DIANTEIRO: arco em volta do pneu
yc,zc=309,308.5
def arco(a,r,w,q): 
    c,s=cos(R(a)),sin(R(a)); f=lambda rr:(yc-rr*c,zc+rr*s); return [(0,*f(r)),(w*.55,*f(r-3)),(w*.93,*f(r-q*.35)),(w,*f(r-q))]
pl=[arco(a,r,w,q) for a,r,w,q in [(45,340,26,8),(51,342,46,20),(62,343,57,34),(76,342,60,40),(94,341,62,44),(112,340,62,44),(132,339,61,42),(150,339,58,36),(166,341,50,26),(174,343,36,12)]]
with n1(): add('paralama',placa(pl,4,simetrica=True,passos=8,cantos=((0,0),(0,6),(9,0),(9,6))))
# PARA-LAMA TRASEIRO (suporte da placa): a ponta final é montada em y local
ps=[[(0,1410,664),(60,1410,660),(74,1412,636)],[(0,1500,682),(62,1500,678),(78,1502,654)],[(0,1620,698),(62,1620,694),(78,1620,672)],[(0,1740,738),(58,1742,735),(74,1746,716)],[(0,1830,716),(50,1828,713),(66,1822,698)],[(0,1900,650),(50,1897,648),(66,1888,638)],[(0,1950,588),(58,1948,587),(80,1940,580)],[(0,1996,530),(56,1995,530),(78,1990,528)]]
with n1(): add('suportePlaca',placa(ps,6,simetrica=True,passos=6))
# PISCA (gota) e PROTETOR TÉRMICO da ponteira, x local para fora
def gota(x,ry,rz): return [(x,ry*cos(R(a)),rz*sin(R(a))) for a in range(0,360,45)]
def tarugo(est):
    k=len(est[0]); pts=[p for e in est for p in e]; F=[]
    for i in range(len(est)-1):
        for j in range(k): F.append([i*k+j,i*k+(j+1)%k,(i+1)*k+(j+1)%k,(i+1)*k+j])
    for b,s in ((0,-1),((len(est)-1)*k,1)):
        q=[b+j for j in range(k)]; F+= [q[::-1]] if s<0 else [q]
    return fechar(pts,F,(),4)
with n1(): add('pisca',tarugo([gota(0,12,11),gota(10,18,14),gota(38,23,16),gota(62,15,11),gota(68,8,6)]))
with n1(): add('protetor',placa([[(-34,0,38),(-52,0,14),(-56,0,-14),(-46,0,-36)],[(-38,40,42),(-58,40,16),(-62,40,-17),(-51,40,-41)],[(-39,130,43),(-60,130,16),(-63,130,-17),(-52,130,-42)],[(-39,220,43),(-60,220,16),(-63,220,-17),(-52,220,-42)],[(-35,256,38),(-54,256,14),(-57,256,-15),(-46,256,-37)]],4,(1,0,0)))
# ESPELHO (casca direita, x local a partir do centro da haste)
def esp(w,h,y): return [(0,y,h),(w*.66,y,h*.95),(w*.98,y,h*.55),(w,y,-h*.1),(w*.72,y,-h*.85),(0,y,-h)]
with n1(): add('espelho',loft([esp(28,16,-24),esp(52,31,-14),esp(66,41,2),esp(66,41,8)],vincos_anel=(3,),passos=6),mats={35+k:'comp_espelho' for k in range(5)})
# LANTERNA
add('lanterna',loft([[(0,1900,917),(42,1900,915),(58,1898,905),(58,1893,884),(44,1888,868),(0,1888,866)],[(0,1926,913),(40,1925,911),(53,1921,902),(53,1913,883),(40,1906,870),(0,1906,868)],[(0,1938,905),(32,1936,903),(42,1931,896),(42,1923,884),(31,1917,875),(0,1917,873)]],passos=5))
# ───────── SCOOTER 125 ─────────
def cr(p0,p1,p2,p3,t): return .5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t*t+(-p0+3*p1-3*p2+p3)*t**3)
def sobre(G,uv,off):
    """grade de pontos sobre a superfície que passa por G (simétrica em x), afastada `off` mm para fora"""
    A=np.array([[(-p[0],p[1],p[2]) for p in l[:0:-1]]+list(l) for l in G],float); n,k=A.shape[:2]; c=k//2
    def S(u,v):
        v+=c; i=min(max(int(u),0),n-2); j=min(max(int(v),0),k-2); I=lambda q,t:min(max(q,0),t-1)
        L=[cr(*[A[I(i+a,n),I(j+b,k)] for b in (-1,0,1,2)],v-j) for a in (-1,0,1,2)]; return cr(*L,u-i)
    o=[]
    for l in uv:
        q=[]
        for u,v in l:
            e=.02; N=np.cross(S(u+e,v)-S(u-e,v),S(u,v+e)-S(u,v-e)); N/=np.linalg.norm(N); N=N if N[1]<0 or (abs(N[1])<1e-6 and N[2]>0) else -N; q.append(tuple(S(u,v)+N*off))
        o.append(q)
    return o
# ESCUDO frontal pintado: do topo, na coluna, ao bico acima do para-lama
with n1():
    add('sEscudo',placa(ESC:=[
     [(0,520,918),(58,524,916),(108,540,908),(138,578,892)],
     [(0,420,868),(70,428,866),(134,466,856),(166,540,842)],
     [(0,322,792),(80,332,790),(156,398,780),(188,502,768)],
     [(0,246,706),(84,258,704),(168,340,696),(204,468,690)],
     [(0,208,632),(78,220,628),(160,310,622),(206,452,622)],
     [(0,206,606),(72,217,600),(146,304,588),(200,448,586)]],6,simetrica=True,cantos=((0,0),(0,6),(5,0),(5,6)),passos=7))
    # ABA lateral do escudo (perna): desce do bico até o piso
    add('sAba',placa([
     [(80,226,600),(146,300,592),(188,390,588),(204,458,586)],
     [(104,262,540),(158,332,520),(192,406,508),(205,462,504)],
     [(116,312,450),(164,368,430),(192,424,418),(202,468,414)],
     [(118,372,352),(160,402,338),(184,438,330),(192,472,328)],
     [(116,392,300),(154,414,290),(176,442,284),(184,470,282)]],6,cantos=((0,0),(0,3),(4,0),(4,3))))
    # INTERNO do escudo, virado para quem pilota
    add('sInterno',placa([
     [(0,626,894),(50,624,894),(100,612,892),(136,584,888)],
     [(0,598,770),(80,592,770),(150,560,768),(187,496,766)],
     [(0,572,622),(90,566,622),(170,532,620),(204,444,620)],
     [(0,552,468),(90,548,468),(166,518,470),(202,454,478)],
     [(0,530,330),(86,528,330),(156,508,332),(189,460,336)]],6,simetrica=True,passos=7))
def sec(y,zt,zb,w,f=.55,o=.9,p=.9):
    h=zt-zb; return [(0,y,zt),(w*.62,y,zt),(w*o,y,zt-h*.1),(w,y,zb+h*f),(w*p,y,zb+h*.12),(0,y,zb)]
# PISO: assoalho com a saia lateral
ps=[sec(384,306,248,160,.5),sec(408,330,236,190,.5),sec(560,334,224,186,.5),sec(720,338,224,170,.5),sec(840,342,230,158,.5),sec(900,346,250,146,.5)]
with n1(): add('sPiso',loft(ps,vincos_linha=(2,),passos=6),mats={**{4+10*i+k:'cor' for i in range(5) for k in (2,3)}} and {10*i+k:'cor' for i in range(5) for k in (4,5,6,7)})
# CORPO traseiro: do painel sob o banco até a ponta da rabeta, com o fundo subindo para liberar a roda
cp=[sec(846,604,372,104,.4),sec(852,618,362,124,.4),sec(930,640,346,146,.42),sec(1060,660,360,160,.42),sec(1200,690,414,164,.42),sec(1340,728,490,161,.4),sec(1480,762,566,150,.38),sec(1610,792,630,130,.4),sec(1710,812,686,104,.45),sec(1765,820,722,80,.5),sec(1772,816,734,70,.5)]
add('sCorpo',loft(cp,vincos_linha=(2,3),passos=7),mats={k:'comp_preto_fosco' for k in [*range(0,10),*[10*q+w for q in range(1,7) for w in (6,7,8,9)],*range(100,110)]})
# BANCO
bs=[ban(832,712,632,86,6),ban(846,742,620,108),ban(900,764,616,126),ban(1000,768,634,140),ban(1110,772,656,142),ban(1210,788,684,134),ban(1290,818,706,126),ban(1350,836,722,120),ban(1480,850,752,110),ban(1590,856,780,92),ban(1650,852,796,72),ban(1664,842,806,58,6)]
with n1(): add('sBanco',loft(bs,vincos_linha=(4,),passos=8))
# CARENAGEM DO GUIDÃO
def cg(y,zt,zb,w): 
    h=zt-zb; return [(0,y,zt),(w*.55,y,zt-h*.05),(w*.9,y,zt-h*.28),(w,y,zb+h*.48),(w*.8,y,zb+h*.12),(0,y,zb)]
gs=[cg(494,1012,956,64),cg(512,1046,944,96),cg(556,1098,932,132),cg(604,1110,930,146),cg(642,1076,940,134),cg(654,1052,954,112)]
with n1(): add('sGuidao',loft(gs,vincos_anel=(4,),vincos_linha=(2,),passos=6),mats={k:'comp_preto_fosco' for k in [0,1,2,3,10,11,12,13,20,21,22,23,*range(30,60)]})
# PESCOÇO da coluna (pintado), inclinado com o garfo
def pc(z,y,w,d): return [(0,y-d,z),(w*.7,y-d*.8,z),(w,y,z),(w*.75,y+d*.8,z),(0,y+d,z)]
with n1(): add('sPescoco',loft([pc(860,600,58,54),pc(880,600,62,58),pc(925,604,64,56),pc(960,606,66,52)],passos=4))
# PARA-LAMA dianteiro curto
yc,zc=233.5,233.5
pf=[arco(a,r,w,q) for a,r,w,q in [(36,258,30,10),(43,262,50,24),(60,264,62,40),(80,264,66,52),(102,263,66,54),(122,260,62,46),(132,258,50,30)]]
with n1(): add('sParalama',placa(pf,4,simetrica=True,passos=7,cantos=((0,0),(0,6),(6,0),(6,6))))
# FAROL no bico e SETAS, assentados na superfície do escudo: moldura escura, refletor e lente
fv=[[(2.25,0),(2.2,.55),(2.05,1.12)],[(2.9,0),(2.88,.62),(2.7,1.32)],[(3.5,0),(3.48,.62),(3.35,1.25)],[(4.05,0),(4.02,.45),(3.95,.9)]]
md=[[(2.05,0),(2.0,.6),(1.8,1.25)],[(2.9,0),(2.88,.75),(2.7,1.5)],[(3.5,0),(3.48,.75),(3.4,1.42)],[(4.25,0),(4.22,.5),(4.15,1.0)]]
cf=((0,0),(0,4),(3,0),(3,4))
with n1():
    add('sMoldura',placa(sobre(ESC,md,3),8,simetrica=True,passos=6,cantos=cf))
    add('sFarol',placa(sobre(ESC,fv,7),5,simetrica=True,passos=6,cantos=cf))
    add('sSeta',placa(sobre(ESC,[[(1.25,2.0),(1.3,2.2),(1.45,2.4)],[(1.75,1.72),(1.85,2.02),(2.0,2.32)],[(2.3,1.62),(2.38,1.85),(2.5,2.08)]],5),9,passos=4,cantos=((0,0),(0,2),(2,0),(2,2))))
# LANTERNA traseira em volta da ponta
with n1(): add('sLanterna',loft([sec(1672,786,704,119,.5,.97,.97),sec(1744,797,724,99,.5,.97,.97),sec(1782,798,738,79,.5,.97,.97),sec(1793,790,746,62,.5,.95,.95)],passos=5))
# RABICHO da placa
pr=[[(0,1400,520),(60,1400,516),(78,1402,496)],[(0,1520,600),(62,1520,596),(80,1522,574)],[(0,1640,648),(60,1640,644),(76,1642,624)],[(0,1712,622),(52,1710,619),(68,1704,606)],[(0,1758,548),(54,1756,546),(72,1748,540)],[(0,1800,458),(58,1799,457),(80,1792,452)]]
with n1(): add('sRabicho',placa(pr,6,simetrica=True,passos=6))
cab='''/*
 * GERADO (não editar à mão): gaiolas de controle da moto, desenhadas para o Hestia a partir das medidas e proporções descritas em
 * `moto.ts`. Cada uma vira `malhaEditavel`: `caixa` = x0, y0, z0, dx, dy, dz em mm, com x contado do eixo da moto.
 */
export interface GaiolaMoto {
  caixa: [number, number, number, number, number, number];
  subdivisao: number;
  vertices: number[];
  faces: number[][];
  materiais?: string[];
  vincos?: Record<string, number>;
}

export type NomeGaiolaMoto = '''
import re
nomes=[re.match(r'\s*(\w+):',t).group(1) for t in T]
open('/home/user/s_moto/obra/packages/model/src/familia/biblioteca/motoMalhas.gerado.ts','w').write(cab+' | '.join(f"'{n}'" for n in nomes)+';\n\nexport const MALHAS_MOTO: Readonly<Record<NomeGaiolaMoto, GaiolaMoto>> = {\n'+''.join(T)+'};\n')
