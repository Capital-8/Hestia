import * as M from '../obra/packages/model/src/index.ts'; const g:any=M;
for(const i of ['madeira_macica','mat_fundo','mdf6','mat_estofado','mat_compensado','mat_pinus','comp_madeira_clara','mat_espelho_prata']) console.log(i, g.definicaoMaterialUnico(i)?.id, g.definicaoMaterialUnico(i)?.nomes?.pt);
console.log(g.CATALOGO_MATERIAIS_UNICO?.map((m:any)=>m.id+'='+m.nomes.pt).join('; '));
