import {UI,M,N,fam,caixas,compara,lista,linha,FL} from './ui.mts';
function monta(fixo:boolean){ const u=new UI(fixo); u.base(717,960,1000); const S=20,B=26;
 u.etapa('pernas e apoios');
 u.peca('perna',{eixo:'x',t:['89','549'],e:'38',o:['0','0','0']}); u.abaRepetir(); u.espVivo({tipo:'peca',id:'perna'});
 u.peca('apoioBraco',{eixo:'x',t:['711','89'],e:'38',o:['38','0','460']}); u.contorno('apoioBraco',[['0','0'],['668','0'],['711','89'],['0','89']]); u.espVivo({tipo:'peca',id:'apoioBraco'});
 u.etapa('longarinas inclinadas');
 // 941 x 89 a 20 graus: dy=884, dz=322, altura vertical 94.7
 u.peca('longarina',{eixo:'x',t:['884','417'],e:'19',o:['57','19','0']}); u.contorno('longarina',[['0','322'],['853','11.5'],['884','0'],['884','94.7'],['0','417']]); u.espVivo({tipo:'peca',id:'longarina'});
 u.etapa('quadro do encosto');
 // lateral do encosto 527 x 89 a 26 graus: dy=231, dz=474
 u.peca('latEnc',{eixo:'x',t:['311','513'],e:'38',o:['76','490','100']}); u.contorno('latEnc',[['0','39'],['80','0'],['311','474'],['231','513']]); u.espVivo({tipo:'peca',id:'latEnc'});
 u.peca('travEncM',{eixo:'y',t:['L - 228','89'],e:'38',o:['114','656.6','480.5']}); u.inclina('travEncM','26');
 const t2=u.duplica('travEncM','x'); u.campo(t2,'origem0','114'); u.campo(t2,'origem1','515'); u.campo(t2,'origem2','190');
 u.peca('travTopo',{eixo:'y',t:['L - 152','89'],e:'19',o:['76','769.7','712.4']}); u.inclina('travTopo','26');
 u.etapa('assento');
 u.peca('frente',{eixo:'y',t:['L - 76','89'],e:'19',o:['38','0','328']});
 u.peca('apoioMeio',{eixo:'x',t:['420','250'],e:'19',o:['L / 2 - 9.5','19','167']}); u.contorno('apoioMeio',[['0','155'],['415','4'],['420','97'],['0','250']]);
 u.peca('ripaAssento',{t:['L - 76','89'],e:'19',o:['38','19','417']}); u.inclina('ripaAssento','-20'); u.arranjo('ripaAssento','y','5','89.5'); u.campo('ripaAssento','origem2','417 - (i - 1) * 32.6');
 u.etapa('encosto em arco');
 const z=(x:string)=>`382.3 + sqrt(243740 - (${x}) * (${x}))`;
 const w='(L - 184) / 6';
 if(!fixo){ // uma peca repetida, formulas com i
  u.peca('ripaEnc',{eixo:'y',t:[w,'876'],e:'19',o:[`76 + (i - 1) * ((L - 184) / 6 + 6.4)`,'472.9','147']});
  const d=(k:number)=>`76 + (i - 1) * ((L - 184) / 6 + 6.4) + (L - 184) / 6 * ${k} - L / 2`;
  u.contorno('ripaEnc',[['0','0'],[w,'0'],[w,z(d(1))],[`${w} / 2`,z(d(.5))],['0',z(d(0))]]); u.campo('ripaEnc','repetir','6'); u.inclina('ripaEnc','26');
 } else for(const k of [0,1,2]){ const x0=76+k*95.2; const zz=(x:number)=>String(Math.round((382.3+Math.sqrt(493.7**2-(x0+x-358.5)**2))*10)/10);
  const id='ripaEnc'+k; u.peca(id,{eixo:'y',t:['88.8','876'],e:'19',o:[String(x0),'472.9','147']}); u.contorno(id,[['0','0'],['88.8','0'],['88.8',zz(88.8)],['44.4',zz(44.4)],['0',zz(0)]]); u.inclina(id,'26'); u.espVivo({tipo:'peca',id}); }
 u.etapa('bracos'); u.peca('braco',{t:['89','732'],e:'19',o:['10','-19','549']});
 // contorno curvo do braco (classico): 6 vertices, raio por vertice
 u.contorno('braco',[['0','0'],['89','0'],['89','450'],['60','732'],['20','732'],['0','450']]); u.raios('braco','40; 40; 200; 15; 15; 200'); u.espVivo({tipo:'peca',id:'braco'});
 u.pincel(fam().pecas.length); return u;}
const a=monta(false); console.log('== COM FORMULAS'); a.tabela(); const fa=structuredClone(fam());
const ca=caixas(fa); console.log(' erros',ca.r.erros.slice(0,4)); for(const x of ca.out) console.log('  ',x.id,x.b.join(' '));
const ca2=caixas(fa,860);
const b=monta(true); console.log('== FIXO'); b.tabela(); const fb=structuredClone(fam()); const cb=caixas(fb); 
console.log('pecas',ca.out.length,cb.out.length,'definidas',fa.pecas.length,fb.pecas.length);
const cb2=caixas(fb,860);
// certo = posicao com formulas. ripas do encosto com ids diferentes: compara por ordem
const norm=(o:any[])=>o.map(x=>x).sort((p,q)=>p.id<q.id?-1:1);
const cmp=compara(ca2.out,cb2.out.filter((x:any)=>!/ripaEnc/.test(x.id))); console.log('fixo L+20% erradas (sem ripas do encosto)',cmp);
console.log('ripas encosto formula',ca2.out.filter((x:any)=>/ripaEnc/.test(x.id)).map((x:any)=>x.b[0]+'..'+x.b[3]).join(' | ')); console.log('ripas encosto fixo',cb2.out.filter((x:any)=>/ripaEnc/.test(x.id)).map((x:any)=>x.b[0]+'..'+x.b[3]).join(' | '));
console.log('== LISTA'); for(const l of lista(ca.r)) console.log('  ',linha(l));
const conf=N.conferirFamilia({familia:fa,pecas:ca.r.pecas,env:ca.r.env,errosResolucao:ca.r.erros}); console.log('CONF',conf.total,conf.achados.slice(0,20).map((x:any)=>x.tipo+':'+x.pecas.join('|')+':'+(x.mm??x.detalhe)).join(' ; '));
const gc=N.gerarCavilhas(ca.r.pecas); const por:any={}; for(const x of gc){const p=ca.r.pecas[x.peca]; const k=p.id+(p.transformacao?'*':''); por[k]=(por[k]??0)+1;} console.log('CAVILHAS',por);
console.log('espelhar em X ripa com contorno:',M.espelharPecaEmX(structuredClone(fa),'ripaEnc'));
console.log('ferragens restantes',ca.r.ferragens.map((x:any)=>x.nome+' '+x.quantidade));
console.log('erros com formulas L=860:',ca2.r.erros.length);
