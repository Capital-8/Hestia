import { desenharQuadroLances } from './pilarQuadro.ts';
import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { findColumnType, gerarArmaduraEstrutural, isColumn, type Project } from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { montarContextoPilar } from './pilarContexto.ts';
import { desenharElevacaoPilar } from './pilarElevacao.ts';
import { desenharSecaoPilar } from './pilarSecao.ts';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';

/**
 * Folha de detalhamento de um pilar: seção horizontal 1:20 com o estribo desdobrado e as vistas H e B 1:35 com níveis,
 * pé-direito, barras e zonas de estribo. Função pura do pilar e da armadura que o app gera, com cache por assinatura.
 */
export function detalharPilar(project: Project, pilarId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const coluna = project.elements[pilarId];
  if (!coluna || !isColumn(coluna)) return { elementoId: pilarId, marca: pilarId, desenhos: [], avisos: ['nao-e-pilar'] };
  const tipo = findColumnType(project, coluna.typeId);
  const armadura = gerarArmaduraEstrutural(project, coluna, tipo);
  return comCache(coluna, chaveOpcoes(opcoes, project), [coluna, tipo, armadura, project.levels], () => {
    const c = montarContextoPilar(project, pilarId, opcoes);
    if (!c) return { elementoId: pilarId, marca: pilarId, desenhos: [], avisos: ['nao-e-pilar'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: pilarId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    return {
      elementoId: pilarId,
      marca: c.base.marca,
      desenhos: [desenharSecaoPilar(c), desenharElevacaoPilar(c, 'H'), desenharElevacaoPilar(c, 'B'), desenharQuadroLances(c), ...desenhosDasTabelas(project, pilarId, c.base.marca, c.base.lang, c.base.perfil, opcoes.perdaPct)],
      avisos: c.base.avisos,
    };
  });
}
