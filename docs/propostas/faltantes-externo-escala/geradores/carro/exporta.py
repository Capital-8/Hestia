"""grava packages/model/src/familia/biblioteca/carrosMalha.gerado.ts a partir dos três carros"""
import importlib, numpy as np
from pecas import *
DEST='./packages/model/src/familia/biblioteca/carrosMalha.gerado.ts'
MAT={'cor':'cor','':'','preto':'comp_preto_fosco','preto_v':'comp_alavanca_preta','vidro':'comp_vidro_automotivo','plast':'comp_alavanca_cinza','lente':'comp_placa_branco','led':'comp_lampada_acesa_6500','verm':'comp_alavanca_vermelho_escuro','espelho':'comp_cromado','grafite':'comp_grafite','prata':'comp_aluminio'}
n1=lambda v,k:(f'{v:.{k}f}'.rstrip('0').rstrip('.') if abs(v)>.5*10**-k else '0')
def gaiola_ts(P,F,cr,sub,mt=None,viva=99):
    lo=P.min(0); d=P.max(0)-lo; d=np.maximum(d,.5); N=(P-lo)/d
    t=f"caixa: [{', '.join(n1(v,1) for v in [*lo,*d])}], subdivisao: {sub},\n      vertices: [{', '.join(n1(v,4) for p in N for v in p)}],\n      faces: [{', '.join('['+', '.join(map(str,f))+']' for f in F)}]"
    if cr:
        it=cr.items() if isinstance(cr,dict) else [(e,viva) for e in cr]
        t+=",\n      vincos: { "+', '.join(f"'{a}-{b}': {w}" for (a,b),w in sorted(it))+' }'
    if mt and any(mt):
        nomes=sorted(set(mt)); t+=f",\n      cores: [{', '.join(repr(MAT[m]) for m in nomes)}], corDaFace: [{', '.join(str(nomes.index(m)) for m in mt)}]"
    return '{ '+t+' }'
def casco(p):
    p=sorted(set((round(float(a),1),round(float(b),1)) for a,b in p))
    def m(q):
        r=[]
        for c in q:
            while len(r)>1 and (r[-1][0]-r[-2][0])*(c[1]-r[-2][1])-(r[-1][1]-r[-2][1])*(c[0]-r[-2][0])<=0: r.pop()
            r.append(c)
        return r
    return m(p)[:-1]+m(p[::-1])[:-1]
def fecho(p,tol):
    return [q[:2] for q in laco([np.array([a,b,0.]) for a,b in p],tol)]
def planta(V,o):
    """projeção em planta: contorno da lata e linhas que aparecem de cima"""
    l=[dict(f=True,par=False,p=fecho(casco(V[:,:2]),2.5),c=True)]
    for i in o:
        if i['t']=='malha' and i['id']=='retrovisor': l.append(dict(f=True,par=True,p=fecho(casco(limite(i['m'],1)[0][:,:2]),2)))
        if i['t'] in('linha','tubo') and (i['id'] in('capo','trilho') or i['id'].startswith(('borracha','malas','tampa','portaMalas'))):
            if i['id'].startswith('tampa') and np.ptp([q[1] for q in i['p']])<60: continue
            q=[np.array([a[0],a[1],0.]) for a in i['p']]
            l.append(dict(f=bool(i.get('fecha')),par=i['par'],p=fecho([a[:2] for a in q],3) if i.get('fecha') else [a[:2] for a in simplifica(q,3)]))
    return l
def exporta():
    s="""/*
 * GERADO (não editar à mão): carrocerias e peças dos carros, desenhadas para o Hestia a partir das medidas descritas em `carros.ts`.
 * A carroceria é uma gaiola de controle (`malhaEditavel`) cujas linhas seguem janelas, colunas e arcos das rodas. Medidas em mm, com
 * x contado do eixo do carro, y a partir do para-choque da frente e z do chão.
 */
export interface GaiolaCarro {
  /** x0, y0, z0, dx, dy, dz. */
  caixa: [number, number, number, number, number, number];
  subdivisao: number;
  vertices: number[];
  faces: number[][];
  vincos?: Record<string, number>;
  cores?: string[];
  corDaFace?: number[];
}
export interface PecaCarro { id: string; nome: string; material: string; par: boolean; gaiola: GaiolaCarro }
export interface LinhaCarro { id: string; nome: string; material: string; d: number; par: boolean; fechada: boolean; pontos: [number, number, number][] }
export interface DiscoCarro { id: string; nome: string; raio: number; em: [number, number, number] }
export interface PlacaCarro { id: string; nome: string; lado: 1 | -1; z: number; y: [number, number] }
export interface DadosCarro { carroceria: GaiolaCarro; pecas: PecaCarro[]; linhas: LinhaCarro[]; discos: DiscoCarro[]; placas: PlacaCarro[]; planta: TracoCarro[] }
/** Traço do símbolo de planta (o primeiro é o contorno da lata). */
export interface TracoCarro { fechado: boolean; par: boolean; pontos: [number, number][] }

export type NomeCarro = 'compacto' | 'seda' | 'utilitario';

export const MALHAS_CARRO: Readonly<Record<NomeCarro, DadosCarro>> = {
"""
    P3=lambda p:'['+', '.join(n1(v,1) for v in p)+']'
    for nome in('compacto','seda','utilitario'):
        try: m=importlib.import_module(nome)
        except ModuleNotFoundError: m=importlib.import_module('compacto')
        g,V,F2,m2=m.monta(m.C); o=acabamento(Casca(V,F2),V,F2,m2,m.E_); Q,F,cr,mt=g
        s+=f"  {nome}: {{\n    carroceria: {gaiola_ts(Q,F,cr,2,mt)},\n    pecas: [\n"
        for i in o:
            if i['t']=='malha': s+=f"      {{ id: '{i['id']}', nome: '{i['nome']}', material: '{MAT[i['mat']]}', par: {str(bool(i['par'])).lower()}, gaiola: {gaiola_ts(*i['m'],i['sub'])} }},\n"
        s+="    ],\n    linhas: [\n"; ids={}
        for i in o:
            if i['t'] in('linha','tubo'):
                p=i['p']; assert 2<=len(p)<=62,(i['id'],len(p)); k=ids.get(i['id'],0); ids[i['id']]=k+1; id=i['id']+(str(k+1) if k else '')
                s+=f"      {{ id: '{id}', nome: '{i['nome']}', material: '{MAT[i['mat']]}', d: {i['d']}, par: {str(bool(i['par'])).lower()}, fechada: {str(bool(i.get('fecha'))).lower()}, pontos: [{', '.join(P3(q) for q in p)}] }},\n"
        s+="    ],\n    discos: ["+', '.join(f"{{ id: '{i['id']}', nome: '{i['nome']}', raio: {i['r']}, em: {P3(i['p'])} }}" for i in o if i['t']=='lente')+"],\n"
        s+="    placas: ["+', '.join(f"{{ id: '{i['id']}', nome: '{i['nome']}', lado: {i['lado']}, z: {i['z']}, y: [{n1(i['y'][0],1)}, {n1(i['y'][1],1)}] }}" for i in o if i['t']=='placa')+"],\n    planta: [\n"+''.join(f"      {{ fechado: {str(t['f']).lower()}, par: {str(bool(t['par'])).lower()}, pontos: [{', '.join(f'[{round(a)}, {round(b)}]' for a,b in t['p'])}] }},\n" for t in planta(V,o))+"    ],\n  },\n"
    s+='};\n'; open(DEST,'w').write(s); print(len(s)//1024,'KB')
if __name__=='__main__': exporta()
