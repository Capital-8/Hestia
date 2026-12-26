/* eslint-disable max-lines -- chamadas numeradas do preventivo: posicionamento com índice espacial no mesmo módulo. */
import { RAIO_CHAMADA_MM, ehFamiliaPreventivoComChamada, ehFamiliaPlacaDePlanta, type DesenhoChamadaPreventivo, type DesenhoPlacaPlanta, type Id, type Project } from '@hestia/model';
import { pointInPolygon, type Polygon } from '@hestia/geom';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { caixasSobrepostas, mmNoModelo, type CaixaRotulo } from './roofsRotulos.ts';
import { PASSOS_ETIQUETA_MM } from './planEtiquetasMep.ts';

/*
 * Chamada numerada dos itens do preventivo na planta: converte o desenho puro do modelo (círculo, traço, número e
 * anotação de emergência) nas operações do render. Mesmo caminho das placas (`planPlacas.ts`).
 */

const paraVec = (pt: [number, number]): { x: number; y: number } => ({ x: pt[0], y: pt[1] });

/** Largura conservadora por caractere (mesma ordem de grandeza das etiquetas MEP) e altura da caixa do texto. */
const LARGURA_TEXTO_POR_CARACTERE = 0.62;
const ALTURA_CAIXA_TEXTO = 1.2;

/** Caixa (m do modelo) do texto de um rótulo, respeitando centro/âncora à esquerda e rotação. */
function caixaDoTexto(l: LabelOp): CaixaRotulo | null {
  const pp = l.papel;
  if (!pp || pp.fontMm === undefined || !(pp.escala > 0)) return null;
  const w = mmNoModelo(l.text.length * pp.fontMm * LARGURA_TEXTO_POR_CARACTERE, pp.escala);
  const h = mmNoModelo(pp.fontMm * ALTURA_CAIXA_TEXTO, pp.escala);
  const t = ((l.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  // Sem `center`, o ponto é a linha de base à esquerda: o texto cresce para a direita e para cima (+y do modelo).
  const ocx = l.center ? 0 : w / 2;
  const ocy = l.center ? 0 : h / 2;
  const cx = l.at.x + ocx * cos - ocy * sin;
  const cy = l.at.y + ocx * sin + ocy * cos;
  const hx = (Math.abs(w * cos) + Math.abs(h * sin)) / 2;
  const hy = (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
  return { minX: cx - hx, minY: cy - hy, maxX: cx + hx, maxY: cy + hy };
}

function caixaContem(box: CaixaRotulo, q: { x: number; y: number }): boolean {
  const eps = 1e-9;
  return q.x >= box.minX - eps && q.x <= box.maxX + eps && q.y >= box.minY - eps && q.y <= box.maxY + eps;
}

/** O segmento a→b entra (ou toca) a caixa? Recorte de Liang–Barsky, determinístico e sem alocação. */
function segmentoCruzaCaixa(a: { x: number; y: number }, b: { x: number; y: number }, box: CaixaRotulo): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const recorta = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-15) return q >= -1e-12;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return recorta(-dx, a.x - box.minX) && recorta(dx, box.maxX - a.x)
    && recorta(-dy, a.y - box.minY) && recorta(dy, box.maxY - a.y)
    && t0 <= t1 + 1e-12;
}

/** Dois segmentos se cruzam no interior (toque apenas na ponta não conta como cruzamento)? */
function segmentosSeCruzam(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const eps = 1e-12;
  const orient = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps))
    && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
}

/** Passos de busca: os mesmos das etiquetas MEP e anéis maiores em mm de papel para achar área livre de fato. */
const PASSOS_BUSCA_MM: readonly (readonly [number, number])[] = (() => {
  const out: Array<readonly [number, number]> = [...PASSOS_ETIQUETA_MM];
  for (const raio of [9, 12, 15, 18, 24, 30, 36, 45, 60]) {
    for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      out.push([ux * raio, uy * raio]);
    }
  }
  const vistos = new Set(out.map(([x, y]) => `${x},${y}`));
  const grade: Array<readonly [number, number]> = [];
  for (let ix = -12; ix <= 12; ix++) {
    for (let iy = -12; iy <= 12; iy++) {
      if (ix === 0 && iy === 0) continue;
      const par: readonly [number, number] = [ix * 3, iy * 3];
      const k = `${par[0]},${par[1]}`;
      if (!vistos.has(k)) {
        vistos.add(k);
        grade.push(par);
      }
    }
  }
  grade.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]) || a[0] - b[0] || a[1] - b[1]);
  out.push(...grade);
  return out;
})();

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
      ...(t.centro ? { center: true, centroVertical: true } : {}),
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
  /** Centro do símbolo desenhado (m), quando conhecido: a linha termina na borda do símbolo, não no centro. */
  centroSimbolo?: { x: number; y: number };
  /** Contorno externo do símbolo desenhado (m), em anel fechado, para o recorte da linha de chamada. */
  contornoSimbolo?: readonly { x: number; y: number }[];
  /** Ponto do elemento no modelo (m): o lado preferencial é o do cômodo onde ele está. */
  pontoElemento?: { x: number; y: number };
  /** Caixa do próprio símbolo (m), quando a chamada sai dele (placa): não conta como placa atravessada. */
  caixaSimbolo?: CaixaRotulo;
}

/** Caixa quadrada do balão no modelo, na escala da vista, para o afastamento dos símbolos. */
export function caixaDoBalao(centro: { x: number; y: number }, escala: number, raioMm: number): CaixaRotulo {
  const r = (raioMm * escala) / 1000;
  return { minX: centro.x - r, minY: centro.y - r, maxX: centro.x + r, maxY: centro.y + r };
}

/** Recorte de um raio a partir da origem contra o anel do símbolo: distância até a borda, ou null se não cruzar. */
function raioAteContorno(
  origem: { x: number; y: number },
  dir: { x: number; y: number },
  contorno: readonly { x: number; y: number }[],
): number | null {
  let melhor: number | null = null;
  for (let i = 0; i < contorno.length; i++) {
    const a = contorno[i]!;
    const b = contorno[(i + 1) % contorno.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denom = dir.x * ey - dir.y * ex;
    if (Math.abs(denom) < 1e-14) continue;
    const ax = a.x - origem.x;
    const ay = a.y - origem.y;
    const t = (ax * ey - ay * ex) / denom;
    const u = (ax * dir.y - ay * dir.x) / denom;
    if (t > 1e-12 && u >= -1e-9 && u <= 1 + 1e-9 && (melhor === null || t < melhor)) melhor = t;
  }
  return melhor;
}

/** Ponto de encosto da linha de chamada: na borda do símbolo quando ela é conhecida; senão a âncora de sempre. */
function destinoDaChamada(
  pecas: Pick<PecasChamada, 'centroSimbolo' | 'contornoSimbolo'>,
  centroBalao: { x: number; y: number },
  ancoraOriginal: { x: number; y: number } | null,
): { x: number; y: number } | null {
  const cs = pecas.centroSimbolo;
  const contorno = pecas.contornoSimbolo;
  if (cs && contorno && contorno.length >= 3) {
    const dx = centroBalao.x - cs.x;
    const dy = centroBalao.y - cs.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-12) {
      const dir = { x: dx / dist, y: dy / dist };
      const t = raioAteContorno(cs, dir, contorno);
      if (t !== null) return { x: cs.x + dir.x * t, y: cs.y + dir.y * t };
    }
  }
  return ancoraOriginal;
}

/** Recalcula a linha de chamada (da borda do círculo até a borda do símbolo) sem mover o balão. */
function atualizarLinhaDaChamada(
  strokes: StrokeOp[],
  pecas: PecasChamada,
  centroBalao: { x: number; y: number },
  escala: number,
): void {
  if (!pecas.centroSimbolo || !pecas.contornoSimbolo) return;
  for (const i of pecas.strokes) {
    const s = strokes[i];
    if (!s || s.closed || s.pts.length !== 2) continue;
    const destino = destinoDaChamada(pecas, centroBalao, s.pts[1]!);
    if (!destino) continue;
    const dx = destino.x - centroBalao.x;
    const dy = destino.y - centroBalao.y;
    const dist = Math.hypot(dx, dy);
    const r = (pecas.raioMm * escala) / 1000;
    const inicio = dist > r ? { x: centroBalao.x + (dx / dist) * r, y: centroBalao.y + (dy / dist) * r } : centroBalao;
    strokes[i] = { ...s, pts: [inicio, destino] };
  }
}

/** Centro e contorno externo do símbolo acabado de desenhar, para a chamada terminar na borda dele. */
export function contornoDoSimboloDasOps(
  fills: readonly FillOp[],
  strokes: readonly StrokeOp[],
  inicioFills: number,
  inicioStrokes: number,
): { centro: { x: number; y: number }; contorno: readonly { x: number; y: number }[] } | undefined {
  let melhor: readonly { x: number; y: number }[] | null = null;
  let melhorArea = -1;
  const considerar = (pts: readonly { x: number; y: number }[]): void => {
    if (pts.length < 3) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const q of pts) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    const area = (maxX - minX) * (maxY - minY);
    if (area > melhorArea) {
      melhor = pts;
      melhorArea = area;
    }
  };
  for (let i = inicioFills; i < fills.length; i++) {
    for (const poly of fills[i]!.polygons) for (const ring of poly) considerar(ring);
  }
  if (!melhor) {
    for (let i = inicioStrokes; i < strokes.length; i++) {
      const s = strokes[i]!;
      if (s.closed) considerar(s.pts);
    }
  }
  const contorno = melhor as readonly { x: number; y: number }[] | null;
  if (!contorno) return undefined;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of contorno) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  return {
    centro: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    contorno: contorno.map((q) => ({ x: q.x, y: q.y })),
  };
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
      const ancora = destinoDaChamada(pecas, centroNovo, s.pts[1]!);
      if (!ancora) continue;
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
export function pecasDaChamadaPreventiva(
  ops: ResultadoChamadaRender,
  iFills: number,
  iStrokes: number,
  iLabels: number,
  simbolo?: { centro: { x: number; y: number }; contorno: readonly { x: number; y: number }[] },
  pontoElemento?: { x: number; y: number },
): PecasChamada {
  return {
    fills: ops.fills.map((_, k) => iFills + k),
    strokes: ops.strokes.map((_, k) => iStrokes + k),
    labels: ops.labels.map((_, k) => iLabels + k),
    centroLabel: iLabels,
    raioMm: RAIO_CHAMADA_MM,
    ...(simbolo ? { centroSimbolo: simbolo.centro, contornoSimbolo: simbolo.contorno } : {}),
    ...(pontoElemento ? { pontoElemento } : {}),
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
    raioMm: RAIO_CHAMADA_MM,
  };
}

/** Peças que podem ser afastadas do símbolo: coleção de caixas de símbolos e balões pendentes de uma planta. */
export interface ColecaoBaloes {
  tem: boolean;
  caixas: CaixaRotulo[];
  caixasPlacas: CaixaRotulo[];
  caixasMoveis: CaixaRotulo[];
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
  return { tem, caixas: [], caixasPlacas: [], caixasMoveis: [], pendentes: [] };
}

export function registrarBalaoDePlaca(
  colecao: ColecaoBaloes,
  desenho: DesenhoPlacaPlanta,
  simplificada: boolean,
  iFills: number,
  iStrokes: number,
  iLabels: number,
  fixa: boolean,
  pontoElemento?: { x: number; y: number },
): void {
  if (!colecao.tem) return;
  const caixaSimbolo = caixaDoSimboloDaPlaca(desenho);
  colecao.caixasPlacas.push(caixaSimbolo);
  if (simplificada) return;
  const pecas = pecasDaChamadaDaPlaca(desenho, iFills, iStrokes, iLabels);
  if (pecas) {
    if (pontoElemento) pecas.pontoElemento = pontoElemento;
    pecas.caixaSimbolo = caixaSimbolo;
    colecao.pendentes.push({ pecas, fixa });
  }
}

export function registrarBalaoPreventivo(
  colecao: ColecaoBaloes,
  ops: ResultadoChamadaRender,
  iFills: number,
  iStrokes: number,
  iLabels: number,
  fixa: boolean,
  simbolo?: { centro: { x: number; y: number }; contorno: readonly { x: number; y: number }[] },
  pontoElemento?: { x: number; y: number },
): void {
  if (colecao.tem) {
    colecao.pendentes.push({ pecas: pecasDaChamadaPreventiva(ops, iFills, iStrokes, iLabels, simbolo, pontoElemento), fixa });
  }
}

/**
 * Mesma prevenção das etiquetas MEP: cada balão que cobre um símbolo (ou outro balão) é deslocado em passos de papel.
 * As listas globais do desenho são atualizadas só nas peças do balão deslocado; o desenho em cache não é mutado.
 */
/** Estatísticas da busca dos balões (para testes de desempenho que contam comparações, não tempo). */
const estatisticasBaloes = { comparacoes: 0 };

export function estatisticasBaloesDasChamadas(): { comparacoes: number } {
  return { ...estatisticasBaloes };
}

export function zerarEstatisticasBaloesDasChamadas(): void {
  estatisticasBaloes.comparacoes = 0;
}

const chaveCelula = (ix: number, iy: number): number => (ix + 33554432) * 67108864 + (iy + 33554432);

/**
 * Índice espacial por grade das caixas de obstáculo: a busca de posição livre só compara com as caixas das células
 * tocadas e conta cada comparação feita (as caixas muito grandes ficam numa lista curta à parte).
 */
class IndiceCaixas {
  private readonly celulas = new Map<number, number[]>();
  private readonly caixas: CaixaRotulo[] = [];
  private readonly marcas: number[] = [];
  private readonly grandes: number[] = [];
  private consulta = 0;

  constructor(private readonly lado: number) {}

  adicionar(caixa: CaixaRotulo): void {
    const id = this.caixas.length;
    this.caixas.push(caixa);
    this.marcas.push(0);
    const ix0 = Math.floor(caixa.minX / this.lado);
    const ix1 = Math.floor(caixa.maxX / this.lado);
    const iy0 = Math.floor(caixa.minY / this.lado);
    const iy1 = Math.floor(caixa.maxY / this.lado);
    if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) > 256) {
      this.grandes.push(id);
      return;
    }
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const k = chaveCelula(ix, iy);
        const lista = this.celulas.get(k);
        if (lista) lista.push(id);
        else this.celulas.set(k, [id]);
      }
    }
  }

  colide(caixa: CaixaRotulo): boolean {
    const c = ++this.consulta;
    for (const id of this.grandes) {
      if (this.marcas[id] === c) continue;
      this.marcas[id] = c;
      estatisticasBaloes.comparacoes += 1;
      if (caixasSobrepostas(this.caixas[id]!, caixa)) return true;
    }
    const ix0 = Math.floor(caixa.minX / this.lado);
    const ix1 = Math.floor(caixa.maxX / this.lado);
    const iy0 = Math.floor(caixa.minY / this.lado);
    const iy1 = Math.floor(caixa.maxY / this.lado);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const lista = this.celulas.get(chaveCelula(ix, iy));
        if (!lista) continue;
        for (const id of lista) {
          if (this.marcas[id] === c) continue;
          this.marcas[id] = c;
          estatisticasBaloes.comparacoes += 1;
          if (caixasSobrepostas(this.caixas[id]!, caixa)) return true;
        }
      }
    }
    return false;
  }

  cruzaSegmento(
    a: { x: number; y: number },
    b: { x: number; y: number },
    ancora: { x: number; y: number } | null,
    exceto?: CaixaRotulo,
  ): boolean {
    const c = ++this.consulta;
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    for (const id of this.grandes) {
      if (this.marcas[id] === c) continue;
      this.marcas[id] = c;
      const box = this.caixas[id]!;
      if (exceto && box === exceto) continue;
      if (ancora && caixaContem(box, ancora)) continue;
      estatisticasBaloes.comparacoes += 1;
      if (segmentoCruzaCaixa(a, b, box)) return true;
    }
    const ix0 = Math.floor(minX / this.lado);
    const ix1 = Math.floor(maxX / this.lado);
    const iy0 = Math.floor(minY / this.lado);
    const iy1 = Math.floor(maxY / this.lado);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const lista = this.celulas.get(chaveCelula(ix, iy));
        if (!lista) continue;
        for (const id of lista) {
          if (this.marcas[id] === c) continue;
          this.marcas[id] = c;
          const box = this.caixas[id]!;
          if (exceto && box === exceto) continue;
          if (ancora && caixaContem(box, ancora)) continue;
          estatisticasBaloes.comparacoes += 1;
          if (segmentoCruzaCaixa(a, b, box)) return true;
        }
      }
    }
    return false;
  }
}

/** Índice espacial dos segmentos de chamada, consultado pelas caixas candidatas das anotações. */
class IndiceSegmentos {
  private readonly celulas = new Map<number, number[]>();
  private readonly segmentos: Array<[{ x: number; y: number }, { x: number; y: number }]> = [];
  private readonly marcas: number[] = [];
  private readonly grandes: number[] = [];
  private consulta = 0;

  constructor(private readonly lado: number) {}

  adicionar(a: { x: number; y: number }, b: { x: number; y: number }): void {
    const id = this.segmentos.length;
    this.segmentos.push([a, b]);
    this.marcas.push(0);
    const ix0 = Math.floor(Math.min(a.x, b.x) / this.lado);
    const ix1 = Math.floor(Math.max(a.x, b.x) / this.lado);
    const iy0 = Math.floor(Math.min(a.y, b.y) / this.lado);
    const iy1 = Math.floor(Math.max(a.y, b.y) / this.lado);
    if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) > 256) {
      this.grandes.push(id);
      return;
    }
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const k = chaveCelula(ix, iy);
        const lista = this.celulas.get(k);
        if (lista) lista.push(id);
        else this.celulas.set(k, [id]);
      }
    }
  }

  /** Cruza outra linha de chamada (interseção própria entre os dois segmentos)? */
  cruzaOutroSegmento(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
    const c = ++this.consulta;
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    for (const id of this.grandes) {
      if (this.marcas[id] === c) continue;
      this.marcas[id] = c;
      const [p, q] = this.segmentos[id]!;
      estatisticasBaloes.comparacoes += 1;
      if (segmentosSeCruzam(a, b, p, q)) return true;
    }
    const ix0 = Math.floor(minX / this.lado);
    const ix1 = Math.floor(maxX / this.lado);
    const iy0 = Math.floor(minY / this.lado);
    const iy1 = Math.floor(maxY / this.lado);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const lista = this.celulas.get(chaveCelula(ix, iy));
        if (!lista) continue;
        for (const id of lista) {
          if (this.marcas[id] === c) continue;
          this.marcas[id] = c;
          const [p, q] = this.segmentos[id]!;
          estatisticasBaloes.comparacoes += 1;
          if (segmentosSeCruzam(a, b, p, q)) return true;
        }
      }
    }
    return false;
  }

  cruzaCaixa(box: CaixaRotulo): boolean {
    const c = ++this.consulta;
    for (const id of this.grandes) {
      if (this.marcas[id] === c) continue;
      this.marcas[id] = c;
      const [a, b] = this.segmentos[id]!;
      estatisticasBaloes.comparacoes += 1;
      if (segmentoCruzaCaixa(a, b, box)) return true;
    }
    const ix0 = Math.floor(box.minX / this.lado);
    const ix1 = Math.floor(box.maxX / this.lado);
    const iy0 = Math.floor(box.minY / this.lado);
    const iy1 = Math.floor(box.maxY / this.lado);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const lista = this.celulas.get(chaveCelula(ix, iy));
        if (!lista) continue;
        for (const id of lista) {
          if (this.marcas[id] === c) continue;
          this.marcas[id] = c;
          const [a, b] = this.segmentos[id]!;
          estatisticasBaloes.comparacoes += 1;
          if (segmentoCruzaCaixa(a, b, box)) return true;
        }
      }
    }
    return false;
  }
}

const FOLGA_ENTRE_BALOES_MM = 1;

function inflarCaixa(caixa: CaixaRotulo, mm: number): CaixaRotulo {
  return { minX: caixa.minX - mm, minY: caixa.minY - mm, maxX: caixa.maxX + mm, maxY: caixa.maxY + mm };
}

export interface OpcoesPosicaoBaloes {
  /** Caixas de nomes de ambiente e outras anotações externas (m do modelo). */
  caixasExternas?: readonly CaixaRotulo[];
  /** Caixas das placas de sinalização: preferidas livres antes dos móveis. */
  caixasPlacas?: readonly CaixaRotulo[];
  /** Caixas dos móveis: última prioridade entre os obstáculos de posição. */
  caixasMoveis?: readonly CaixaRotulo[];
  /** Polígonos dos ambientes do nível, para preferir o lado do cômodo onde a peça está. */
  ambientes?: readonly Polygon[];
}

function distanciaAoSegmento(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Ambiente que contém o ponto ou cuja face está mais perto dele (a parede onde a peça está montada). */
function poligonoPreferido(poligonos: readonly Polygon[], at: { x: number; y: number }): Polygon | undefined {
  if (poligonos.length === 0) return undefined;
  let melhor: { poligono: Polygon; dist: number } | null = null;
  for (const poligono of poligonos) {
    if (pointInPolygon(at, poligono)) return poligono;
    for (const ring of poligono) {
      for (let i = 0; i < ring.length; i++) {
        const dist = distanciaAoSegmento(at, ring[i]!, ring[(i + 1) % ring.length]!);
        if (!melhor || dist < melhor.dist) melhor = { poligono, dist };
      }
    }
  }
  return melhor && melhor.dist <= 0.45 ? melhor.poligono : undefined;
}

function caixaDentroDePoligono(box: CaixaRotulo, poligono: Polygon): boolean {
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const pts = [
    { x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY },
    { x: cx, y: cy }, { x: cx, y: box.minY }, { x: cx, y: box.maxY },
    { x: box.minX, y: cy }, { x: box.maxX, y: cy },
  ];
  return pts.every((q) => pointInPolygon(q, poligono));
}

interface Pontuacao {
  linhas: number;
  textoLinha: number;
  lado: number;
  paredes: number;
  placas: number;
  moveis: number;
  ambiente: number;
}

const melhorPontuacao = (a: Pontuacao, b: Pontuacao): boolean =>
  a.linhas !== b.linhas ? a.linhas < b.linhas
    : a.textoLinha !== b.textoLinha ? a.textoLinha < b.textoLinha
      : a.lado !== b.lado ? a.lado < b.lado
        : a.paredes !== b.paredes ? a.paredes < b.paredes
          : a.placas !== b.placas ? a.placas < b.placas
            : a.moveis !== b.moveis ? a.moveis < b.moveis
              : a.ambiente < b.ambiente;

const pontuacaoZero = (p: Pontuacao): boolean =>
  p.linhas === 0 && p.textoLinha === 0 && p.lado === 0 && p.paredes === 0 && p.placas === 0 && p.moveis === 0 && p.ambiente === 0;

export function posicionarBaloesDasChamadas(
  fills: FillOp[],
  strokes: StrokeOp[],
  labels: LabelOp[],
  pendentes: readonly { pecas: PecasChamada; fixa: boolean }[],
  caixasDosSimbolos: readonly CaixaRotulo[],
  escala: number,
  quadro?: { minX: number; minY: number; maxX: number; maxY: number },
  segmentosArquitetura?: ReadonlyArray<{ a: { x: number; y: number }; b: { x: number; y: number } }>,
  opcoes: OpcoesPosicaoBaloes = {},
): void {
  if (pendentes.length === 0) return;
  const caixasExternas = opcoes.caixasExternas ?? [];
  const caixasPlacas = opcoes.caixasPlacas ?? [];
  const caixasMoveis = opcoes.caixasMoveis ?? [];
  const ambientes = opcoes.ambientes ?? [];
  const baloesAceitos: CaixaRotulo[] = [];
  const ladoCelula = Math.max((5 * escala) / 1000, 1e-9);
  const margemQuadro = (0.4 * escala) / 1000;
  const folgaBaloes = (FOLGA_ENTRE_BALOES_MM * escala) / 1000;
  const toleranciaEmpilhado = Math.max(mmNoModelo(0.5, escala), 0.015);
  const dentroDoQuadro = (box: CaixaRotulo): boolean =>
    quadro === undefined
    || (box.minX >= quadro.minX + margemQuadro && box.maxX <= quadro.maxX - margemQuadro
      && box.minY >= quadro.minY + margemQuadro && box.maxY <= quadro.maxY - margemQuadro);
  // Índices de todos os rótulos das chamadas (número e anotação); os demais rótulos são textos de símbolos.
  const indicesDeChamada = new Set<number>();
  for (const pend of pendentes) for (const idx of pend.pecas.labels) indicesDeChamada.add(idx);
  const caixasDeTextosDosSimbolos: CaixaRotulo[] = [];
  for (let i = 0; i < labels.length; i++) {
    if (indicesDeChamada.has(i)) continue;
    const caixa = caixaDoTexto(labels[i]!);
    if (caixa) caixasDeTextosDosSimbolos.push(caixa);
  }
  const indiceSimbolos = new IndiceCaixas(ladoCelula);
  for (const o of caixasDosSimbolos) indiceSimbolos.adicionar(o);
  const indiceTextos = new IndiceCaixas(ladoCelula);
  for (const o of caixasDeTextosDosSimbolos) indiceTextos.adicionar(o);
  for (const o of caixasExternas) indiceTextos.adicionar(o);
  const indicePlacas = new IndiceCaixas(ladoCelula);
  for (const o of caixasPlacas) indicePlacas.adicionar(o);
  const indiceMoveis = new IndiceCaixas(ladoCelula);
  for (const o of caixasMoveis) indiceMoveis.adicionar(o);
  const indiceBaloes = new IndiceCaixas(ladoCelula);
  const indiceArquitetura = new IndiceSegmentos(ladoCelula);
  if (segmentosArquitetura) for (const s of segmentosArquitetura) indiceArquitetura.adicionar(s.a, s.b);
  const deslocarCaixa = (caixa: CaixaRotulo, dxMm: number, dyMm: number): CaixaRotulo => {
    const ex = (dxMm * escala) / 1000;
    const ey = -(dyMm * escala) / 1000;
    return { minX: caixa.minX + ex, minY: caixa.minY + ey, maxX: caixa.maxX + ex, maxY: caixa.maxY + ey };
  };
  const aindaDe = (pecas: PecasChamada): { x: number; y: number } | null => {
    for (const idx of pecas.strokes) {
      const s = strokes[idx];
      if (s && !s.closed && s.pts.length === 2) return s.pts[1]!;
    }
    return null;
  };
  /** Linha de chamada candidata: da borda do balão no centro candidato até a borda do símbolo (ou a âncora de sempre). */
  const segmentoDoBalao = (centro: { x: number; y: number }, pecas: PecasChamada, raioMm: number): [{ x: number; y: number }, { x: number; y: number }] | null => {
    const ancora = destinoDaChamada(pecas, centro, aindaDe(pecas));
    if (!ancora) return null;
    const r = (raioMm * escala) / 1000;
    const dx = ancora.x - centro.x;
    const dy = ancora.y - centro.y;
    const dist = Math.hypot(dx, dy);
    const inicio = dist > r ? { x: centro.x + (dx / dist) * r, y: centro.y + (dy / dist) * r } : centro;
    return [inicio, ancora];
  };
  const indiceLinhas = new IndiceSegmentos(ladoCelula);
  const dirsColocados = new Map<number, { x: number; y: number }>();
  let empilhados: number[][] = [];
  const pontuar = (
    c: { x: number; y: number },
    caixa: CaixaRotulo,
    pecas: PecasChamada,
    ancoraReferencia: { x: number; y: number } | null,
    ambientePreferido: Polygon | undefined,
    indicePend: number,
  ): Pontuacao => {
    const seg = segmentoDoBalao(c, pecas, pecas.raioMm);
    const ancoraLinha = pecas.centroSimbolo ?? ancoraReferencia;
    let linhas = 0;
    let textoLinha = 0;
    let placas = caixasPlacas.length > 0 && indicePlacas.colide(caixa) ? 1 : 0;
    if (seg) {
      if (indiceLinhas.cruzaOutroSegmento(seg[0], seg[1])) linhas += 1;
      if (indiceTextos.cruzaSegmento(seg[0], seg[1], ancoraLinha)) textoLinha += 1;
      if (caixasPlacas.length > 0 && indicePlacas.cruzaSegmento(seg[0], seg[1], null, pecas.caixaSimbolo)) placas += 1;
    }
    let lado = 0;
    if (ancoraReferencia) {
      const dx = c.x - ancoraReferencia.x;
      const dy = c.y - ancoraReferencia.y;
      for (const j of empilhados[indicePend] ?? []) {
        const outro = dirsColocados.get(j);
        if (!outro) continue;
        if (dx * outro.x + dy * outro.y > -1e-9) lado += 1;
      }
    }
    const paredes = segmentosArquitetura !== undefined && indiceArquitetura.cruzaCaixa(caixa) ? 1 : 0;
    const moveis = caixasMoveis.length > 0 && indiceMoveis.colide(caixa) ? 1 : 0;
    const ambiente = ambientePreferido !== undefined && !caixaDentroDePoligono(caixa, ambientePreferido) ? 1 : 0;
    return { linhas, textoLinha, lado, paredes, placas, moveis, ambiente };
  };
  const centroDoBalao = (pecas: PecasChamada): { x: number; y: number } | null => labels[pecas.centroLabel]?.at ?? null;
  const ancoraDaChamada = (pecas: PecasChamada): { x: number; y: number } | null => pecas.centroSimbolo ?? aindaDe(pecas);
  // Agrupa os pendentes com a mesma âncora (peças empilhadas) uma única vez; a checagem de lado oposto só olha o grupo.
  const ancorasDosPendentes = pendentes.map((pend) => ancoraDaChamada(pend.pecas));
  empilhados = pendentes.map((_, i) => {
    const ai = ancorasDosPendentes[i];
    if (!ai) return [];
    const out: number[] = [];
    for (let j = 0; j < i; j++) {
      const aj = ancorasDosPendentes[j];
      if (aj && Math.hypot(ai.x - aj.x, ai.y - aj.y) <= toleranciaEmpilhado) out.push(j);
    }
    return out;
  });
  // Balões posicionados à mão ficam onde estão; registra as caixas e as linhas deles antes de desviar os automáticos.
  for (let indicePend = 0; indicePend < pendentes.length; indicePend++) {
    const pend = pendentes[indicePend]!;
    if (!pend.fixa) continue;
    const centro = centroDoBalao(pend.pecas);
    if (!centro) continue;
    atualizarLinhaDaChamada(strokes, pend.pecas, centro, escala);
    const base = caixaDoBalao(centro, escala, pend.pecas.raioMm);
    baloesAceitos.push(base);
    indiceBaloes.adicionar(base);
    const ancora = ancoraDaChamada(pend.pecas);
    if (ancora) dirsColocados.set(indicePend, { x: centro.x - ancora.x, y: centro.y - ancora.y });
    const seg = segmentoDoBalao(centro, pend.pecas, pend.pecas.raioMm);
    if (seg) indiceLinhas.adicionar(seg[0], seg[1]);
  }
  const deslocarParaCentro = (pecas: PecasChamada, base: CaixaRotulo, centroBase: { x: number; y: number }, centroNovo: { x: number; y: number }): CaixaRotulo => {
    const dxMm = ((centroNovo.x - centroBase.x) * 1000) / escala;
    const dyMm = -((centroNovo.y - centroBase.y) * 1000) / escala;
    deslocarPecasDaChamada(fills, strokes, labels, pecas, dxMm, dyMm, escala);
    atualizarLinhaDaChamada(strokes, pecas, centroNovo, escala);
    return deslocarCaixa(base, dxMm, dyMm);
  };
  /** Posição que traz a caixa inteira para dentro do quadro (menor deslocamento), se o quadro existe. */
  const centroDentroDoQuadro = (base: CaixaRotulo, centroBase: { x: number; y: number }): { x: number; y: number } => {
    if (quadro === undefined || dentroDoQuadro(base)) return centroBase;
    let dx = 0;
    let dy = 0;
    if (base.minX < quadro.minX + margemQuadro) dx = quadro.minX + margemQuadro - base.minX;
    else if (base.maxX > quadro.maxX - margemQuadro) dx = quadro.maxX - margemQuadro - base.maxX;
    if (base.minY < quadro.minY + margemQuadro) dy = quadro.minY + margemQuadro - base.minY;
    else if (base.maxY > quadro.maxY - margemQuadro) dy = quadro.maxY - margemQuadro - base.maxY;
    return { x: centroBase.x + dx, y: centroBase.y + dy };
  };
  for (let indicePend = 0; indicePend < pendentes.length; indicePend++) {
    const pend = pendentes[indicePend]!;
    if (pend.fixa) continue;
    const centro = centroDoBalao(pend.pecas);
    if (!centro) continue;
    const ancora = ancoraDaChamada(pend.pecas);
    const pontoAmbiente = pend.pecas.pontoElemento ?? pend.pecas.centroSimbolo;
    const ambientePreferido = pontoAmbiente ? poligonoPreferido(ambientes, pontoAmbiente) : undefined;
    const base = caixaDoBalao(centro, escala, pend.pecas.raioMm);
    const valido = (caixa: CaixaRotulo): boolean =>
      dentroDoQuadro(caixa)
      && !indiceBaloes.colide(inflarCaixa(caixa, folgaBaloes))
      && !indiceSimbolos.colide(caixa)
      && !indiceTextos.colide(caixa);
    let escolhido: { c: { x: number; y: number }; caixa: CaixaRotulo } | null = null;
    let melhor: Pontuacao | null = null;
    const avaliar = (c: { x: number; y: number }, caixa: CaixaRotulo): void => {
      if (!valido(caixa)) return;
      const p = pontuar(c, caixa, pend.pecas, ancora, ambientePreferido, indicePend);
      if (melhor === null || melhorPontuacao(p, melhor)) {
        escolhido = { c, caixa };
        melhor = p;
      }
    };
    avaliar(centro, base);
    if (!escolhido || !melhor || !pontuacaoZero(melhor)) {
      // Tenta os outros lados em torno da âncora (mesma distância) antes de deslocar o balão em passos.
      const candidatos: Array<{ c: { x: number; y: number }; caixa: CaixaRotulo }> = [];
      const vistos = new Set<string>();
      const acrescentar = (c: { x: number; y: number }): void => {
        const k = `${c.x.toFixed(9)},${c.y.toFixed(9)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
        if (vistos.has(k)) return;
        vistos.add(k);
        candidatos.push({ c, caixa: caixaDoBalao(c, escala, pend.pecas.raioMm) });
      };
      if (ancora) {
        const vx = centro.x - ancora.x;
        const vy = centro.y - ancora.y;
        const lados: Array<[number, number]> = [
          [-vx, vy], [-vx, -vy], [vx, -vy],
          [-vy, vx], [vy, -vx], [vy, vx], [-vy, -vx],
        ];
        for (const [ux, uy] of lados) acrescentar({ x: ancora.x + ux, y: ancora.y + uy });
      }
      for (const [dx, dy] of PASSOS_BUSCA_MM) {
        acrescentar({ x: centro.x + (dx * escala) / 1000, y: centro.y - (dy * escala) / 1000 });
      }
      acrescentar(centroDentroDoQuadro(base, centro));
      for (const cand of candidatos) {
        avaliar(cand.c, cand.caixa);
        if (melhor && pontuacaoZero(melhor)) break;
      }
    }
    if (escolhido === null) {
      const c = centroDentroDoQuadro(base, centro);
      escolhido = { c, caixa: caixaDoBalao(c, escala, pend.pecas.raioMm) };
    }
    const centroNovo = escolhido.c;
    const caixaFinal = deslocarParaCentro(pend.pecas, base, centro, centroNovo);
    baloesAceitos.push(caixaFinal);
    indiceBaloes.adicionar(caixaFinal);
    if (ancora) dirsColocados.set(indicePend, { x: centroNovo.x - ancora.x, y: centroNovo.y - ancora.y });
    const segFinal = segmentoDoBalao(centroNovo, pend.pecas, pend.pecas.raioMm);
    if (segFinal) indiceLinhas.adicionar(segFinal[0], segFinal[1]);
  }
  // Anotação (NI/P/H ou da placa iluminada): depois dos balões, procura área livre dentro do quadro, sem cruzar símbolo,
  // outro texto/balão, linha de chamada nem linha da arquitetura, com a mesma sequência de passos das etiquetas MEP.
  const segmentosDeChamada: Array<[{ x: number; y: number }, { x: number; y: number }]> = [];
  for (const pend of pendentes) {
    for (const idx of pend.pecas.strokes) {
      const s = strokes[idx];
      if (s && !s.closed && s.pts.length === 2) segmentosDeChamada.push([s.pts[0]!, s.pts[1]!]);
    }
  }
  const indiceObstaculos = new IndiceCaixas(ladoCelula);
  for (const o of caixasDosSimbolos) indiceObstaculos.adicionar(o);
  for (const o of caixasDeTextosDosSimbolos) indiceObstaculos.adicionar(o);
  for (const o of caixasExternas) indiceObstaculos.adicionar(o);
  for (const o of caixasPlacas) indiceObstaculos.adicionar(o);
  for (const o of caixasMoveis) indiceObstaculos.adicionar(o);
  for (const o of baloesAceitos) indiceObstaculos.adicionar(o);
  const indiceAnotacoes = new IndiceCaixas(ladoCelula);
  const indiceSegmentos = new IndiceSegmentos(ladoCelula);
  for (const [a, b] of segmentosDeChamada) indiceSegmentos.adicionar(a, b);
  const livreParaAnotacao = (box: CaixaRotulo): boolean =>
    dentroDoQuadro(box)
    && !indiceObstaculos.colide(box)
    && !indiceAnotacoes.colide(box)
    && !indiceSegmentos.cruzaCaixa(box)
    && (segmentosArquitetura === undefined || !indiceArquitetura.cruzaCaixa(box));
  for (const pend of pendentes) {
    const pontoAmbiente = pend.pecas.pontoElemento ?? pend.pecas.centroSimbolo ?? null;
    const ambientePreferido = pontoAmbiente ? poligonoPreferido(ambientes, pontoAmbiente) : undefined;
    for (const idx of pend.pecas.labels) {
      if (idx === pend.pecas.centroLabel) continue;
      const original = labels[idx];
      if (!original) continue;
      const base = caixaDoTexto(original);
      if (!base) continue;
      if (pend.fixa) {
        indiceAnotacoes.adicionar(base);
        continue;
      }
      const baseLivre = livreParaAnotacao(base);
      const baseNoAmbiente = ambientePreferido === undefined || caixaDentroDePoligono(base, ambientePreferido);
      let escolhida = base;
      let escolhido = original;
      if (!baseLivre || !baseNoAmbiente) {
        let alternativa: { label: LabelOp; caixa: CaixaRotulo } | null = baseLivre ? { label: original, caixa: base } : null;
        let achado: { label: LabelOp; caixa: CaixaRotulo } | null = null;
        for (const [dx, dy] of PASSOS_BUSCA_MM) {
          const at = {
            x: original.at.x + (dx * escala) / 1000,
            y: original.at.y - (dy * escala) / 1000,
          };
          const candidato: LabelOp = { ...original, at };
          const caixa = caixaDoTexto(candidato);
          if (!caixa || !livreParaAnotacao(caixa)) continue;
          if (ambientePreferido === undefined || caixaDentroDePoligono(caixa, ambientePreferido)) {
            achado = { label: candidato, caixa };
            break;
          }
          if (!alternativa) alternativa = { label: candidato, caixa };
        }
        if (achado) {
          escolhido = achado.label;
          escolhida = achado.caixa;
        } else if (alternativa && (alternativa.label !== original || !baseLivre)) {
          escolhido = alternativa.label;
          escolhida = alternativa.caixa;
        }
      }
      if (escolhido !== original) labels[idx] = escolhido;
      indiceAnotacoes.adicionar(escolhida);
    }
  }
}
