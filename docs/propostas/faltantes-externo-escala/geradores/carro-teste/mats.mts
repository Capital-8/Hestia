import * as M from '/home/claude/engdennylsonsantos-cloud/hestia/packages/model/src/index.ts';
import { MATERIAIS_DE_COMPONENTE as C } from '/home/claude/engdennylsonsantos-cloud/hestia/packages/render/src/model3d/componentSolids.ts';
for (const [k,v] of Object.entries(C as any)) { const m:any=v; console.log(k,m.color,m.gloss,m.opacity??1,(M as any).metalDoMaterial(m), m.aparencia?JSON.stringify(m.aparencia).slice(0,120):''); }
const cat=(M as any); console.log(Object.keys(cat).filter(k=>/catalogo/i.test(k)).join(' '));
