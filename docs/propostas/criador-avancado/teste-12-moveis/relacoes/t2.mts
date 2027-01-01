import { readFileSync } from 'node:fs';
import { M, N, G } from './lib.mts';
import { peca, familia } from './rel.mts';
const A=N as any; const vol=(m:any)=>A.volumeDaMalha(m)*1e6; // cm3
const ms=(fn:()=>any,n=5)=>{const t:number[]=[];let r;for(let i=0;i<n;i++){A.limparCacheCsgCorpos?.();const a=performance.now();r=fn();t.push(performance.now()-a);}t.sort((a,b)=>a-b);return [r,Math.round(t[n>>1]*100)/100] as const;};
const tamb=(m:any)=>{ // arestas abertas
  const k=new Map<string,number>();const q=(i:number)=>[0,1,2].map(e=>Math.round(m.positions[i*3+e]*1e6)).join(',');
  for(let t=0;t<m.indices.length;t+=3)for(let e=0;e<3;e++){const a=q(m.indices[t+e]),b=q(m.indices[t+(e+1)%3]);k.set(a+'|'+b,(k.get(a+'|'+b)??0)+1);}
  let ab=0;for(const [c,n] of k){const [a,b]=c.split('|');if((k.get(b+'|'+a)??0)!==n)ab++;}return ab;};
// peça.vazio x corpo.vazio
const cx=(id:string,o:number[],e:number[],x:any={})=>({id,nome:id,papel:'corpo',quadro:{origem:o.map(String),...(x.rot?{rotacao:x.rot.map(String)}:{})},forma:{tipo:'extrusao',perfil:{tipo:'retangulo',largura:String(e[0]),altura:String(e[1])},comprimento:String(e[2])},...(x.vazio?{vazio:true}:{})});
const base=[peca('p1','x',[0,0,0],[60,60,700]),peca('p2','x',[200,0,0],[60,60,700])];
{ const f=familia(600,700,60,[...base,{...peca('v','x',[10,10,300],[40,40,100]),vazio:true}]); const r=A.resolverFamilia(f); const m=A.malhaDasPecas(r.pecas); console.log('PEÇA vazia: volume sólido',vol(m.solidas).toFixed(1),'esperado sem corte',(2*.06*.06*.7*1e6).toFixed(1),'com corte',((2*.06*.06*.7-.04*.04*.1)*1e6).toFixed(1)); }
{ const f=familia(600,700,60,base,{corpos:[cx('v',[130,30,300],[200,20,80],{vazio:true})]}); const r=A.resolverFamilia(f); const m=A.recortarMalhaPorVazios(A.malhaDasPecas(r.pecas).solidas,r.corpos); console.log('CORPO vazio corta TODAS as peças que toca: volume',vol(m).toFixed(1),'uncut 5040; erros',r.erros.length,'uvs após corte',m.uvs!==undefined,'faceDoTriangulo',m.faceDoTriangulo!==undefined);
  const l=A.listaDePecas(r.pecas,r.corpos); console.log('lista ignora o corte? área/linhas',JSON.stringify(l).slice(0,420)); }
// uniões por subtração: TS x Rust
const malha=(c:any)=>A.malhaDosCorpos(A.resolverFamilia(familia(600,700,60,[],{corpos:[c]})).corpos,{}).solidas;
const perna=malha(cx('perna',[0,0,0],[60,60,700])), espiga=malha(cx('esp',[0,0,600],[20,80,40])), trav=malha(cx('t',[0,0,300],[400,60,60]));
const meia=malha(cx('m',[0,0,300],[400,60,30])), cunha=malha(cx('c',[0,0,700],[200,200,100],{rot:[45,0,0]}));
const cil=malha({id:'cil',nome:'cil',papel:'corpo',quadro:{origem:['0','0','0']},forma:{tipo:'revolucao',perfil:{tipo:'circulo',diametro:'120'},angulo:'360',afastamento:'20'}});
const rosca=malha({id:'f',nome:'f',papel:'corpo',quadro:{origem:['0','0','-10']},forma:{tipo:'extrusao',perfil:{tipo:'circulo',diametro:'8'},comprimento:'50'}});
const casos:[string,any,any,number|null][]=[['furo de espiga (caixa na perna)',perna,espiga,2520-.02*.06*.04*1e6],['meia-madeira (metade da travessa)',trav,meia,.4*.06*.03*1e6],['corte a 45° (cunha girada)',perna,cunha,null],['cavilha 8 mm na perna',perna,rosca,null],['cavilha em corpo torneado',cil,rosca,null]];
const res:any={};
for(const w of ['TS','Rust']){ if(w==='Rust') console.log('wasm corpos', await (G as any).carregarCorposCorteWasm(readFileSync('packages/geom/assets/geom_wasm.wasm')));
  for(const [n,a,b,e] of casos){ const [r,t]=ms(()=>A.subtrairMalha(a,b,w==='TS'),9); (res[n]??=[]).push(vol(r)); console.log(w,n,'| vol cm³',vol(r).toFixed(3),e===null?'':'esperado '+e.toFixed(3),'| arestas abertas',tamb(r),'| tri',r.indices.length/3,'|',t,'ms'); } }
for(const n in res) console.log('dif TS-Rust',n,Math.abs(res[n][0]-res[n][1]).toExponential(1),'cm³');
// malha pesada: caixa estofada subdividida
const ed=M.caixaControle(); const pesada=(niv:number)=>malha({id:'e',nome:'e',papel:'corpo',quadro:{origem:['0','0','0']},forma:{tipo:'malhaEditavel',largura:'600',profundidade:'600',altura:'200',vertices:ed.vertices,faces:ed.faces,subdivisao:niv}});
for(const niv of [0,2,3]) { const p=pesada(niv); const c=malha(cx('q',[300,300,-50],[100,100,400])); for(const w of [true,false]){ const [r,t]=ms(()=>A.subtrairMalha(p,c,w),3); console.log('malha editável nível',niv,'tri',p.indices.length/3,w?'TS':'Rust',t,'ms; abertas',tamb(r)); } }
// usinagem não entra na malha
{ const p=peca('ch','z',[0,0,0],[600,400,18]) as any; const s=A.resolverFamilia(familia(600,18,400,[p])); p.usinagens=[{id:'u',tipo:'rasgo',face:'b',posicao:['50','50'],largura:'100',comprimento:'200',profundidade:'9'},{id:'z',tipo:'furo',face:'n',posicao:['100','9'],diametro:'8',profundidade:'30'},{id:'w',tipo:'rasgo',face:'n',posicao:['100','4'],largura:'8',comprimento:'60',profundidade:'20'}]; const r=A.resolverFamilia(familia(600,18,400,[p])); console.log('usinagem muda a malha?',vol(A.malhaDasPecas(s.pecas).solidas)!==vol(A.malhaDasPecas(r.pecas).solidas),'| rasgo na borda ->',JSON.stringify(r.erros)); }
