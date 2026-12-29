import type { Project, SectionView } from '@hestia/model';
import { coletarBarrasEstruturais } from './coleta.ts';
import {
  pontoNaCaixa,
  projetarComQuadro,
  quadroDaVista,
  recortarSegmentoNaCaixa,
  planoDaSecaoView,
  validarPlanoDeVista,
  type OpcoesPlanoDaVista,
  type PontoProjetado,
} from './plano.ts';
import { montarResultado, resultadoVazio, type InfoBarraResumo } from './resumo.ts';
import { chaveProjecao, guardarEntradaProjecao, lerEntradaProjecao, mesclarProjecoes } from './projecaoCache.ts';
import { analisarCorteArmadura, chaveBarra, finito, mapaDeGanchosDaBarra } from './projecaoCorte.ts';
import {
  EPS_PROJECAO_ARMADURA,
  MAX_BARRAS_PROJECAO_ARMADURA,
  type BarraComElemento,
  type CaixaVista,
  type EstadoPrimitiva,
  type ModoVista,
  type MotivoPrimitiva,
  type OpcoesProjecaoArmadura,
  type PlanoDeVista,
  type PrimitivaArmadura,
  type PrimitivaDot,
  type PrimitivaLinha,
  type PontoVista,
  type ResultadoProjecaoArmaduras,
} from './tipos.ts';

function caixaFallback(plano: PlanoDeVista | undefined): CaixaVista {
  const j = plano?.janela;
  if (j && finito(j.uMin) && finito(j.uMax) && finito(j.vMin) && finito(j.vMax)) return { ...j };
  return { uMin: 0, uMax: 0, vMin: 0, vMax: 0 };
}

/**
 * Projeta uma lista de barras (com elemento dono) no plano da vista.
 *
 * Regras por segmento (tolerância `eps`, padrão 1e-4 m):
 *  - ambos os extremos no plano (|d| <= eps): linha visível no plano (ou dot se a projeção for degenerada);
 *  - extremos em lados opostos do plano (d0 > eps e d1 < −eps, ou vice-versa): dot visível no ponto de interseção;
 *  - um extremo no plano e outro fora: dot visível no extremo do plano e, se `mostrarOcultas`/elevação, o trecho
 *    restante vira linha (o mesmo vale para polilinhas: uma barra pode gerar dot + linha);
 *  - segmento inteiramente além do plano: no corte só aparece com `mostrarOcultas` (estado `oculta`); na elevação é
 *    `visivel`. Segmento inteiramente aquém do plano (lado do observador) é descartado no corte; na elevação só
 *    aparece como `oculta` com `mostrarOcultas`;
 *  - segmento com projeção degenerada (paralelo à normal/visão, ex.: conector visto de frente) vira dot.
 * As linhas são recortadas pela janela; dots fora da janela são descartados.
 */
export function projetarBarrasArmadura(
  barras: readonly BarraComElemento[],
  plano: PlanoDeVista,
  opts: OpcoesProjecaoArmadura = {},
): ResultadoProjecaoArmaduras {
  const issues = validarPlanoDeVista(plano);
  const modoFallback: ModoVista = plano?.modo === 'elevacao' ? 'elevacao' : 'corte';
  if (issues.length > 0) return resultadoVazio(issues, caixaFallback(plano), modoFallback);
  const quadro = quadroDaVista(plano)!;
  const caixa = quadro.janela;
  const modo = quadro.modo;
  const mostrarOcultas = opts.mostrarOcultas === true;
  const eps = finito(opts.eps) && opts.eps >= 0 ? opts.eps : EPS_PROJECAO_ARMADURA;
  const tolProj = Math.max(eps, 1e-9);
  const maxBarras = finito(opts.maxBarras) && opts.maxBarras >= 0 ? Math.floor(opts.maxBarras) : MAX_BARRAS_PROJECAO_ARMADURA;
  const primitivas: PrimitivaArmadura[] = [];
  const infoBarras = new Map<string, InfoBarraResumo>();
  const avisos: string[] = [];
  let barrasProcessadas = 0;
  let truncado = false;

  const { elementosCorteLongitudinal, barrasCorteLongitudinal, estribosProximos } = analisarCorteArmadura(barras, quadro, modo);

  const registrar = (p: PrimitivaArmadura): void => {
    primitivas.push(p);
    const info = infoBarras.get(chaveBarra(p.elementoId, p.barraId));
    if (!info) return;
    if (p.estado === 'visivel') info.visivel = true;
    else info.oculta = true;
  };

  const estadoLinha = (lado: 'alem' | 'aquem', modoEfetivo: ModoVista = modo): EstadoPrimitiva | null => {
    if (modoEfetivo === 'elevacao') return lado === 'alem' ? 'visivel' : mostrarOcultas ? 'oculta' : null;
    return lado === 'alem' ? (mostrarOcultas ? 'oculta' : null) : null;
  };

  for (const item of barras) {
    if (opts.hidden?.has(item.elementoId)) continue;
    if (barrasProcessadas >= maxBarras) {
      truncado = true;
      avisos.push(`Projeção de armaduras truncada em ${maxBarras} barra(s).`);
      break;
    }
    barrasProcessadas += 1;
    const { elementoId, elementoKind, barra } = item;
    const chave = chaveBarra(elementoId, barra.id);
    if (!infoBarras.has(chave)) {
      infoBarras.set(chave, {
        pesoKg: finito(barra.pesoKg) ? barra.pesoKg : 0,
        papel: barra.papel,
        visivel: false,
        oculta: false,
      });
    }
    const pontos = barra.pontos;
    if (!Array.isArray(pontos) || pontos.length < 2) continue;
    const proj: Array<PontoProjetado | null> = pontos.map((p) =>
      Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(finito)
        ? projetarComQuadro(quadro, [p[0] as number, p[1] as number, p[2] as number])
        : null,
    );
    const dotsDaBarra: PontoVista[] = [];
    const jaTemDot = (u: number, v: number): boolean =>
      dotsDaBarra.some((d) => Math.abs(d.u - u) <= tolProj && Math.abs(d.v - v) <= tolProj);
    const ganchosDaBarra = mapaDeGanchosDaBarra(barra);

    const baseDe = (si: number, tipo: 'dot' | 'line', motivo: MotivoPrimitiva, estado: EstadoPrimitiva, profundidadeM: number) => {
      const gancho = ganchosDaBarra.get(si);
      return {
        barraId: barra.id,
        elementoId,
        ...(elementoKind !== undefined ? { elementoKind } : {}),
        papel: barra.papel,
        ...(barra.face !== undefined ? { face: barra.face } : {}),
        bitolaMm: barra.bitolaMm,
        material: barra.material,
        estado,
        tracejada: estado === 'oculta',
        motivo,
        profundidadeM,
        ...(gancho ? { gancho: { ...gancho, ...(gancho.pontaEm ? { pontaEm: gancho.pontaEm } : {}) } } : {}),
        id: `${barra.id}:s${si}:${tipo}`,
      };
    };

    const emitirDot = (
      si: number,
      at: PontoVista,
      estado: EstadoPrimitiva,
      motivo: MotivoPrimitiva,
      profundidadeM: number,
    ): void => {
      if (!pontoNaCaixa(at, caixa)) return;
      if (jaTemDot(at.u, at.v)) return;
      dotsDaBarra.push({ u: at.u, v: at.v });
      const p: PrimitivaDot = {
        ...baseDe(si, 'dot', motivo, estado, profundidadeM),
        tipo: 'dot',
        u: at.u,
        v: at.v,
        diametroM: barra.bitolaMm / 1000,
      };
      registrar(p);
    };

    const emitirLinha = (
      si: number,
      a: PontoVista,
      b: PontoVista,
      estado: EstadoPrimitiva,
      motivo: MotivoPrimitiva,
      profundidadeM: number,
    ): void => {
      const clip = recortarSegmentoNaCaixa(a, b, caixa);
      if (!clip) return;
      const p: PrimitivaLinha = {
        ...baseDe(si, 'line', motivo, estado, profundidadeM),
        tipo: 'line',
        a: clip[0],
        b: clip[1],
        espessuraM: barra.bitolaMm / 1000,
      };
      registrar(p);
    };

    if (estribosProximos.has(chave)) {
      for (let si = 0; si < pontos.length - 1; si++) {
        const a = proj[si];
        const b = proj[si + 1];
        if (!a || !b) continue;
        const p0 = pontos[si]!;
        const p1 = pontos[si + 1]!;
        const comprimento3D = Math.hypot(p1[0]! - p0[0]!, p1[1]! - p0[1]!, p1[2]! - p0[2]!);
        if (!(comprimento3D > 1e-9)) continue;
        const l2 = Math.hypot(b.u - a.u, b.v - a.v);
        if (l2 <= tolProj) emitirDot(si, { u: a.u, v: a.v }, 'visivel', 'corte', 0);
        else emitirLinha(si, { u: a.u, v: a.v }, { u: b.u, v: b.v }, 'visivel', 'corte', 0);
      }
      continue;
    }

    // Corte longitudinal de viga/pilar: a vista se comporta como uma projeção (o lado além do plano aparece
    // visível como linha ao longo do vão; o lado aquém só com `mostrarOcultas`, tracejado), preservando o corte
    // transversal e o comportamento existente de ocultas.
    const modoBarra: ModoVista = elementosCorteLongitudinal.has(elementoId) || barrasCorteLongitudinal.has(chave) ? 'elevacao' : modo;
    for (let si = 0; si < pontos.length - 1; si++) {
      const a = proj[si];
      const b = proj[si + 1];
      if (!a || !b) continue;
      const p0 = pontos[si]!;
      const p1 = pontos[si + 1]!;
      const comprimento3D = Math.hypot(p1[0]! - p0[0]!, p1[1]! - p0[1]!, p1[2]! - p0[2]!);
      if (!(comprimento3D > 1e-9)) continue;
      const l2 = Math.hypot(b.u - a.u, b.v - a.v);
      const d0 = a.profundidade;
      const d1 = b.profundidade;
      const noPlano0 = Math.abs(d0) <= eps;
      const noPlano1 = Math.abs(d1) <= eps;
      const cruzaEstrito = (d0 > eps && d1 < -eps) || (d0 < -eps && d1 > eps);

      // 1. Segmento contido no plano de corte/elevação: linha visível (ou dot se degenerado).
      if (noPlano0 && noPlano1) {
        if (l2 <= tolProj) emitirDot(si, { u: a.u, v: a.v }, 'visivel', 'corte', 0);
        else emitirLinha(si, { u: a.u, v: a.v }, { u: b.u, v: b.v }, 'visivel', 'corte', 0);
        continue;
      }

      // 2. Segmento que atravessa o plano: dot visível no ponto de interseção.
      if (cruzaEstrito) {
        const t = d0 / (d0 - d1);
        emitirDot(si, { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t }, 'visivel', 'corte', 0);
        continue;
      }

      // 3. Um extremo no plano e outro fora: dot no extremo (corte) + trecho projetado opcional.
      if (noPlano0 !== noPlano1) {
        const noPlano = noPlano0 ? a : b;
        const fora = noPlano0 ? b : a;
        const dFora = noPlano0 ? d1 : d0;
        emitirDot(si, { u: noPlano.u, v: noPlano.v }, 'visivel', 'corte', 0);
        if (l2 > tolProj) {
          const lado = dFora > 0 ? 'alem' : 'aquem';
          const estado = estadoLinha(lado, modoBarra);
          if (estado) {
            emitirLinha(
              si,
              { u: noPlano.u, v: noPlano.v },
              { u: fora.u, v: fora.v },
              estado,
              'projecao',
              (d0 + d1) / 2,
            );
          }
        }
        continue;
      }

      // 4. Segmento inteiramente de um lado do plano (além ou aquém).
      const lado = Math.min(d0, d1) > eps ? 'alem' : 'aquem';
      if (lado === 'alem' && Math.min(d0, d1) > quadro.profundidadeMax + eps) continue;
      const estado = estadoLinha(lado, modoBarra);
      if (!estado) continue;
      const profundidadeMedia = (d0 + d1) / 2;
      if (l2 <= tolProj) {
        emitirDot(si, { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 }, estado, 'projecao', profundidadeMedia);
      } else {
        emitirLinha(si, { u: a.u, v: a.v }, { u: b.u, v: b.v }, estado, 'projecao', profundidadeMedia);
      }
    }
  }

  return montarResultado({
    primitivas,
    caixa,
    modo,
    barrasProcessadas,
    infoBarras,
    avisos,
    truncado,
  });
}

function comColeta(
  project: Project,
  plano: PlanoDeVista,
  opts: OpcoesProjecaoArmadura,
  elementos: readonly string[] | undefined,
): ResultadoProjecaoArmaduras {
  const issues = validarPlanoDeVista(plano);
  if (issues.length > 0) return resultadoVazio(issues, caixaFallback(plano), plano?.modo === 'elevacao' ? 'elevacao' : 'corte');
  const coleta = coletarBarrasEstruturais(project, {
    ...(opts.hidden ? { hidden: opts.hidden } : {}),
    ...(opts.levelIds ? { levelIds: opts.levelIds } : {}),
    ...(elementos ? { elementos } : {}),
    ...(opts.maxBarras !== undefined ? { maxBarras: opts.maxBarras } : {}),
  });
  const usaCache = !coleta.truncado && opts.maxBarras === undefined && coleta.barras.length > 0;
  if (!usaCache) {
    const resultado = projetarBarrasArmadura(coleta.barras, plano, {
      ...(opts.mostrarOcultas !== undefined ? { mostrarOcultas: opts.mostrarOcultas } : {}),
      ...(opts.eps !== undefined ? { eps: opts.eps } : {}),
      ...(opts.maxBarras !== undefined ? { maxBarras: opts.maxBarras } : {}),
    });
    if (coleta.avisos.length === 0 && !coleta.truncado) return resultado;
    return {
      ...resultado,
      avisos: [...coleta.avisos, ...resultado.avisos],
      truncado: resultado.truncado || coleta.truncado,
    };
  }
  const chave = chaveProjecao(plano, opts);
  const grupos = new Map<string, BarraComElemento[]>();
  for (const item of coleta.barras) {
    const lista = grupos.get(item.elementoId);
    if (lista) lista.push(item);
    else grupos.set(item.elementoId, [item]);
  }
  const resultados: ResultadoProjecaoArmaduras[] = [];
  for (const [elementoId, lista] of grupos) {
    const elemento = project.elements[elementoId];
    const chaveElemento: object = elemento ?? lista;
    const barraRef = lista[0]!.barra;
    const entrada = lerEntradaProjecao(chaveElemento, chave);
    if (entrada && entrada.barraRef === barraRef && entrada.quantidade === lista.length) {
      resultados.push(entrada.resultado);
      continue;
    }
    const resultado = projetarBarrasArmadura(lista, plano, {
      ...(opts.mostrarOcultas !== undefined ? { mostrarOcultas: opts.mostrarOcultas } : {}),
      ...(opts.eps !== undefined ? { eps: opts.eps } : {}),
    });
    guardarEntradaProjecao(chaveElemento, chave, { barraRef, quantidade: lista.length, resultado });
    resultados.push(resultado);
  }
  const base = resultados[0];
  return mesclarProjecoes(
    resultados,
    base?.caixa ?? caixaFallback(plano),
    base?.modo ?? (plano?.modo === 'elevacao' ? 'elevacao' : 'corte'),
    coleta.avisos,
    coleta.truncado,
  );
}

/** Projeta as armaduras de todos os elementos estruturais do projeto (filtros por nível/ocultação/ids em `opts`). */
export function projetarArmaduras(project: Project, plano: PlanoDeVista, opts: OpcoesProjecaoArmadura = {}): ResultadoProjecaoArmaduras {
  return comColeta(project, plano, opts, opts.elementos);
}

/** Projeta as armaduras apenas dos elementos indicados (ids), respeitando os demais filtros de `opts`. */
export function projetarArmadurasDeElementos(
  project: Project,
  elementos: readonly string[],
  plano: PlanoDeVista,
  opts: OpcoesProjecaoArmadura = {},
): ResultadoProjecaoArmaduras {
  return comColeta(project, plano, opts, elementos);
}

/** Opções do atalho de vista: projeção + construção do plano a partir da `SectionView`. */
export interface OpcoesProjecaoDaVista extends OpcoesProjecaoArmadura, OpcoesPlanoDaVista {}

/**
 * Atalho para uma `SectionView` reta do projeto: monta o plano (mesma convenção do motor de corte, `planoDaSecaoView`)
 * e projeta as armaduras do projeto. Vista segmentada (`vertices`) não é suportada aqui: devolve aviso; use
 * `planosDaSecaoView` por trecho.
 */
export function projetarArmadurasDaVista(
  project: Project,
  view: SectionView,
  opts: OpcoesProjecaoDaVista,
): ResultadoProjecaoArmaduras {
  const plano = planoDaSecaoView(project, view, opts);
  const modoFallback: ModoVista = opts.modo ?? (view.kind === 'elevation' ? 'elevacao' : 'corte');
  if (!plano) {
    return resultadoVazio(
      ['Vista segmentada (vertices): projete cada trecho com planosDaSecaoView e junte as primitivas.'],
      caixaFallback({ janela: opts.janela } as PlanoDeVista),
      modoFallback,
    );
  }
  return projetarArmaduras(project, plano, opts);
}
