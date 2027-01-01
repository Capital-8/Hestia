import {S,N,M,C,E,comecar,etapa,geo,fam,tabela,c,k,ult,ok,mm,redim,compara,executarPeca} from './lib.mts';
// DutchCrafters 4662: larg 18,5" (470) alt 37" (940) assento 18"x16,5" (457x419) alt assento 17,5" (445), 7 fusos
const sel=(ids:string[])=>{c(ids.length);E.useMalhaSel.getState().definirSelecao(ult(),E.useMalhaSel.getState().modo,ids);};
const modo=(m:string)=>{c();E.useMalhaSel.getState().definirModo(m);};
const malha=()=>E.malhaDoCorpoId(ult());
const V=(x:number,y:number,z:number)=>{const m=malha()!;for(let i=0;i<m.vertices.length/3;i++)if(Math.abs(m.vertices[i*3]-x)+Math.abs(m.vertices[i*3+1]-y)+Math.abs(m.vertices[i*3+2]-z)<1e-6)return String(i);throw new Error('v '+[x,y,z]);};
const A=(a:number[],b:number[])=>{const p=[+V(...a as [number,number,number]),+V(...b as [number,number,number])].sort((x,y)=>x-y);return p.join('-');};
function assento(F:boolean){
 etapa('assento esculpido (malha editável)');
 S.novo('malhaEditavel');S.forma('largura',F?'L-13':'457');S.forma('profundidade',F?'P':'419');S.forma('altura','45');
 S.orig(F?'(L-(L-13))/2':'6.5',null,F?'hs-45':'400');S.mat('comp_carvalho');
 E.useMalhaSel.getState().definirSimetria(null);modo('aresta');
 const laco=(a:number[],b:number[])=>{sel([A(a,b)]);c();ok(E.inserirLacoSelecao(ult()),'laço');};
 laco([0,0,1],[1,0,1]);laco([0,0,1],[.5,0,1]);laco([.5,0,1],[1,0,1]);
 laco([0,0,1],[0,1,1]);laco([0,0,1],[0,.5,1]);laco([0,.5,1],[0,1,1]);
 modo('vertice');c();E.useMalhaSel.getState().definirSimetria('x');
 const z=(ids:string[],v:string)=>{sel(ids);k(v);ok(E.definirPosicaoSelecao(ult(),2,Number(v)),'z');};
 z([V(.25,.5,1),V(.25,.75,1)],'25'); z([V(.5,.5,1),V(.5,.75,1)],'33');
 const y=(ids:string[],v:string)=>{sel(ids);k(v);ok(E.definirPosicaoSelecao(ult(),1,Number(v)),'y');};
 const x=(ids:string[],v:string)=>{sel(ids);k(v);ok(E.definirPosicaoSelecao(ult(),0,Number(v)),'x');};
 x([V(0,1,0),V(0,1,1)],'60'); // estreita atrás (forma de escudo)
 c();ok(E.definirSubdivisao(ult(),2),'sub');
}
// arco: corda no assento em x0..L-x0, ombros; inclinação pelo próprio y
const R=170,zb=440,zt=928,yb=370,tg=0.205;
function monta(F:boolean){comecar(470,940,419);
 if(F){etapa('parâmetro hs');c(2);S.param('hs','comprimento','445');}
 const yz=(z:number)=>yb+(z-zb)*tg;
 assento(F);
 etapa('arco (varredura)');S.novo('varredura');S.perfilTipo('circulo');S.perfil('diametro','22');
 S.caminho([[F?'70':'70',F?'P-49':'370',F?'hs-5':'440'],[F?'35':'35',F?'P-49+(A-hs-7)*0.205':'470',F?'A-12':'928'],[F?'L-35':'435',F?'P-49+(A-hs-7)*0.205':'470',F?'A-12':'928'],[F?'L-70':'400',F?'P-49':'370',F?'hs-5':'440']],['170','170']);
 S.mat('comp_carvalho');
 etapa('7 fusos (varredura mesclada + Repetir)');
 // topo: x = L/2+(i-4)*50 ; z na linha do arco (canto de raio 170 tangente ao topo)

 S.novo('varredura');c();ok(S.ed({forma:{...C && (M as any).criarCorpoPadrao('varreduraMesclada',ult(),{movel:true}).forma}},'troca'));
 S.repetir('7');S.perfilTipo('circulo','A');S.perfil('diametro','14','A');S.perfilTipo('circulo','B');S.perfil('diametro','10','B');
 const e=F?'(L/2-35-170*1.05)':'21.5', dz=`(170-sqrt(170^2-max(0,abs(i-4)*${F?'(L-70)/8':'50'}-${e})^2))`;
 const dzp=dz.replace(/170\^2/,'28900').replace(/max\((.*)\)\^2\)\)$/,'pow(max($1),2)))');
 const top=F?`A-12-${dzp}`:`928-${dzp}`;
 S.caminho([[F?'L/2+(i-4)*(L-170)/8.3':'235+(i-4)*36',F?'P-49':'370',F?'hs-15':'430'],[F?'L/2+(i-4)*(L-70)/8':'235+(i-4)*50',F?`P-49+(${top}-hs+5)*0.205`:`370+(${top}-440)*0.205`,top]]);
 S.mat('comp_carvalho');
 etapa('pés torneados (2 revoluções + espelho)');
 const perfil=(H:string)=>`0, 0; 9, 0; 11, ${H}*0.1; 17, ${H}*0.32; 19, ${H}*0.4; 13, ${H}*0.46; 18, ${H}*0.49; 13, ${H}*0.52; 20, ${H}*0.7; 16, ${H}*0.84; 11, ${H}; 0, ${H}`;
 const perna=(fx:string,fy:string,tx:string,ty:string,n:number[])=>{ // pé no piso (fx,fy) ao topo (tx,ty,hs-20)
  S.novo('revolucao');S.perfilTipo('poligono');
  const [a,b,d,e2]=n as [number,number,number,number];const dx=d-a,dy=e2-b,H=Math.hypot(dx,dy,425);
  if(F)S.pontos(perfil(`sqrt((${tx}-(${fx}))^2+(${ty}-(${fy}))^2+(hs-20)^2)`.replace(/\(([^()]*(?:\([^()]*\))?[^()]*)\)\^2/g,'pow($1,2)')));
  else {k('1');const P=perfil(String(Math.round(H))).split(';').map(p=>p.split(',').map(t=>String(Math.round(eval(t)*10)/10)) as any);ok(C.executarCorpo('e',(f:any)=>(M as any).definirPerfil(f,ult(),{tipo:'poligono',pontos:P})),'perfil');}
  S.forma('afastamento','0');S.orig(F?fx:String(a),F?fy:String(b),null);
  const rx=-Math.asin(dy/H)*180/Math.PI, ry=Math.atan2(dx,425)*180/Math.PI;
  if(F)S.rot(`-atan2(${ty}-(${fy}),sqrt(pow(${tx}-(${fx}),2)+pow(hs-20,2)))`,`atan2(${tx}-(${fx}),hs-20)`,null);else S.rot(rx.toFixed(2),ry.toFixed(2),null);
  S.mat('comp_carvalho');c(1);S.espelho({tipo:'corpo',id:ult()},'x');};
 perna('15','0','95','85',[15,0,95,85]);
 perna('15','P+20','100','P-90',[15,439,100,329]);
 etapa('travessas em H');
 // z=170 -> t=0.4 : frente x=47,y=34 ; trás x=49,y=395
 S.novo('varredura');S.perfilTipo('circulo');S.perfil('diametro','18');S.caminho([['47','34',F?'(hs-20)*0.4':'170'],['49',F?'P+20-44':'395',F?'(hs-20)*0.4':'170']]);S.mat('comp_carvalho');S.espelho({tipo:'corpo',id:ult()},'x');
 S.novo('varredura');S.perfilTipo('circulo');S.perfil('diametro','18');S.caminho([['48',F?'(34+P-24)/2':'214',F?'(hs-20)*0.4':'170'],[F?'L-48':'422',F?'(34+P-24)/2':'214',F?'(hs-20)*0.4':'170']]);S.mat('comp_carvalho');
 tabela();return fam();}
// distância da ponta de cada fuso à linha de centro do arco
function fusos(g:any){const P=g.r.corpos.find((x:any)=>x.id==='corpo_2').forma.caminho.pontos;
 return g.r.corpos.filter((x:any)=>x.id==='corpo_3').map((f:any)=>{const p=f.forma.caminho.pontos.slice(-3);let d=1e9;for(let i=0;i+5<P.length;i+=3){const a=P.slice(i,i+3),b=P.slice(i+3,i+6),u=b.map((v:number,q:number)=>v-a[q]),w=p.map((v:number,q:number)=>v-a[q]);const t=Math.max(0,Math.min(1,(u[0]*w[0]+u[1]*w[1]+u[2]*w[2])/(u[0]**2+u[1]**2+u[2]**2)));d=Math.min(d,Math.hypot(...w.map((v:number,q:number)=>v-t*u[q])));}return mm(d);});}
const out:any[]=[];
for(const F of [false,true]){console.log(F?'=== COM FÓRMULAS':'=== SEM');const f=monta(F);let g=geo(f);console.log('  erros',JSON.stringify(g.r.erros));
 for(const x of g.o)console.log('  ',x.id,x.b.join(' .. '),'tri',x.m.indices.length/3);console.log('  ponta do fuso à linha de centro do arco, mm (raio 11):',fusos(g).join(' '));
 console.log('  lista',(N as any).listaDePecas(g.r.pecas,g.r.corpos).map((l:any)=>`${l.quantidade}x ${l.nome} ${l.comprimento}x${l.largura}x${l.espessura}`).join(' | '));
 const s=(M as any).serializar?.(f);console.log('  serializa',typeof s==='string'?s.length:'?');
 g=geo(redim(f,{L:564}));out.push(g);console.log('  +20% erros',JSON.stringify(g.r.erros).slice(0,300),'fusos',fusos(g).join(' '));}
console.log(compara(out[0],out[1],1));

// pé corta o piso? sólido livre e furo
{const f=monta(false);C.selecionarCorpo('corpo_3');console.log('duplicar corpo',C.executarCorpo('d',(x:any)=>(M as any).duplicarCorpo(x,'corpo_3')));const n=fam().corpos.find((x:any)=>x.nome.includes('cópia')).id;C.executarCorpo('v',(x:any)=>M.editarCorpo(x,n,{vazio:true}));
 const r:any=N.resolverFamilia(fam());const t0=performance.now();const so=r.corpos.filter((x:any)=>['corpo_1',n].includes(x.id));const a=(N as any).volumeDaMalha((N as any).malhaDosCorpos(so.filter((x:any)=>x.id==='corpo_1'),{}).solidas),b=(N as any).volumeDaMalha((N as any).malhaDosCorpos(so,{}).solidas);console.log('vazio abre furo no assento? volume cm3',(a*1e6).toFixed(1),(b*1e6).toFixed(1),'ms',(performance.now()-t0).toFixed(0));
 console.log('cavilhas',(N as any).gerarCavilhas(r.pecas).length);}
