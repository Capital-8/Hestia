// caixa dos corpos e erros nos extremos de cada parâmetro, em cada tipo
import * as M from '../obra/packages/model/src/index.ts'; import { resolverFamilia } from '../obra/packages/engine/src/componentes/resolver.ts'; import { malhaDosCorpos } from '../obra/packages/engine/src/componentes/corposMalha.ts';
const g:any=M; const f=g.familiaDaBiblioteca(process.argv.at(-1)!);
for(const t of f.tipos) for(const p of f.parametros.filter((q:any)=>q.formula===undefined&&q.min!==undefined)) for(const v of [p.min,p.max]){ const r:any=resolverFamilia(f,{tipoId:t.id,valores:{[p.id]:v},biblioteca:(i:string)=>g.familiaDaBiblioteca(i)} as any);
 const m:any=malhaDosCorpos(r.corpos).solidas; let lo=[9,9,9],hi=[-9,-9,-9]; for(let i=0;i<m.positions.length;i++){const e=i%3;lo[e]=Math.min(lo[e],m.positions[i]);hi[e]=Math.max(hi[e],m.positions[i]);}
 const n=[r.env.L/1000,r.env.P/1000,r.env.A/1000]; const fora=Math.max(...lo.map((x)=>-x),...hi.map((x,k)=>x-n[k])); if(r.erros.length||fora>0.004||!m.positions.every(Number.isFinite)) console.log(t.id,p.id,v,'fora',Math.round(fora*1000),r.erros.slice(0,2).map((e:any)=>e.onde+': '+e.mensagem)); }
console.log('fim');
