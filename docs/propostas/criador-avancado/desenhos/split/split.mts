import { bancada, historia, M, N } from '../story.mts';
import { corCssDoDominio } from '../../../../../packages/render/src/index.ts';
const g:any=M, n_:any=N; const L=840,P=205,A=295;
type Q=[number,0|1,number,0|1,(0|1)?]; // y0 + yP*P, z0 + zA*A, canto
const fy=(q:Q,d=0)=>q[1]?`P - ${-(q[0]+d)}`.replace('- -','+ '):`${+(q[0]+d).toFixed(3)}`, fz=(q:Q,d=0)=>q[3]?`A - ${-(q[2]+d)}`.replace('- -','+ '):`${+(q[2]+d).toFixed(3)}`;
const num=(q:Q):[number,number]=>[q[0]+q[1]*P,q[2]+q[3]*A];
/** deslocamento para dentro (esquerda do sentido) em cada ponto */
function desl(qs:Q[],e:number,fechado:boolean):[number,number][]{ const p=qs.map(num),n=p.length; const u=(a:number[],b:number[])=>{const d=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [(b[0]-a[0])/d,(b[1]-a[1])/d]};
  return p.map((c,i)=>{const a=p[fechado?(i+n-1)%n:Math.max(0,i-1)],b=p[fechado?(i+1)%n:Math.min(n-1,i+1)];let d1=i===0&&!fechado?u(c,b):u(a,c),d2=i===n-1&&!fechado?u(a,c):u(c,b);const n1=[-d1[1],d1[0]],n2=[-d2[1],d2[0]];const k=1+n1[0]*n2[0]+n1[1]*n2[1];return [e*(n1[0]+n2[0])/k,e*(n1[1]+n2[1])/k]}); }
const pts=(qs:Q[],d?:[number,number][])=>qs.map((q,i)=>[fy(q,d?.[i][0]),fz(q,d?.[i][1])]);
const cantos=(qs:Q[],o=0)=>qs.flatMap((q,i)=>q[4]?[i+o]:[]);
const laco=(qs:Q[],d?:[number,number][])=>({tipo:'pontos',curva:true,cantos:cantos(qs),pontos:pts(qs,d)});
/** tira de espessura e ao longo da linha */
const tira=(qs:Q[],e:number)=>{const q=qs.map(x=>[...x] as Q);q[0][4]=1;q[q.length-1][4]=1;const inn=[...q].reverse(),di=desl(q,e,false).reverse();return {tipo:'pontos',curva:true,cantos:[...cantos(q),...cantos(inn,q.length)],pontos:[...pts(q),...pts(inn,di)]}};
const FR:Q[]=[[56,0,0,1],[24,0,-8,1],[7,0,-34,1],[1,0,-90,1],[1,0,130,0],[3.5,0,102,0],[6,0,88,0,1],[10,0,86,0,1]];
const BOCA:Q[]=[[20,0,62,0],[38,0,40,0],[62,0,20,0],[84,0,8,0]];
const PERFIL:Q[]=[[0,1,0,0,1],[0,1,0,1,1],...FR,...BOCA,[104,0,0,0]];
const b=bancada(); await b.chamar('criador.criar',{nome:'Split',tipo:'livre',largura:L,profundidade:P,altura:A});
const exige=(r:string|null)=>{if(r)throw new Error(r)};
exige(g.adicionarParametro(b.familia(),{id:'abre',nome:'Abertura da aleta',tipo:'angulo',escopo:'instancia',padrao:22,min:0,max:60,passo:1,grupo:'Aleta'}));
async function corpo(id:string,nome:string,forma:any,origem:string[],rot:string[]|null,material:string,extra:any={}){ const num_=JSON.parse(JSON.stringify(forma)); await b.chamar('criador.corpo',{id,nome,forma:num_,material,posicao:[0,0,0],...extra}); exige(g.editarCorpo(b.familia(),id,{quadro:{origem,...(rot?{rotacao:rot}:{})}})); }
const X=['90','0','90'];
const lat=(id:string,nome:string,perfilExt:any,x:string,comp:string,mat:string,extra:any={},furos?:any[],arred='0')=>corpo(id,nome,{tipo:'extrusao',perfil:{tipo:'contorno',externo:perfilExt,...(furos?{furos}:{})},comprimento:comp,arredondarArestas:arred},[x,'0','0'],X,mat,extra);
const guarda=()=>structuredClone(b.familia());
const conf=async(t:string)=>{const c:any=await b.chamar('criador.conferir',{});console.log(t,JSON.stringify(c).slice(0,2600))};
// ponto minimo so para a cena 1 encostar na parede
await corpo('guia','guia',{tipo:'extrusao',perfil:{tipo:'retangulo',largura:'1',altura:'1'},comprimento:'1'},['L / 2','P - 0.5','0'],null,'comp_branco'); const f1=guarda(); await b.chamar('criador.remover',{ids:['guia']});
// 2: puxado ja oco
const BR='comp_branco',CZ='comp_pvc_cinza',PT='comp_preto_fosco',GF='comp_grafite';
await lat('casca','Casca de ABS',laco(PERFIL),'12','L - 24',BR,{},[laco([...PERFIL],desl(PERFIL,3,true))]); const f2=guarda();
// 3: tampas e cortes de verdade (vazio)
await lat('tampaE','Tampa esquerda',laco(PERFIL),'0','12',BR,{},undefined,'3'); await lat('tampaD','Tampa direita',laco(PERFIL),'L - 12','12',BR,{},undefined,'3');
const corte=BOCA.map(q=>[...q] as Q);
{const d1=desl(corte,8,false),d2=desl(corte,-8,false);const r=[...corte].reverse(); await lat('corteSaida','Corte da saida',{tipo:'pontos',curva:true,cantos:[0,3,4,7],pontos:[...pts(corte,d2),...pts(r,d1.reverse())]},'30','L - 60',BR,{vazio:true});}
await corpo('corteTopo','Corte da entrada',{tipo:'extrusao',perfil:{tipo:'retangulo',largura:'L - 60',altura:'P - 88'},comprimento:'12'},['L / 2','(66 + P - 22) / 2','A - 6'],null,BR,{vazio:true}); const f3=guarda();
await conf('com vazio');
// 4: casca em partes equivalente (o vazio cortaria tambem a aleta)
await b.chamar('criador.remover',{ids:['corteSaida','corteTopo','casca']});
await lat('pontaE','Casca, ponta esquerda',laco(PERFIL),'12','18',BR,{},[laco(PERFIL,desl(PERFIL,3,true))]); await lat('pontaD','Casca, ponta direita',laco(PERFIL),'L - 30','18',BR,{},[laco(PERFIL,desl(PERFIL,3,true))]);
await lat('frente','Casca, frente',tira([[66,0,0,1],...FR,BOCA[0]],3),'30','L - 60',BR); await lat('costas','Casca, costas e fundo',tira([BOCA[3],[104,0,0,0],[0,1,0,0,1],[0,1,0,1,1],[-22,1,0,1]],3),'30','L - 60',BR);
const soCasca=guarda();
await lat('dutoTras','Duto: parede de tras',tira([[86,0,10,0],[112,0,26,0],[140,0,62,0],[158,0,110,0],[160,0,165,0]],2),'30','L - 60',GF); await lat('dutoFrente','Duto: lingua',tira([[74,0,120,0],[60,0,92,0],[36,0,72,0],[20,0,65,0]].map(q=>q as Q),2),'30','L - 60',GF);
await corpo('turbina','Turbina tangencial',{tipo:'extrusao',perfil:{tipo:'circulo',diametro:'88',segmentos:'40'},comprimento:'L - 70'},['35','112','138'],X,PT);
await lat('vertical','Aletas verticais',{tipo:'pontos',curva:false,pontos:[['66','40'],['92','26'],['118','52'],['122','88'],['84','96'],['58','91']]},'45','2',CZ,{matriz:{tipo:'linear',quantidade:'floor((L - 90) / 50) + 1',passo:['50','0','0']}});
{const c:Q[]=([[-39,0,30.5,0],[-22,0,10,0],[2,0,-10,0],[23,0,-21.5,0]] as Q[]); await corpo('aleta','Aleta',{tipo:'extrusao',perfil:{tipo:'contorno',externo:tira(c,5)},comprimento:'L - 64',arredondarArestas:'1'},['32','60','30'],['90','-abre','90'],BR);}
const f3b=guarda();
for(const [k,xx] of [['E','8'],['D','L - 40']]) await corpo('eixo'+k,'Eixo da aleta',{tipo:'extrusao',perfil:{tipo:'circulo',diametro:'7',segmentos:'20'},comprimento:'32'},[xx,'60','30'],X,BR);
await corpo('filtro','Filtro de ar',{tipo:'extrusao',perfil:{tipo:'retangulo',largura:'L - 60',altura:'P - 92'},comprimento:'2'},['L / 2','(66 + P - 22) / 2','A - 7'],null,PT);
await corpo('grelha','Grelha de entrada',{tipo:'grelha',contorno:{tipo:'retangulo',largura:'L - 60',altura:'P - 88',raio:'2'},espessura:'5',margem:'5',padrao:'rasgos',passo:'9',abertura:'5.5',angulo:'0',travessas:'9',larguraTravessa:'4'},['L / 2','(66 + P - 22) / 2','A - 5'],null,BR);
const DF=['90','0','0']; const fr=(id:string,nome:string,x:string,z:string,w:string,h:string,y:string,e:string,r:string,m:string)=>corpo(id,nome,{tipo:'extrusao',perfil:{tipo:'retangulo',largura:w,altura:h,raioCanto:r},comprimento:e},[x,y,z],DF,m);
await fr('visor','Visor','L - 110','A / 2 + 20','58','26','3','3.6','7',PT);
const seg:Record<string,[number,number,number,number]>={a:[0,7,7,1.6],g:[0,0,7,1.6],d:[0,-7,7,1.6],b:[3.5,3.5,1.6,6],c:[3.5,-3.5,1.6,6],f:[-3.5,3.5,1.6,6],e:[-3.5,-3.5,1.6,6]};
for(const [k,ss,dx] of [['d2','abged',-7.5],['d4','fgbc',7.5]] as const) for(const s of ss){const [sx,sz,w,h]=seg[s]; await fr(k+s,'Numero do visor',`L - 110 + ${dx+sx}`,`A / 2 + 20 + ${sz}`,String(w),String(h),'-0.5','0.8','0.5','comp_lampada_acesa_6500');}
// costas: suporte, tubos e mangueira
const YB='P'; const cil=(id:string,nome:string,d:string,x:string,z:string,comp:string,m:string,dentro?:string)=>corpo(id,nome,{tipo:'extrusao',perfil:dentro?{tipo:'anel',diametroExterno:d,diametroInterno:dentro,segmentos:'32'}:{tipo:'circulo',diametro:d,segmentos:'32'},comprimento:comp},[x,`P + ${comp} - 1`,z],DF,m);
await corpo('suporte','Suporte de parede (chapa)',{tipo:'extrusao',perfil:{tipo:'contorno',externo:{tipo:'retangulo',largura:'L - 200',altura:'A * 0.5',raio:'8'},furos:[-0.36,-0.12,0.12,0.36].map(k=>({tipo:'retangulo',centro:[`(L - 200) * ${k}`,'0'],largura:'(L - 200) * 0.17',altura:'A * 0.22',raio:'10'}))},comprimento:'2'},['L / 2','P + 2','A * 0.68'],DF,'comp_aco_galv');
const cx='L - 130', cz='52';
await cil('gasIso','Tubo de gas: isolante','24',`${cx} - 15`,`${cz} + 8`,'34',GF,'12.7'); await cil('gas','Tubo de gas, cobre 1/2"','12.7',`${cx} - 15`,`${cz} + 8`,'50','comp_cobre');
await cil('liqIso','Tubo de liquido: isolante','17',`${cx} + 12`,`${cz} + 8`,'34',GF,'6.35'); await cil('liq','Tubo de liquido, cobre 1/4"','6.35',`${cx} + 12`,`${cz} + 8`,'50','comp_cobre');
await cil('dreno','Mangueira do dreno','18',cx,`${cz} - 17`,'44','comp_pvc_branco','14'); await cil('cabo','Cabo de forca','9',cx,`${cz} + 26`,'44',PT);
const lig=(id:string,nome:string,dominio:string,pos:string[],dir:string[],sec:any,fluxo:string,prop?:any)=>exige(g.adicionarLigacao(b.familia(),{id,nome,dominio,secao:sec.diametro?'redonda':'retangular',posicao:pos,direcao:dir,fluxo,...sec,...(prop?{propriedades:prop}:{})}));
lig('gas','Linha de gas','refrigerante',[`${cx} - 15`,'P',`${cz} + 8`],['0','1','0'],{diametro:'12.7'},'ambos'); lig('liquido','Linha de liquido','refrigerante',[`${cx} + 12`,'P',`${cz} + 8`],['0','1','0'],{diametro:'6.35'},'ambos');
lig('dreno','Dreno','esgoto',[cx,'P',`${cz} - 17`],['0','1','0'],{diametro:'18'},'saida'); lig('forca','Forca 220 V','eletrica_forca',[cx,'P',`${cz} + 26`],['0','1','0'],{diametro:'9'},'entrada',{tensao:'220',potencia:'1100'});
lig('sopro','Saida de ar','ar_insuflamento',['L / 2','0','30'],['0','-1','0'],{largura:'L - 60',altura:'80'},'saida'); lig('retorno','Entrada de ar','ar_retorno',['L / 2','P / 2','A'],['0','0','1'],{largura:'L - 60',altura:'P - 88'},'entrada');
const f4=guarda(); await conf('pronto');
console.log('validar',g.validarFamilia(f4).filter((x:any)=>x.nivel==='erro').length,'erros');
const R=(f:any)=>n_.resolverFamilia(f); const r=R(f4); console.log('ligacoes',r.ligacoes.map((l:any)=>l.id+' '+l.posicao.map((v:number)=>Math.round(v*1000))+' dir '+l.direcao+' '+corCssDoDominio(l.dominio)).join(' | '));
// C: muda medidas
for(const m of [{},{largura:1000},{largura:1000,altura:330,profundidade:230},{altura:250},{altura:200}]){ const b2:any=structuredClone(f4); for(const [k,c] of [['L','largura'],['A','altura'],['P','profundidade']]) if((m as any)[c]) exige(g.definirMedidaFinal(b2,k,(m as any)[c])); const q=R(b2); const env=q.env; const bb=(id:string)=>{const cs=q.corpos.filter((c:any)=>c.id===id||c.corpoId===id||c.defId===id);return cs.length}; console.log(JSON.stringify(m),'L',env.L,'A',env.A,'P',env.P,'erros',(q.erros??q.diagnosticos??[]).length,'verticais',bb('vertical'),'msg',(q.erros??[]).slice(0,2).map((e:any)=>e.mensagem??e).join(';'),'dreno',q.ligacoes.find((l:any)=>l.id==='dreno').posicao.map((v:number)=>Math.round(v*1000)).join(',')); }
globalThis.__f4=f4; (await import('node:fs')).writeFileSync((process.env.CRIADOR_SAIDA ?? 'test-results/criador') + '/split.json',JSON.stringify(f4));
// quadros
const P3=(x:number,q:Q):[number,number,number]=>[x,...num(q)]; 
function suave(qs:Q[]):[number,number][]{const p=qs.map(num),n=p.length,o:[number,number][]=[];const v=(i:number)=>!!qs[i][4];for(let i=0;i<n;i++){const a=p[(i+n-1)%n],b_=p[i],c=p[(i+1)%n],d=p[(i+2)%n],j=(i+1)%n;if(v(i)&&v(j)){o.push(b_);continue;}for(let k=0;k<8;k++){const s=k/8,s2=s*s,s3=s2*s;o.push([0,1].map(e=>{const m1=v(i)?c[e]-b_[e]:(c[e]-a[e])/2,m2=v(j)?c[e]-b_[e]:(d[e]-b_[e])/2;return (2*s3-3*s2+1)*b_[e]+(s3-2*s2+s)*m1+(-2*s3+3*s2)*c[e]+(s3-s2)*m2}) as [number,number]);}}return o;}
const curva=suave(PERFIL);
const h=historia('split',{L,P,A,az:-34,el:14,zoom:1.3}); const cxa={t:'caixa',min:[0,0,0],max:[L,P,A]} as any; const W='parede';
h.quadro({titulo:'Desenhar o perfil de lado',ferramenta:'Desenhar e puxar',modo:'modelar',familia:f1,fundo:W,az:-52,el:16,zoom:1.35,anot:[cxa,{t:'plano',pts:[[0,0,0],[0,P,0],[0,P,A],[0,0,A]]},{t:'linha',pts:curva.map(c=>[0,...c]),fechada:true},...PERFIL.filter((_,i)=>![8,9].includes(i)).map(q=>({t:'alca',p:P3(0,q)})),{t:'cota',de:[0,0,-22],ate:[L,0,-22],texto:'840'},{t:'cota',de:[-45,P,0],ate:[-45,P,A],texto:'295'},{t:'cota',de:[0,0,A+25],ate:[0,P,A+25],texto:'205'}]} as any);
h.quadro({titulo:'Puxar na largura, já oco',ferramenta:'Casca',modo:'modelar',familia:f2,novo:['casca'],fundo:W,az:-52,el:16,zoom:1.35,anot:[{t:'linha',pts:curva.map(c=>[12,...c]),fechada:true},{t:'seta',de:[300,0,150],ate:[620,0,150],texto:'puxar 840'},{t:'selo',p:[12,1,200],texto:'parede de 3 mm',d:[-40,70]}]} as any);
const lin=(x0:number,x1:number)=>[...BOCA.map(q=>P3(x0,q)),...[...BOCA].reverse().map(q=>P3(x1,q))];
const meio:any=structuredClone(f4); meio.corpos=meio.corpos.filter((c:any)=>['tampaE','tampaD','pontaE','pontaD','frente','costas','dutoTras','dutoFrente','turbina','filtro'].includes(c.id));
h.quadro({titulo:'Cortar a saída e a entrada de ar',ferramenta:'Desenhar e puxar',modo:'modelar',familia:meio,fundo:W,el:14,zoom:1.5,anot:[{t:'linha',pts:lin(30,L-30),fechada:true,cor:'laranja'},{t:'linha',pts:[[30,66,A],[L-30,66,A],[L-30,P-22,A],[30,P-22,A]],fechada:true,pontos:true,cor:'laranja'},{t:'seta',de:[380,-110,-40],ate:[380,30,48],texto:'empurrar'},{t:'seta',de:[380,110,A+110],ate:[380,110,A+5]},{t:'selo',p:[640,45,38],texto:'miolo: bloco pronto',d:[30,66]}]} as any);
const dig=f4.corpos.filter((c:any)=>/^d[24]/.test(c.id)).map((c:any)=>c.id); const tras=['suporte','gasIso','gas','liqIso','liq','dreno','cabo'];
const solto:any=structuredClone(f4); const mv=(id:string,d:number[])=>{const c=solto.corpos.find((c:any)=>c.id===id);c.quadro.origem=c.quadro.origem.map((o:string,i:number)=>`(${o}) + ${d[i]}`)}; mv('aleta',[0,-110,-75]); mv('grelha',[0,0,85]); mv('visor',[0,-130,0]); solto.parametros.find((p:any)=>p.id==='abre').padrao=0;
h.quadro({titulo:'Encaixar aleta, grelha e visor',ferramenta:'Mover e encostar',modo:'modelar',familia:solto,novo:['aleta','grelha','visor'],esconder:[...tras,...dig],fundo:W,el:14,zoom:1.42,alvo:[L/2,P/2,128],anot:[{t:'seta',de:[420,-80,-35],ate:[420,35,42]},{t:'seta',de:[420,122,A+80],ate:[420,122,A+4]},{t:'seta',de:[L-110,-122,A/2+20],ate:[L-110,0,A/2+20]},{t:'selo',p:[640,-80,-52],texto:'aleta: prende no eixo',d:[40,46]},{t:'selo',p:[200,110,A+85],texto:'grelha: ripas repetidas',d:[20,-40]},{t:'selo',p:[L-90,-130,A/2+12],texto:'visor',d:[40,60]}]} as any);
const cor=(id:string)=>corCssDoDominio(r.ligacoes.find((l:any)=>l.id===id).dominio); const lg=(id:string,texto:string,d:number[],comp=34)=>{const l=r.ligacoes.find((x:any)=>x.id===id);return {t:'lig',p:l.posicao.map((v:number,i:number)=>v*1000+l.direcao[i]*52),dir:l.direcao,cor:cor(id),texto,d,comp}};
h.quadro({titulo:'Pôr os pontos de ligação atrás',ferramenta:'Ponto de ligação (novo)',modo:'modelar',familia:f4,az:146,el:14,zoom:3.1,alvo:[L-175,P+20,92],anot:[lg('forca','elétrica 220 V',[110,-120]),lg('gas','gás, cobre 1/2"',[200,-50]),lg('liquido','líquido, cobre 1/4"',[-170,-90]),lg('dreno','dreno',[130,40])]} as any);
h.quadro({titulo:'Pronto na parede',ferramenta:'Material',modo:'configurar',familia:f4,esconder:tras,fundo:W,el:5,zoom:1.5} as any);
h.gravar();
