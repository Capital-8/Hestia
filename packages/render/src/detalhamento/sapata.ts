import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { footingTypeMap, gerarArmaduraEstrutural, isFooting, type Project } from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { montarContextoSapata } from './sapataContexto.ts';
import { desenharCorteSapata } from './sapataCorte.ts';
import { desenharPlantaSapata } from './sapataPlanta.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

/** Largura alvo (mm de papel) das linhas de baixo da composição. */
const LARGURA_ALVO_MM = 420;

/**
 * Folha de detalhamento de uma sapata: planta 1:25 com as malhas, corte A 1:25 pelo eixo do pilar e as formas
 * desdobradas das barras dobradas. Função pura da sapata e da armadura que o app gera, com cache por assinatura.
 */
export function detalharSapata(project: Project, sapataId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const f = project.elements[sapataId];
  if (!f || !isFooting(f)) return { elementoId: sapataId, marca: sapataId, desenhos: [], avisos: ['nao-e-sapata'] };
  opcoes = opcoesComEscalasDaPeca(project, sapataId, opcoes);
  const tipo = footingTypeMap(project)[f.typeId];
  const armadura = gerarArmaduraEstrutural(project, f);
  const coluna = f.columnId ? project.elements[f.columnId] : undefined;
  return comCache(f, chaveOpcoes(opcoes, project), [f, tipo, armadura, coluna, project.levels, project.columnTypes], () => {
    const c = montarContextoSapata(project, sapataId, opcoes);
    if (!c) return { elementoId: sapataId, marca: sapataId, desenhos: [], avisos: ['nao-e-sapata'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: sapataId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    const principais: DesenhoDetalhe[] = [desenharPlantaSapata(c), desenharCorteSapata(c)];
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, sapataId, c.base.lang, c.base.perfil, undefined, opcoes.escalaForma));
    resto.push(...desenhosDasTabelas(project, sapataId, c.base.marca, c.base.lang, c.base.perfil, opcoes.perdaPct, undefined, true, undefined, c.base.tituloMarca, opcoes.escalaGanchos));
    const linhas = [principais.map(blocoDe), ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: sapataId, marca: c.base.marca, desenhos, composicao, avisos: c.base.avisos };
  });
}
