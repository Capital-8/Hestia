
import { M, N } from './story.mts';
import * as E from '../../../../../packages/engine/src/index.ts';
import { corposDoAninhado } from '../../../../../packages/model/src/familia/biblioteca/corposAninhados.ts';
const g:any=M, n:any=N; const lib:any=Object.fromEntries(g.BIBLIOTECA_BASE.map((x:any)=>[x.id,x])); const biblioteca=(id:string)=>lib[id];
const cx=(r:any)=>r.caixaCorpos; const bb=(c:any)=>{const k=Object.keys(c);return k.join(',');};
// cortina da biblioteca
const cc=g.familiaDaBiblioteca('fam_gerador_cortina'); for(const v of [{L:1400,A:2500},{L:2100,A:2500},{L:1400,A:2800},{L:2100,A:2500,pregas:15},{L:1400,A:2500,abertura:1}]){const r=n.resolverFamilia(cc,{valores:v}); const e=r.env; console.log('CORTINA',JSON.stringify(v),'folha',e.wP,'pano',e.pano,'prega',e.porPrega,'amp',Math.round(e.amp),'hPano',e.hPano,'corpos',r.corpos.length,'pecas',r.pecas.length,'erros',r.erros.length, 'ferragens',JSON.stringify(r.ferragens).slice(0,200));}
console.log(Object.keys(n).filter(k=>/lista|quantit/i.test(k)).join(' '));
// mesa com cadeiras
const mc=lib.fam_mesa_cadeiras; for(const v of [{L:1600},{L:1920},{L:1600,cadeiras:6},{L:2400,cadeiras:8}]){const r=n.resolverFamilia(mc,{valores:v,biblioteca}); console.log('CONJUNTO',JSON.stringify(v),'passo',r.env.pF,'nF',r.env.nF,'pecas',r.pecas.length,'corpos',r.corpos.length,'ferr',r.ferragens.length,'erros',r.erros.length, bb(r.caixaCorpos??{}), JSON.stringify(r.caixaCorpos)?.slice(0,200));}
// conjunto novo por aninhados com formula, 4 lados
const f:any=structuredClone(g.criarFamiliaCaixaria({nome:'t',id:'fam_t',L:1800,A:750,P:900})); f.caixaria=undefined; f.pecas=[]; f.corpos=[]; f.ferragens=[];
console.log('params',f.parametros.map((p:any)=>p.id+'='+p.padrao).join(' '));
f.aninhados=[{id:'m',nome:'Mesa',familiaId:'fam_mesa_jantar',valores:{L:'L',P:'P',A:'750'},origem:['0','0','0']},{id:'f',nome:'Cadeira frente',familiaId:'fam_cadeira',valores:{},repetir:'2',origem:['L / 2 * (i - 0.5) + 225','140','0'],rotacao:'180'},{id:'e',nome:'Cadeira esq',familiaId:'fam_cadeira',valores:{},origem:['140','P / 2 - 225','0'],rotacao:'90'}];
for(const L of [1800,2160]){const r=n.resolverFamilia(f,{valores:{L},biblioteca}); const q=(a:string)=>{const ps=r.pecas.filter((p:any)=>p.id.startsWith(a)); const m=Math.min(...ps.map((p:any)=>p.origem[0])),M2=Math.max(...ps.map((p:any)=>p.origem[0]+p.extensao[0])); return ((m+M2)/2*1000).toFixed(0);}; console.log('ANINHADO L',L,'centro cad1',q('f[1]'),'cad2',q('f[2]'),'pecas',r.pecas.length,'corpos',r.corpos.length,'erros',JSON.stringify(r.erros).slice(0,200));}
