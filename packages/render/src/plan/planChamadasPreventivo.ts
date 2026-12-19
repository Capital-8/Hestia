import { RAIO_CHAMADA_PLACA_MM, RAIO_CHAMADA_PREVENTIVO_MM, ehFamiliaPreventivoComChamada, ehFamiliaPlacaDePlanta, type DesenhoChamadaPreventivo, type DesenhoPlacaPlanta, type Id, type Project } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { caixasSobrepostas, type CaixaRotulo } from './roofsRotulos.ts';
import { PASSOS_ETIQUETA_MM } from './planEtiquetasMep.ts';

/*
 * Chamada numerada dos itens do preventivo na planta: converte o desenho puro do modelo (círculo, traço, número e
 * anotação de emergência) nas operações do render. Mesmo caminho das placas (`planPlacas.ts`).
 */

const paraVec = (pt: [number, number]): { x: number; y: number } => ({ x: pt[0], y: pt[1] });

export function chamadaPreventivoEmPlanta(
  desenho: DesenhoChamadaPreventivo,
  opcoes: { escala: number; theme: PlanTheme },
): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] } {
  const escala = opcoes.escala > 0 ? opcoes.escala : 100;
  const fills: FillOp[] = desenho.fills.map((f) => ({
    polygons: [[f.anel.map(paraVec)]],
    color: f.cor,
    alpha: 1,
  }));
  const strokes: StrokeOp[] = desenho.strokes.map((s) => ({
    pts: s.pts.map(paraVec),
    closed: s.fechado,
    widthPx: 1,
    papel: { mm: s.pesoMm, escala },
    color: s.cor,
    alpha: 1,
  }));
  const labels: LabelOp[] = desenho.texts.map((t, i) => {
    // A anotação (NI/P/H) é o último texto quando existe; na prancha ela é empurrada para dentro do quadro da vista.
    const ehAnotacao = desenho.textoAnotacao !== undefined && i === desenho.texts.length - 1 && t.texto === desenho.textoAnotacao.texto;
    return {
      at: paraVec(t.at),
      text: t.texto,
      color: t.cor,
      ...(t.centro ? { center: true } : {}),
      papel: { escala, fontMm: t.fonteMm },
      ...(ehAnotacao ? { limitarAoQuadro: true } : {}),
    };
  });
  return { fills, strokes, labels };
}

/** Peças que formam a chamada numerada (balão + traço + número/anotação) dentro das listas do componente. */
export interface PecasChamada {
  /** Índices dos preenchimentos do balão. */
  fills: number[];
  /** Índices dos traços do balão e da linha de chamada. */
  strokes: number[];
  /** Índices dos textos do número e da anotação ligada (quando houver). */
  labels: number[];
  /** Índice do rótulo central (número) dentro de `labels`. */
  centroLabel: number;
  /** Raio do círculo da chamada, em mm de papel. */
  raioMm: number;
}

/** Caixa quadrada do balão no modelo, na escala da vista, para o afastamento dos símbolos. */
export function caixaDoBalao(centro: { x: number; y: number }, escala: number, raioMm: number): CaixaRotulo {
  const r = (raioMm * escala) / 1000;
  return { minX: centro.x - r, minY: centro.y - r, maxX: centro.x + r, maxY: centro.y + r };
}

/**
 * Desloca em mm de papel (x para a direita, y para baixo, como a tela) só as peças da chamada, in place: o círculo, o
 * número e a anotação acompanham; a linha de chamada continua saindo da borda do círculo até a âncora original. As
 * listas são as do render da planta, ainda não cacheadas entre chamadas.
 */
export function deslocarPecasDaChamada(
  fills: FillOp[],
  strokes: StrokeOp[],
  labels: LabelOp[],
  pecas: PecasChamada,
  dxMm: number,
  dyMm: number,
  escala: number,
): void {
  const ex = (dxMm * escala) / 1000;
  const ey = -(dyMm * escala) / 1000;
  if (ex === 0 && ey === 0) return;
  const centroVelho = labels[pecas.centroLabel]?.at;
  if (!centroVelho) return;
  const centroNovo = { x: centroVelho.x + ex, y: centroVelho.y + ey };
  const r = (pecas.raioMm * escala) / 1000;
  for (const i of pecas.fills) {
    const f = fills[i];
    if (!f) continue;
    fills[i] = {
      ...f,
      polygons: f.polygons.map((poly) => poly.map((ring) => ring.map((q) => ({ x: q.x + ex, y: q.y + ey })))),
    };
  }
  for (const i of pecas.strokes) {
    const s = strokes[i];
    if (!s) continue;
    if (!s.closed && s.pts.length === 2) {
      const ancora = s.pts[1]!;
      const dx = ancora.x - centroNovo.x;
      const dy = ancora.y - centroNovo.y;
      const dist = Math.hypot(dx, dy);
      const inicio = dist > r ? { x: centroNovo.x + (dx / dist) * r, y: centroNovo.y + (dy / dist) * r } : centroNovo;
      strokes[i] = { ...s, pts: [inicio, ancora] };
    } else {
      strokes[i] = { ...s, pts: s.pts.map((q) => ({ x: q.x + ex, y: q.y + ey })) };
    }
  }
  for (const i of pecas.labels) {
    const l = labels[i];
    if (!l) continue;
    labels[i] = { ...l, at: { x: l.at.x + ex, y: l.at.y + ey } };
  }
}

/** Resultado em operações de desenho de uma chamada. */
export interface ResultadoChamadaRender {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/** Peças da chamada da prevenção dentro das listas globais recém-montadas. */
export function pecasDaChamadaPreventiva(ops: ResultadoChamadaRender, iFills: number, iStrokes: number, iLabels: number): PecasChamada {
  return {
    fills: ops.fills.map((_, k) => iFills + k),
    strokes: ops.strokes.map((_, k) => iStrokes + k),
    labels: ops.labels.map((_, k) => iLabels + k),
    centroLabel: iLabels,
    raioMm: RAIO_CHAMADA_PREVENTIVO_MM,
  };
}

/** Caixa do símbolo da placa (retângulo da face, sem a chamada) para o afastamento dos balões. */
export function caixaDoSimboloDaPlaca(desenho: Pick<DesenhoPlacaPlanta, 'caixa'>): CaixaRotulo {
  const xs = desenho.caixa.map((q) => q[0]);
  const ys = desenho.caixa.map((q) => q[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Peças do balão e do número/anotação da placa dentro das listas globais recém-montadas; null se a placa não tem chamada. */
export function pecasDaChamadaDaPlaca(
  desenho: DesenhoPlacaPlanta,
  iFills: number,
  iStrokes: number,
  iLabels: number,
): PecasChamada | null {
  const chamada = desenho.chamada;
  const fillIdx = desenho.fills.length - 1;
  let circleIdx = -1;
  let leaderIdx = -1;
  for (let j = desenho.strokes.length - 1; j >= 0; j--) {
    const st = desenho.strokes[j]!;
    if (!st.fechado) {
      if (leaderIdx < 0) leaderIdx = j;
    } else {
      circleIdx = j;
      break;
    }
  }
  const numIdx = desenho.texts.findIndex(
    (t) => t.centro === true && t.texto === String(chamada.numero) && Math.abs(t.at[0] - chamada.centro[0]) < 1e-9 && Math.abs(t.at[1] - chamada.centro[1]) < 1e-9,
  );
  const ilumIdx = chamada.textoIluminada
    ? desenho.texts.findIndex(
      (t) => t.texto === chamada.textoIluminada!.texto && Math.abs(t.at[0] - chamada.textoIluminada!.at[0]) < 1e-9 && Math.abs(t.at[1] - chamada.textoIluminada!.at[1]) < 1e-9,
    )
    : -1;
  if (fillIdx < 0 || circleIdx < 0 || numIdx < 0) return null;
  return {
    fills: [iFills + fillIdx],
    strokes: [iStrokes + circleIdx, ...(leaderIdx >= 0 ? [iStrokes + leaderIdx] : [])],
    labels: [iLabels + numIdx, ...(ilumIdx >= 0 ? [iLabels + ilumIdx] : [])],
    centroLabel: iLabels + numIdx,
    raioMm: RAIO_CHAMADA_PLACA_MM,
  };
}

/** Peças que podem ser afastadas do símbolo: coleção de caixas de símbolos e balões pendentes de uma planta. */
export interface ColecaoBaloes {
  tem: boolean;
  caixas: CaixaRotulo[];
  pendentes: ChamadaPendente[];
}

export interface ChamadaPendente {
  pecas: PecasChamada;
  fixa: boolean;
}

/** Existe chamada numerada (preventivo ou placa) visível neste nível? E as listas de caixas e balões pendentes. */
export function colecaoDeBaloes(p: Project, levelId: Id, hidden: ReadonlySet<string> | undefined): ColecaoBaloes {
  const tem = Object.values(p.elements).some(
    (e) => e.kind === 'component' && e.levelId === levelId && !hidden?.has(e.id)
      && (ehFamiliaPreventivoComChamada(e.familyId) || ehFamiliaPlacaDePlanta(p.componentFamilies?.[e.familyId])),
  );
  return { tem, caixas: [], pendentes: [] };
}

export function registrarBalaoDePlaca(
  colecao: ColecaoBaloes,
  desenho: DesenhoPlacaPlanta,
  simplificada: boolean,
  iFills: number,
  iStrokes: number,
  iLabels: number,
  fixa: boolean,
): void {
  if (!colecao.tem) return;
  colecao.caixas.push(caixaDoSimboloDaPlaca(desenho));
  if (simplificada) return;
  const pecas = pecasDaChamadaDaPlaca(desenho, iFills, iStrokes, iLabels);
  if (pecas) colecao.pendentes.push({ pecas, fixa });
}

export function registrarBalaoPreventivo(colecao: ColecaoBaloes, ops: ResultadoChamadaRender, iFills: number, iStrokes: number, iLabels: number, fixa: boolean): void {
  if (colecao.tem) colecao.pendentes.push({ pecas: pecasDaChamadaPreventiva(ops, iFills, iStrokes, iLabels), fixa });
}

/**
 * Mesma prevenção das etiquetas MEP: cada balão que cobre um símbolo (ou outro balão) é deslocado em passos de papel.
 * As listas globais do desenho são atualizadas só nas peças do balão deslocado; o desenho em cache não é mutado.
 */
export function posicionarBaloesDasChamadas(
  fills: FillOp[],
  strokes: StrokeOp[],
  labels: LabelOp[],
  pendentes: readonly { pecas: PecasChamada; fixa: boolean }[],
  caixasDosSimbolos: readonly CaixaRotulo[],
  escala: number,
): void {
  if (pendentes.length === 0) return;
  const baloesAceitos: CaixaRotulo[] = [];
  const livre = (caixa: CaixaRotulo): boolean =>
    !caixasDosSimbolos.some((o) => caixasSobrepostas(o, caixa)) && !baloesAceitos.some((o) => caixasSobrepostas(o, caixa));
  const deslocarCaixa = (caixa: CaixaRotulo, dxMm: number, dyMm: number): CaixaRotulo => {
    const ex = (dxMm * escala) / 1000;
    const ey = -(dyMm * escala) / 1000;
    return { minX: caixa.minX + ex, minY: caixa.minY + ey, maxX: caixa.maxX + ex, maxY: caixa.maxY + ey };
  };
  for (const pend of pendentes) {
    const centro = labels[pend.pecas.centroLabel]?.at;
    if (!centro) continue;
    const base = caixaDoBalao(centro, escala, pend.pecas.raioMm);
    if (pend.fixa || livre(base)) {
      baloesAceitos.push(base);
      continue;
    }
    let passo: readonly [number, number] | null = null;
    let escolhida: CaixaRotulo | null = null;
    for (const [dx, dy] of PASSOS_ETIQUETA_MM) {
      const tentativa = deslocarCaixa(base, dx, dy);
      if (livre(tentativa)) {
        passo = [dx, dy];
        escolhida = tentativa;
        break;
      }
    }
    if (passo === null || escolhida === null) {
      baloesAceitos.push(base);
      continue;
    }
    deslocarPecasDaChamada(fills, strokes, labels, pend.pecas, passo[0], passo[1], escala);
    baloesAceitos.push(escolhida);
  }
}
