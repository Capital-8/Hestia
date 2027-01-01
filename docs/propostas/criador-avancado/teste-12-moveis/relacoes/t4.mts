import { readFileSync } from 'node:fs';
import { M, N, G } from './lib.mts';
import { peca, familia } from './rel.mts';
import { malhaDaPeca, assinaturaGeometriaPecas } from '../../../../../packages/render/src/familia/visualizadorPecas.ts';
import { geometriaDaMalha } from '../../../../../packages/render/src/familia/logica.ts';
import { EdgesGeometry } from '../../../../../node_modules/three/build/three.module.js';
const A=N as any; const med=(a:number[])=>{const s=[...a].sort((x,y)=>x-y);return `${s[s.length>>1].toFixed(1)} (p90 ${s[Math.floor(s.length*.9)].toFixed(1)})`};
const ed=M.caixaControle();
const corpo=(i:number,vaz=false):any=>{ const k=i%5; const o=[`${(i%10)*110} + (L - 2000) / 20`,`${Math.floor(i/10)%5*120}`,`${Math.floor(i/50)*220}`];
  const forma= k===0?{tipo:'extrusao',perfil:{tipo:'retangulo',largura:'60',altura:'60',raioCanto:'8'},comprimento:'L / 10',arredondarArestas:'3'}
   :k===1?{tipo:'extrusao',perfil:{tipo:'circulo',diametro:'50'},comprimento:'L / 10'}
   :k===2?{tipo:'revolucao',perfil:{tipo:'poligono',pontos:[['0','0'],['30','0'],['22','40'],['30','80'],['18','120'],['25','L / 10'],['0','L / 10']]},angulo:'360'}
   :k===3?{tipo:'varredura',perfil:{tipo:'circulo',diametro:'20'},caminho:{pontos:[['0','0','0'],['L / 20','0','0'],['L / 20','80','0'],['L / 20','80','100']],raios:['20','20']}}
   :{tipo:'malhaEditavel',largura:'L / 20',profundidade:'90',altura:'90',vertices:ed.vertices,faces:ed.faces,subdivisao:2};
  return {id:'c'+i,nome:'c'+i,papel:'corpo',quadro:{origem:o},forma,...(vaz?{vazio:true}:{})}; };
const chapa=(i:number,us:boolean):any=>{ const p:any=peca('p'+i,(['x','y','z'] as const)[i%3],[0,0,0],i%3===0?[18,500,700]:i%3===1?[400,18,700]:[400,500,18],'prateleira'); p.origem=[`${(i%10)} * L / 10`,`${Math.floor(i/10)%4*520}`,`${Math.floor(i/40)*720}`]; 
  if(us) p.usinagens=[{id:'f',tipo:'furo',face:'a',posicao:['50','50'],diametro:'8',profundidade:'12',quantidade:'4'}]; if(i%4===0) p.contorno={tipo:'poligono',pontos:[['0','0'],['300','0'],['300','400'],['0','400']],raios:['40','40','0','0']}; return p; };
const casos:[string,(n:number)=>any][]=[
 ['só chapas',n=>familia(2000,2200,600,Array.from({length:n},(_,i)=>chapa(i,true)))],
 ['só corpos',n=>familia(2000,2200,600,[],{corpos:Array.from({length:n},(_,i)=>corpo(i))})],
 ['metade/metade',n=>familia(2000,2200,600,Array.from({length:n/2},(_,i)=>chapa(i,true)),{corpos:Array.from({length:n/2},(_,i)=>corpo(i))})],
 ['metade/metade + 4 vazios',n=>familia(2000,2200,600,Array.from({length:n/2},(_,i)=>chapa(i,true)),{corpos:[...Array.from({length:n/2},(_,i)=>corpo(i)),...[0,1,2,3].map(i=>({id:'v'+i,nome:'v',papel:'corpo',vazio:true,quadro:{origem:[`${i*400+50}`,'-10','150']},forma:{tipo:'extrusao',perfil:{tipo:'circulo',diametro:'60'},comprimento:'L / 4'}}))]})]];
const rodar=(rot:string)=>{ for(const [nome,mk] of casos) for(const n of [50,200]){ const f=mk(n); const t:Record<string,number[]>={res:[],mp:[],mc:[],vis:[],arestas:[],conf:[],lista:[]}; let erros=0,tri=0; const voltas=n===200?12:18;
  for(let k=0;k<voltas;k++){ const L=2000+k*7+1; const T=(c:string,fn:()=>any)=>{const a=performance.now();const r=fn();if(k>=4)t[c].push(performance.now()-a);return r;};
   const r=T('res',()=>A.resolverFamilia(f,{valores:{L}})); erros=r.erros.length;
   const mp=T('mp',()=>{const b=A.malhaDasPecas(r.pecas);return r.corpos.some((c:any)=>c.vazio)?A.recortarMalhaPorVazios(b.solidas,r.corpos):b.solidas;});
   const mc=T('mc',()=>A.malhaDosCorpos(r.corpos).solidas); tri=(mp.indices.length+mc.indices.length)/3;
   const gs=T('vis',()=>{assinaturaGeometriaPecas(r.pecas);return [...r.pecas.map((_:any,i:number)=>geometriaDaMalha(malhaDaPeca(mp,i))),...r.corpos.map((_:any,i:number)=>geometriaDaMalha(malhaDaPeca(mc,i)))];});
   T('arestas',()=>gs.map((g:any)=>new EdgesGeometry(g)));
   if(k%3===0){ T('conf',()=>A.conferirFamilia({familia:f,pecas:r.pecas,env:r.env,errosResolucao:r.erros})); T('lista',()=>A.planoDeChapas(A.listaDePecas(r.pecas),M.CATALOGO_PADRAO)); } }
  console.log(`${rot} | ${nome} | ${n} | tri ${tri} erros ${erros} | resolver ${med(t.res)} | malha peças ${med(t.mp)} | malha corpos ${med(t.mc)} | separar+buffers ${med(t.vis)} | arestas ${med(t.arestas)} | conferir ${med(t.conf)} | lista+plano ${med(t.lista)}`); } };
const q=process.argv.includes('rust')||process.env.W==='rust'; if(q) await (G as any).carregarCorposCorteWasm(readFileSync('packages/geom/assets/geom_wasm.wasm'));
rodar(q?'RUST':'TS');
