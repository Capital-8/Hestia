import { M, N } from './lib.mts';
import { compilar, caixas, peca, familia, mm } from './rel.mts';
const A=N as any; const cxm=(m:any)=>{const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(let i=0;i<m.positions.length;i++){a[i%3]=Math.min(a[i%3],m.positions[i]);b[i%3]=Math.max(b[i%3],m.positions[i]);}return {min:a.map(mm),max:b.map(mm)}};
// 1) chapa inclinada 12° que deve tocar o plano do tampo (A-30) e o piso
{ const t:any=peca('tampo','z',[0,0,720],[1000,600,30]); t.origem[2]='A - 30'; t.tamanho=['L','P'];
  for(const [n,o,b] of [['medida reta (sem trigonometria)','0','f_t'],['com cos/sen','22 * sin(12)','(f_t - 22 * sin(12)) / cos(12)']] as const){
   const i:any={...peca('pe','y',[0,200,0],[400,22,720]),inclinacao:'12'}; i.origem[2]=o; i.tamanho[1]=b;
   const f:any=familia(1000,750,600,[t,i]); M.adicionarPlano(f,{id:'f_t',nome:'t',eixo:'z',posicao:'A - 30'});
   for(const v of [750,900]){ const r=A.resolverFamilia(f,{valores:{A:v}}); const m=A.malhaDasPecas(r.pecas.filter((p:any)=>p.id==='pe')).solidas; const c=cxm(m); console.log('inclinada',n,'A',v,'z real',c.min[2],'..',c.max[2],'alvo 0 ..',v-30,'| extensao resolvida z',mm(r.pecas[1].extensao[2]),r.erros.length,'contato detectado',A.detectarContatos(r.pecas).length);} } }
// 2) corpos: cilindro reto travado no plano; pé inclinado 8° ; prateleira tangente ao cilindro
{ const t:any=peca('tampo','z',[0,0,720],[1000,600,30]); t.origem[2]='A - 30'; t.tamanho=['L','P'];
  const cil=(id:string,x:string,rot?:string[])=>({id,nome:id,papel:'corpo',quadro:{origem:[x,'100','0'],...(rot?{rotacao:rot}:{})},forma:{tipo:'extrusao',perfil:{tipo:'circulo',diametro:'50',segmentos:'64'},comprimento:'500'}});
  const f:any=familia(1000,750,600,[t,{...peca('pr','z',[125,50,200],[300,100,18])}],{corpos:[cil('c1','100'),cil('c2','L - 100'),cil('c3','500',['0','8','0'])]});
  M.adicionarPlano(f,{id:'f_t',nome:'t',eixo:'z',posicao:'A - 30'});
  for(const c of ['c1','c2']) console.log('travarCorpoAoPlano',c,M.travarCorpoAoPlano(f,c,{alvo:'comprimento',planoId:'f_t'}));
  f.corpos[2].forma.comprimento='f_t / cos(8)';
  // prateleira entre os dois cilindros: face curva tratada como tangente (centro ± raio) em fórmula
  f.pecas[1].origem[0]='100 + 50 / 2'; f.pecas[1].tamanho[0]='L - 200 - 50';
  for(const v of [{},{L:1200,A:900}]){ const r=A.resolverFamilia(f,{valores:v}); for(const k of [0,1,2]){const c=cxm(A.malhaDosCorpos([r.corpos[k]]).solidas); console.log(JSON.stringify(v),r.corpos[k].id,'z',c.min[2],c.max[2],'x',c.min[0],c.max[0]);} const p=r.pecas[1]; console.log('  prateleira x',mm(p.origem[0]),mm(p.origem[0]+p.extensao[0]),'erros',r.erros.length);}
  const r=A.resolverFamilia(f); console.log('contatos detectados com corpos (função só vê peças):',A.detectarContatos(r.pecas).length);
  console.log('pode um plano citar corpo? ',JSON.stringify((()=>{const g=structuredClone(f); g.planos.push({id:'q',nome:'q',eixo:'z',posicao:'c1.topo'}); return A.resolverFamilia(g).erros;})())); }
// 3) ponta de verdade: pé girado 8° fica com cunha de ar na boca do tampo
console.log('sobra/falta na boca de um pé Ø50 a 8°:',(50*Math.sin(8*Math.PI/180)).toFixed(2),'mm');
// 4) limite de 64 planos
{ const f:any=familia(1000,750,600,[]); let e:any=null,n=0; for(let i=0;i<100&&!e;i++){e=M.adicionarPlano(f,{id:'f'+i,nome:'f',eixo:'x',posicao:'L'}); if(!e)n++;} console.log('planos antes do limite',n,e); f.planos=Array.from({length:300},(_,i)=>({id:'f'+i,nome:'f',eixo:'x',posicao:i?`f${i-1} + 1`:'L'})); console.log('300 planos em cadeia: resolve erros',A.resolverFamilia(f).erros.length,'valor',A.resolverFamilia(f).env.f299,'validar',(M as any).validarFamilia(f).map((p:any)=>p.mensagem).slice(0,2)); }
// 5) cadeia textual: fórmula sem plano estoura 512 caracteres?
{ let s='L'; let k=0; while(s.length<=512){ s=`(${s}) + (18) + (300)`; k++;} console.log('sem plano, a fórmula copiada em cadeia passa de 512 caracteres no elo',k); }
// 6) arquivo: campo novo em peça sobrevive ao salvar/abrir?
{ const f:any=familia(1000,750,600,[peca('a','z',[0,0,0],[100,100,18])]); f.relacoes=[{tipo:'encosta'}]; f.pecas[0].rel=1; const ks=Object.keys(M).filter(k=>/arquivo|serializ|lerFamilia|exportarFamilia|importarFamilia|migrar/i.test(k)); console.log(ks.join(' ')); for(const k of ['serializarFamilia','exportarFamilia']) if((M as any)[k]) {const s=(M as any)[k](f); const t=typeof s==='string'?s:JSON.stringify(s); console.log(k,'mantém relacoes?',t.includes('relacoes'),'rel?',t.includes('"rel"'));} }
