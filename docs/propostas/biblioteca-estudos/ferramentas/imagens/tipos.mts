import * as M from '../hestia/packages/model/src/index.ts'; const g:any=M; import {writeFileSync} from 'node:fs';
const l=[...g.BIBLIOTECA_BASE,...g.GERADORES_MOVEIS,...g.GERADORES_CORTINA,...g.BIBLIOTECA_MEP];
writeFileSync('/tmp/oficina/ferr/todas.json',JSON.stringify(l.map((f:any)=>({id:f.id}))));
for(const f of l) if(!/conexao|tubul|eletroduto|duto$|perfil_/.test(f.categoria)) console.log(f.id,'|',f.nome,'|',f.tipos.map((t:any)=>t.nome).join('; ').slice(0,220));
