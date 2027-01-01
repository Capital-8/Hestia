const R=new URL('../../../../../',import.meta.url).pathname;
export const {useFamilia,resolucaoCorrente}=await import(R+'apps/web/src/ui/familia/familiaStore.ts');
const CM=await import(R+'apps/web/src/ui/familia/criadorMoveis.ts');
const PE=await import(R+'apps/web/src/ui/familia/familiaPeca.ts');
const EX=await import(R+'apps/web/src/ui/familia/familiaExclusao.ts');
const FC=await import(R+'apps/web/src/ui/familia/familiaContorno.ts');
const CO=await import(R+'apps/web/src/ui/familia/familiaCorpo.ts');
const {executarPeca}=await import(R+'apps/web/src/ui/familia/familiaPecaAviso.ts');
const US=await import(R+'apps/web/src/ui/familia/familiaUsinagem.ts');
export const M:any=await import(R+'packages/model/src/index.ts');
export const N:any=await import(R+'packages/engine/src/index.ts');
export const S=()=>useFamilia.getState();
export const mm=(v:number)=>Math.round(v*1e4)/10;
let et='';export const conta:Record<string,[number,number,number]>={};
export const etapa=(n:string)=>{et=n;conta[n]??=[0,0,0]};
const add=(c:number,n=0,f=0)=>{const k=conta[et]!;k[0]+=c;k[1]+=n;k[2]+=f};
export const clique=(n:number)=>add(n);
/** campo digitado: '' ou igual ao padrão não conta */
const campo=(v:string|undefined,padrao:string)=>{ if(v===undefined||v===padrao) return; if(/^-?[\d.]+$/.test(v)) add(0,1); else add(0,0,1);};
const ok=(n:string,m:any)=>{ if(m!==null&&m!==undefined) console.log('  RECUSA',n,m); return m;};
export function zera(){for(const k of Object.keys(conta))delete conta[k];}
export function abrir(tipo='branco'){ etapa('abrir e limpar');add(1); S().novaFamilia(CM.pontoDePartida(tipo)); S().definirNivel('avancado');add(1);}
export function limpar(){ for(const p of [...S().familia().pecas]){ add(2); S().selecionarPeca(p.id); ok('excluir '+p.id,EX.excluirPecaDoEditor(p.id)); } }
export function medidas(L:number,A:number,P:number){ etapa('medidas');add(0,3); S().setValor('L',L);S().setValor('A',A);S().setValor('P',P);}
const EIXP:any=PE.EIXO_PADRAO;
export function nova(nome:string,papel:string,eixo:string,t:[string?,string?],esp:string|undefined,o:[string?,string?,string?]){
  add(2); if(papel!=='divisoria')add(2); if(EIXP[papel]!==eixo)add(2);
  const d=PE.medidasPadrao(eixo); const de=PE.espessuraPadrao(S().familia());
  campo(t[0],d.a);campo(t[1],d.b);campo(esp,de);o.forEach(x=>campo(x,'0'));
  const id=PE.idPadraoDeNome(nome,PE.idsDePecas(S().familia()));
  const m=S().executar('Nova peça',(f:any)=>M.adicionarPeca(f,{id,nome,papel,eixo,origem:[o[0]??'0',o[1]??'0',o[2]??'0'],tamanho:[t[0]??d.a,t[1]??d.b],espessura:esp??de}));
  ok('nova '+nome,m); S().selecionarPeca(id); return id;}
export function contorno(pts:[string,string][]){ const id=S().sel!; for(const p of pts){add(1);campo(p[0],'0');campo(p[1],'0');} add(1); ok('contorno',FC.validarContorno(pts));
  ok('contorno',executarPeca('Definir contorno',(f:any)=>{f.pecas.find((x:any)=>x.id===id).contorno=FC.contornoDePontos(pts,[]);return null;}));}
export function inclinar(g:string){const id=S().sel!;campo(g,'');ok('incl',executarPeca('i',(f:any)=>{f.pecas.find((x:any)=>x.id===id).inclinacao=g;return null;}));}
const alvo=()=>S().sel!==null?{tipo:'peca',id:S().sel}:{tipo:'corpo',id:CO.useCorpoSel.getState().id};
let aba=false;
const abaRep=()=>{if(!aba){add(1);aba=true;}};
export function matriz(q:string,passo:[string,string,string]){abaRep();add(1);ok('matriz',S().executar('m',(f:any)=>M.adicionarMatriz(f,alvo(),'linear')));campo(q,'3');campo(passo[0],'100');campo(passo[1],'0');campo(passo[2],'0');
  ok('matriz',S().executar('m',(f:any)=>M.definirMatriz(f,alvo(),{tipo:'linear',quantidade:q,passo})));}
export function espelho(e:'x'|'y',pos?:string){abaRep();add(e==='x'?1:3);ok('espelho',S().executar('e',(f:any)=>M.ativarEspelho(f,alvo(),e)));
  if(pos!==undefined){campo(pos,e==='x'?'L/2':'P/2');ok('espelho',S().executar('e',(f:any)=>M.definirEspelho(f,alvo(),{eixo:e,posicao:pos})));}}
export function duplicar(){add(1);const s=S().sel!;const a=PE.idsDePecas(S().familia());ok('dup',executarPeca('d',(f:any)=>M.duplicarPeca(f,s,{deslocamentoMm:50})));const n=PE.idAdicionado(a,PE.idsDePecas(S().familia()));S().selecionarPeca(n);return n;}
export function espelharX(){add(1);const s=S().sel!;const a=PE.idsDePecas(S().familia());ok('espX',executarPeca('d',(f:any)=>M.espelharPecaEmX(f,s)));const n=PE.idAdicionado(a,PE.idsDePecas(S().familia()));if(n)S().selecionarPeca(n);return n;}
export function campoPeca(c:string,v:string){const s=S().sel!;campo(v,'\0');ok(c,executarPeca('c',(f:any)=>M.escreverCampo(f,s,c,v)));}
export function cilindro(nome:string,d:string,h:string,o:[string,string,string]){add(1);ok('corpo',CO.criarCorpoNoEditor('extrusao'));const id=CO.useCorpoSel.getState().id;const c=S().familia().corpos!.find((x:any)=>x.id===id)!;
  campo(d,'50');campo(h,'500');o.forEach(x=>campo(x,'0'));
  ok('corpo',S().executar('c',(f:any)=>M.editarCorpo(f,id,{nome,forma:{...c.forma,perfil:{tipo:'circulo',diametro:d},comprimento:h},quadro:{origem:o}})));return id;}
export function furo(u:any){const id=S().sel!;add(3); /* Nova usinagem, face?, Salvar */ 
  const pad=US.usinagemPadrao('furo','a',[]); const x={...pad,...u}; if(u.face&&u.face!=='a')add(1);else add(-1);
  campo(x.posicao[0],pad.posicao[0]);campo(x.posicao[1],pad.posicao[1]);campo(x.diametro,pad.diametro);campo(x.profundidade,pad.profundidade);if(x.quantidade)campo(x.quantidade,'');
  ok('furo',executarPeca('u',(f:any)=>{const p=f.pecas.find((q:any)=>q.id===id);const r=US.validarUsinagem(p,x,undefined,resolucaoCorrente().env);if(r!==null)return r;p.usinagens=[...(p.usinagens??[]),x];return null;}));}
/** pincel: aba acabamento, ferramenta, material, 1 clique por peça definida */
export function pintar(mat='comp_carvalho'){etapa('material (pincel)');add(3+S().familia().pecas.length);for(const p of [...S().familia().pecas])ok('mat',executarPeca('m',(f:any)=>M.definirMaterialDaPeca(f,p.id,mat)));}
export function total(){let t=[0,0,0];for(const [k,v] of Object.entries(conta)){console.log('   ',k.padEnd(34),'C',v[0],'N',v[1],'F',v[2]);t=t.map((x,i)=>x+v[i]!);}console.log('    TOTAL C',t[0],'N',t[1],'F',t[2],'=',t[0]!+t[1]!+t[2]!);}
export function caixas(){const r:any=resolucaoCorrente();const o:any[]=[];
  for(const p of r.pecas){const g=N.malhaDaPeca?null:null;o.push({id:p.id,i:p.indice,a:p.origem.map(mm),b:p.origem.map((v:number,k:number)=>mm(v+p.extensao[k]))});}
  return o;}
export function mostra(t:string,det=true){const r:any=resolucaoCorrente();console.log('==',t,'peças',r.pecas.length,'corpos',r.corpos?.length??0,'erros',JSON.stringify(r.erros).slice(0,300));
  if(det)for(const c of caixas())console.log('  ',c.id+'#'+c.i,'x',c.a[0]+'..'+c.b[0],'y',c.a[1]+'..'+c.b[1],'z',c.a[2]+'..'+c.b[2]);
  const ls=N.listaDePecas(r.pecas,r.corpos);for(const l of ls)console.log('   LISTA',l.quantidade,'×',l.nome,l.comprimento+'×'+l.largura+'×'+l.espessura,l.chapa??l.material??'-',l.contorno?'contorno':'',l.usinagens?.length||'');
  const c=N.conferirFamilia({familia:S().familia(),pecas:r.pecas,env:r.env,errosResolucao:r.erros});console.log('   CONF',c.total,c.achados.slice(0,10).map((a:any)=>`${a.tipo}:${a.pecas.join('|')}:${a.mm??a.detalhe??''}`).join(' ; '));
  const g=N.gerarCavilhas(r.pecas);const por:any={};for(const x of g){const k=r.pecas[x.peca].id;por[k]=(por[k]??0)+1;}console.log('   CAVILHAS',JSON.stringify(por));
  return {r,ls};}
export function malha(){const r:any=resolucaoCorrente();return r;}
export function limparTudo(){ for(const p of [...S().familia().pecas]){add(2);S().selecionarPeca(p.id);ok('x',EX.excluirPecaDoEditor(p.id));} for(const c of [...(S().familia().corpos??[])]){add(2);CO.selecionarCorpo(c.id);ok('xc',S().executar('x',(f:any)=>M.excluirCorpo(f,c.id)));} }
export function abrirModelo(id:string){etapa('abrir e limpar');add(1);const f=[...M.BIBLIOTECA_BASE,...M.GERADORES_MOVEIS].find((x:any)=>x.id===id);S().novaFamilia(CM.copiaParaTipo(f,'estante'));S().definirNivel('avancado');add(1);}
export function apagar(id:string){add(2);S().selecionarPeca(id);ok('x',EX.excluirPecaDoEditor(id));}
export function sel(id:string){add(1);S().selecionarPeca(id);}
/** arranjo linear da peça: abre (1), eixo se diferente da espessura (2), N, passo, Aplicar (1) */
export function arranjo(e:'x'|'y'|'z',n:string,passo:string){const s=S().sel!;const p=S().familia().pecas.find((q:any)=>q.id===s)!;add(2);if(p.eixo!==e)add(2);campo(n,'2');campo(passo,'100');ok('arr',executarPeca('a',(f:any)=>M.arranjoLinear(f,s,e,n,passo)));}
export function trocarFaceFuro(face:string){add(4);const id=S().sel!;ok('face',executarPeca('u',(f:any)=>{const p=f.pecas.find((q:any)=>q.id===id);p.usinagens[0]={...p.usinagens[0],face};return US.validarUsinagem(p,p.usinagens[0],p.usinagens[0].id,resolucaoCorrente().env);}));}
export function paramN(id:string,v:number){add(0,1);S().setValor(id,v);}
export function resetAba(){aba=false;}
/** caixas reais de todas as malhas (com transformação) */
export function reais(){const r:any=resolucaoCorrente();const o:string[]=[];const bb=(pos:ArrayLike<number>)=>{const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(let i=0;i<pos.length;i++){const k=i%3;a[k]=Math.min(a[k]!,pos[i]!);b[k]=Math.max(b[k]!,pos[i]!);}return a.map(v=>Math.round(v*1000)).join(',')+' > '+b.map(v=>Math.round(v*1000)).join(',');};
  for(const p of r.pecas){const m=N.malhaDaFamilia?.([p])??N.malhaDasPecas?.([p]);o.push(p.id+'|'+bb((m.solidas??m).positions));}
  for(const c of r.corpos??[])o.push(c.id+'|'+bb(N.malhaDosCorpos([c]).solidas.positions));return o;}
/** furos de cavilha que caem fora do contorno da peça */
export function furosFora(){const r:any=resolucaoCorrente();const g=N.gerarCavilhas(r.pecas);let n=0,t=0;const d=(c:number[],u:number,v:number)=>{let s=false;for(let i=0,j=c.length-2;i<c.length;j=i,i+=2){const[xi,yi,xj,yj]=[c[i]!,c[i+1]!,c[j]!,c[j+1]!];if((yi>v)!==(yj>v)&&u<(xj-xi)*(v-yi)/(yj-yi)+xi)s=!s;}return s;};
  for(const x of g){const p=r.pecas[x.peca];if(!p.contorno||!['a','b'].includes(x.usinagem.face))continue;t++;if(!d(p.contorno,x.usinagem.u,x.usinagem.v))n++;}return `${n} de ${t} furos na face de peças com contorno caem fora da madeira; total gerado ${g.length}`;}
