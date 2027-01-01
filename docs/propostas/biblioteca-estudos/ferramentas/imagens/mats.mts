import * as M from '../obra/packages/model/src/index.ts';
const g:any=M; console.log(Object.entries(g.MAPA_ACABAMENTOS).map(([k,v]:any)=>k+'='+v.nome+'/'+v.grupo+'/'+(v.cor??'')).join('\n')); console.log(Object.keys(g.MATERIAIS_DE_COMPONENTE).join(' '));
