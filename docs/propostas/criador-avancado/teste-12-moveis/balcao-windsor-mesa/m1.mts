import {S,N,M,comecar,etapa,geo,fam,tabela,c,k,ult,executarPeca,ok,mm,redim,compara} from './lib.mts';
// geometria: R face externa, h = metade do angulo
function monta(F:boolean){
 comecar(1778,1168,813);
 const R=1350,L=1778,h=Math.asin(L/2/R)*180/Math.PI, r3=(v:number)=>String(Math.round(v*100)/100);
 const v=(f:string,n:number)=>F?f:r3(n); const s=(a:number)=>Math.sin(a*Math.PI/180),co=(a:number)=>Math.cos(a*Math.PI/180);
 if(F){etapa('parâmetros R, h, nr');c(2);S.param('R','comprimento','1350');S.param('h','angulo','asin(L/2/R)');S.param('nr','inteiro','floor(R*h*3.14159/180/32)');}
 const nr=Math.floor(R*h*Math.PI/180/32);
 etapa('painel curvo (metade + espelho)');
 const p=S.peca({nome:'Painel curvo',papel:'fundo',eixo:'y',a:'L',b:v('A-30',1138),esp:'18',o:[v('L/2',889),'0','0']});
 S.curva(p,v('R',R),v('h',h),v('A-30',1138)); c(1);S.espelho({tipo:'peca',id:p},'x');
 etapa('ripas (metade + espelho)');
 const q=S.peca({nome:'Ripa',papel:'bloco',eixo:'y',a:'20',b:v('A-30',1138),esp:'20',o:[v('L/2+6',895),'-29','0']});
 S.circular({tipo:'peca',id:q},v('nr',nr),v('h',h),v('L/2',889),v('R',R));S.espelho({tipo:'peca',id:q},'x');
 etapa('laterais radiais (truque Existe se i==2)');
 const e=S.peca({nome:'Lateral',papel:'lateral',eixo:'x',a:'480',b:v('A-30',1138),esp:'18',o:[v('L/2-18',871),'9','0']});
 S.circular({tipo:'peca',id:e},'2',v('2*h',2*h),v('L/2',889),v('R',R));S.quandoP(e,'i==2');S.espelho({tipo:'peca',id:e},'x');
 etapa('chapa/material das 3 peças');c(3);executarPeca('ch',(f:any)=>{for(const id of [p,e])f.pecas.find((x:any)=>x.id===id).chapa='mdf18';f.pecas.find((x:any)=>x.id===q).material='comp_carvalho';return null;});
 for(const [nome,larg,esp,z,off] of [['tampo',330,30,F?'A-30':'1138',120],['bancada',500,25,'730',260]] as any){
  etapa(nome+' (varredura no mesmo arco)');
  S.novo('varredura'); S.perfil('largura',String(larg));S.perfil('altura',String(esp));
  // linha de centro raio Rc = R - off ; pontos: ponta, tangentes, ponta
  const Rc=R-off; const zc=F?`${z}+${esp/2}`:String(Number(z)+esp/2);
  const x=(a:number,rr:number)=>889+rr*s(a), y=(a:number,rr:number)=>R-rr*co(a);
  S.caminho([[v(`L/2-(R-${off})*sin(h)`,x(-h,Rc)),v(`R-(R-${off})*cos(h)`,y(h,Rc)),'0'],[v('L/2',889),v(`R-(R-${off})/cos(h)`,R-Rc/co(h)),'0'],[v(`L/2+(R-${off})*sin(h)`,x(h,Rc)),v(`R-(R-${off})*cos(h)`,y(h,Rc)),'0']],[v(`R-${off}-0.01`,Rc-0.01)]);
  S.orig(null,null,zc); S.mat('comp_carvalho'); k('24');S.ed({forma:{...fam().corpos.at(-1).forma,caminho:{...fam().corpos.at(-1).forma.caminho,segmentosPorCurva:'24'}}},'seg');
 }
 tabela(); return fam();
}
const mostra=(g:any)=>{console.log('  ERROS',JSON.stringify(g.r.erros).slice(0,500));for(const x of g.o)if(!/ripa#(?!2$|28|27)/.test(x.id))console.log('  ',x.id,x.b.map((q:any)=>q.join(',')).join(' .. '));};
// distância radial de cada vértice ao centro (L/2,R) por item
const raio=(g:any,L:number,R:number)=>{const s:any={};for(const x of g.o){let a=1e9,b=-1e9,t=0;for(let i=0;i<x.m.positions.length;i+=3){const dx=x.m.positions[i]*1000-L/2,dy=x.m.positions[i+1]*1000-R;const r=Math.hypot(dx,dy);a=Math.min(a,r);b=Math.max(b,r);t=Math.max(t,Math.abs(Math.atan2(dx,-dy))*180/Math.PI);}const id=x.id.split('#')[0].replace(/e$/,'');s[id]??=[1e9,-1e9,0,0];s[id]=[Math.min(s[id][0],a),Math.max(s[id][1],b),Math.max(s[id][2],t),s[id][3]+1];}for(const k in s)console.log('   raio',k,s[k].map((v:number)=>Math.round(v*10)/10).join(' '));};
const L2=2134;const res:any[]=[];
for(const F of [false,true]){console.log(F?'=== COM FÓRMULAS':'=== SEM FÓRMULAS');const f=monta(F);let g=geo(f);if(!F)mostra(g);raio(g,1778,1350);
 console.log('  lista',(N as any).listaDePecas(g.r.pecas,g.r.corpos).map((l:any)=>`${l.quantidade}x ${l.nome} ${l.comprimento}x${l.largura}x${l.espessura} ch:${l.chapa} ${l.curva?'R'+l.curva.raio:''} fita:${Object.values(l.fita).filter(Boolean)}`).join(' | '));
 {const pl=(N as any).planoDeChapas((N as any).listaDePecas(g.r.pecas,g.r.corpos),(M as any).CATALOGO_PADRAO);console.log('  plano',pl.porChapa.map((c:any)=>`${c.chapaId}: ${c.plano.chapas.length} chapas, nao couberam ${c.plano.naoCouberam.length}, colocadas ${c.plano.chapas.reduce((s:number,h:any)=>s+(h.pecas?.length??0),0)}`).join('|'),'sem chapa',pl.semChapa.map((l:any)=>l.nome));}console.log('  cavilhas',(N as any).gerarCavilhas(g.r.pecas).length);
 g=geo(redim(f,{L:L2}));res.push(g);console.log(' -- L',L2,JSON.stringify(g.r.erros));raio(g,L2,1350);
 console.log('  lista',(N as any).listaDePecas(g.r.pecas,g.r.corpos).map((l:any)=>`${l.quantidade}x ${l.nome} ${l.comprimento}x${l.largura}x${l.espessura}`).join(' | '));}
console.log('FIXO x FORMULA em L+20%',compara(res[0],res[1]));
// tampo como PEÇA (contorno poligonal): arco interno precisa de raio em canto reentrante
comecar(1778,1168,813);etapa('x');const t=S.peca({nome:'Tampo',papel:'tampo',eixo:'z',a:'L',b:'P',esp:'30',o:['0','0','1138']});
const pts=[[0,350],[889,-300],[1778,350],[1560,600],[889,110],[218,600]].map(q=>q.map(String));
for(const [n,r] of [['só arco externo',['0','900']],['externo+interno',['0','900','0','0','600']]] as any){executarPeca('c',(f:any)=>{f.pecas[0].contorno={tipo:'poligono',pontos:pts,raios:r};return null;});const g=geo(fam());console.log(n,'pecas',g.r.pecas.length,JSON.stringify(g.r.erros));}
// chapa reta + deformador Curvar
executarPeca('c',(f:any)=>{delete f.pecas[0].contorno;f.pecas[0].tamanho=['1778','330'];return (M as any).adicionarDeformador(f,{tipo:'peca',id:'tampo'},'curvar')??(M as any).editarDeformador(f,{tipo:'peca',id:'tampo'},0,{eixo:'x',para:'y',angulo:'80'});});
{const g=geo(fam());const xs=new Set<string>();const P=g.o[0].m.positions;for(let i=0;i<P.length;i+=3)xs.add([P[i],P[i+1],P[i+2]].map(mm).join());console.log('curvar chapa: vértices distintos',xs.size,[...xs].slice(0,8));
console.log((N as any).listaDePecas(g.r.pecas,[]).map((l:any)=>`${l.comprimento}x${l.largura}`));}
S.novo('extrusao');S.perfilTipo('retangulo');S.perfil('largura','330');S.perfil('altura','30');S.forma('comprimento','1778');executarPeca('c',(f:any)=>(M as any).adicionarDeformador(f,{tipo:'corpo',id:ult()},'curvar'));{const g=geo(fam());const xs=new Set<string>();const P=g.o[1].m.positions;for(let i=0;i<P.length;i+=3)xs.add([P[i],P[i+1],P[i+2]].map(mm).join());console.log('curvar corpo extrusão: vértices distintos',xs.size);}
