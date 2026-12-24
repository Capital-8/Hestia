import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { tituloDeIguais } from './iguais.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { findColumnType, gerarArmaduraEstrutural, isColumn, type Project } from '@hestia/model';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando, type Bloco } from './compor.ts';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { montarContextoPilar } from './pilarContexto.ts';
import { arranquesDoPilar, fundacaoDoPilar } from './pilarArranque.ts';
import { desenharElevacaoPilha } from './pilarElevacao.ts';
import { desenharLances } from './pilarLances.ts';
import { pilhaDoPilar } from './pilarPilha.ts';
import { lancesDoRecorte } from './pilarRecorte.ts';
import { desenharSecaoPilar, numeroEstriboDesenhadoNaSecao } from './pilarSecao.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

/** Largura alvo (mm de papel) das linhas da composição: as tabelas e os ganchos quebram em linhas dessa largura. */
const LARGURA_ALVO_MM = 420;

/**
 * Detalhamento de um pilar como UMA composição contínua: o pilar por lances (toda a pilha de lances empilhados na mesma
 * posição, com as seções, níveis, barras e estribos de cada lance), as vistas H e B do lance pedido e, abaixo, a tabela de
 * ferros, a de pesos e os ganchos. Função pura do pilar, dos lances vizinhos e da armadura que o app gera, com cache.
 */
export function detalharPilar(project: Project, pilarId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const coluna = project.elements[pilarId];
  if (!coluna || !isColumn(coluna)) return { elementoId: pilarId, marca: pilarId, desenhos: [], avisos: ['nao-e-pilar'] };
  opcoes = opcoesComEscalasDaPeca(project, pilarId, opcoes);
  const tipo = findColumnType(project, coluna.typeId);
  const pilha = pilhaDoPilar(project, coluna);
  const deps: unknown[] = [coluna, tipo, gerarArmaduraEstrutural(project, coluna, tipo), project.levels];
  for (const l of pilha) {
    if (l.coluna === coluna) continue;
    const t = findColumnType(project, l.coluna.typeId);
    deps.push(l.coluna, t, gerarArmaduraEstrutural(project, l.coluna, t));
  }
  return comCache(coluna, chaveOpcoes(opcoes, project), deps, () => {
    const c = montarContextoPilar(project, pilarId, opcoes);
    if (!c) return { elementoId: pilarId, marca: pilarId, desenhos: [], avisos: ['nao-e-pilar'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: pilarId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    const rec = lancesDoRecorte(pilha, pilarId);
    const base = pilha[0]!.coluna;
    const marcaPilar = base.marca ?? (base.mark || base.id);
    const marcaBase = tituloDeIguais(marcaPilar, opcoes.marcasIguais);
    const comFundacao = rec.lances[0] === pilha[0] && rec.alvo === 0;
    const sub = { alvo: rec.alvo, numero: rec.numero, total: rec.total, comFundacao, ...(rec.total > 1 ? { marcaBase } : {}) };
    const lances = desenharLances(project, rec.lances, sub, opcoes);
    const ctxs = rec.lances.map((l) => montarContextoPilar(project, l.coluna.id, opcoes)!);
    const topo: Bloco[] = [];
    if (lances) topo.push(lances.bloco);
    else topo.push(blocoDe(desenharSecaoPilar(c)));
    // Vistas H e B da pilha toda, no mesmo eixo vertical dos lances (os níveis ficam alinhados lado a lado).
    for (const v of ['H', 'B'] as const) {
      const d = desenharElevacaoPilha(project, rec.lances, ctxs, v, sub, lances ? lances.janela : { zLo: -Infinity, zHi: Infinity });
      if (!lances) topo.push(blocoDe(d));
      else {
        const k = 1000 / d.escala;
        topo.push({ ...blocoDe(d), ref: (0 - d.caixa.minY) * k });
      }
    }
    // O quadro leva a mesma marca do título (a da pilha e o lance), não a marca interna do trecho de cima.
    const marcaQuadro = lances && rec.total > 1 ? `${marcaPilar} - ${tx(c.base.lang, 'lanceTitulo')} ${rec.numero}` : undefined;
    // O estribo que a seção já desdobra por completo não repete num detalhe solto; outro estribo sem seção continua.
    const estriboSecao = numeroEstriboDesenhadoNaSecao(c);
    const formas = desenhosDeDobramento(project, pilarId, c.base.lang, c.base.perfil, undefined, opcoes.escalaForma).filter((d) => estriboSecao === null || d.id !== `forma-N${estriboSecao}`);
    const resto: DesenhoDetalhe[] = [...formas, ...desenhosDasTabelas(project, pilarId, c.base.marca, c.base.lang, c.base.perfil, opcoes.perdaPct, undefined, true, undefined, marcaQuadro, opcoes.escalaGanchos)];
    const linhas = [topo, ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    const baseZ = pilha[0]!.z0;
    const apoio = comFundacao ? fundacaoDoPilar(project, base, baseZ) : null;
    const avisos = [...c.base.avisos, ...(apoio && comFundacao && arranquesDoPilar(project, base, baseZ).length === 0 ? ['sem-arranque'] : [])];
    return { elementoId: pilarId, marca: c.base.marca, desenhos, composicao, avisos };
  });
}
