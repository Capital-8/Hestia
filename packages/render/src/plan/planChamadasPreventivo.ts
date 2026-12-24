/* eslint-disable max-lines -- chamadas numeradas do preventivo: posicionamento com índice espacial no mesmo módulo. */
import { RAIO_CHAMADA_MM, ehFamiliaPreventivoComChamada, ehFamiliaPlacaDePlanta, type DesenhoChamadaPreventivo, type DesenhoPlacaPlanta, type Id, type Project } from '@hestia/model';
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
    raioMm: RAIO_CHAMADA_MM,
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

  cruzaSegmento(a: { x: number; y: number }, b: { x: number; y: number }, ancora: { x: number; y: number } | null): boolean {
    const c = ++this.consulta;
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    for (const id of this.grandes) {
      if (this.marcas[id] === c) continue;
      this.marcas[id] = c;
      const box = this.caixas[id]!;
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

export function posicionarBaloesDasChamadas(
  fills: FillOp[],
  strokes: StrokeOp[],
  labels: LabelOp[],
  pendentes: readonly { pecas: PecasChamada; fixa: boolean }[],
  caixasDosSimbolos: readonly CaixaRotulo[],
  escala: number,
  quadro?: { minX: number; minY: number; maxX: number; maxY: number },
  segmentosArquitetura?: ReadonlyArray<{ a: { x: number; y: number }; b: { x: number; y: number } }>,
): void {
  if (pendentes.length === 0) return;
  const baloesAceitos: CaixaRotulo[] = [];
  const ladoCelula = Math.max((5 * escala) / 1000, 1e-9);
  const margemQuadro = (0.4 * escala) / 1000;
  const folgaBaloes = (FOLGA_ENTRE_BALOES_MM * escala) / 1000;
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
  const indiceBaloes = new IndiceCaixas(ladoCelula);
  const livre = (caixa: CaixaRotulo): boolean =>
    !indiceSimbolos.colide(caixa) && !indiceTextos.colide(caixa) && !indiceBaloes.colide(inflarCaixa(caixa, folgaBaloes));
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
  /** Linha de chamada candidata: da borda do balão no centro candidato até a âncora original. */
  const segmentoDoBalao = (centro: { x: number; y: number }, ancora: { x: number; y: number } | null, raioMm: number): [{ x: number; y: number }, { x: number; y: number }] | null => {
    if (!ancora) return null;
    const r = (raioMm * escala) / 1000;
    const dx = ancora.x - centro.x;
    const dy = ancora.y - centro.y;
    const dist = Math.hypot(dx, dy);
    const inicio = dist > r ? { x: centro.x + (dx / dist) * r, y: centro.y + (dy / dist) * r } : centro;
    return [inicio, ancora];
  };
  const indiceLinhas = new IndiceSegmentos(ladoCelula);
  const linhaLivre = (centro: { x: number; y: number }, ancora: { x: number; y: number } | null, raioMm: number): boolean => {
    const seg = segmentoDoBalao(centro, ancora, raioMm);
    if (!seg) return true;
    // O texto do próprio símbolo da chamada não conta como cruzamento (a linha termina nele).
    return !indiceTextos.cruzaSegmento(seg[0], seg[1], ancora) && !indiceLinhas.cruzaOutroSegmento(seg[0], seg[1]);
  };
  // Balões posicionados à mão ficam onde estão; registra as caixas e as linhas deles antes de desviar os automáticos.
  for (const pend of pendentes) {
    if (!pend.fixa) continue;
    const centro = labels[pend.pecas.centroLabel]?.at;
    if (!centro) continue;
    const base = caixaDoBalao(centro, escala, pend.pecas.raioMm);
    baloesAceitos.push(base);
    indiceBaloes.adicionar(base);
    const seg = segmentoDoBalao(centro, aindaDe(pend.pecas), pend.pecas.raioMm);
    if (seg) indiceLinhas.adicionar(seg[0], seg[1]);
  }
  const deslocarParaCentro = (pecas: PecasChamada, base: CaixaRotulo, centroBase: { x: number; y: number }, centroNovo: { x: number; y: number }): CaixaRotulo => {
    const dxMm = ((centroNovo.x - centroBase.x) * 1000) / escala;
    const dyMm = -((centroNovo.y - centroBase.y) * 1000) / escala;
    deslocarPecasDaChamada(fills, strokes, labels, pecas, dxMm, dyMm, escala);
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
  for (const pend of pendentes) {
    if (pend.fixa) continue;
    const centro = labels[pend.pecas.centroLabel]?.at;
    if (!centro) continue;
    const ancora = aindaDe(pend.pecas);
    const base = caixaDoBalao(centro, escala, pend.pecas.raioMm);
    const cabe = (caixa: CaixaRotulo, c: { x: number; y: number }): boolean =>
      dentroDoQuadro(caixa) && livre(caixa) && linhaLivre(c, ancora, pend.pecas.raioMm);
    if (cabe(base, centro)) {
      baloesAceitos.push(base);
      indiceBaloes.adicionar(base);
      const seg = segmentoDoBalao(centro, ancora, pend.pecas.raioMm);
      if (seg) indiceLinhas.adicionar(seg[0], seg[1]);
      continue;
    }
    // Tenta os outros lados em torno da âncora (mesma distância) antes de deslocar o balão em passos.
    const candidatos: Array<{ c: { x: number; y: number }; caixa: CaixaRotulo }> = [];
    const vistos = new Set<string>();
    const acrescentar = (c: { x: number; y: number }): void => {
      const k = `${c.x.toFixed(9)},${c.y.toFixed(9)}`;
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
    let escolhido: { c: { x: number; y: number }; caixa: CaixaRotulo } | null = null;
    let reserva: { c: { x: number; y: number }; caixa: CaixaRotulo } | null = null;
    for (const cand of candidatos) {
      if (!dentroDoQuadro(cand.caixa)) continue;
      if (!livre(cand.caixa)) continue;
      if (linhaLivre(cand.c, ancora, pend.pecas.raioMm)) {
        escolhido = cand;
        break;
      }
      if (reserva === null) reserva = cand;
    }
    if (escolhido === null) escolhido = reserva ?? { c: centroDentroDoQuadro(base, centro), caixa: caixaDoBalao(centroDentroDoQuadro(base, centro), escala, pend.pecas.raioMm) };
    const centroNovo = escolhido.c;
    const caixaFinal = deslocarParaCentro(pend.pecas, base, centro, centroNovo);
    baloesAceitos.push(caixaFinal);
    indiceBaloes.adicionar(caixaFinal);
    const segFinal = segmentoDoBalao(centroNovo, ancora, pend.pecas.raioMm);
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
  for (const o of baloesAceitos) indiceObstaculos.adicionar(o);
  const indiceArquitetura = new IndiceSegmentos(ladoCelula);
  if (segmentosArquitetura) for (const s of segmentosArquitetura) indiceArquitetura.adicionar(s.a, s.b);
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
    for (const idx of pend.pecas.labels) {
      if (idx === pend.pecas.centroLabel) continue;
      const original = labels[idx];
      if (!original) continue;
      const base = caixaDoTexto(original);
      if (!base) continue;
      let escolhida = base;
      let escolhido = original;
      if (!livreParaAnotacao(base)) {
        for (const [dx, dy] of PASSOS_BUSCA_MM) {
          const at = {
            x: original.at.x + (dx * escala) / 1000,
            y: original.at.y - (dy * escala) / 1000,
          };
          const candidato: LabelOp = { ...original, at };
          const caixa = caixaDoTexto(candidato);
          if (caixa && livreParaAnotacao(caixa)) {
            escolhido = candidato;
            escolhida = caixa;
            break;
          }
        }
      }
      if (escolhido !== original) labels[idx] = escolhido;
      indiceAnotacoes.adicionar(escolhida);
    }
  }
}
