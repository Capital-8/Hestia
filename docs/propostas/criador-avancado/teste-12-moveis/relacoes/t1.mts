import { M, N } from './lib.mts';
import { compilar, caixas, contatos, peca, familia, mm, type Rel } from './rel.mts';
const esp=30,pe=60,rec=40,L=1200,A=750,P=700, hz=A-esp;
const ps=[ peca('tampo','z',[0,0,hz],[L,P,esp],'tampo'),
 peca('pe1','x',[rec,rec,0],[pe,pe,hz]), peca('pe2','x',[L-rec-pe,rec,0],[pe,pe,hz]), peca('pe3','x',[rec,P-rec-pe,0],[pe,pe,hz]), peca('pe4','x',[L-rec-pe,P-rec-pe,0],[pe,pe,hz]),
 peca('saiaF','y',[rec+pe,rec+20,hz-90],[L-2*(rec+pe),20,90]), peca('saiaT','y',[rec+pe,P-rec-40,hz-90],[L-2*(rec+pe),20,90]),
 peca('saiaE','x',[rec+20,rec+pe,hz-90],[20,P-2*(rec+pe),90]), peca('saiaD','x',[L-rec-40,rec+pe,hz-90],[20,P-2*(rec+pe),90]),
 peca('barra','y',[rec+pe,(P-20)/2,150],[L-2*(rec+pe),20,60]),
 peca('gav','z',[(L-400)/2,rec+40,hz-118],[400,500,18],'base'),
 peca('ripa','x',[0,rec+40,hz-25],[40,P-2*(rec+40),25]) ];
// tampo com L/P/A por fórmula (o que já nasce certo); o resto com número fixo, como sai do arrasto
ps[0].origem=['0','0',`A - ${esp}`]; ps[0].tamanho=['L','P'];
const fixa:any=familia(L,A,P,ps);
const t=(lado:'min'|'max')=>({peca:'tampo',lado}) as const;
const R:Rel[]=[];
for(const [id,x,y] of [['pe1','min','min'],['pe2','max','min'],['pe3','min','max'],['pe4','max','max']] as const){
  R.push({tipo:'encosta',peca:id,eixo:'x',lado:x,em:t(x),folga:String(rec)},{tipo:'encosta',peca:id,eixo:'y',lado:y,em:t(y),folga:String(rec)},{tipo:'estica',peca:id,eixo:'z',de:{expr:'0'},ate:t('min')}); }
for(const [id,a,b,lado,ref] of [['saiaF','pe1','pe2','min','pe1'],['saiaT','pe3','pe4','max','pe3']] as const)
  R.push({tipo:'estica',peca:id,eixo:'x',de:{peca:a,lado:'max'},ate:{peca:b,lado:'min'}},{tipo:'encosta',peca:id,eixo:'y',lado,em:{peca:ref,lado},folga:'20'},{tipo:'encosta',peca:id,eixo:'z',lado:'max',em:t('min')});
for(const [id,a,b,lado,ref] of [['saiaE','pe1','pe3','min','pe1'],['saiaD','pe2','pe4','max','pe2']] as const)
  R.push({tipo:'estica',peca:id,eixo:'y',de:{peca:a,lado:'max'},ate:{peca:b,lado:'min'}},{tipo:'encosta',peca:id,eixo:'x',lado,em:{peca:ref,lado},folga:'20'},{tipo:'encosta',peca:id,eixo:'z',lado:'max',em:t('min')});
R.push({tipo:'estica',peca:'barra',eixo:'x',de:{peca:'pe1',lado:'max'},ate:{peca:'pe2',lado:'min'}},{tipo:'centra',peca:'barra',eixo:'y',de:t('min'),ate:t('max')});
R.push({tipo:'centra',peca:'gav',eixo:'x',de:t('min'),ate:t('max')},{tipo:'encosta',peca:'gav',eixo:'z',lado:'max',em:t('min'),folga:'100'});
R.push({tipo:'iguais',peca:'ripa',eixo:'x',de:{peca:'saiaE',lado:'max'},ate:{peca:'saiaD',lado:'min'},n:'6'},{tipo:'estica',peca:'ripa',eixo:'y',de:{peca:'saiaF',lado:'max'},ate:{peca:'saiaT',lado:'min'}},{tipo:'encosta',peca:'ripa',eixo:'z',lado:'max',em:t('min')});
const {f,erros,nPlanos}=compilar(fixa,R);
console.log('relacoes',R.length,'planos',nPlanos,'erros',erros.length,erros.slice(0,3),'validar',(M as any).validarFamilia(f).length);
console.log('ordem ok', (M as any).ordemDeAvaliacao(f).ok);
console.log('ex. pe2.x0 =',f.pecas[2].origem[0],'| saiaF.tam =',f.pecas[5].tamanho[0],'| plano f_pe2_x0 =',f.planos.find((p:any)=>p.id==='f_pe2_x0')?.posicao);
const c0=caixas(f); const k0=contatos(c0.r); const b0=new Map(c0.c.map((q:any)=>[q.id,q]));
const igualInicial=caixas(fixa).c.filter((q:any)=>{const o:any=b0.get(q.id);return q.id!=='ripa'&&o&&JSON.stringify([o.min,o.max])!==JSON.stringify([q.min,q.max])}).map((q:any)=>q.id);
console.log('muda algo ao gravar a relação?',igualInicial);
for(const [n,v] of [['+20% L',{L:1440}],['+20% tudo',{L:1440,A:900,P:840}],['-20% tudo',{L:960,A:600,P:560}],['quebrado',{L:1333.333,A:777.777,P:701.01}]] as const){
  const c=caixas(f,v); const k=contatos(c.r); const perd=[...k0].filter(x=>!k.has(x)), novos=[...k].filter(x=>!k0.has(x));
  const rip=c.c.filter((q:any)=>q.id.startsWith('ripa')); const gaps=rip.slice(1).map((q:any,i:number)=>mm((q.min[0]-rip[i].max[0])/1e3)); const g:any=c.c.find((q:any)=>q.id==='gav');
  const cf=caixas(fixa,v); const kf=contatos(cf.r); const errFix=cf.c.filter((q:any)=>{const o:any=c.c.find((w:any)=>w.id===q.id);return !q.id.startsWith('ripa')&&o&&JSON.stringify([o.min,o.max])!==JSON.stringify([q.min,q.max])}).length;
  console.log(n,'| erros',c.erros.length,'contatos',k.size,'/',k0.size,'perdidos',perd.length,'novos',novos.length,'vãos ripas',[...new Set(gaps)],'gav centro',(g.min[0]+g.max[0])/2-(v as any).L/2,'| SEM relação: peças fora do lugar',errFix,'de',cf.c.length,'contatos',[...k0].filter(x=>kf.has(x)).length);
}
// espessura do tampo muda
{ const g=structuredClone(fixa); g.pecas[0].espessura='45'; g.pecas[0].origem[2]='A - 45'; const q=compilar(g,R); const c=caixas(q.f); console.log('tampo 30→45: contatos',contatos(c.r).size,'/',k0.size); }
// cavilhas
for(const v of [undefined,{L:1440,A:900,P:840}]) { const c=caixas(f,v); console.log('cavilhas',(N as any).gerarCavilhas(c.r.pecas).length); }
// CICLO
{ const q=compilar(fixa,[{tipo:'encosta',peca:'pe1',eixo:'x',lado:'min',em:{peca:'pe2',lado:'max'}},{tipo:'encosta',peca:'pe2',eixo:'x',lado:'min',em:{peca:'pe1',lado:'max'}}]); const c=caixas(q.f); console.log('CICLO: erros',JSON.stringify(c.erros).slice(0,160),'peças',c.c.length, 'validar', JSON.stringify((M as any).validarFamilia(q.f)).slice(0,160)); }
// APAGAR peça referenciada
{ const g=structuredClone(f); const e=(M as any).excluirPeca(g,'pe2'); const c=caixas(g); console.log('apagar pe2 com plano gravado: erro',e,'| resolve erros',c.erros.length,'| saiaF',c.c.find((q:any)=>q.id==='saiaF')); console.log('excluirPlano em uso ->',(M as any).excluirPlano(g,'f_pe2_x0'));
  const q=compilar({...structuredClone(fixa),pecas:fixa.pecas.filter((p:any)=>p.id!=='pe2')},R); console.log('recompilar sem pe2:',q.erros.slice(0,2), 'resolve erros', caixas(q.f).erros.slice(0,2)); }
// i em plano
{ const g=structuredClone(f); g.planos.push({id:'f_rip',nome:'x',eixo:'x',posicao:'i * 10'}); console.log('i em plano:',JSON.stringify(caixas(g).erros).slice(0,140)); }
// encolher demais
{ const c=caixas(f,{L:200}); console.log('L=200: erros',c.erros.slice(0,2),'peças',c.c.length); }
