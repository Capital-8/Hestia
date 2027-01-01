import * as M from '../hestia/packages/model/src/index.ts'; const g:any=M; 
console.log(Object.keys(g).filter(k=>/OPENING_TYPE|LIBRARY|CATALOGO_AB|CATALOGO_PORT|JANEL|GUARDA|ESPECIES|VEGET/i.test(k)).join(' '));
const p=g.createEmptyProject('t'); console.log(Object.values(p.openingTypes??{}).map((t:any)=>t.name+'['+t.kind+']').join('; '));
