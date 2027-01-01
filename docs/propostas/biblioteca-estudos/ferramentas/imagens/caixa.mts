// confere: caixa dos corpos dentro da nominal, triângulos, achados da conferência
import * as M from '../obra/packages/model/src/index.ts'; import { resolverFamilia } from '../obra/packages/engine/src/componentes/resolver.ts'; import { malhaDosCorpos } from '../obra/packages/engine/src/componentes/corposMalha.ts'; import { conferirFamilia } from '../obra/packages/engine/src/componentes/conferenciaFamilia.ts';
const g:any=M; const bib=(i:string)=>g.familiaDaBiblioteca(i);
for(const id of process.argv.at(-1)!.split(',')){ const f=bib(id); console.log(id, 'validar', JSON.stringify(g.validarFamilia(f)).slice(0,200));
 for(const t of f.tipos){ const r:any=resolverFamilia(f,{tipoId:t.id,biblioteca:bib} as any); const m:any=malhaDosCorpos(r.corpos??[]).solidas; const lo=[9,9,9],hi=[-9,-9,-9]; for(let i=0;i<m.positions.length;i++){const k=i%3; lo[k]=Math.min(lo[k],m.positions[i]); hi[k]=Math.max(hi[k],m.positions[i]);}
  const lp=[9,9,9],hp=[-9,-9,-9]; for(const p of r.pecas) for(let k=0;k<3;k++){lp[k]=Math.min(lp[k],p.origem[k]);hp[k]=Math.max(hp[k],p.origem[k]+p.extensao[k]);}
  const c:any=conferirFamilia({familia:f,pecas:r.pecas,env:r.env,errosResolucao:r.erros} as any); const x=(a:number[])=>a.map(v=>Math.round(v*1000)).join(',');
  console.log(' ',t.id,'corpos',x(lo),'..',x(hi),'peças',x(lp),'..',x(hp),'tri',m.indices.length/3,'n',r.pecas.length,'erros',r.erros.length,'achados',c.total,(c.achados??[]).slice(0,4).map((a:any)=>a.mensagem??a.texto??JSON.stringify(a)).join(' | ').slice(0,500)); } }
