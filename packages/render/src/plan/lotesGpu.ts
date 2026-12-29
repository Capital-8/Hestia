import { ringArea, triangulate, type Mesh2D, type Polygon, type Vec2 } from '@hestia/geom';
import { Color } from 'three';
import { HATCH_KINDS, type HatchKind, type TamanhoPeca } from '@hestia/model';
import { DOT_LEN, DOT_PX, HATCH_PX, HATCH_SPACING } from './hatch.ts';
import { kPapel } from './espessura.ts';
import type { FillOp, HachuraPapel, PesoPapel, StrokeOp } from './types.ts';

/**
 * Atributos por vértice de um lote de traço (linhas, marcadores e faixas). A espessura e o tracejado saem do shader, então
 * a geometria não depende do zoom. Por vértice: `ext` (ao longo, lado, largura em px, fator), `dir` (direção ux, uy e
 * distância ao início do traço, em metros) e `padrao` (traço e período, em px, e o zoom mínimo; período 0 é linha inteira e
 * zoom mínimo 0 é sempre visível). `desl` (px) desloca o marcador na tela e `banda` marca o lado da região para a faixa de
 * contorno (só a metade interna do traço é desenhada).
 */
export interface TracoGpu {
  ext: number[];
  dir: number[];
  padrao: number[];
  desl?: number[];
  banda?: number[];
}

/**
 * Parâmetro do traço de papel que vale para o lote inteiro (é um uniform do material): o teto de largura em px que o
 * shader aplica depois do piso de 1 px. O fator, que varia de traço a traço (peso dentro de um símbolo, seleção), vai por
 * vértice.
 */
export interface PapelLote {
  /** Largura máxima em px; `SEM_TETO` quando o traço não tem teto. */
  teto: number;
}

/** Teto de largura que nunca limita (traço sem teto). */
export const SEM_TETO = 1e9;

/** Hachura procedural: padrão desenhado no fragment shader em coordenadas do mundo. O zoom mínimo vai por vértice em
 * `position.z` (o 2D não usa z), então uma cor/padrão é um lote só, como antes. */
export interface HachuraLote {
  kind: HatchKind;
  /** Hachura em mm de papel (estilo de prancha): o passo e as espessuras vêm da escala, não das constantes de tela. */
  papel?: HachuraPapel;
  /** "Linhas finas (tela)": a espessura de papel da hachura fica limitada a um fio. */
  fina?: boolean;
  /** Rotação do padrão em graus; ausente = 0 (as hachuras dos materiais nunca a têm). */
  angulo?: number;
  /** Peça real em metros (padrão de modelo): as famílias saem em metros e o passo base vale 1. */
  tamanho?: TamanhoPeca;
}

/**
 * Lote de uma camada da planta na GPU: os vértices (x, y, 0), os índices e a cor e o alfa do material. Lotes com a mesma
 * chave saem juntos numa malha só; a chave diz o tipo (`f|` preenchimento, `fm|` preenchimento-marcador, `h|` hachura,
 * `b|` faixa de contorno, `s|` traço, `sd|` traço-marcador), com cor e alfa. A cena usa o tipo para escolher o material.
 */
export interface LoteGpu {
  key: string;
  /** Chave do material, quando difere da do lote. */
  material?: string;
  color: string;
  alpha: number;
  pos: number[];
  idx: number[];
  traco?: TracoGpu;
  /** Traço em mm de papel: o `ext.z` é `kPapel` (ver `espessura.ts`) e o shader aplica o zoom com o piso de 1 px. */
  papel?: PapelLote;
  /** Deslocamento em pixels de tela por vértice (marcadores): o vertex shader o aplica com o zoom corrente. */
  desl?: number[];
  /** Faixa de contorno: só a metade interna do traço (o lado da região) é desenhada. */
  banda?: boolean;
  /** Hachura procedural do preenchimento. */
  hatch?: HachuraLote;
  /**
   * Cor linear RGBA por vértice (4 valores por vértice) quando o lote junta primitivas de cores/alfas diferentes do mesmo
   * programa de material. Ausente = vale `color`/`alpha` do material (lote de cor única). A ordem dos primitivos no
   * buffer é a da lista original: um único draw call preserva o desenho.
   */
  corRgba?: Float32Array;
}

/** Ordem dos códigos de shader (o código é a posição + 1); `diagonal` e `cross` são 1 e 2. */
const ORDEM_CODIGOS: readonly HatchKind[] = ['diagonal', 'cross', ...HATCH_KINDS.filter((k) => k !== 'none' && k !== 'solid' && k !== 'diagonal' && k !== 'cross')];

/** Código do padrão de hachura no shader (0 = nenhum; o sólido é só um preenchimento). */
export const CODIGO_HACHURA = Object.fromEntries([
  ['none', 0],
  ['solid', 0],
  ...ORDEM_CODIGOS.map((k, i) => [k, i + 1]),
]) as Record<HatchKind, number>;

/** Padrão de um código de shader; `undefined` para 0. */
export function kindDoCodigo(code: number): HatchKind | undefined {
  return ORDEM_CODIGOS[code - 1];
}

/** Parâmetros da hachura procedural (uniformes do material; os mesmos números do padrão vetorial antigo). */
export const HACHURA_GPU = { espaco: HATCH_SPACING, linhaPx: HATCH_PX, pontoPx: DOT_PX, pontoM: DOT_LEN } as const;

/** Parâmetro de papel de um traço: sem teto quando não o declara. */
const papelDe = (p: PesoPapel): PapelLote => ({ teto: p.teto ?? SEM_TETO });
/** Sufixo de chave do traço de papel: igual ao de sempre (`|p`) quando não há teto. */
const sufixoPapel = (p: PapelLote): string => `|p${p.teto !== SEM_TETO ? `t${p.teto}` : ''}`;

const triCache = new WeakMap<Polygon, Mesh2D>();
/** Triangulação do polígono, guardada por identidade: a mesma geometria não se triangula duas vezes. */
function tri(p: Polygon): Mesh2D {
  let m = triCache.get(p);
  if (!m) {
    m = triangulate(p);
    triCache.set(p, m);
  }
  return m;
}

/** Dá o lote em que entra uma geometria de chave `key` (o corrente, se for a mesma chave). `programa` é a assinatura do
 * material/programa sem cor nem alfa (usada pelo lote agrupado). */
type ParaLote = (key: string, color: string, alpha: number, tracado: boolean, papel?: PapelLote, programa?: string) => LoteGpu;

/** Acrescenta os triângulos de `m` ao lote, com os vértices em (x, y, z). A hachura usa `z` para o zoom mínimo por
 * vértice (o 2D não usa a coordenada). */
function acrescentarMalha(b: LoteGpu, m: Mesh2D, z = 0): void {
  if (m.indices.length === 0) return;
  const base = b.pos.length / 3;
  for (let i = 0; i < m.positions.length; i += 2) b.pos.push(m.positions[i]!, m.positions[i + 1]!, z);
  for (const k of m.indices) b.idx.push(base + k);
}

/** Acrescenta ao lote o preenchimento `f` e a hachura procedural dele, se houver. */
function acrescentarPreenchimento(para: ParaLote, f: FillOp): void {
  const fillPolygon = (poly: Polygon, color: string, alpha: number): void => {
    const m = tri(poly);
    if (m.indices.length === 0) return;
    acrescentarMalha(para(`f|${color}|${alpha}`, color, alpha, false, undefined, 'f'), m);
  };
  for (const poly of f.polygons) fillPolygon(poly, f.color, f.alpha);
  if (!f.hatch) return;
  const { kind, color } = f.hatch;
  const alpha = f.hatch.alpha ?? 1;
  const zoomMin = f.hatch.zoomMin ?? 0;
  const codigo = CODIGO_HACHURA[kind];
  // Sólido também é um lote com zoom mínimo: abaixo dele o fragmento some, sem refazer a geometria ao cruzar o limiar.
  if (kind !== 'solid' && codigo === 0) return;
  // Hachura procedural: o polígono é só o recorte (triangulado); as linhas/pontos saem do fragment shader em coordenadas do
  // mundo. Não há mais milhares de segmentos gerados na CPU nem um quad por trecho no buffer.
  for (const poly of f.polygons) {
    const m = tri(poly);
    if (m.indices.length === 0) continue;
    const papel = f.hatch.papel;
    const fina = f.hatch.fina === true;
    const chavePapel = papel ? `|p${papel.pitchMm}_${papel.lineMm}_${papel.dotMm}_${papel.escala}${fina ? '_fina' : ''}` : '';
    const angulo = f.hatch.angulo ?? 0;
    const chaveAngulo = angulo !== 0 ? `|a${angulo}` : '';
    const tamanho = f.hatch.tamanho;
    const chaveTamanho = tamanho ? `|t${tamanho.larguraM}_${tamanho.alturaM}` : '';
    const programa = `h|${codigo}${chavePapel}${chaveAngulo}${chaveTamanho}`;
    const b = para(`h|${codigo}|${color}|${alpha}${chavePapel}${chaveAngulo}${chaveTamanho}`, color, alpha, false, undefined, programa);
    b.hatch = { kind, ...(papel ? { papel } : {}), ...(papel && fina ? { fina } : {}), ...(angulo !== 0 ? { angulo } : {}), ...(tamanho ? { tamanho } : {}) };
    acrescentarMalha(b, m, zoomMin);
  }
}

/** Índices de uma forma pequena: leque para triângulo/quadrilátero (a maioria dos marcadores) e earcut para o resto. */
function indicesDaForma(forma: Polygon): number[] {
  const ring = forma[0];
  if (forma.length === 1 && ring) {
    if (ring.length === 3) return [0, 1, 2];
    if (ring.length === 4) return [0, 1, 2, 0, 2, 3];
  }
  return tri(forma).indices;
}

/**
 * Preenchimento-marcador (alças, pontinhos da grade): o polígono guarda a âncora repetida e `deslocamentoPx` a forma em
 * pixels. A triangulação é feita na forma em pixels (a âncora é degenerada), e o vertex shader aplica `deslocamentoPx`
 * com o zoom corrente — o zoom não refaz a geometria.
 */
function acrescentarMarcador(para: ParaLote, f: FillOp): void {
  const desloc = f.deslocamentoPx;
  if (!desloc) return;
  f.polygons.forEach((poly, pi) => {
    const forma = desloc[pi];
    if (!forma) return;
    const indices = indicesDaForma(forma);
    if (indices.length === 0) return;
    const b = para(`fm|${f.color}|${f.alpha}`, f.color, f.alpha, false, undefined, 'fm');
    b.desl ??= [];
    const base = b.pos.length / 3;
    const planos = forma.flat();
    let k = 0;
    for (const ring of poly) {
      for (const pt of ring) {
        b.pos.push(pt.x, pt.y, 0);
        const o = planos[k++];
        b.desl!.push(o?.x ?? 0, o?.y ?? 0);
      }
    }
    for (const idx of indices) b.idx.push(base + idx);
  });
}

/**
 * Faixa de contorno (piso, laje, forro, telhado) como traço: a faixa é a região menos o recuo dela pela largura; desenhar
 * o traço com o dobro da largura e descartar a metade externa dá a mesma imagem sem polígono que dependa do zoom. O lado
 * da região é decidido pela orientação do anel (`aBanda`), então furos também funcionam.
 */
function acrescentarBanda(para: ParaLote, f: FillOp): void {
  const faixa = f.faixa!;
  const papel = faixa.papel ? { ...faixa.papel, fator: (faixa.papel.fator ?? 1) * 2 } : undefined;
  const papelLote = papel ? papelDe(papel) : undefined;
  const ext = papel ? kPapel(papel) : faixa.widthPx * 2;
  const fator = papel?.fator ?? 1;
  const sufixo = papelLote ? sufixoPapel(papelLote) : '';
  f.polygons.forEach((poly) => {
    const b = para(`b|${f.color}|${f.alpha}${sufixo}`, f.color, f.alpha, true, papelLote, `b${sufixo}`);
    b.banda = true;
    poly.forEach((ring, ri) => {
      // O interior da região está à esquerda do anel quando a orientação combina com o papel dele (externo ou furo).
      const regiaoNaEsquerda = (ri === 0) === (ringArea(ring) > 0);
      const lado = regiaoNaEsquerda ? 1 : -1;
      let dist = 0;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        dist = quad(b, p, q, ext, dist, [0, 0], fator, 0, undefined, undefined, lado);
      }
    });
  });
}

/** Acumulador de lotes: troca de lote só quando muda a chave. */
class Lotes {
  readonly lista: LoteGpu[] = [];
  private cur: LoteGpu | null = null;
  flush(): void {
    if (this.cur && this.cur.idx.length > 0) this.lista.push(this.cur);
    this.cur = null;
  }

  /** Lote corrente de chave `key`, ou um novo. `papel` só vale para traço. */
  para: ParaLote = (key, color, alpha, tracado, papel) => {
    if (this.cur && this.cur.key === key) return this.cur;
    this.flush();
    const novo: LoteGpu = { key, color, alpha, pos: [], idx: [] };
    if (tracado) novo.traco = { ext: [], dir: [], padrao: [] };
    if (papel) novo.papel = papel;
    this.cur = novo;
    return novo;
  };
}

/**
 * Lotes de uma camada, na ordem em que os itens aparecem: troca de lote só quando muda cor, alfa ou tipo. Sem triângulos
 * não há lote. A ordem devolvida é a de desenho (o `renderOrder` da malha é a posição no vetor). Nenhum lote depende do
 * zoom: hachura, faixa de contorno e marcadores são resolvidos no shader com o zoom corrente.
 */
export function montarLotesCamada(fills: readonly FillOp[], strokes: readonly StrokeOp[]): LoteGpu[] {
  const lotes = new Lotes();
  const para = lotes.para;
  for (const f of fills) {
    if (f.faixa) {
      acrescentarBanda(para, f);
      continue;
    }
    if (f.deslocamentoPx) {
      acrescentarMarcador(para, f);
      continue;
    }
    acrescentarPreenchimento(para, f);
  }
  lotes.flush();

  for (const s of strokes) {
    const papel = s.papel !== undefined ? papelDe(s.papel) : undefined;
    const sufixo = papel ? sufixoPapel(papel) : '';
    const base = `s|${s.color}|${s.alpha}${sufixo}`;
    const programa = `${s.deslocamentoPx ? 'sd' : 's'}${sufixo}`;
    tracar(lotes.para(s.deslocamentoPx ? `sd|${base.slice(2)}` : base, s.color, s.alpha, true, papel, programa), s);
  }
  lotes.flush();
  return lotes.lista;
}

/** Cores sRGB (#rrggbb/#rgb) convertidas em linear uma vez; qualquer outra notação CSS cai no três. */
const CACHE_COR_LINEAR = new Map<string, readonly [number, number, number]>();
const CACHE_COR_LINEAR_MAX = 4096;
const paraLinear = (c: number): number => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
function corLinear(hex: string): readonly [number, number, number] {
  let v = CACHE_COR_LINEAR.get(hex);
  if (v) return v;
  let m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (m) {
    const n = parseInt(m[1]!, 16);
    v = [paraLinear(((n >> 16) & 255) / 255), paraLinear(((n >> 8) & 255) / 255), paraLinear((n & 255) / 255)];
  } else if ((m = /^#([0-9a-fA-F]{3})$/.exec(hex))) {
    const s = m[1]!;
    v = [paraLinear(parseInt(s[0]! + s[0]!, 16) / 255), paraLinear(parseInt(s[1]! + s[1]!, 16) / 255), paraLinear(parseInt(s[2]! + s[2]!, 16) / 255)];
  } else {
    const c = new Color(hex);
    v = [c.r, c.g, c.b];
  }
  if (CACHE_COR_LINEAR.size >= CACHE_COR_LINEAR_MAX) CACHE_COR_LINEAR.clear();
  CACHE_COR_LINEAR.set(hex, v);
  return v;
}

/**
 * Acumulador de lotes por programa de material: troca de lote só quando muda o programa (tipo de traço/preenchimento e
 * uniformes do shader, sem cor nem alfa). Dentro do mesmo programa, primitivas de cores/alfas diferentes entram no mesmo
 * buffer com `corRgba` por vértice; quando o programa inteiro tem uma cor só, não há atributo de cor. A ordem dos vértices
 * e dos índices é a da lista, então um único draw call desenha exatamente na mesma ordem que vários.
 */
class LotesAgrupados {
  readonly lista: LoteGpu[] = [];
  private cur: LoteGpu | null = null;
  private curProg = '';
  /** Trechos de cor do lote corrente: cada troca de cor/alfa abre um trecho no índice de vértice corrente. */
  private runs: Array<{ inicio: number; cor: string; alfa: number }> = [];

  flush(): void {
    const b = this.cur;
    if (b && b.idx.length > 0) {
      const umSo = this.runs.every((r) => r.cor === b.color && r.alfa === b.alpha);
      if (!umSo) {
        const total = b.pos.length / 3;
        const arr = new Float32Array(total * 4);
        const cache = new Map<string, [number, number, number]>();
        for (let i = 0; i < this.runs.length; i++) {
          const run = this.runs[i]!;
          const fim = i + 1 < this.runs.length ? this.runs[i + 1]!.inicio : total;
          let rgb = cache.get(run.cor);
          if (!rgb) {
            const l = corLinear(run.cor);
            rgb = [l[0], l[1], l[2]];
            cache.set(run.cor, rgb);
          }
          const [cr, cg, cb] = rgb;
          for (let v = run.inicio; v < fim; v++) {
            const o = v * 4;
            arr[o] = cr; arr[o + 1] = cg; arr[o + 2] = cb; arr[o + 3] = run.alfa;
          }
        }
        b.corRgba = arr;
      }
      this.lista.push(b);
    }
    this.cur = null;
    this.curProg = '';
    this.runs = [];
  }

  para: ParaLote = (key, color, alpha, tracado, papel, programa) => {
    const prog = programa ?? key;
    if (!this.cur || this.curProg !== prog) {
      this.flush();
      const novo: LoteGpu = { key: prog, color, alpha, pos: [], idx: [] };
      if (tracado) novo.traco = { ext: [], dir: [], padrao: [] };
      if (papel) novo.papel = papel;
      this.cur = novo;
      this.curProg = prog;
      this.runs = [{ inicio: 0, cor: color, alfa: alpha }];
      return novo;
    }
    const inicio = this.cur.pos.length / 3;
    const ultimo = this.runs[this.runs.length - 1]!;
    if (ultimo.cor !== color || ultimo.alfa !== alpha) this.runs.push({ inicio, cor: color, alfa: alpha });
    return this.cur;
  };
}

/**
 * Lotes de uma camada agrupados por programa de material, preservando a ordem de desenho: é o caminho da cena da GPU.
 * A lista costuma cair de centenas de draw calls para poucos buffers (um por tipo de traço/preenchimento).
 */
export function montarLotesAgrupados(fills: readonly FillOp[], strokes: readonly StrokeOp[]): LoteGpu[] {
  const lotes = new LotesAgrupados();
  const para = lotes.para;
  for (const f of fills) {
    if (f.faixa) {
      acrescentarBanda(para, f);
      continue;
    }
    if (f.deslocamentoPx) {
      acrescentarMarcador(para, f);
      continue;
    }
    acrescentarPreenchimento(para, f);
  }
  lotes.flush();

  for (const s of strokes) {
    const papel = s.papel !== undefined ? papelDe(s.papel) : undefined;
    const sufixo = papel ? sufixoPapel(papel) : '';
    const base = `s|${s.color}|${s.alpha}${sufixo}`;
    const programa = `${s.deslocamentoPx ? 'sd' : 's'}${sufixo}`;
    tracar(lotes.para(s.deslocamentoPx ? `sd|${base.slice(2)}` : base, s.color, s.alpha, true, papel, programa), s);
  }
  lotes.flush();
  return lotes.lista;
}

/** Arestas consecutivas de uma polilinha (fechada: mais a aresta de volta, se houver pontos suficientes). */
export function edges(pts: Vec2[], closed: boolean): Array<[Vec2, Vec2]> {
  const out: Array<[Vec2, Vec2]> = [];
  for (let i = 0; i < pts.length - 1; i++) out.push([pts[i]!, pts[i + 1]!]);
  if (closed && pts.length > 2) out.push([pts[pts.length - 1]!, pts[0]!]);
  return out;
}

/** Período do tracejado em pixels (traço e período), ou [0, 0] se a linha é inteira. */
export function padraoDoTracejado(dash: [number, number] | undefined): [number, number] {
  if (!dash || dash[0] <= 0 || dash[1] <= 0) return [0, 0];
  return [dash[0], dash[0] + dash[1]];
}

/** Traço de uma polilinha (inteira, tracejada ou marcador): cada aresta vira um quad, com a distância acumulada. */
function tracar(b: LoteGpu, s: StrokeOp): void {
  const padrao = padraoDoTracejado(s.dash);
  // Com `papel`, o vértice leva a espessura em unidades de mundo por zoom (o shader põe o zoom e o piso de 1 px).
  const ext = s.papel ? kPapel(s.papel) : s.widthPx;
  const fator = s.papel?.fator ?? 1;
  const pts = s.pts;
  const offs = s.deslocamentoPx;
  const n = pts.length;
  if (n < 2) return;
  const arestas = s.closed && n > 2 ? n : n - 1;
  let dist = 0;
  for (let i = 0; i < arestas; i++) {
    const j = (i + 1) % n;
    const p = pts[i]!;
    const q = pts[j]!;
    const op = offs?.[i];
    const oq = offs?.[j];
    // Marcador de âncora repetida (alça, ponta de seta): a direção sai do deslocamento em pixels.
    const mesmaAncora = Math.hypot(q.x - p.x, q.y - p.y) < 1e-12;
    const direcao = mesmaAncora && op && oq ? ([op, oq] as [Vec2, Vec2]) : undefined;
    dist = quad(b, p, q, ext, dist, padrao, fator, s.zoomMin ?? 0, op && oq ? [op, oq] : undefined, direcao);
  }
}

/**
 * Trecho de `p` a `q` como quad de quatro vértices (dois triângulos). Os vértices guardam o ponto de extremo, o lado e a
 * largura em pixels; o shader desloca cada um em tela (meia espessura para os lados e a ponta de meia espessura nos
 * extremos). `dist` é a distância ao início do traço até `p`, e `padrao` o tracejado (ver `padraoDoTracejado`).
 * `desl` são os deslocamentos em px das duas pontas (marcador); `direcao`, quando existe, define a direção da aresta em
 * vez de `p`→`q` (marcadores de âncora repetida). `lado` é o lado da região na faixa de contorno. Devolve a distância até
 * `q`. Trecho de comprimento zero não gera vértice.
 */
export function quad(
  b: LoteGpu,
  p: Vec2,
  q: Vec2,
  widthPx: number,
  dist = 0,
  padrao: [number, number] = [0, 0],
  fator = 1,
  zoomMin = 0,
  desl?: [Vec2, Vec2],
  direcao?: [Vec2, Vec2],
  lado = 1,
): number {
  const t = b.traco;
  if (!t) throw new Error('quad: o lote precisa ser de traço');
  const [a, z] = direcao ?? [p, q];
  const dx = z.x - a.x;
  const dy = z.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-12) return dist;
  const ux = dx / L;
  const uy = dy / L;
  const base = b.pos.length / 3;
  if (desl) t.desl ??= [];
  if (b.banda) t.banda ??= [];
  // Ordem dos vértices: (extremo, ao longo, lado), a mesma da geometria antiga em metros.
  const corners: Array<[Vec2, number, number, number, Vec2 | undefined]> = [
    [p, -1, 1, dist, desl?.[0]],
    [p, -1, -1, dist, desl?.[0]],
    [q, 1, -1, dist + L, desl?.[1]],
    [q, 1, 1, dist + L, desl?.[1]],
  ];
  for (const [pt, along, sign, d, o] of corners) {
    b.pos.push(pt.x, pt.y, 0);
    t.ext.push(along, sign, widthPx, fator);
    t.dir.push(ux, uy, d);
    t.padrao.push(padrao[0], padrao[1], zoomMin);
    if (desl) t.desl!.push(o?.x ?? 0, o?.y ?? 0);
    if (b.banda) t.banda!.push(lado);
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  return dist + L;
}

/**
 * Trechos ligados (traço de `dash`, espaço de `gap`) ao longo das arestas da polilinha, em metros. Referência do tracejado
 * antigo (quads recortados por zoom): o shader faz o mesmo recorte pelo padrão em pixels, sem refazer a geometria.
 */
export function dashSegments(pts: Vec2[], closed: boolean, dash: number, gap: number): Array<[Vec2, Vec2]> {
  const out: Array<[Vec2, Vec2]> = [];
  let on = true;
  let left = dash;
  for (const [a, b] of edges(pts, closed)) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-12) continue;
    const ux = (b.x - a.x) / L;
    const uy = (b.y - a.y) / L;
    let t = 0;
    while (t < L) {
      const step = Math.min(left, L - t);
      if (on) out.push([{ x: a.x + ux * t, y: a.y + uy * t }, { x: a.x + ux * (t + step), y: a.y + uy * (t + step) }]);
      t += step;
      left -= step;
      if (left <= 1e-12) {
        on = !on;
        left = on ? dash : gap;
      }
    }
  }
  return out;
}
