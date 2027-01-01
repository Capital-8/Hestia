import * as M from '../../../../../packages/model/src/index.ts';
import * as N from '../../../../../packages/engine/src/index.ts';
const U=new URL('../../../../../apps/web/src/ui/familia/',import.meta.url).pathname;
export const {useFamilia,resolucaoCorrente}=await import(U+'familiaStore.ts');
export const C=await import(U+'familiaCorpo.ts');
export const {executarPeca}=await import(U+'familiaPecaAviso.ts');
export const {excluirPecaDoEditor}=await import(U+'familiaExclusao.ts');
export const {pontoDePartida}=await import(U+'criadorMoveis.ts');
export const E=await import(U+'malhaEditorEstado.ts');
export {M,N};
export const mm=(v:number)=>Math.round(v*1e4)/10;
// contador por etapa
export const conta:Record<string,[number,number,number]>={}; let et='';
export const falhas:string[]=[];
export const etapa=(n:string)=>{et=n; conta[n]??=[0,0,0];};
export const c=(n=1)=>{conta[et]![0]+=n;};
export const num=(t:string)=>/^-?[\d.]+$/.test(t.trim());
export const k=(t:string)=>{conta[et]![num(t)?1:2]++; return t;};
export const ok=(r:any,o='')=>{ if(r!==null&&r!==undefined){falhas.push(`${et} ${o}: ${r}`);} return r;};
export const fam=()=>useFamilia.getState().familia();
export const ult=()=>C.useCorpoSel.getState().id as string;
const corpo=(id=ult())=>fam().corpos.find((x:any)=>x.id===id);
export const S={
  novo(t:string){c();ok(C.criarCorpoNoEditor(t),'novo '+t);return ult();},
  sel(id:string){c();C.selecionarCorpo(id);},
  ed(p:any,o:string){return ok(C.executarCorpo('e',(f:any)=>M.editarCorpo(f,ult(),p)),o);},
  forma(campo:string,t:string){k(t);S.ed({forma:C.comCampo(corpo().forma,campo,t)},campo);},
  perfilTipo(t:string,l?:any){c();ok(C.executarCorpo('e',(f:any)=>M.definirPerfil(f,ult(),C.criarPerfilPadrao(t),l)),'perfil');},
  perfil(campo:string,t:string,l?:'A'|'B'){k(t);const fo=corpo().forma;const p=l==='A'?fo.perfilA:l==='B'?fo.perfilB:fo.perfil;ok(C.executarCorpo('e',(f:any)=>M.definirPerfil(f,ult(),C.comCampo(p,campo,t),l)),campo);},
  pontos(t:string){k(/[a-zA-Z]/.test(t)?t:'1');const p=C.textoParaPontos(t);if(typeof p==='string')return ok(p);const fo=corpo().forma;ok(C.executarCorpo('e',(f:any)=>M.definirPerfil(f,ult(),{...fo.perfil,tipo:'poligono',pontos:p})),'pontos');},
  orig(...v:(string|null)[]){v.forEach((t,i)=>{if(t!==null){k(t);S.ed({quadro:C.quadroComEixo(corpo().quadro,'origem',i,t)},'origem');}});},
  rot(...v:(string|null)[]){v.forEach((t,i)=>{if(t!==null){k(t);S.ed({quadro:C.quadroComEixo(corpo().quadro,'rotacao',i,t)},'rot');}});},
  repetir(t:string){k(t);S.ed({repetir:t},'repetir');},
  // só conta célula que muda
  caminho(pts:string[][],raios:string[]=[]){const cam=()=>corpo().forma.caminho;
    while(cam().pontos.length<pts.length){c();ok(C.executarCorpo('e',(f:any)=>M.adicionarPontoCaminho(f,ult(),C.pontoDeslocado(cam().pontos.at(-1)))),'add');}
    while(cam().pontos.length>pts.length){c();ok(C.executarCorpo('e',(f:any)=>M.removerPontoCaminho(f,ult(),1)),'rem');}
    pts.forEach((p,i)=>p.forEach((t,e)=>{if(cam().pontos[i][e]!==t){k(t);ok(C.executarCorpo('e',(f:any)=>M.moverPontoCaminho(f,ult(),i,C.pontoComEixo(cam().pontos[i],e,t))),`pt${i}.${e}`);}}));
    raios.forEach((r,i)=>{if((cam().raios?.[i]??'0')!==r){k(r);ok(C.executarCorpo('e',(f:any)=>M.definirRaio(f,ult(),i+1,r)),'raio');}});},
  mat(id:string){c();S.ed({material:id},'mat');},
  veio(){c();},
  espelho(alvo:any,eixo:any,pos?:string){c(eixo==='x'?1:2);ok(executarPeca('e',(f:any)=>M.ativarEspelho(f,alvo,eixo)),'espelho');if(pos){k(pos);const it=item(alvo);ok(executarPeca('e',(f:any)=>M.definirEspelho(f,alvo,{...it.espelho,posicao:pos})),'espelho pos');}},
  circular(alvo:any,q:string,ang:string|null,cx:string,cy:string){c(2);ok(executarPeca('e',(f:any)=>M.adicionarMatriz(f,alvo,'circular')),'matriz');const m0=item(alvo).matriz;k(q);if(ang)k(ang);k(cx);k(cy);ok(executarPeca('e',(f:any)=>M.definirMatriz(f,alvo,{...m0,quantidade:q,...(ang?{angulo:ang}:{}),centro:[cx,cy,'0']})),'matriz');},
  peca(p:{nome:string,papel:string,eixo:string,a:string,b:string,esp:string,o:string[]}){ c(1+1+1); // + , papel, criar
    const ep=(M as any); const pad:any={lateral:'x',fundo:'y',tampo:'z',painel:'z',travessa:'z',bloco:'z'};
    if(pad[p.papel]!==p.eixo)c(); const df:any={x:['P','A'],y:['L','A'],z:['L','P']}[p.eixo as 'x'];if(p.a!==df[0])k(p.a);if(p.b!==df[1])k(p.b);if(p.esp!=='18')k(p.esp);p.o.forEach(t=>{if(t!=='0')k(t);});
    const id=p.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'_');
    ok(executarPeca('e',(f:any)=>M.adicionarPeca(f,{id,nome:p.nome,papel:p.papel,eixo:p.eixo,origem:p.o,tamanho:[p.a,p.b],espessura:p.esp} as any)),'peca '+p.nome);
    useFamilia.getState().selecionarPeca(id);return id;},
  curva(id:string,r:string,a:string,l:string){c();k(r);k(a);ok(executarPeca('e',(f:any)=>{f.pecas.find((x:any)=>x.id===id).curva={raio:r,angulo:a,largura:l};return null;}),'curva');},
  quandoP(id:string,t:string){k(t);ok(executarPeca('e',(f:any)=>M.escreverCampo(f,id,'quando' as any,t)),'quando');},
  param(id:string,tipo:string,val:string){c(tipo==='comprimento'?2:3);k(val);const formula=!num(val);ok(executarPeca('e',(f:any)=>M.adicionarParametro(f,{id,nome:id,tipo,escopo:'instancia',padrao:formula?0:Number(val),...(formula?{formula:val}:{})} as any)),'param '+id);},
};
const item=(a:any)=>a.tipo==='peca'?fam().pecas.find((x:any)=>x.id===a.id):fam().corpos.find((x:any)=>x.id===a.id);
const {copiaParaTipo}=await import(U+'criadorMoveis.ts');
export function comecar(L:number,A:number,P:number,o:any={}){zerar();etapa('abrir modelo, esvaziar, medidas, Avançado');c(1);
  const base=(M as any).BIBLIOTECA_BASE.find((f:any)=>f.id==='fam_espreguicadeira_prainha');const f=copiaParaTipo(base,null);useFamilia.getState().novaFamilia(f);useFamilia.getState().ocultar();C.selecionarCorpo(null);
  for(const p of fam().pecas.map((x:any)=>x.id)){c(2);ok(excluirPecaDoEditor(p),'excluir '+p);}
  for(const p of fam().corpos.map((x:any)=>x.id)){c(2);ok(C.executarCorpo('x',(g:any)=>M.excluirCorpo(g,p)),'excluir '+p);}
  ([['L',L],['A',A],['P',P]] as any).forEach(([i,v]:any)=>{k(String(v));ok(executarPeca('m',(g:any)=>M.definirMedidaFinal(g,i,v)),'medida '+i);});c(1);
  }
export function caixa(m:any){const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(let i=0;i<m.positions.length;i++){const e=i%3;a[e]=Math.min(a[e]!,m.positions[i]);b[e]=Math.max(b[e]!,m.positions[i]);}return [a.map(mm),b.map(mm)];}
export function geo(f:any,valores?:any){const r:any=N.resolverFamilia(f,valores?{valores}:{});const o:any[]=[];
  r.pecas.forEach((p:any)=>{const m=N.malhaDasPecas([p]).solidas;o.push({id:p.id+(p.indice>1?'#'+p.indice:'')+(p.nome.includes('espelhada')?'e':''),b:caixa(m),m});});
  r.corpos.forEach((p:any)=>{const m=(N as any).malhaDosCorpos([p],{}).solidas;o.push({id:p.id+(p.indice>1?'#'+p.indice:'')+(p.nome.includes('espelhada')?'e':''),b:caixa(m),m});});
  return {r,o};}
export function tabela(){let t=[0,0,0];for(const [n,v] of Object.entries(conta)){console.log(`  ${n}: C${v[0]} N${v[1]} F${v[2]}`);v.forEach((x,i)=>t[i]!+=x);}console.log('  TOTAL C',t[0],'N',t[1],'F',t[2]);if(falhas.length)console.log('  RECUSAS',falhas);}
export function zerar(){for(const x of Object.keys(conta))delete conta[x];falhas.length=0;}

export function redim(f:any,v:any){const g=structuredClone(f);for(const i in v){const r=(M as any).definirMedidaFinal(g,i,v[i]);if(r)console.log('redim',i,r);}return g;}
export function compara(a:any,b:any,tol=1){const mb=new Map(b.o.map((x:any)=>[x.id,x]));let dif=0;const q:Record<string,number>={};for(const x of a.o){const y:any=mb.get(x.id);const d=y?Math.max(...[0,1].flatMap(i=>[0,1,2].map(j=>Math.abs(x.b[i][j]-y.b[i][j])))):Infinity;if(d>tol){dif++;const n=x.id.split('#')[0];q[n]=Math.max(q[n]??0,d);}}return {total:a.o.length,errados:dif,faltam:b.o.length-a.o.length,pior:q};}
