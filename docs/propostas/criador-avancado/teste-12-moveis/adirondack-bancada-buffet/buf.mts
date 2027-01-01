import {UI,M,N,fam,caixas,compara,lista,linha,FL,mm,K,S} from './ui.mts';
// Buffet 1280 x 900 x 380, pe 250, caixa 18 mm com cantos a 45, 3 portas com quadro e palhinha
function monta(fixo:boolean,cant:'grade'|'corpo'){ const u=new UI(fixo); u.base(1280,900,380);
 u.etapa('caixa a 45°');
 if(cant==='grade'){
  const g=(a:string,b:string)=>{const o:[number,string][]=[]; for(const z of [0,1]) for(const y of [0,1,2]) {o.push([9*z+3*y,z?a+' / 2':a]); o.push([9*z+3*y+2,z?'-'+a+' / 2':'-'+a]);} return o;};
  u.peca('tampo',{papel:'topo',t:['L','P'],e:'18',o:['0','0','882']}); u.grade('tampo',g('18','')); u.abaRepetir(); u.espVivo({tipo:'peca',id:'tampo'},'z','575');
  // lateral: eixo x; face interna (x max) encurta em z: pontos x=2(18): z=0 +18 ; z=2 -18. campo z de cada ponto
  u.peca('lateral',{papel:'lateral',t:['P','650'],e:'18',o:['0','0','250']});
  const al={tipo:'peca',id:'lateral'}; u.c(4); u.ok(S.useFamilia.getState().executar('d',(f:any)=>M.adicionarDeformador(f,al,'grade')),'grade');
  for(const z of [0,2]) {if(z) u.c(2); for(const y of [0,1,2]) for(const x of [1,2]) {const d=(z?-1:1)*(x===2?18:9); u.v(String(d)); u.ok(S.useFamilia.getState().executar('p',(f:any)=>M.definirPontoGrade(f,al,0,9*z+3*y+x,['0','0',String(d)])),'pt');}}
  u.abaRepetir(); u.espVivo(al);
 } else {
  const rot=(v:any)=>[v('90','0'),'0','0'];
  const t1=u.corpo('extrusao','Tampo',v=>({forma:{tipo:'extrusao',perfil:{tipo:'poligono',pontos:K.textoParaPontos(fixo?(u.etapas[u.et].N++,'18, 0; 1262, 0; 1280, 18; 0, 18'):v('18, 0; L - 18, 0; L, 18; 0, 18'))},comprimento:v('P','500')},quadro:{origem:['0',v('P','0'),v('882','0')],rotacao:rot(v)}}),2); u.abaRepetir(); u.espVivo({tipo:'corpo',id:t1},'z','575');
  const l1=u.corpo('extrusao','Lateral',v=>({forma:{tipo:'extrusao',perfil:{tipo:'poligono',pontos:K.textoParaPontos((u.etapas[u.et].N++,'0, 0; 18, 18; 18, 632; 0, 650'))},comprimento:v('P','500')},quadro:{origem:['0',v('P','0'),v('250','0')],rotacao:rot(v)}}),2); u.espVivo({tipo:'corpo',id:l1});
  u.etapa('caixa a 45°'); u.c(4); for(const q of [t1,l1]) u.ok(K.executarCorpo('m',(f:any)=>M.editarCorpo(f,q,{material:'comp_carvalho'})),'mat');
 }
 u.etapa('fundo e divisões');
 u.peca('fundo',{papel:'fundo',t:['L - 36','614'],e:'6',o:['18','359','268']});
 u.peca('divisao',{papel:'lateral',t:['338','614'],e:'18',o:['18 + (L - 72) / 3','21','268']}); u.arranjo('divisao','x','2','(L - 72) / 3 + 18');
 u.peca('prat',{papel:'prateleira',t:['(L - 72) / 3','330'],e:'18',o:['18','25','560']}); u.arranjo('prat','x','3','(L - 72) / 3 + 18');
 u.etapa('portas quadro + palhinha');
 const w='(L - 48) / 3'; // 3 portas embutidas, folga 3: 18+3 .. ; largura = (L-36-12)/3
 u.peca('montante',{papel:'porta',t:['50','608'],e:'18',o:['21','0','271']}); u.arranjo('montante','x','3',`${w} + 3`);
 const m2=u.duplica('montante',''); u.campo(m2,'origem0',`21 + ${w} - 50 + (i - 1) * (${w} + 3)`);
 u.peca('travessa',{papel:'porta',t:[`${w} - 100`,'50'],e:'18',o:['71','0','271']}); u.arranjo('travessa','x','3',`${w} + 3`);
 const t2=u.duplica('travessa',''); u.campo(t2,'origem0',`71 + (i - 1) * (${w} + 3)`); u.campo(t2,'origem2','829');
 u.peca('palhinha',{papel:'painel',eixo:'y',t:[`${w} - 100`,'508'],e:'3',o:['71','8','321']}); u.arranjo('palhinha','x','3',`${w} + 3`);
 u.etapa('pés torneados');
 const pe=(y:string,rx:string)=>u.corpo('revolucao','Pé palito',v=>({forma:{tipo:'revolucao',perfil:{tipo:'poligono',pontos:K.textoParaPontos((u.etapas[u.et].N++,'0, 0; 10, 0; 11, 30; 17, 170; 20, 215; 16, 235; 20, 258; 0, 258'))},angulo:'360',afastamento:v('0','50')},quadro:{origem:[v('95','0'),v(y,'0'),v('0','0')],rotacao:[v(rx,'0'),v('10','0'),'0']}}),2);
 const p1=pe('40','-8'); u.abaRepetir(); u.espVivo({tipo:'corpo',id:p1});
 const q=pe('P - 40','8'); u.espVivo({tipo:'corpo',id:q});
 u.etapa('chapa e fita (selecionada)'); for(const p of fam().pecas.map((q:any)=>q.id)){ u.c(3); u.ok(S.useFamilia.getState().executar('c',(f:any)=>M.definirChapaDaPeca(f,p,p==='fundo'||p==='palhinha'?'mdf6':'mdf18')),'chapa'); u.ok(S.useFamilia.getState().executar('f',(f:any)=>M.definirFitaPreset(f,p,'so_frente','fita_pvc_1')),'fita');}
 u.pincel(fam().pecas.length); return u;}
const a=monta(false,'corpo'); console.log('== COM FORMULAS'); a.tabela(); const fa=structuredClone(fam()); const ca=caixas(fa); console.log(' erros',ca.r.erros.slice(0,4)); for(const x of ca.out) console.log('  ',x.id,x.b.join(' '));
const ca2=caixas(fa,1536);
const ms=N.malhaDasPecas(ca.r.pecas).solidas; const vp=(id:string)=>{const i=ca.r.pecas.findIndex((p:any)=>p.id===id); const s=new Set<string>(); ms.pecaDoTriangulo.forEach((q:number,t:number)=>{if(q===i) for(let k=0;k<3;k++){const j=ms.indices[t*3+k]; s.add([0,2].map(e=>mm(ms.positions[j*3+e])).join(','));}}); return [...s].join(' | ');}; 
const b=monta(true,'corpo'); console.log('== FIXO'); b.tabela(); const fb=structuredClone(fam()); const cb2=caixas(fb,1536); console.log('igual no original',compara(ca.out,caixas(fb).out)); console.log('L+20% erradas',compara(ca2.out,cb2.out));
console.log('== LISTA'); const ls=lista(ca.r); for(const l of ls) console.log('  ',linha(l));
const gc=N.gerarCavilhas(ca.r.pecas); const por:any={}; for(const x of gc){const p=ca.r.pecas[x.peca]; const k=p.id+'#'+p.indice+(p.transformacao?'*':''); por[k]=(por[k]??0)+1;} console.log('CAVILHAS',por);
const conf=N.conferirFamilia({familia:fa,pecas:ca.r.pecas,env:ca.r.env,errosResolucao:ca.r.erros}); console.log('CONF',conf.total,conf.contagem,conf.achados.slice(0,12).map((x:any)=>x.tipo+':'+x.pecas.join('|')+':'+(x.mm??x.detalhe)).join(' ; '));
console.log('PLANO',N.planoDeChapas(ls,M.CATALOGO_PADRAO).porChapa.map((c:any)=>c.chapaId+' '+c.plano.chapas.length+' chapa(s)'),'fora do plano:',N.planoDeChapas(ls,M.CATALOGO_PADRAO).semChapa.length); console.log('erros L+20%',ca2.r.erros.length); console.log('ferragens',ca.r.ferragens.map((x:any)=>x.nome+' '+x.quantidade));

const u=new UI(false); u.base(1280,900,380); u.etapa('tampo como Peça de eixo y'); u.peca('tp',{papel:'generica',eixo:'y',t:['L','18'],e:'P',o:['0','0','882']}); u.contorno('tp',[['18','0'],['L - 18','0'],['L','18'],['0','18']]); u.tabela(); let r=N.resolverFamilia(fam()); console.log(lista(r).map(linha)); u.edita('tp',p=>{p.chapa='mdf18';}); r=N.resolverFamilia(fam()); console.log('com chapa mdf18:',lista(r).map(linha), N.planoDeChapas(lista(r),M.CATALOGO_PADRAO).porChapa.map((c:any)=>[c.chapaId,c.plano.chapas.length,c.plano.naoCouberam.length]));
u.peca('p',{papel:'porta',t:['400','600'],e:'18',o:['0','0','0']}); u.peca('furo',{papel:'porta',t:['300','500'],e:'18',o:['50','0','50']}); u.edita('furo',p=>{p.vazio=true;}); const r4=N.resolverFamilia(fam()); const i=r4.pecas.filter((p:any)=>p.id!=='tp'); console.log('vol porta c/ peça vazia',N.volumeDaMalha(N.malhaDasPecas(i).solidas), 0.4*0.6*0.018, lista({pecas:i,corpos:[]}).map(linha));
// motor: grelha com contorno do tamanho da porta
const gf=M.criarCorpoPadrao('grelha','g1',{movel:true}); gf.forma={...gf.forma,contorno:{tipo:'retangulo',largura:'310',altura:'508'},padrao:'furos',passo:'14',abertura:'8',alternado:true,margem:'6',espessura:'3'}; console.log('motor grelha',M.adicionarCorpo(u&&structuredClone(fam()),gf)); const ff=structuredClone(fam()); M.adicionarCorpo(ff,gf); const rg=N.resolverFamilia(ff); console.log(rg.erros, N.malhaDosCorpos(rg.corpos).solidas.indices.length/3,'tri');
