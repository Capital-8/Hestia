import * as M from '../hestia/packages/model/src/index.ts'; import { resolverFamilia } from '../hestia/packages/engine/src/componentes/resolver.ts';
const g:any=M; const chapa=/^mdf|mat_porta/; const cat:any={}; const sem:string[]=[]; let us=0; const ex:any={};
for(const f of g.BIBLIOTECA_BASE as any){ const fam=f.familia??f; let r:any; try{r=resolverFamilia(fam,{biblioteca:g.BIBLIOTECA_BASE} as any);}catch{continue}
 const ps=(r.pecas??[]).filter((p:any)=>chapa.test(p.material)&&(p.espessura??0)>=0.012&&(p.espessura??0)<=0.026); if(!ps.length) continue;
 const comF=ps.filter((p:any)=>p.fita&&Object.values(p.fita).some((v:any)=>v&&v!=='nenhuma')); const u=r.pecas.filter((p:any)=>p.usinagens?.length).length; if(u)us++;
 const c=fam.categoria; (cat[c]??={fam:0,chapas:0,comFita:0,famZero:0}); cat[c].fam++;cat[c].chapas+=ps.length;cat[c].comFita+=comF.length; if(!comF.length){cat[c].famZero++; sem.push(fam.id)}
 if(['fam_armario_baixo','fam_guarda_roupa_modulo','fam_closet_aberto','fam_comoda'].includes(fam.id)) ex[fam.id]=ps.map((p:any)=>p.nome+':'+JSON.stringify(p.fita??null)); }
console.log(JSON.stringify(cat),'familias com usinagem',us,'\nsem fita',sem.length,sem.join(' ')); console.log(ex);
