import * as M from '../hestia/packages/model/src/index.ts';
import { writeFileSync } from 'node:fs';
import { resolverFamilia } from '../hestia/packages/engine/src/componentes/resolver.ts';
const g:any=M;
const fontes:[string,readonly any[]][]=[['base',g.BIBLIOTECA_BASE],['mep',g.BIBLIOTECA_MEP],['geradores',g.GERADORES_MOVEIS],['cortina',g.GERADORES_CORTINA]];
const out:any[]=[];
for(const [fo,l] of fontes) for(const f of l){ let r:any; try{r=resolverFamilia(f,undefined as any,[...g.BIBLIOTECA_BASE,...g.BIBLIOTECA_MEP] as any);}catch(e){r={erros:[{mensagem:String(e)}],pecas:[],corpos:[]};}
 out.push({fo,id:f.id,nome:f.nome,cat:f.categoria,tipos:f.tipos.length,nt:f.tipos.map((t:any)=>t.nome),params:f.parametros.length,pecas:r.pecas?.length,corpos:r.corpos?.length,formas:[...new Set((r.corpos??[]).map((c:any)=>c.forma.tipo))],simb:f.simbolos?.length??0,subst:!!f.corposSubstituemPecas3d,erros:r.erros?.length,caixa:r.caixa}); }
writeFileSync('/tmp/oficina/inv.json',JSON.stringify(out,null,1));
const c:any={}; for(const o of out){const k=o.fo+'/'+o.cat;(c[k]??=[]).push(o.id);} for(const k in c) console.log(k,c[k].length,c[k].join(' '));
