import { writeFileSync } from 'node:fs';
import * as M from '../hestia/packages/model/src/index.ts';
import { componentsPlanOps } from '../hestia/packages/render/src/plan/planComponents.ts';
import { LIGHT } from '../hestia/packages/render/src/plan/types.ts';
const g:any=M; const out:any={};
for(const id of process.argv.at(-1)!.split(',')){
 const p=g.createEmptyProject('t'); const f=g.familiaDaBiblioteca(id); p.componentFamilies=Object.fromEntries(g.BIBLIOTECA_BASE.map((x:any)=>[x.id,x])); p.componentFamilies[id]=f; const lv=p.levels[0].id;
 p.elements.c1={id:'c1',kind:'component',familyId:id,typeId:f.tipoPadrao??f.tipos[0]?.id??null,levelId:lv,order:1,x:0,y:0,z:0,rotation:0,mirrored:false,mark:'c1'};
 try{ const r=componentsPlanOps(p,lv,LIGHT as any,undefined,false,'fine' as any); out[id]={strokes:r.strokes.map((s:any)=>({pts:s.pts,c:!!s.closed,w:s.widthPx,d:s.dash,col:s.color})),fills:r.fills.map((s:any)=>({p:s.polygons,col:s.color,a:s.alpha})),labels:r.labels.map((l:any)=>l.text)}; }catch(e){console.log(id,String(e).slice(0,200));}
}
writeFileSync('/tmp/oficina/planta.json',JSON.stringify(out));
for(const k in out) console.log(k,out[k].strokes.length,out[k].fills.length,out[k].labels.join('|'));
