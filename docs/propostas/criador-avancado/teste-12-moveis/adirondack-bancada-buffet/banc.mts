import {UI,M,N,fam,caixas,compara,lista,linha,FL,mm} from './ui.mts';
// Roubo: pernas laminadas (2 metades 44x110), travessas 44x110, tampo 2 pranchoes de 6 x 44 = 264, vao 39. L1250 A860 P567
function monta(fixo:boolean,cavilhas=true){ const u=new UI(fixo); u.base(1250,860,567);
 const bal=135;
 u.etapa('pernas (2 metades)');
 // metade de dentro: 807 (sobe 47 e vira espiga no tampo); fora: 760. eixo y.
 u.peca('pernaFora',{eixo:'y',t:['110','760'],e:'44',o:['135','0','0']}); u.abaRepetir(); u.espVivo({tipo:'peca',id:'pernaFora'});
 u.peca('pernaDentro',{eixo:'y',t:['110','807'],e:'44',o:['135','44','0']}); u.espVivo({tipo:'peca',id:'pernaDentro'});
 u.etapa('furas (mortises)');
 // fura da travessa curta: passante na metade de dentro, 20 x 70, baixa z 150..260 e alta z 650..760
 u.usin('pernaDentro',{tipo:'recorte',face:'a',u:'45',v:'150',l:'110',c:'20'});
 u.usin('pernaDentro',{tipo:'recorte',face:'a',u:'45',v:'650',l:'110',c:'20'});
 u.usin('pernaDentro',{tipo:'recorte',face:'a',u:'50',v:'270',l:'110',c:'60',prof:'20'});
 u.etapa('pernas de tras');
 const f2=u.duplica('pernaFora','',true); u.campo(f2,'origem0','135'); u.campo(f2,'origem1','P - 44');
 const d2=u.duplica('pernaDentro','',true); u.campo(d2,'origem0','135'); u.campo(d2,'origem1','P - 88');
 // a copia de tras precisa a fura longa na face oposta (b): editar usinagem 3 = abrir, trocar face, salvar
 u.c(4); u.edita(d2,p=>{p.usinagens[2].face='b';});
 u.etapa('travessas com espiga');
 // longa 880 com espigas de 60; ombro 760; esp 44 -> espiga 20 (metade da face): rebaixo 
 u.peca('travLonga',{eixo:'y',t:['L - 370','110'],e:'44',o:['185','44','270']});
 for(const [x] of [['0'],['L - 430']]) u.usin('travLonga',{tipo:'recorte',face:'b',u:x,v:'0',l:'110',c:'60',prof:'24'});
 const tl=u.duplica('travLonga',''); u.campo(tl,'origem0','185'); u.campo(tl,'origem1','P - 88'); u.c(8); u.edita(tl,p=>{p.usinagens.forEach((x:any)=>x.face='a');});
 // curta 476 com espigas de 44: eixo x
 u.peca('travCurta',{eixo:'x',t:['P - 88','110'],e:'44',o:['168','44','150']});
 for(const x of ['0','P - 132']) for(const face of ['a','b']) u.usin('travCurta',{tipo:'recorte',face,u:x,v:'0',l:'110',c:'44',prof:'12'});
 u.espVivo({tipo:'peca',id:'travCurta'});
 const tc=u.duplica('travCurta','',true); u.campo(tc,'origem0','168'); u.campo(tc,'origem2','650');
 u.etapa('tampo');
 u.peca('prancha',{eixo:'y',t:['L','100'],e:'44',o:['0','(i > 1 ? i : 0) * 44','760']}); u.campo('prancha','repetir','5');
 const p2=u.duplica('prancha',''); u.campo(p2,'origem0','0'); u.campo(p2,'origem1','P - 44 - (i > 1 ? i : 0) * 44');
 u.peca('pranchaFura',{eixo:'y',t:['L','100'],e:'44',o:['0','44','760']});
 u.usin('pranchaFura',{tipo:'recorte',face:'a',u:'135',v:'0',l:'47',c:'110'}); u.usin('pranchaFura',{tipo:'recorte',face:'a',u:'L - 245',v:'0',l:'47',c:'110'});
 const p3=u.duplica('pranchaFura',''); u.campo(p3,'origem0','0'); u.campo(p3,'origem1','P - 88');
 u.pincel(fam().pecas.length); return u;}
const a=monta(false); console.log('== COM FORMULAS'); a.tabela(); const fa=structuredClone(fam()); const ca=caixas(fa); console.log(' erros',ca.r.erros.slice(0,4)); for(const x of ca.out) if(!/prancha#[3-9]/.test(x.id)) console.log('  ',x.id,x.b.join(' '));
const ca2=caixas(fa,1500);
const b=monta(true); console.log('== FIXO'); b.tabela(); const fb=structuredClone(fam()); const cb2=caixas(fb,1500); console.log('igual no tamanho original',compara(ca.out,caixas(fb).out)); console.log('L+20% erradas',compara(ca2.out,cb2.out));
console.log('== LISTA'); for(const l of lista(ca.r)) console.log('  ',linha(l));
console.log('== LISTA com cavilhas'); for(const l of lista(ca.r,true)) console.log('  ',linha(l));
const gc=N.gerarCavilhas(ca.r.pecas); const por:any={}; for(const x of gc){const p=ca.r.pecas[x.peca]; const k=p.id+'#'+p.indice+(p.transformacao?'*':''); por[k]=(por[k]??0)+1;} console.log('CAVILHAS',por);
const conf=N.conferirFamilia({familia:fa,pecas:ca.r.pecas,env:ca.r.env,errosResolucao:ca.r.erros}); console.log('CONF',conf.total,conf.contagem,conf.achados.slice(0,12).map((x:any)=>x.tipo+':'+x.pecas.join('|')+':'+(x.mm??x.detalhe)).join(' ; '));
// perna macica: fura na face lateral
const u=new UI(false); u.base(1250,860,567); u.peca('perna',{eixo:'y',t:['110','760'],e:'88',o:['135','0','0']});
u.usin('perna',{tipo:'recorte',face:'l',u:'325',v:'44',l:'70',c:'20',prof:'60'});
u.usin('perna',{tipo:'furo',face:'l',u:'325',v:'44',d:'10',prof:'30'});
// usinagem muda a malha? + travessa encostada: cavilha automatica nas duas pecas
const v0=N.volumeDaMalha(N.malhaDasPecas(N.resolverFamilia(fam()).pecas).solidas); u.usin('perna',{tipo:'recorte',face:'a',u:'40',v:'300',l:'70',c:'20',prof:'40'}); const v1=N.volumeDaMalha(N.malhaDasPecas(N.resolverFamilia(fam()).pecas).solidas); console.log('volume com/sem fura',v0,v1);
u.peca('trav',{eixo:'y',t:['760','110'],e:'44',o:['245','22','270']}); const rr=N.resolverFamilia(fam()); console.log('perna eixo y x travessa eixo y (topo):',N.gerarCavilhas(rr.pecas).length);
u.edita('perna',p=>{p.eixo='x';p.tamanho=['88','760'];p.espessura='110';p.usinagens=[];}); const r2=N.resolverFamilia(fam()); console.log('perna eixo x x travessa:',N.gerarCavilhas(r2.pecas).map((x:any)=>r2.pecas[x.peca].id+' '+x.usinagem.face+' u'+mm(x.usinagem.u)+' v'+mm(x.usinagem.v)+' Ø'+mm(x.usinagem.diametro)+' p'+mm(x.usinagem.profundidade)).join(' ; '));
// espelho vivo: a copia muda de lugar p/ cavilhas?
u.ok((await import('./ui.mts')).S.useFamilia.getState().executar('e',(f:any)=>M.ativarEspelho(f,{tipo:'peca',id:'perna'},'x')),'esp'); u.campo('trav','tamanho0','L - 490'); const r3=N.resolverFamilia(fam()); console.log('com a 2a perna por espelho vivo:',r3.pecas.map((p:any)=>p.id+(p.transformacao?'*':'')+' x'+p.origem.map(mm)),N.detectarContatos(r3.pecas).map((c:any)=>`${c.baixo}-${c.cima} ${c.eixo}@${mm(c.plano)}`),N.gerarCavilhas(r3.pecas).map((x:any)=>x.peca+x.usinagem.face+' u'+mm(x.usinagem.u)).join(' ; '));
const io:any=await import('../../../../../packages/io/src/index.ts'); const dx=io.dxfDasPecas(FL.pecasEfetivas(ca.r.pecas,false)); console.log('DXF linhas',dx.length,[...new Set(dx.match(/^(USIN\w*|FURO\w*|RASGO\w*|RECORTE\w*|CONTORNO\w*|[A-Z_]{4,})$/gm))].slice(0,30));

const so=(f:any)=>f.r.pecas.filter((p:any)=>p.id==='pernaDentro'); const s1=so(ca); for(const p of s1){const d=io.dxfDasPecas([p]); console.log('DXF',p.nome,!!p.transformacao,'recortes', JSON.stringify(p.usinagens.map((q:any)=>[q.face,mm(q.u),mm(q.v)])), 'hash', d.replace(/[^0-9.\n]/g,'').length);} 
console.log('dxf iguais?', io.dxfDasPecas([s1[0]]).replace(/espelhada/g,'')===io.dxfDasPecas([{...s1[1],nome:s1[0].nome}]));
console.log('semChapa',N.planoDeChapas(lista(ca.r),M.CATALOGO_PADRAO).semChapa.length,'linhas de',lista(ca.r).length,'| chapas catalogo',M.CATALOGO_PADRAO.chapas.map((c:any)=>c.id).join());
