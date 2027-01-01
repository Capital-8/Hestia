// inventário das famílias mudadas contra a main
const raiz=process.argv[process.argv.length-1];
const N:any=await import(raiz+'/packages/model/src/index.ts'); const V:any=await import('/tmp/oficina/hestia/packages/model/src/index.ts');
import { writeFileSync } from 'node:fs';
const todas=(M:any)=>new Map<string,any>([...M.BIBLIOTECA_BASE,...M.BIBLIOTECA_MEP,...(M.GERADORES_MOVEIS??[])].map((f:any)=>[f.id,f]));
const a=todas(V),n=todas(N); const ids:string[]=[];
for(const [id,f] of n){ const v=a.get(id); if(!v||JSON.stringify(v)!==JSON.stringify(f)) ids.push(id); }
writeFileSync('/tmp/oficina/aud_'+raiz.split('/').pop()+'.json',JSON.stringify(ids));
console.log(ids.length,'novas',ids.filter(i=>!a.has(i)).join(' '));
const tot:any={};
for(const id of ids){const f=n.get(id); const c=f.corpos??[]; const h:any={}; const x:string[]=[];
 for(const b of c){h[b.forma.tipo]=(h[b.forma.tipo]??0)+1; for(const k of Object.keys(b)) if(!['id','nome','papel','forma','quadro','material','quando','repetir'].includes(k)) h['+'+k]=(h['+'+k]??0)+1;
  const p=b.forma.perfil; if(p?.tipo==='contorno') h['perfil:contorno']=(h['perfil:contorno']??0)+1;
  if(b.forma.tipo.startsWith('malha')) x.push(b.id+(b.estofado?'(receita)':'')+':'+((b.forma.vertices??b.forma.posicoes).length/3));}
 console.log(id,'| peças',f.pecas.length,'corpos',c.length,JSON.stringify(h),'aninh',(f.aninhados??[]).length,'simb',(f.simbolos??[]).length, x.length?'MALHAS '+x.join(','):'');}
