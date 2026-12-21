import { footingTypeMap, gerarArmaduraEstrutural, isFooting, posicoesDoElemento, type Project } from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { desenharPlantaBloco } from './blocoPlanta.ts';
import { desenharCorteBloco } from './blocoCorte.ts';
import { desenharFormaPosicao } from './formaGenerica.ts';
import { desenharResumoAco } from './resumoAco.ts';
import { montarContextoSapata } from './sapataContexto.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';

/**
 * Folha de detalhamento de um bloco sobre estacas: planta 1:25 com estacas, gaiolas e estribos, cortes A-A e B-B,
 * formas desdobradas dos estribos e resumo de aço. Função pura do bloco, das estacas e da armadura gerada pelo app.
 */
export function detalharBloco(project: Project, blocoId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const f = project.elements[blocoId];
  if (!f || !isFooting(f)) return { elementoId: blocoId, marca: blocoId, desenhos: [], avisos: ['nao-e-bloco'] };
  const tipo = footingTypeMap(project)[f.typeId];
  const armadura = gerarArmaduraEstrutural(project, f);
  return comCache(f, chaveOpcoes(opcoes, project), [f, tipo, armadura, project.pileTypes, project.levels], () => {
    const c = montarContextoSapata(project, blocoId, opcoes);
    if (!c) return { elementoId: blocoId, marca: blocoId, desenhos: [], avisos: ['nao-e-bloco'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: blocoId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    const desenhos: DesenhoDetalhe[] = [desenharPlantaBloco(c), desenharCorteBloco(c, 'A'), desenharCorteBloco(c, 'B')];
    for (const g of c.base.grupos) {
      const forma = desenharFormaPosicao(g, c.base.lang, c.base.perfil);
      if (forma) desenhos.push(forma);
    }
    desenhos.push(desenharResumoAco(posicoesDoElemento(project, blocoId), c.base.marca, c.base.lang, c.base.perfil));
    return { elementoId: blocoId, marca: c.base.marca, desenhos, avisos: c.base.avisos };
  });
}
