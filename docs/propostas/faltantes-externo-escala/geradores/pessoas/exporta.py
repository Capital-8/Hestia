import pickle,numpy as np,hashlib
from base import CC
D='/home/user/s_gente/obra/packages/model/src/familia/biblioteca/'
ORD=['cabeca','cabelo','bracos','pernas','blusa','calca','tenis','sola','cadarco']; CASAS=dict(cabeca=4,bracos=4); SUB=dict(cabelo=2,pernas=2)
def junta(L):
    P=[];F=[];n=0
    for _,p,f,_v in L: P.append(p); F+=[[int(i)+n for i in q] for q in f]; n+=len(p)
    return np.vstack(P),F
faces={}; cont={}
def lin(tok,ind='  ',w=196):
    o=[];c=ind
    for t in tok:
        if len(c)+len(t)+2>w: o.append(c.rstrip()); c=ind
        c+=t+', '
    o.append(c.rstrip()); return '\n'.join(o)
num=lambda x,n:(f'{x:.{n}f}'.rstrip('0').rstrip('.') if '.' in f'{x:.{n}f}' else f'{x:.{n}f}').replace('-0','0') if abs(x)<.5*10**-n else f'{x:.{n}f}'.rstrip('0').rstrip('.')
def nome(h,k,F):
    if h not in faces: cont[k]=cont.get(k,0)+1; faces[h]=(f'F_{k.upper()}'+(f'_{cont[k]}' if cont[k]>1 else ''),F)
    return faces[h][0]
info={}
for fig,NOME in(('h','Homem'),('m','Mulher'),('c','Crianca')):
    pk={s:pickle.load(open(f'/tmp/g_{fig}{s}.pkl','rb')) for s in('','a')}; J={s:{k:junta(o[k]) for k in ORD if k in o} for s,o in pk.items()}
    # a cabeça e o cabelo são os mesmos nas duas poses: muda só a posição
    d=(J['a']['cabelo'][0]-J['']['cabelo'][0]); print(NOME,'desvio da cabeça',d.std(0).round(5)); d=d.mean(0); CX={}
    for k in('cabeca','cabelo'): J['a'][k]=(J[''][k][0]+d,J[''][k][1])
    for s in J:
        lo=np.full(3,9.);hi=-lo;nt=0
        for k,(P,F) in J[s].items():
            c=CC(F,len(P)); Q=c(P); lo=np.minimum(lo,Q.min(0)); hi=np.maximum(hi,Q.max(0)); nt+=2*len(c.F)*(4 if SUB.get(k)==2 else 1)
        CX[s]=(lo,hi-lo,nt)
    H=CX[''][1][2]; us=set(); corpo=''; cab={}
    for s,POSE in(('','PARADO'),('a','ANDANDO')):
        lo,t,nt=CX[s]; info[NOME,POSE]=(t/H,J[s],lo,H); print(NOME,POSE,(t*1000).round(),'frações',(t/H).round(4),'tri',nt)
        corpo+=f"export const {NOME.upper()}_{POSE}: FiguraEscala = {{\n  caixa: [{', '.join(num(x,4) for x in t/H)}],\n  partes: {{\n"
        for k in ORD:
            if k not in J[s]: continue
            P,F=J[s][k]; a=P.min(0); b=P.max(0)-a; pos=', '.join(num(x,5) for x in (a-lo)/H); tam=', '.join(num(x,5) for x in b/H)
            if k in('cabeca','cabelo'):
                if k not in cab: cab[k]=1; us.add(nome(hashlib.md5(str(F).encode()).hexdigest(),k,F)); f=faces[hashlib.md5(str(F).encode()).hexdigest()][0]; pre=f"/** {'Cabeça, pescoço e orelhas' if k=='cabeca' else 'Cabelo'}: a mesma malha nas duas poses. */\nconst {k.upper()}: MalhaFigura = {{\n  faces: {f},\n  vertices: [\n{lin([num(x,CASAS.get(k,3)) for x in ((P-a)/b).ravel()],'    ')}\n  ],\n}};\n\n"; cab[k]=pre
                corpo+=f"    {k}: {{ tamanho: [{tam}], posicao: [{pos}], malha: {k.upper()} }},\n"; continue
            f=nome(hashlib.md5(str(F).encode()).hexdigest(),k,F); us.add(f)
            corpo+=f"    {k}: {{\n      tamanho: [{tam}],\n      posicao: [{pos}],\n      malha: {{\n        faces: {f},\n        vertices: [\n{lin([num(x,CASAS.get(k,3)) for x in ((P-a)/b).ravel()],'          ')}\n        ],\n      }},\n    }},\n"
        corpo+='  },\n};\n\n'
    topo=f"import {{ {', '.join(sorted(us))} }} from './pessoasFaces.gerado.ts';\nimport type {{ FiguraEscala, MalhaFigura }} from './pessoasFaces.gerado.ts';\n\n/*\n * Gaiolas das figuras de escala ({NOME.lower().replace('crianca','criança')}), parada e andando: dado fixo, desenho próprio. Tamanho e posição de cada parte em\n * frações da altura da pessoa em pé; vértices em frações da caixa da parte. Abrem e editam no criador como malha editável.\n */\n\n"
    open(D+f'pessoas{NOME}.gerado.ts','w').write(topo+''.join(cab.values())+corpo.rstrip()+'\n')
s="/*\n * Faces das gaiolas das figuras de escala, repetidas entre as poses e entre homem, mulher e criança (dado fixo, desenho próprio).\n * Índices de vértice em sentido anti-horário visto de fora.\n */\n\nexport interface MalhaFigura {\n  vertices: number[];\n  faces: number[][];\n}\n\nexport type ParteFigura = 'cabeca' | 'cabelo' | 'bracos' | 'pernas' | 'blusa' | 'calca' | 'tenis' | 'sola' | 'cadarco';\n\n/** Figura pronta: caixa e partes em frações da altura da pessoa em pé. */\nexport interface FiguraEscala {\n  caixa: [number, number, number];\n  partes: Partial<Record<ParteFigura, { tamanho: [number, number, number]; posicao: [number, number, number]; malha: MalhaFigura }>>;\n}\n\n"
for n,F in faces.values(): s+=f"export const {n}: number[][] = [\n{lin(['['+', '.join(map(str,f))+']' for f in F])}\n];\n\n"
open(D+'pessoasFaces.gerado.ts','w').write(s.rstrip()+'\n'); print([n for n,_ in faces.values()]); pickle.dump(info,open('/tmp/info.pkl','wb'))
