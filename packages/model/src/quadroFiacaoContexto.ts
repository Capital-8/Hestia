import type { Component, Project } from './types.ts';
import { ALTURA_TRILHO_POR_TIPO_MM, ROTULO_DISTRIBUICAO, type TipoTrilhoQuadro } from './quadroTipos.ts';
import { dimensoesBasicasDoQuadro, trilhosDoQuadro } from './quadroTrilhos.ts';
import { layoutDosModulosDoQuadro, retanguloDoModuloDisposto } from './quadroGeometria.ts';
import { barramentosDoQuadro, infoDoBarramento } from './quadroBarramentos.ts';
import { pontosDeConexaoDoQuadro } from './quadroLigacoes.ts';
import {
  configuracaoFiacaoDoQuadro,
  fiosEfetivosDoQuadro,
  pontosDeSaidaDoFioQuadro,
} from './quadroFiacao.ts';
import { planejarPentes, MEIA_ALTURA_DO_PENTE_MM, type PenteFisico } from './quadroFiacaoPente.ts';
import { pentesDoQuadro } from './quadroTrilhosPosicoes.ts';
import { configuracaoDeMontagem } from './quadroMontagem.ts';
import { type RetanguloObstaculoFiacao } from './quadroFiacaoRoteador.ts';
import { pontosDasEntradasDeEletroduto } from './quadroGeometria.ts';

import type { ResultadoFiacaoQuadro } from './quadroFiacaoVista.ts';

/*
 * Entrada do roteador da fiação (`quadroFiacaoVista.ts`): hash do layout, pentes em vigor e o contexto com obstáculos,
 * terminais e fios.
 */

/** Hash estável do layout que afeta a rota: dimensões, trilhos, módulos, barramentos, pontos e fios. */
export function chaveDeLayoutDaFiacao(p: Pick<Project, 'componentFamilies'>, c: Component, portas: Readonly<Record<string, string>> = {}): string {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const barras = barramentosDoQuadro(c);
  const fios = fiosEfetivosDoQuadro(p, c);
  const cfg = configuracaoFiacaoDoQuadro(c);
  const pontos = pontosDeConexaoDoQuadro(p, c, trilhos);
  const entradas = pontosDasEntradasDeEletroduto(p, c, dim);
  const dados = {
    L: dim.L, A: dim.A, P: dim.P,
    trilhos: trilhos.map((t) => [t.id, t.z, t.recuoEsquerdo, t.recuoDireito, t.comprimentoModulos, t.tipo]),
    modulos: (c.modulos ?? []).map((m) => [m.id, m.tipo, m.polos, m.corrente, m.trilho, m.slot, m.posicaoPotenciaMm, m.dimensoesPotenciaMm, m.tamanhoCarcaca, m.fusivel]),
    barras: barras.map((b) => [b.id, b.funcao, b.terminais, b.montagem, b.lado, b.posicaoLado, b.xMm, b.zMm, b.rotacao, b.orientacao, b.distanciaMm, b.margemMm, b.distanciaEspelhoMm, b.alturaMm, b.profundidadeMm, b.trilho, b.slot]),
    fios: fios.map((f) => [f.id, f.de, f.para, f.funcao, f.secaoMm2, f.cor, f.ponteira, f.ordem, f.canal, f.pente]),
    deduzirPentes: c.chegadaQuadro === undefined,
    circuitos: (c.modulos ?? []).map((m) => m.circuitoId ?? ''),
    pentes: pentesDaFiacao(p, c, trilhos).map((q) => [q.trilho, q.inicio, q.comprimento]),
    portas: Object.entries(portas).sort(([a], [b]) => a.localeCompare(b)),
    cfg: [cfg.fatorRaioCurva, cfg.folgaMm, cfg.margemObstaculoMm, cfg.margemBordaMm],
    pontos: pontos.map((x) => [x.id, x.posicao[0], x.posicao[2], x.fuga.dx, x.fuga.dz]),
    entradas: entradas.map((x) => [x.id, x.posicao[0], x.posicao[2], x.direcao[0], x.direcao[2]]),
  };
  return JSON.stringify(dados);
}

type ContextoDaFiacao = Omit<ResultadoFiacaoQuadro, 'roteamento' | 'rotas' | 'avisos' | 'cruzamentos' | 'canais' | 'chaveLayout' | 'pontas' | 'tocos'>;

/** Pentes em vigor: os da instância, ou um por trilho limitado à cobertura da família. */
function pentesDaFiacao(p: Pick<Project, 'componentFamilies'>, c: Component, trilhos: ReturnType<typeof trilhosDoQuadro>): ReturnType<typeof pentesDoQuadro> {
  const pentes = pentesDoQuadro(c, trilhos);
  if (Array.isArray(c.pentesQuadro)) return pentes;
  const cobre = configuracaoDeMontagem(p as Project, c).penteModulos;
  return cobre > 0 ? pentes.map((q) => ({ ...q, comprimento: Math.min(q.comprimento, cobre) })) : pentes;
}

export function montarContexto(p: Pick<Project, 'componentFamilies'>, c: Component): ContextoDaFiacao {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhos);
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c, trilhos).map((pt) => [pt.id, pt] as const));
  const pontosSaida = pontosDeSaidaDoFioQuadro(p, c);
  const obstaculos: RetanguloObstaculoFiacao[] = [];
  for (const d of layout) {
    const r = retanguloDoModuloDisposto(d);
    obstaculos.push({ ...r, tipo: 'modulo' });
    const tr = trilhos[d.trilho - 1];
    if (tr && d.trilho >= 1) {
      const h = ALTURA_TRILHO_POR_TIPO_MM[tr.tipo as TipoTrilhoQuadro] ?? 35;
      obstaculos.push({ x: r.x, z: tr.z - h / 2, largura: r.largura, altura: h, tipo: 'trilho' });
    }
  }
  for (const b of barramentosDoQuadro(c)) {
    if (!b || typeof b !== 'object') continue;
    const info = infoDoBarramento(p, c, b, trilhos);
    obstaculos.push({ ...info.retangulo, tipo: 'barramento', id: b.id, yFrente: info.yCentroMm - info.profundidadeMm / 2, noVao: b.rotulo === ROTULO_DISTRIBUICAO });
  }
  // Lista gravada pela pessoa é o que ela montou; só a derivada das ligações troca fios por pentes.
  const todos = fiosEfetivosDoQuadro(p, c);
  const manual = Array.isArray(c.fiosQuadro) || Array.isArray(c.fios);
  const { fios, pentes } = manual
    ? { fios: todos, pentes: [] as PenteFisico[] }
    : planejarPentes({ fios: todos, pontos, layout, trilhos, pentes: pentesDaFiacao(p, c, trilhos), modulos: c.modulos ?? [], deduzir: c.chegadaQuadro === undefined });
  // Os condutores passam por fora do pente: a fileira dele sobe até a barra mais alta.
  for (const b of pentes) {
    const z = Math.min(...b.dentes.map((q) => q.z)) - 20;
    obstaculos.push({ x: b.x0, z, largura: b.x1 - b.x0, altura: b.z + MEIA_ALTURA_DO_PENTE_MM - z, tipo: 'modulo' });
  }
  return {
    L: dim.L, A: dim.A, P: dim.P, trilhos, layout, pontos, pontosSaida, obstaculos,
    fios, pentes, config: configuracaoFiacaoDoQuadro(c),
  };
}
