import {S,N,M,C,comecar,etapa,geo,fam,tabela,c,k,ult,ok,mm,redim,compara} from './lib.mts';
// referência: 110 x 87 x 32 cm, três pés redondos, borda arredondada. Contorno: 8 pontos, um reentrante (curva de rim)
const q=[[.10,.0],[.55,-.02],[1.0,.06],[1.02,.62],[.80,1.03],[.50,.80],[.18,1.02],[-.02,.60]];
function monta(F:boolean,raio:string){comecar(1100,320,870);
 etapa('tampo: extrusão, polígono, raio, borda');S.novo('extrusao');S.perfilTipo('poligono');
 S.pontos(q.map(([x,y])=>F?`L*${x}, P*${y}`:`${Math.round(1100*x!)}, ${Math.round(870*y!)}`).join('; '));
 S.perfil('raioCanto',raio);S.forma('comprimento','40');S.forma('arredondarArestas','12');S.orig(null,null,F?'A-40':'280');S.mat('comp_carvalho');
 etapa('pés: extrusão + matriz circular');S.novo('extrusao');S.perfil('diametro','180');S.forma('comprimento',F?'A-40':'280');
 S.orig(F?'L/2':'550',F?'P*0.17':'150',null);S.mat('comp_carvalho');
 S.circular({tipo:'corpo',id:ult()},'3',null,F?'L/2':'550',F?'P/2':'435');
 return fam();}
for(const r of ['250','200','170','150','120','90']){const f=monta(false,r);const g=geo(f);console.log('raioCanto',r,JSON.stringify(g.r.erros).slice(0,200),g.o.length, g.o[0]?.b);}
const out:any[]=[];
const RAIO=process.argv.at(-1)!;
for(const F of [false,true]){const f=monta(F,RAIO);tabela();let g=geo(f);console.log(JSON.stringify(g.r.erros));g.o.forEach((x:any)=>console.log('  ',x.id,x.b.join(' .. ')));
 console.log('  lista',(N as any).listaDePecas(g.r.pecas,g.r.corpos).map((l:any)=>`${l.quantidade}x ${l.nome} ${l.comprimento}x${l.largura}x${l.espessura} ch:${l.chapa}`).join(' | '));
 g=geo(redim(f,{L:1320}));out.push(g);g.o.forEach((x:any)=>console.log('   +20',x.id,x.b.join(' .. ')));}
console.log(compara(out[0],out[1]));
// maior ângulo entre segmentos do contorno (suavidade)
{const f=monta(false,RAIO);const r:any=N.resolverFamilia(f);const e=r.corpos[0].forma.perfil.externo;const n=e.length/2;let mx=0,reto=0;for(let i=0;i<n;i++){const p=(j:number)=>[e[((j+n)%n)*2],e[((j+n)%n)*2+1]];const [a,b,d]=[p(i-1),p(i),p(i+1)];const u=[b[0]-a[0],b[1]-a[1]],v=[d[0]-b[0],d[1]-b[1]];mx=Math.max(mx,Math.abs(Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1]))*180/Math.PI);reto=Math.max(reto,Math.hypot(...v)*1000);}console.log('contorno pontos',n,'quina máx (graus)',mx.toFixed(1),'maior trecho reto mm',reto.toFixed(0));
console.log('conferir',JSON.stringify((N as any).conferirFamilia({familia:f,pecas:r.pecas,env:r.env,errosResolucao:r.erros})).slice(0,200));}
