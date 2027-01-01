import { M, N } from './lib.mts';
// PROTÓTIPO: relações guardadas à parte; planos "f_*" são DERIVADOS e refeitos a cada compilação. Usa só funções atuais.
export const IX={x:0,y:1,z:2} as const; type Ex='x'|'y'|'z'; type Lado='min'|'max';
export const ext=(p:any,e:Ex)=>{ if(p.eixo===e) return p.espessura; const pl=p.eixo==='x'?['y','z']:p.eixo==='y'?['x','z']:['x','y']; return p.tamanho[pl.indexOf(e)]; };
export const setExt=(p:any,e:Ex,v:string)=>{ if(p.eixo===e){p.espessura=v;return;} const pl=p.eixo==='x'?['y','z']:p.eixo==='y'?['x','z']:['x','y']; p.tamanho[pl.indexOf(e)]=v; };
export type Ref={peca:string,lado:Lado}|{expr:string};
export type Rel={tipo:'encosta',peca:string,eixo:Ex,lado:Lado,em:Ref,folga?:string}
 |{tipo:'estica',peca:string,eixo:Ex,de:Ref,ate:Ref,folgaDe?:string,folgaAte?:string}
 |{tipo:'centra',peca:string,eixo:Ex,de:Ref,ate:Ref}
 |{tipo:'iguais',peca:string,eixo:Ex,de:Ref,ate:Ref,n:string}
 |{tipo:'espelho',peca:string,eixo:Ex,de:string,centro:string};
export function compilar(base:any,rels:Rel[]){ // devolve família nova só com planos + fórmulas
  const f=structuredClone(base); const P=new Map<string,any>(f.pecas.map((p:any)=>[p.id,p])); const usadas=new Map<string,[string,Ex,Lado]>(); const erros:string[]=[];
  const r=(x:Ref,e:Ex)=>{ if('expr' in x) return x.expr; const id=`f_${x.peca}_${e}${x.lado==='min'?0:1}`; usadas.set(id,[x.peca,e,x.lado]); return id; };
  for(const q of rels){ const p=P.get(q.peca); if(!p){erros.push('sem peça '+q.peca);continue;} const k=IX[q.eixo], t=ext(p,q.eixo);
    if(q.tipo==='encosta'){ const a=r(q.em,q.eixo), g=q.folga??'0'; p.origem[k]= q.lado==='min'?`${a} + (${g})`:`${a} - (${g}) - (${t})`; }
    if(q.tipo==='estica'){ const a=r(q.de,q.eixo), b=r(q.ate,q.eixo); p.origem[k]=`${a} + (${q.folgaDe??'0'})`; setExt(p,q.eixo,`${b} - (${q.folgaAte??'0'}) - ${a} - (${q.folgaDe??'0'})`); }
    if(q.tipo==='centra'){ const a=r(q.de,q.eixo), b=r(q.ate,q.eixo); p.origem[k]=`(${a} + ${b} - (${t})) / 2`; }
    if(q.tipo==='iguais'){ const a=r(q.de,q.eixo), b=r(q.ate,q.eixo); p.repetir=q.n; p.origem[k]=`${a} + i * (${b} - ${a} - n * (${t})) / (n + 1) + (i - 1) * (${t})`; }
    if(q.tipo==='espelho'){ const a=r({peca:q.de,lado:'max'},q.eixo); p.origem[k]=`2 * (${q.centro}) - ${a}`; }
  }
  // planos: cópia da fórmula FINAL da face (pode citar outro plano f_: cadeia)
  for(const [id,[pid,e,lado]] of usadas){ const p=P.get(pid); if(!p){erros.push(`face de peça apagada ${pid}`);continue;}
    const o=p.origem[IX[e]]; const err=M.adicionarPlano(f,{id,nome:id,eixo:e,posicao:lado==='min'?o:`(${o}) + (${ext(p,e)})`}); if(err) erros.push(`${id}: ${err}`); }
  return {f,erros,nPlanos:usadas.size};
}
export const mm=(v:number)=>Math.round(v*1e6)/1e3;
export function caixas(f:any,valores?:any){ const r=(N as any).resolverFamilia(f,valores?{valores}:{}); return {r,erros:r.erros,c:r.pecas.map((p:any)=>({id:p.id+(p.indice>1?'#'+p.indice:''),min:p.origem.map(mm),max:p.origem.map((o:number,i:number)=>mm(o+p.extensao[i]))}))}; }
export const contatos=(r:any)=>new Set((N as any).detectarContatos(r.pecas).map((c:any)=>`${r.pecas[c.baixo].id}#${r.pecas[c.baixo].indice}|${r.pecas[c.cima].id}#${r.pecas[c.cima].indice}|${c.eixo}`));
export const peca=(id:string,eixo:Ex,o:number[],e:number[],papel='travessa')=>{const pl=eixo==='x'?[1,2]:eixo==='y'?[0,2]:[0,1]; return {id,nome:id,papel,eixo,origem:o.map(String),tamanho:pl.map(i=>String(e[i])),espessura:String(e[IX[eixo]])}};
export const familia=(L:number,A:number,P:number,pecas:any[],extra:any={})=>({formato:'hestia-familia',versao:2,id:'t',nome:'t',categoria:'mobiliario',unidade:'mm',hospedagem:'nivel',origem:'canto',
  parametros:[['L',L],['A',A],['P',P]].map(([id,v])=>({id,nome:id,tipo:'comprimento',escopo:'instancia',padrao:v})),planos:[],pecas,aninhados:[],ferragens:[],tipos:[{id:'p',nome:'p',valores:{}}],tipoPadrao:'p',...extra});
