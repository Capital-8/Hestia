import {M,N,S,C,K,MS,mm,F,ex,corpo} from './lib.mts';
import * as PC from '../../../../../apps/web/src/ui/familia/familiaPeca.ts';
import { excluirPecaDoEditor } from '../../../../../apps/web/src/ui/familia/familiaExclusao.ts';
export {PC,excluirPecaDoEditor};
// contador
export const cnt:any={C:0,N:0,F:0,et:[]}; let base:any=null;
export const zera=()=>{cnt.C=cnt.N=cnt.F=0;cnt.et=[];base=null;};
export const etapa=(n:string)=>{fim();base={n,C:cnt.C,N:cnt.N,F:cnt.F};};
export const fim=()=>{if(base){cnt.et.push(`${base.n}: C${cnt.C-base.C} N${cnt.N-base.N} F${cnt.F-base.F}`);base=null;}};
export const c=(n=1)=>{cnt.C+=n;};
const ehNum=(t:string)=>/^[\s\d.,;+-]*$/.test(t);
export const campo=(t:string)=>{ if(ehNum(t)) cnt.N++; else cnt.F++; return t; };
export const comeca=(tipo:any)=>{const f=K.pontoDePartida(tipo); S.useFamilia.getState().novaFamilia(f); S.useFamilia.getState().definirNivel('avancado'); c(3);/*abrir criador, tipo, Avançado*/};
export const medida=(id:string,v:number)=>{cnt.N++; return ex('Medidas finais',(f:any)=>(M as any).definirMedidaFinal(f,id,v));};
export const limpa=()=>{for(const p of [...F().pecas]){const m=excluirPecaDoEditor(p.id); c(2); if(m)console.log('  RECUSA excluir',p.id,m);} };
export const forma=(t:any)=>{const m=C.criarCorpoNoEditor(t); c(); if(m)console.log('RECUSA',m); return C.useCorpoSel.getState().id!;};
export const perfilTipo=(id:string,t:any,lado?:any)=>{c(); ex('Trocar perfil',(f:any)=>(M as any).definirPerfil(f,id,C.criarPerfilPadrao(t),lado));};
export const perfil=(id:string,k:string,v:string,lado?:any)=>{campo(v); const fo=corpo(id).forma; const p=lado==='A'?fo.perfilA:lado==='B'?fo.perfilB:fo.perfil; ex('Editar perfil',(f:any)=>(M as any).definirPerfil(f,id,C.comCampo(p,k,v),lado));};
export const pontosPerfil=(id:string,v:string,lado?:any)=>{campo(v); const pts=C.textoParaPontos(v); if(typeof pts==='string')return console.log('RECUSA',pts); ex('pontos',(f:any)=>(M as any).definirPerfil(f,id,{tipo:'poligono',pontos:pts},lado));};
export const med=(id:string,k:string,v:string)=>{campo(v); ex('Editar medida',(f:any)=>(M as any).editarCorpo(f,id,{forma:C.comCampo(corpo(id).forma,k,v)}));};
export const quad=(id:string,g:'origem'|'rotacao',v:(string|null)[])=>{v.forEach((t,i)=>{if(t===null)return; campo(t); ex('quadro',(f:any)=>(M as any).editarCorpo(f,id,{quadro:C.quadroComEixo(corpo(id).quadro,g,i as any,t)}));});};
export const nome=(id:string,t:string)=>{/*nome não contado*/ ex('nome',(f:any)=>(M as any).editarCorpo(f,id,{nome:t}));};
export const mat=(id:string,m:string)=>{c(); ex('mat',(f:any)=>(M as any).editarCorpo(f,id,{material:m}));};
export const ponto=(id:string,i:number,v:(string|null)[])=>{v.forEach((t,k)=>{if(t===null)return; campo(t); const p=corpo(id).forma.caminho.pontos[i]; ex('ponto',(f:any)=>(M as any).moverPontoCaminho(f,id,i,C.pontoComEixo(p,k as any,t)));});};
export const addPonto=(id:string)=>{c(); const ps=corpo(id).forma.caminho.pontos; ex('add',(f:any)=>(M as any).adicionarPontoCaminho(f,id,C.pontoDeslocado(ps[ps.length-1])));};
export const raio=(id:string,i:number,v:string)=>{campo(v); ex('raio',(f:any)=>(M as any).definirRaio(f,id,i,v));};
export const abaRep=()=>c();
export const al=(id:string,t='corpo')=>({tipo:t,id}) as any;
export const espelho=(id:string,e='x',t='corpo')=>{c(e==='x'?1:2); ex('Espelhar',(f:any)=>(M as any).ativarEspelho(f,al(id,t),e));};
export const espPos=(id:string,v:string,t='corpo')=>{campo(v); const it:any=t==='corpo'?corpo(id):F().pecas.find((p:any)=>p.id===id); ex('esp',(f:any)=>(M as any).definirEspelho(f,al(id,t),{...it.espelho,posicao:v}));};
export const matriz=(id:string,tipo:string,patch:any,t='corpo')=>{c(tipo==='linear'?1:2); ex('Criar matriz',(f:any)=>(M as any).adicionarMatriz(f,al(id,t),tipo)); for(const [k,v] of Object.entries(patch) as any){ const it:any=()=>t==='corpo'?corpo(id):F().pecas.find((p:any)=>p.id===id);
  if(Array.isArray(v)) v.forEach((x:any,i:number)=>{if(x===null)return; campo(x); const a=[...(it().matriz[k])]; a[i]=x; ex('m',(f:any)=>(M as any).definirMatriz(f,al(id,t),{...it().matriz,[k]:a}));}); else {campo(v); ex('m',(f:any)=>(M as any).definirMatriz(f,al(id,t),{...it().matriz,[k]:v}));}}};
export const novaPeca=(papel:any,o:string[],t:string[],esp:string,eixo?:any)=>{ c(3);/*Nova peça, papel, Criar*/ const e=eixo??PC.EIXO_PADRAO[papel as never]; if(eixo)c(); const id=PC.idPadraoDeNome(PC.rotuloDoPapel(papel),PC.idsDePecas(F())); const d=PC.medidasPadrao(e); o.forEach(x=>{if(x!=='0')campo(x);}); if(t[0]!==d.a)campo(t[0]); if(t[1]!==d.b)campo(t[1]); campo(esp); ex('Nova peça',(f:any)=>(M as any).adicionarPeca(f,{id,nome:PC.rotuloDoPapel(papel),papel,eixo:e,origem:o,tamanho:t,espessura:esp})); return id;};
export function dumpC(v:any={},so?:RegExp){const r:any=(N as any).resolverFamilia(F(),{valores:v}); if(r.erros.length)console.log('  ERROS',JSON.stringify(r.erros).slice(0,500));
 const out:any={}; 
 for(const k of r.corpos??[]){const m=(N as any).malhaDosCorpos([k],{semCortes:true}).solidas; const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9]; for(let i=0;i<m.positions.length;i+=3)for(let j=0;j<3;j++){a[j]=Math.min(a[j],m.positions[i+j]);b[j]=Math.max(b[j],m.positions[i+j]);} out[k.nome+'#'+k.indice]={a:a.map(mm),b:b.map(mm),tri:m.indices.length/3}; if(!so||so.test(k.id))console.log(`  ${k.id}#${k.indice} [${k.nome}] x${mm(a[0])}..${mm(b[0])} y${mm(a[1])}..${mm(b[1])} z${mm(a[2])}..${mm(b[2])} tri${m.indices.length/3}`);}
 for(const p of r.pecas){const a=p.origem.map(mm); out[p.nome+'#'+p.indice]={a,b:p.origem.map((o:number,i:number)=>mm(o+p.extensao[i]))}; console.log(`  PECA ${p.id}#${p.indice} x${a[0]}..${mm(p.origem[0]+p.extensao[0])} y${a[1]}..${mm(p.origem[1]+p.extensao[1])} z${a[2]}..${mm(p.origem[2]+p.extensao[2])}`);}
 return {r,out};}
export function lista(r:any){ const l=(N as any).listaDePecas(r.pecas,r.corpos); for(const x of l)console.log(`  LISTA ${x.quantidade}× ${x.nome} ${x.comprimento}×${x.largura}×${x.espessura} chapa:${x.chapa} mat:${x.material} fita:${Object.values(x.fita).filter(Boolean).length} furos:${x.furos} area:${x.area.toFixed(3)} contorno:${x.contorno?x.contorno.length/2:'-'}`);
 const cf=(N as any).conferirFamilia({familia:F(),pecas:r.pecas,env:r.env,errosResolucao:r.erros}); console.log('  CONF',cf.total,cf.pecasConferidas,cf.achados.map((a:any)=>a.tipo+':'+a.pecas.join('|')+':'+(a.mm??a.detalhe)).join(' ; ').slice(0,500));
 const g=(N as any).gerarCavilhas?.(r.pecas); console.log('  CAVILHAS',g?.length);}
export const relat=(t:string)=>{fim(); console.log(`== ${t}: C=${cnt.C} N=${cnt.N} F=${cnt.F}\n   ${cnt.et.join(' | ')}`);};
