import { footingTypeMap, gerarArmaduraEstrutural, isFooting, type Project } from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { camadaDoGrupo, desenharPlantaBloco, type CamadaBloco } from './blocoPlanta.ts';
import { desenharCorteBloco } from './blocoCorte.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { montarContextoSapata, type ContextoSapata } from './sapataContexto.ts';
import { desenhosDasEstacasDoBloco } from './estaca.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

/** Largura alvo (mm de papel) das linhas de baixo da composição. */
const LARGURA_ALVO_MM = 420;

/** O bloco sem as barras das gaiolas: planta e cortes mostram só a armadura dele. */
function soDoBloco(c: ContextoSapata): ContextoSapata {
  const propria = (b: { barra: { estacaIndice?: number } }): boolean => b.barra.estacaIndice === undefined;
  return { ...c, base: { ...c.base, barras: c.base.barras.filter(propria), grupos: c.base.grupos.map((g) => ({ ...g, barras: g.barras.filter(propria) })).filter((g) => g.barras.length > 0) } };
}

/**
 * Folha de detalhamento de um bloco sobre estacas: planta 1:25 com estacas, gaiolas e estribos, cortes A-A e B-B,
 * formas desdobradas dos estribos e resumo de aço. Função pura do bloco, das estacas e da armadura gerada pelo app.
 */
export function detalharBloco(project: Project, blocoId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const f = project.elements[blocoId];
  if (!f || !isFooting(f)) return { elementoId: blocoId, marca: blocoId, desenhos: [], avisos: ['nao-e-bloco'] };
  opcoes = opcoesComEscalasDaPeca(project, blocoId, opcoes);
  const tipo = footingTypeMap(project)[f.typeId];
  const armadura = gerarArmaduraEstrutural(project, f);
  return comCache(f, chaveOpcoes(opcoes, project), [f, tipo, armadura, project.pileTypes, project.levels], () => {
    const c = montarContextoSapata(project, blocoId, opcoes);
    if (!c) return { elementoId: blocoId, marca: blocoId, desenhos: [], avisos: ['nao-e-bloco'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: blocoId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    const proprio = soDoBloco(c);
    const ordemCamadas: CamadaBloco[] = ['arranque', 'tirante', 'estribo'];
    const presentes = ordemCamadas.filter((cam) => proprio.base.grupos.some((g) => camadaDoGrupo(g) === cam)) ;
    const planos: DesenhoDetalhe[] = presentes.length > 0
      ? presentes.map((cam, i) => desenharPlantaBloco(proprio, cam, i === 0 ? 'planta' : `planta-${cam}`))
      : [desenharPlantaBloco(proprio, 'todas', 'planta')];
    const principais: DesenhoDetalhe[] = [...planos, desenharCorteBloco(proprio, 'A'), desenharCorteBloco(proprio, 'B')];
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, blocoId, c.base.lang, c.base.perfil, undefined, opcoes.escalaForma));
    resto.push(...desenhosDasTabelas(project, blocoId, c.base.marca, c.base.lang, c.base.perfil, opcoes.perdaPct, undefined, true, undefined, undefined, opcoes.escalaGanchos));
    const estacas = desenhosDasEstacasDoBloco(c, opcoes);
    const linhas = [principais.map(blocoDe), ...(estacas.length > 0 ? [estacas.map(blocoDe)] : []), ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: blocoId, marca: c.base.marca, desenhos, composicao, avisos: c.base.avisos };
  });
}
