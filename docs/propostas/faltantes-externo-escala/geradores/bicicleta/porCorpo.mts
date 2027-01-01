import * as M from '../obra/packages/model/src/index.ts'; import { resolverFamilia } from '../obra/packages/engine/src/componentes/resolver.ts'; import { malhaDosCorpos } from '../obra/packages/engine/src/componentes/corposMalha.ts';
const g:any=M; const [id,tipo,modo]=process.argv.at(-1)!.split(','); const f=g.familiaDaBiblioteca(id);
const r:any=resolverFamilia(f,{tipoId:tipo,biblioteca:(i:string)=>g.familiaDaBiblioteca(i)} as any); console.log(r.erros);
const m=new Map<string,any>(); for(const c of r.corpos){ const k=c.id; const t:any=malhaDosCorpos([c]).solidas; const q=m.get(k)??{n:0,t:0,lo:[1e9,1e9,1e9],hi:[-1e9,-1e9,-1e9]}; q.n++; q.t+=t.indices.length/3; for(let i=0;i<t.positions.length;i++){const e=i%3;q.lo[e]=Math.min(q.lo[e],t.positions[i]);q.hi[e]=Math.max(q.hi[e],t.positions[i]);} m.set(k,q);}
const l=[...m].sort((a,b)=>b[1].t-a[1].t); console.log('total',l.reduce((a,b)=>a+b[1].t,0)); for(const [k,q] of l.slice(0,modo==='tudo'?999:45)) console.log(k,q.n,q.t,q.lo.map((v:number)=>Math.round(v*1000)).join(','),'..',q.hi.map((v:number)=>Math.round(v*1000)).join(','));
if(modo==='env') console.log(r.env);
