import * as M from '../hestia/packages/model/src/index.ts'; import { resolverFamilia } from '../hestia/packages/engine/src/componentes/resolver.ts';
const g:any=M; const mm=(v:number)=>Math.round(v*1000*10)/10;
for(const id of process.argv.at(-1)!.split(',')){ const f=g.familiaDaBiblioteca(id); const r:any=resolverFamilia(f,{biblioteca:g.BIBLIOTECA_BASE} as any);
 console.log(`\n## ${id} caixaria=${!!f.caixaria} L/A/P=${r.caixa?JSON.stringify(r.caixa).slice(0,90):''}`);
 for(const p of r.pecas) console.log(`  ${p.nome??p.id} [${p.papel}] ${p.tamanho?.map(mm).join('x')} e=${mm(p.espessura??0)} o=${p.origem.map(mm)} mat=${p.material} fitas=${JSON.stringify(p.fitas??p.bordas??null)} usin=${p.usinagens?.length??0}`);
 for(const c of r.corpos??[]) console.log(`  corpo ${c.nome??c.id} ${c.forma.tipo} mat=${c.material}`);
 console.log('  ferragens:',(r.ferragens??[]).map((h:any)=>`${h.nome??h.id}x${h.quantidade}`).join('; ')); }
