// Simula os gestos da tela, chamando as mesmas funcoes (store.executar + funcoes do modelo) e contando C, N, F.
const R=new URL('../../../../../',import.meta.url).pathname;
export const M:any=await import(R+'packages/model/src/index.ts');
export const N:any=await import(R+'packages/engine/src/index.ts');
const U=R+'apps/web/src/ui/familia/';
export const S:any=await import(U+'familiaStore.ts');
export const CM:any=await import(U+'criadorMoveis.ts');
const X:any=await import(U+'familiaExclusao.ts');
export const K:any=await import(U+'familiaCorpo.ts');
const FP:any=await import(U+'familiaPeca.ts');
const FC:any=await import(U+'familiaContorno.ts');
export const FU:any=await import(U+'familiaUsinagem.ts');
export const FL:any=await import(U+'familiaLista.ts');
const P:any=await import(U+'familiaPecaAviso.ts');
const g=()=>S.useFamilia.getState();
export const fam=()=>g().familia();
const num=(s:string)=>/^-?\d+(\.\d+)?$/.test(s.trim());
export class UI{
  etapas:Record<string,{C:number,N:number,F:number}>={}; et='abrir'; fixo:boolean; recusas:string[]=[];
  constructor(fixo:boolean){this.fixo=fixo;}
  etapa(n:string){this.et=n; this.etapas[n]??={C:0,N:0,F:0};}
  c(n=1){this.etapas[this.et]??={C:0,N:0,F:0}; this.etapas[this.et].C+=n;}
  /** texto do campo; conta se difere do padrao. No modo fixo avalia para numero. */
  v(t:string,pad?:string){ if(t===pad) return t; if(this.fixo&&!/\bi\b/.test(t)){const r=N.resolverFamilia(fam()); const a=M.tentar(t,r.env); if(!a.ok) throw new Error('fixo '+t+' '+JSON.stringify(a)); t=String(Math.round(a.valor*100)/100); if(t===pad) return t;}
    this.etapas[this.et]??={C:0,N:0,F:0}; if(num(t)) this.etapas[this.et].N++; else this.etapas[this.et].F++; return t;}
  ok(m:string|null,o:string){ if(m!==null&&m!==undefined){this.recusas.push(o+': '+m); console.log('   RECUSA',o,'→',m);} return m;}
  /** base vazia: abrir Escrivaninha, Avancado, apagar as 4 pecas, medidas */
  base(L:number,A:number,Pf:number){ this.etapa('base vazia');
    const f=CM.copiaParaTipo(M.familiaDaBiblioteca('fam_escrivaninha'),null); g().novaFamilia(f); this.c(1); g().definirNivel('avancado'); this.c(1);
    const ids=f.pecas.map((p:any)=>p.id); ids.forEach((id:string,i:number)=>{ this.c(i===0?1:2); this.ok(X.excluirPecaDoEditor(id),'excluir');});
    for(const [id,n] of [['L',L],['A',A],['P',Pf]] as any){ this.ok(g().executar('Medidas finais',(x:any)=>M.definirMedidaFinal(x,id,n)),'medida '+id); this.v(String(n)); } }
  peca(id:string,o:{papel?:string,eixo?:string,t:[string,string],e:string,o:[string,string,string]}){
    const papel=o.papel??'divisoria', ep=FP.EIXO_PADRAO[papel]; const eixo=o.eixo??ep; this.c(2); if(papel!=='divisoria') this.c(2); if(eixo!==ep) this.c(2);
    const d=FP.medidasPadrao(eixo); const p={id,nome:id,papel,eixo,origem:o.o.map(x=>this.v(x,'0')),tamanho:[this.v(o.t[0],d.a),this.v(o.t[1],d.b)],espessura:this.v(o.e,FP.espessuraPadrao(fam()))};
    this.ok(g().executar('Nova peça',(f:any)=>M.adicionarPeca(f,p)),'nova '+id); g().selecionarPeca(id); return id;}
  campo(id:string,campo:string,t:string){ const atual=M.lerCampo(fam().pecas.find((p:any)=>p.id===id),campo); const v=this.v(t,atual); this.ok(P.executarPeca('e',(f:any)=>M.escreverCampo(f,id,campo,v)),campo+' '+id);}
  edita(id:string,fn:(p:any)=>void){ this.ok(P.executarPeca('e',(f:any)=>{fn(f.pecas.find((p:any)=>p.id===id));return null;}),'edita '+id);}
  inclina(id:string,t:string){const v=this.v(t); this.edita(id,p=>{p.inclinacao=v;});}
  raioCanto(id:string,t:string){const v=this.v(t); this.edita(id,p=>{p.contorno={tipo:'retangulo',raioCanto:v};});}
  contorno(id:string,pts:[string,string][]){ let l:any[]=[]; for(const [x,y] of pts){ this.c(1); l=FC.adicionarPonto(l); l[l.length-1]=[this.v(x,'0'),this.v(y,'0')]; } this.c(1); const m=FC.validarContorno(l); if(m) return this.ok(m,'contorno '+id); this.edita(id,p=>{p.contorno=FC.contornoDePontos(l,[]);});}
  raios(id:string,t:string){this.etapas[this.et].N++; this.edita(id,p=>{p.contorno={...p.contorno,raios:t.split(';').map(x=>x.trim())};});}
  sel(id:string){this.c(1); g().selecionarPeca(id);}
  duplica(id:string,novo:string,sel=false){ if(sel) this.c(1); this.c(1); const a=fam().pecas.map((p:any)=>p.id); this.ok(P.executarPeca('d',(f:any)=>M.duplicarPeca(f,id,{deslocamentoMm:M.DESLOCAMENTO_COPIA_MM})),'duplicar '+id); const n=FP.idAdicionado(a,fam().pecas.map((p:any)=>p.id)); g().selecionarPeca(n); return n;}
  espelhaX(id:string){this.c(1); return this.ok(P.executarPeca('e',(f:any)=>M.espelharPecaEmX(f,id)),'espelhar em X '+id);}
  espVivo(alvo:any,eixo='x',pos?:string){ this.c(1); if(eixo!=='x') this.c(2); this.ok(g().executar('Espelhar',(f:any)=>M.ativarEspelho(f,alvo,eixo)),'espelho '+alvo.id); if(pos){ const v=this.v(pos); this.ok(g().executar('e',(f:any)=>M.definirEspelho(f,alvo,{eixo,posicao:v})),'pos'); }}
  abaRepetir(){this.c(1);}
  arranjo(id:string,eixo:string,n:string,passo:string){ this.c(2); const pe=fam().pecas.find((p:any)=>p.id===id).eixo; if(pe!==eixo) this.c(2); const a=this.v(n,'2'),b=this.v(passo,'100'); this.ok(P.executarPeca('a',(f:any)=>M.arranjoLinear(f,id,eixo,a,b)),'arranjo '+id);}
  usin(id:string,o:{tipo:string,face:string,u:string,v:string,d?:string,l?:string,c?:string,prof?:string}){ const p=fam().pecas.find((x:any)=>x.id===id); this.c(2); let u=FU.usinagemPadrao(o.tipo,'a',(p.usinagens??[]).map((x:any)=>x.id)); if(o.tipo!=='furo') this.c(2); if(o.face!=='a') this.c(2);
    u={...u,tipo:o.tipo,face:o.face,posicao:[this.v(o.u,'0'),this.v(o.v,'0')]}; if(o.tipo==='furo') u.diametro=this.v(o.d!,'8'); else {u.largura=this.v(o.l!,'50'); u.comprimento=this.v(o.c!,'20');}
    if(o.prof){this.c(1); u.profundidade=this.v(o.prof,'10');}
    const env=N.resolverFamilia(fam()).env; return this.ok(P.executarPeca('u',(f:any)=>{const q=f.pecas.find((x:any)=>x.id===id); const r=FU.validarUsinagem(q,u,undefined,env); if(r) return r; q.usinagens=[...(q.usinagens??[]),u]; return null;}),`usinagem ${o.tipo} ${o.face} em ${id}`);}
  grade(id:string,pts:[number,string][]){ const al={tipo:'peca',id}; this.c(1); /*aba Deformar*/ this.c(3); this.ok(g().executar('d',(f:any)=>M.adicionarDeformador(f,al,'grade')),'grade'); let cam=0; for(const [i,x] of pts){const c=Math.floor(i/9); if(c!==cam){this.c(2);cam=c;} const v=this.v(x); this.ok(g().executar('p',(f:any)=>M.definirPontoGrade(f,al,0,i,[v,'0','0'])),'ponto');}}
  /** corpo pela faixa de Formas */
  corpo(botao:string,nome:string,monta:(v:(t:string,p?:string)=>string)=>any,c=0){ this.c(1+c); this.ok(K.criarCorpoNoEditor(botao),'corpo'); const id=K.useCorpoSel.getState().id; const patch=monta((t,p)=>this.v(t,p)); this.ok(K.executarCorpo('e',(f:any)=>M.editarCorpo(f,id,{nome,...patch})),'corpo '+nome); return id;}
  pincel(n:number){this.etapa('material'); this.c(2+2+n);}
  tot(){const t={C:0,N:0,F:0}; for(const e of Object.values(this.etapas)){t.C+=e.C;t.N+=e.N;t.F+=e.F;} return t;}
  tabela(){ for(const [k,e] of Object.entries(this.etapas)) console.log(`   ${k.padEnd(26)} C${e.C} N${e.N} F${e.F}`); const t=this.tot(); console.log(`   TOTAL C${t.C} N${t.N} F${t.F} = ${t.C+t.N+t.F}`);}
}
export const mm=(v:number)=>Math.round(v*1e4)/10;
export function caixas(f:any,L?:number){ const r=N.resolverFamilia(f,L?{valores:{L}}:{}); const out:any[]=[]; const por=(m:any,nomes:any[])=>{const b=new Map<number,number[]>(); for(let t=0;t<m.pecaDoTriangulo.length;t++){const q=m.pecaDoTriangulo[t]; let x=b.get(q); if(!x){x=[1e9,1e9,1e9,-1e9,-1e9,-1e9];b.set(q,x);} for(let k=0;k<3;k++){const i=m.indices[t*3+k]; for(let e=0;e<3;e++){const v=m.positions[i*3+e]; x[e]=Math.min(x[e],v); x[e+3]=Math.max(x[e+3],v);}}} for(const [q,x] of b) out.push({id:nomes[q].id+'#'+nomes[q].indice+(nomes[q].transformacao?'*':''),b:x.map(mm)});};
  por(N.malhaDasPecas(r.pecas).solidas,r.pecas); if(r.corpos?.length){const mc=N.malhaDosCorpos(r.corpos).solidas; if(mc.pecaDoTriangulo) por(mc,r.corpos);} return {r,out};}
export function compara(a:any[],b:any[],tol=1){ const m=new Map(a.map(x=>[x.id,x.b])); let err=0; const ids:string[]=[]; for(const x of b){const y=m.get(x.id); if(!y||x.b.some((v:number,i:number)=>Math.abs(v-y[i])>tol)){err++;ids.push(x.id);}} return {err,tot:b.length,ids};}
export function lista(r:any,cav=false){ const ef=FL.pecasEfetivas(r.pecas,cav); return N.listaDePecas(ef,r.corpos);}
export const linha=(l:any)=>`${l.quantidade}x ${l.nome} ${l.comprimento}×${l.largura}×${l.espessura} chapa:${l.chapa} mat:${l.material} fita:${Object.values(l.fita).filter(Boolean).length} f${l.furos} r${l.rasgos} rec${l.recortes} cont:${l.contorno?l.contorno.length/2+'pts':'-'}`;
