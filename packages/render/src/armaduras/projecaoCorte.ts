import { projetarComQuadro, type QuadroDeVista } from './plano.ts';
import type { BarraComElemento, GanchoPrimitivaArmadura, ModoVista } from './tipos.ts';

export const chaveBarra = (elementoId: string, barraId: string): string => `${elementoId}\u0000${barraId}`;
export const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const SEGMENTOS_ARCO_GANCHO: Record<number, number> = { 90: 4, 135: 6, 180: 8 };
const segmentosArcoGancho = (angulo: number): number =>
  SEGMENTOS_ARCO_GANCHO[angulo] ?? Math.max(4, Math.round(Math.abs(angulo) / 22.5));

/**
 * Mapa segmento → metadados do gancho/dobra. Os ganchos de estribos, estacas e arranques não trazem índices; nesses
 * casos a ponta (se houver trecho reto) e o arco ficam nas extremidades da polilinha, na ordem em que o gerador os cria.
 */
export function mapaDeGanchosDaBarra(barra: BarraComElemento['barra']): Map<number, GanchoPrimitivaArmadura> {
  const out = new Map<number, GanchoPrimitivaArmadura>();
  const ganchos = Array.isArray(barra.ganchos) ? barra.ganchos : [];
  const pontos = barra.pontos;
  if (ganchos.length === 0 || !Array.isArray(pontos) || pontos.length < 2) return out;
  const nSeg = pontos.length - 1;
  for (let gi = 0; gi < ganchos.length; gi++) {
    const g = ganchos[gi]!;
    const angulo = Number(g.anguloGraus);
    if (!(angulo > 0)) continue;
    const nArco = segmentosArcoGancho(angulo);
    const comprimento = finito(g.comprimentoRetoM) && g.comprimentoRetoM > 1e-9 ? g.comprimentoRetoM : 0;
    const temPonta = comprimento > 0;
    const comIndices = finito(g.inicioIndice) && finito(g.fimIndice);
    const lado: 'inicio' | 'fim' = comIndices
      ? g.inicioIndice === 0
        ? 'inicio'
        : 'fim'
      : ganchos.length >= 2
        ? gi % 2 === 0
          ? 'inicio'
          : 'fim'
        : barra.papel === 'arranque'
          ? 'inicio'
          : 'inicio';
    const total = nArco + (temPonta ? 1 : 0);
    if (!(total > 0)) continue;
    if (lado === 'inicio') {
      const fim = Math.min(nSeg - 1, total - 1);
      for (let si = 0; si <= fim; si++) {
        const ponta = temPonta && si === 0;
        out.set(si, {
          anguloGraus: angulo,
          comprimentoRetoM: comprimento,
          ponta,
          ...(ponta ? { pontaEm: 'a' as const } : {}),
        });
      }
    } else {
      const ini = Math.max(0, nSeg - total);
      for (let si = ini; si < nSeg; si++) {
        const ponta = temPonta && si === nSeg - 1;
        out.set(si, {
          anguloGraus: angulo,
          comprimentoRetoM: comprimento,
          ponta,
          ...(ponta ? { pontaEm: 'b' as const } : {}),
        });
      }
    }
  }
  return out;
}

export interface AnaliseCorteArmadura {
  elementosCorteLongitudinal: Set<string>;
  barrasCorteLongitudinal: Set<string>;
  estribosProximos: Set<string>;
}

/**
 * Pré-análise por elemento para o corte de vigas/pilares:
 *  - corte longitudinal (plano vertical que contém o eixo): projeta todas as barras do elemento sobre a vista;
 *  - corte transversal: escolhe o estribo mais próximo cuja posição caia dentro de meio espaçamento do plano.
 */
export function analisarCorteArmadura(
  barras: readonly BarraComElemento[],
  quadro: QuadroDeVista,
  modo: ModoVista,
): AnaliseCorteArmadura {
  const elementosCorteLongitudinal = new Set<string>();
  const barrasCorteLongitudinal = new Set<string>();
  const estribosProximos = new Set<string>();
  if (modo !== 'corte') return { elementosCorteLongitudinal, barrasCorteLongitudinal, estribosProximos };
  const gruposPorElemento = new Map<string, BarraComElemento[]>();
  for (const item of barras) {
    if (!item || (item.elementoKind !== 'beam' && item.elementoKind !== 'column')) continue;
    if (!Array.isArray(item.barra?.pontos) || item.barra.pontos.length < 2) continue;
    let lista = gruposPorElemento.get(item.elementoId);
    if (!lista) {
      lista = [];
      gruposPorElemento.set(item.elementoId, lista);
    }
    lista.push(item);
  }
  const epsCorte = 1e-4;
  for (const [elementoId, itens] of gruposPorElemento) {
    let minD = Number.POSITIVE_INFINITY;
    let maxD = Number.NEGATIVE_INFINITY;
    for (const item of itens) {
      for (const p of item.barra.pontos) {
        if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every(finito)) continue;
        const q = projetarComQuadro(quadro, [p[0] as number, p[1] as number, p[2] as number]);
        if (q.profundidade < minD) minD = q.profundidade;
        if (q.profundidade > maxD) maxD = q.profundidade;
      }
    }
    let paraleloAoPlano = false;
    if (Math.abs(quadro.n[2]) <= 0.2) {
      for (const item of itens) {
        if (item.barra.papel !== 'longitudinal') continue;
        const pts = item.barra.pontos;
        const p0 = pts[0];
        const p1 = pts[pts.length - 1];
        if (!p0 || !p1 || !p0.slice(0, 3).every(finito) || !p1.slice(0, 3).every(finito)) continue;
        const dx = p1[0]! - p0[0]!;
        const dy = p1[1]! - p0[1]!;
        const dz = p1[2]! - p0[2]!;
        const comp = Math.hypot(dx, dy, dz);
        if (!(comp > 1e-9)) continue;
        const cosseno = Math.abs((dx * quadro.n[0] + dy * quadro.n[1] + dz * quadro.n[2]) / comp);
        if (cosseno <= 0.2) {
          paraleloAoPlano = true;
          break;
        }
      }
    }
    if (paraleloAoPlano && minD <= epsCorte && maxD >= -epsCorte) {
      elementosCorteLongitudinal.add(elementoId);
      continue;
    }
    const estribos = itens.filter((it) => it.barra.papel === 'estribo');
    if (estribos.length === 0) continue;
    const dados = estribos
      .map((item, ordem) => {
        let soma = 0;
        let n = 0;
        for (const p of item.barra.pontos) {
          if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every(finito)) continue;
          const q = projetarComQuadro(quadro, [p[0] as number, p[1] as number, p[2] as number]);
          soma += q.profundidade;
          n += 1;
        }
        return n > 0 ? { item, ordem, profundidade: soma / n } : null;
      })
      .filter((d): d is { item: BarraComElemento; ordem: number; profundidade: number } => d !== null);
    if (dados.length === 0) continue;
    const ordenadas = dados.map((d) => d.profundidade).sort((a, b) => a - b);
    const diferencas: number[] = [];
    for (let i = 1; i < ordenadas.length; i++) {
      const dif = ordenadas[i]! - ordenadas[i - 1]!;
      if (dif > 1e-6) diferencas.push(dif);
    }
    const mediana = diferencas.length > 0 ? diferencas.sort((a, b) => a - b)[Math.floor(diferencas.length / 2)]! : 0.2;
    let escolhido: { item: BarraComElemento; abs: number } | null = null;
    for (const d of dados) {
      const esp = finito(d.item.barra.espacamentoM) && d.item.barra.espacamentoM! > 0 ? d.item.barra.espacamentoM! : mediana;
      const meio = Math.max(1e-6, esp / 2);
      const abs = Math.abs(d.profundidade);
      if (abs <= meio + 1e-9 && (!escolhido || abs < escolhido.abs - 1e-12)) {
        escolhido = { item: d.item, abs };
      }
    }
    if (escolhido) estribosProximos.add(chaveBarra(elementoId, escolhido.item.barra.id));
  }

  // Arranques de sapata no corte vertical que atravessa o pilar/sapata: as barras em L ficam fora do plano (nos cantos
  // do pilar), mas precisam aparecer inteiras com o pé e a dobra. Só entra quando o plano passa ENTRE os arranques
  // (eixo do pilar), preservando o corte coincidente com uma face (que continua sendo corte puro).
  if (Math.abs(quadro.n[2]) <= 0.2) {
    const gruposArranque = new Map<string, BarraComElemento[]>();
    for (const item of barras) {
      if (!item || (item.elementoKind !== 'footing' && item.elementoKind !== 'column') || item.barra?.papel !== 'arranque') continue;
      if (!Array.isArray(item.barra.pontos) || item.barra.pontos.length < 2) continue;
      const lista = gruposArranque.get(item.elementoId);
      if (lista) lista.push(item);
      else gruposArranque.set(item.elementoId, [item]);
    }
    for (const [elementoId, itens] of gruposArranque) {
      // Usa o topo dos arranques (trecho vertical): o pé dobrado pode sair para fora do pilar e não deve decidir se o
      // plano passa entre as barras.
      let zMin = Number.POSITIVE_INFINITY;
      let zMax = Number.NEGATIVE_INFINITY;
      for (const item of itens) {
        for (const p of item.barra.pontos) {
          if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every(finito)) continue;
          const z = p[2] as number;
          if (z < zMin) zMin = z;
          if (z > zMax) zMax = z;
        }
      }
      if (!(zMax > zMin)) continue;
      const zCorte = zMax - Math.max(1e-6, Math.min(0.05, (zMax - zMin) * 0.05));
      let minD = Number.POSITIVE_INFINITY;
      let maxD = Number.NEGATIVE_INFINITY;
      for (const item of itens) {
        for (const p of item.barra.pontos) {
          if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every(finito)) continue;
          if ((p[2] as number) < zCorte) continue;
          const q = projetarComQuadro(quadro, [p[0] as number, p[1] as number, p[2] as number]);
          if (q.profundidade < minD) minD = q.profundidade;
          if (q.profundidade > maxD) maxD = q.profundidade;
        }
      }
      if (minD < -epsCorte && maxD > epsCorte) {
        for (const item of itens) barrasCorteLongitudinal.add(chaveBarra(elementoId, item.barra.id));
      }
    }
  }
  return { elementosCorteLongitudinal, barrasCorteLongitudinal, estribosProximos };
}
