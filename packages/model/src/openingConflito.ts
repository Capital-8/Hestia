/* eslint-disable max-lines -- geometria de planta (setores, faixas, distâncias e polígonos) num só arquivo puro. */
import { add, arcFromSagitta, arcPointAt, arcSample, arcTangentAt, cross, dist, dot, mul, norm, perp, sub, type Arc, type Vec2 } from '@hestia/geom';
import type { Id, Opening, OpeningType, Project, Wall } from './types.ts';
import { isColumn, isOpening, isWall } from './types.ts';
import { wallLength } from './queries.ts';
import { openingSpanOf, openingTypeById } from './openingNominal.ts';
import { openingAngle2d } from './openingStyle.ts';
import { wallThicknessOf } from './wallType.ts';
import { findColumnType } from './column.ts';
import { resolveLayout } from './openingCompositionLayout.ts';

/**
 * Verificação de conflito da esquadria em planta (2D), no nível da instância. Função pura: não altera o projeto e não
 * bloqueia nada. Os avisos são ligados como `warning` no painel de Avisos (o comando de inserção continua livre).
 *
 * A convenção de planta é a do motor: `t` corre de `a` para `b` no eixo da parede e `s` é positivo à ESQUERDA de
 * `a→b`. A folha abre para o lado de `flipFacing` falso (`s` positivo); a dobradiça fica do lado de `flipHand`
 * (falso = início do vão, verdadeiro = fim), como em `openingModelDoors*.ts`.
 */

export type TipoConflito =
  | 'vao-fora-da-parede'
  | 'vao-invade-parede'
  | 'giro-bate-parede'
  | 'giro-bate-esquadria'
  | 'correr-sem-espaco';

export interface Conflito {
  tipo: TipoConflito;
  /** Parede ou esquadria envolvida no conflito (ausente quando não se aplica). */
  elementoId?: Id;
  /** Texto em português; o motor traduz pelo código do tipo. */
  mensagem: string;
}

/** Tolerância de planta: 1 cm (o mesmo valor citado nas conferências de vão e de batente). */
const TOL = 0.01;
/** Área mínima para considerar que dois polígonos se interpenetram (1 centímetro quadrado), evitando o toque de aresta. */
const AREA_MIN = 1e-4;
/** Passo da aproximação de arcos em planta. */
const PASSO_ARCO = 0.1;

interface Moldura {
  parede: Wall;
  espessura: number;
  comprimento: number;
  arco: Arc | null;
  a: Vec2;
  u: Vec2;
  n: Vec2;
}

export interface Setor {
  centro: Vec2;
  /** Ângulo da folha fechada (rad). */
  inicio: number;
  /** Varredura assinada (rad). */
  varredura: number;
  raio: number;
}

export interface Faixa {
  t0: number;
  t1: number;
  poligono: Vec2[];
}

export interface Movimento {
  tipo: 'giro' | 'correr' | 'nenhum';
  setores: Setor[];
  faixas: Faixa[];
}

/** Espessura da parede pelo tipo; 0,20 m quando o tipo sumiu (mesmo padrão de `validateJoins`). */
function espessuraDaParede(p: Project, w: Wall): number {
  const tipo = p.wallTypes[w.typeId];
  return tipo ? wallThicknessOf(tipo) : 0.2;
}

function molduraDaParede(p: Project, w: Wall): Moldura {
  const arco = arcFromSagitta(w.a, w.b, w.sag);
  const u = norm(sub(w.b, w.a));
  return {
    parede: w,
    espessura: espessuraDaParede(p, w),
    comprimento: wallLength(w),
    arco,
    a: w.a,
    u,
    n: perp(u),
  };
}

/** Ponto no sistema local da parede anfitriã. */
function pontoLocal(m: Moldura, t: number, s: number): Vec2 {
  return m.arco ? arcPointAt(m.arco, t, s) : add(m.a, add(mul(m.u, t), mul(m.n, s)));
}

/** Tangente unitária no sentido `a→b` no ponto de offset `t`. */
function tangenteLocal(m: Moldura, t: number): Vec2 {
  return m.arco ? arcTangentAt(m.arco, t) : m.u;
}

/** Retângulo/faixa do vão ao longo do eixo, da face esquerda à direita da parede. */
function retanguloDoVao(m: Moldura, t0: number, t1: number): Vec2[] {
  const h = m.espessura / 2;
  if (!m.arco) {
    return [
      pontoLocal(m, t0, h),
      pontoLocal(m, t1, h),
      pontoLocal(m, t1, -h),
      pontoLocal(m, t0, -h),
    ];
  }
  const passos = Math.max(2, Math.ceil(Math.abs(t1 - t0) / PASSO_ARCO));
  const esquerda: Vec2[] = [];
  const direita: Vec2[] = [];
  for (let i = 0; i <= passos; i++) {
    const t = t0 + ((t1 - t0) * i) / passos;
    esquerda.push(pontoLocal(m, t, h));
    direita.push(pontoLocal(m, t, -h));
  }
  return [...esquerda, ...direita.reverse()];
}

/** Quads convexos que formam a faixa sólida da parede (uma reta = um quad; arco = trechos). */
function quadsDaParede(m: Moldura): Vec2[][] {
  const h = m.espessura / 2;
  if (!m.arco) {
    return [
      [
        pontoLocal(m, 0, h),
        pontoLocal(m, m.comprimento, h),
        pontoLocal(m, m.comprimento, -h),
        pontoLocal(m, 0, -h),
      ],
    ];
  }
  const n = Math.max(4, Math.ceil(m.comprimento / PASSO_ARCO));
  const quads: Vec2[][] = [];
  for (let i = 0; i < n; i++) {
    const t0 = (m.comprimento * i) / n;
    const t1 = (m.comprimento * (i + 1)) / n;
    quads.push([
      pontoLocal(m, t0, h),
      pontoLocal(m, t1, h),
      pontoLocal(m, t1, -h),
      pontoLocal(m, t0, -h),
    ]);
  }
  return quads;
}

/** Retângulo envolvente de um pilar, girado pela rotação da instância (conservador para o i-section). */
function caixaDoPilar(p: Project, c: { at: Vec2; rotation: number; typeId: Id }): Vec2[] {
  const t = findColumnType(p, c.typeId);
  const hw = Math.max(t.width, 0.01) / 2;
  const hd = Math.max(t.depth, 0.01) / 2;
  const cos = Math.cos(c.rotation);
  const sin = Math.sin(c.rotation);
  return [
    { x: -hw, y: -hd },
    { x: hw, y: -hd },
    { x: hw, y: hd },
    { x: -hw, y: hd },
  ].map((q) => ({ x: c.at.x + q.x * cos - q.y * sin, y: c.at.y + q.x * sin + q.y * cos }));
}

const areaAssinada = (poly: Vec2[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
};

const orientar = (poly: Vec2[]): Vec2[] => (areaAssinada(poly) < 0 ? [...poly].reverse() : poly);

function intersecaoLinhas(p1: Vec2, p2: Vec2, q1: Vec2, q2: Vec2): Vec2 {
  const r = sub(p2, p1);
  const s = sub(q2, q1);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return p2;
  const t = cross(sub(q1, p1), s) / den;
  return add(p1, mul(r, t));
}

/** Interseção de polígonos convexos por recorte de Sutherland–Hodgman. */
function recortarConvexo(sujeito: Vec2[], recorte: Vec2[]): Vec2[] {
  const clip = orientar(recorte);
  if (sujeito.length < 3 || clip.length < 3) return [];
  let saida = sujeito;
  for (let i = 0; i < clip.length && saida.length > 0; i++) {
    const a = clip[i]!;
    const b = clip[(i + 1) % clip.length]!;
    const entrada = saida;
    saida = [];
    let anterior = entrada[entrada.length - 1]!;
    let anteriorDentro = cross(sub(b, a), sub(anterior, a)) >= -1e-12;
    for (const atual of entrada) {
      const atualDentro = cross(sub(b, a), sub(atual, a)) >= -1e-12;
      if (atualDentro) {
        if (!anteriorDentro) saida.push(intersecaoLinhas(anterior, atual, a, b));
        saida.push(atual);
      } else if (anteriorDentro) {
        saida.push(intersecaoLinhas(anterior, atual, a, b));
      }
      anterior = atual;
      anteriorDentro = atualDentro;
    }
  }
  return saida;
}

/** Área comum a dois polígonos convexos, com o recorte orientado. */
function areaComum(a: Vec2[], b: Vec2[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const inter = recortarConvexo(a, b);
  return inter.length < 3 ? 0 : Math.abs(areaAssinada(inter));
}

const bboxDe = (poly: Vec2[]): { x0: number; y0: number; x1: number; y1: number } => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
};

const bboxesPodemBater = (a: Vec2[], b: Vec2[]): boolean => {
  const ca = bboxDe(a);
  const cb = bboxDe(b);
  return ca.x0 <= cb.x1 && cb.x0 <= ca.x1 && ca.y0 <= cb.y1 && cb.y0 <= ca.y1;
};

/** Os polígonos se interpenetram mais que o toque de uma aresta? */
function batem(a: Vec2[], b: Vec2[]): boolean {
  return bboxesPodemBater(a, b) && areaComum(a, b) > AREA_MIN;
}

function distPontoSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 < 1e-18) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, add(a, mul(ab, t)));
}

function distSegSeg(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  const o1 = cross(sub(b, a), sub(c, a));
  const o2 = cross(sub(b, a), sub(d, a));
  const o3 = cross(sub(d, c), sub(a, c));
  const o4 = cross(sub(d, c), sub(b, c));
  if (o1 * o2 <= 0 && o3 * o4 <= 0) return 0;
  return Math.min(distPontoSeg(a, c, d), distPontoSeg(b, c, d), distPontoSeg(c, a, b), distPontoSeg(d, a, b));
}

/** Dentro do polígono (raio); a borda conta como dentro. */
function dentroDoPoligono(p: Vec2, poly: Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (distPontoSeg(p, a, b) < 1e-9) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

/** Menor distância entre a borda de um polígono e uma polilinha (0 quando um ponto da linha está dentro do polígono). */
function distPoligonoLinha(poly: Vec2[], linha: Vec2[]): number {
  if (poly.length < 3 || linha.length < 2) return Infinity;
  for (const p of linha) if (dentroDoPoligono(p, poly)) return 0;
  let menor = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    for (let j = 0; j + 1 < linha.length; j++) menor = Math.min(menor, distSegSeg(a, b, linha[j]!, linha[j + 1]!));
  }
  return menor;
}

/** Linha do eixo da parede em planta (amostrada no arco). */
function linhaDoEixo(m: Moldura): Vec2[] {
  return m.arco ? arcSample(m.arco, 0, m.comprimento, 0, 0.02) : [m.parede.a, m.parede.b];
}

/**
 * Duas paredes retas praticamente colineares (±1° e desvio lateral de 1 cm): são o mesmo eixo partido em trechos, e o
 * vão que termina na junta não invade o trecho seguinte. Paredes que só se encostam em ângulo não entram aqui.
 */
function colineares(a: Wall, b: Wall): boolean {
  const ua = norm(sub(a.b, a.a));
  const ub = norm(sub(b.b, b.a));
  if (Math.abs(cross(ua, ub)) > 0.0175) return false;
  return Math.abs(cross(ua, sub(b.a, a.a))) < 0.01;
}

/** Polígono do setor varrido: centro + arco, de `inicio` a `inicio + varredura`. */
function poligonoDoSetor(s: Setor): Vec2[] {
  if (!(s.raio > 1e-9) || Math.abs(s.varredura) < 1e-9) return [];
  const passos = Math.max(4, Math.ceil(Math.abs(s.varredura) / (Math.PI / 36)));
  const pts: Vec2[] = [s.centro];
  for (let i = 0; i <= passos; i++) {
    const a = s.inicio + (s.varredura * i) / passos;
    pts.push({ x: s.centro.x + Math.cos(a) * s.raio, y: s.centro.y + Math.sin(a) * s.raio });
  }
  return pts;
}

/** Largura de uma folha (m): a da célula de folha da composição, ou o vão dividido pelo número de folhas. */
function larguraDaFolha(t: OpeningType, vaio: number): number {
  if (t.composition) {
    const layout = resolveLayout(t.composition);
    const larguras = layout.cells
      .filter((c) => c.content.kind === 'leaf')
      .map((c) => (c.luz.t1 - c.luz.t0) / Math.max(1, c.content.kind === 'leaf' ? c.content.leaves : 1));
    if (larguras.length > 0) return Math.max(...larguras);
  }
  return vaio / Math.max(1, t.leaves);
}

/** Setor de uma folha de giro: dobradiça em `hingeT`, trinco em `latchT`, abrindo para `lado`. */
function setorDaFolha(m: Moldura, hingeT: number, latchT: number, lado: 1 | -1, raio: number, angulo: number, ambos = false): Setor[] {
  if (!(raio > 1e-9) || !(angulo > 1e-9)) return [];
  const sentido = Math.sign(latchT - hingeT) || 1;
  const inicio = Math.atan2(tangenteLocal(m, hingeT).y, tangenteLocal(m, hingeT).x) + (sentido < 0 ? Math.PI : 0);
  const varredura = (lado * sentido * angulo) as number;
  const centro = pontoLocal(m, hingeT, 0);
  const setores: Setor[] = [{ centro, inicio, varredura, raio }];
  if (ambos) setores.push({ centro, inicio, varredura: -varredura, raio });
  return setores;
}

/** Região ocupada pela esquadria quando aberta, na planta do nível. */
export function movimentoDaEsquadria(p: Project, o: Opening, t: OpeningType): Movimento {
  const vaio = openingSpanOf(t).width;
  const raio = larguraDaFolha(t, vaio);
  const meio = vaio / 2;
  const lado: 1 | -1 = o.flipFacing ? -1 : 1;
  const mao = o.flipHand ? 1 : -1;
  const angulo = (openingAngle2d(t) * Math.PI) / 180;
  const host = p.elements[o.hostId];
  if (!isWall(host)) return { tipo: 'nenhum', setores: [], faixas: [] };
  const m = molduraDaParede(p, host);
  const vazio: Movimento = { tipo: 'nenhum', setores: [], faixas: [] };
  // Vão livre: não há folha para girar ou correr.
  if (t.leaves === 0) return vazio;

  const plano = t.plan;
  if (plano === 'garage' || plano === 'accordion' || plano === 'fixed' || plano === 'tilt' || plano === 'hung' || plano === 'louver') return vazio;

  // Janela de correr de duas ou mais folhas: uma passa por trás da outra, dentro do próprio vão.
  if (plano === 'sliding' && t.kind === 'window' && t.leaves >= 2) return vazio;

  if (plano === 'sliding' || plano === 'pocket') {
    const direcao: 1 | -1 = o.flipHand ? 1 : -1;
    const borda = o.offset + direcao * meio;
    const t0 = direcao > 0 ? borda : borda - raio;
    const t1 = direcao > 0 ? borda + raio : borda;
    return { tipo: 'correr', setores: [], faixas: [{ t0, t1, poligono: retanguloDoVao(m, t0, t1) }] };
  }

  if (plano === 'pivot' || plano === 'pivotwin') {
    const eixo = o.offset + mao * (meio / 2);
    const setores: Setor[] = [];
    for (const extremo of [o.offset - meio, o.offset + meio]) {
      const r = Math.abs(extremo - eixo);
      const sentido = Math.sign(extremo - eixo) || 1;
      const inicio = Math.atan2(tangenteLocal(m, eixo).y, tangenteLocal(m, eixo).x) + (sentido < 0 ? Math.PI : 0);
      const centro = pontoLocal(m, eixo, 0);
      setores.push({ centro, inicio, varredura: lado * mao * angulo, raio: r });
    }
    return { tipo: 'giro', setores, faixas: [] };
  }

  if (plano === 'dblact') {
    const setores: Setor[] = [];
    if (t.leaves >= 2) {
      setores.push(...setorDaFolha(m, o.offset - meio, o.offset - meio + raio, lado, raio, angulo, true));
      setores.push(...setorDaFolha(m, o.offset + meio, o.offset + meio - raio, lado, raio, angulo, true));
    } else {
      const hinge = o.offset + mao * meio;
      setores.push(...setorDaFolha(m, hinge, hinge - mao * raio, lado, raio, angulo, true));
    }
    return { tipo: 'giro', setores, faixas: [] };
  }

  if (plano === 'bifold') {
    const setores: Setor[] = [];
    // Cada par de folhas é uma unidade dobrada: gira até o ângulo de planta em torno da sua dobradiça, com raio igual
    // à largura de UMA folha. A camarão de 6 folhas tem 3 pares: dois ancorados numa ombreira e um na outra.
    const pares = Math.max(1, Math.floor(t.leaves / 2));
    if (pares === 2) {
      setores.push(...setorDaFolha(m, o.offset - meio, o.offset - meio + raio, lado, raio, angulo));
      setores.push(...setorDaFolha(m, o.offset + meio, o.offset + meio - raio, lado, raio, angulo));
    } else if (pares > 2) {
      const naEsquerda = Math.ceil(pares / 2);
      const naDireita = pares - naEsquerda;
      for (let k = 0; k < naEsquerda; k++) {
        const hinge = o.offset - meio + k * 2 * raio;
        setores.push(...setorDaFolha(m, hinge, hinge + raio, lado, raio, angulo));
      }
      for (let k = 0; k < naDireita; k++) {
        const hinge = o.offset + meio - k * 2 * raio;
        setores.push(...setorDaFolha(m, hinge, hinge - raio, lado, raio, angulo));
      }
    } else {
      const hinge = o.offset + mao * meio;
      setores.push(...setorDaFolha(m, hinge, hinge - mao * raio, lado, raio, angulo));
    }
    return { tipo: 'giro', setores, faixas: [] };
  }

  // Giro simples (swing, double, hinged, casement): uma ou duas folhas, dobradiças nas ombreiras.
  const setores: Setor[] = [];
  if (plano === 'double' || (plano === 'hinged' && t.leaves >= 2) || (plano === 'swing' && t.leaves >= 2)) {
    const meiaFolha = Math.min(raio, meio);
    setores.push(...setorDaFolha(m, o.offset - meio, o.offset - meio + meiaFolha, lado, meiaFolha, angulo));
    setores.push(...setorDaFolha(m, o.offset + meio, o.offset + meio - meiaFolha, lado, meiaFolha, angulo));
  } else {
    const hinge = o.offset + mao * meio;
    setores.push(...setorDaFolha(m, hinge, hinge - mao * raio, lado, Math.min(raio, vaio), angulo));
  }
  return { tipo: 'giro', setores, faixas: [] };
}

const chaveDoConflito = (c: Conflito): string => `${c.tipo}|${c.elementoId ?? ''}`;

/**
 * Conflitos da esquadria em planta, no nível dela. Devolve a lista vazia quando a esquadria, a parede ou o tipo não
 * existem. Cada item é independente; o mesmo elemento pode aparecer em tipos diferentes de conflito.
 */
export function conflitosDaEsquadria(p: Project, openingId: Id): Conflito[] {
  const o = p.elements[openingId];
  if (!isOpening(o)) return [];
  const t = openingTypeById(p, o.typeId);
  const host = p.elements[o.hostId];
  if (!t || !isWall(host)) return [];

  const m = molduraDaParede(p, host);
  const vaio = openingSpanOf(t).width;
  const meio = vaio / 2;
  const t0 = o.offset - meio;
  const t1 = o.offset + meio;
  const out: Conflito[] = [];
  const push = (c: Conflito): void => void out.push(c);

  // FECHADA: o vão (com batente) tem de caber no eixo da parede e não pode entrar em outra parede.
  if (t0 < -TOL || t1 > m.comprimento + TOL) {
    push({
      tipo: 'vao-fora-da-parede',
      elementoId: host.id,
      mensagem: `Abertura "${o.id}": o vão passa do fim da parede "${host.id}"; o batente precisa caber dentro do eixo.`,
    });
  }
  const retangulo = retanguloDoVao(m, t0, t1);
  const mesmoNivel = Object.values(p.elements).filter(isWall).filter((w) => w.levelId === host.levelId);
  for (const w of mesmoNivel) {
    if (w.id === host.id) continue;
    const outra = molduraDaParede(p, w);
    if (!m.arco && !outra.arco && colineares(host, w)) continue;
    const penetracao = outra.espessura / 2 - distPoligonoLinha(retangulo, linhaDoEixo(outra));
    if (penetracao > TOL) {
      push({
        tipo: 'vao-invade-parede',
        elementoId: w.id,
        mensagem: `Abertura "${o.id}": o vão invade a espessura da parede "${w.id}"; afaste a esquadria do canto ou da parede que cruza.`,
      });
    }
  }

  // ABERTA: giro/correr. A esquadria pode bater em parede, pilar ou outra esquadria aberta.
  const mov = movimentoDaEsquadria(p, o, t);
  if (mov.tipo === 'giro' && mov.setores.length > 0) {
    const poligonos = mov.setores.map(poligonoDoSetor).filter((x) => x.length >= 3);
    const paredes: Array<{ id: Id; quad: Vec2[] }> = [];
    for (const w of mesmoNivel) {
      if (w.id === host.id) continue;
      for (const quad of quadsDaParede(molduraDaParede(p, w))) paredes.push({ id: w.id, quad });
    }
    for (const { id, quad } of paredes) {
      if (poligonos.some((s) => batem(s, quad))) {
        push({
          tipo: 'giro-bate-parede',
          elementoId: id,
          mensagem: `Abertura "${o.id}": a folha aberta bate na parede "${id}"; mude o sentido de abertura ou afaste a esquadria.`,
        });
      }
    }
    for (const c of Object.values(p.elements).filter(isColumn).filter((c) => c.levelId === host.levelId)) {
      const caixa = caixaDoPilar(p, c);
      if (poligonos.some((s) => batem(s, caixa))) {
        push({
          tipo: 'giro-bate-parede',
          elementoId: c.id,
          mensagem: `Abertura "${o.id}": a folha aberta bate no pilar "${c.id}"; mude o sentido de abertura ou afaste a esquadria.`,
        });
      }
    }
    for (const outra of aberturasDoNivel(p, o, host.levelId)) {
      const outroTipo = openingTypeById(p, outra.typeId);
      if (!outroTipo) continue;
      const outroMov = movimentoDaEsquadria(p, outra, outroTipo);
      const outros = [...outroMov.setores.map(poligonoDoSetor), ...outroMov.faixas.map((f) => f.poligono)].filter((x) => x.length >= 3);
      if (poligonos.some((s) => outros.some((q) => batem(s, q)))) {
        push({
          tipo: 'giro-bate-esquadria',
          elementoId: outra.id,
          mensagem: `Abertura "${o.id}": a folha aberta bate na esquadria "${outra.id}"; mude o sentido de abertura ou afaste as esquadrias.`,
        });
      }
    }
  } else if (mov.tipo === 'correr' && mov.faixas.length > 0) {
    for (const faixa of mov.faixas) {
      if (faixa.t0 < -TOL || faixa.t1 > m.comprimento + TOL) {
        push({
          tipo: 'correr-sem-espaco',
          elementoId: host.id,
          mensagem: `Abertura "${o.id}": a folha não tem espaço para correr na parede "${host.id}"; aumente a parede ou mude o lado de abertura.`,
        });
      }
      for (const w of mesmoNivel) {
        if (w.id === host.id) continue;
        if (quadsDaParede(molduraDaParede(p, w)).some((q) => batem(faixa.poligono, q))) {
          push({
            tipo: 'correr-sem-espaco',
            elementoId: w.id,
            mensagem: `Abertura "${o.id}": a folha não tem espaço para correr; a parede "${w.id}" cruza o percurso.`,
          });
        }
      }
      for (const c of Object.values(p.elements).filter(isColumn).filter((c) => c.levelId === host.levelId)) {
        if (batem(faixa.poligono, caixaDoPilar(p, c))) {
          push({
            tipo: 'correr-sem-espaco',
            elementoId: c.id,
            mensagem: `Abertura "${o.id}": a folha não tem espaço para correr; o pilar "${c.id}" cruza o percurso.`,
          });
        }
      }
      for (const outra of aberturasDoNivel(p, o, host.levelId)) {
        const outroTipo = openingTypeById(p, outra.typeId);
        if (!outroTipo) continue;
        const outroMov = movimentoDaEsquadria(p, outra, outroTipo);
        const outros = outroMov.setores.map(poligonoDoSetor).concat(outroMov.faixas.map((f) => f.poligono));
        if (outros.some((q) => batem(faixa.poligono, q))) {
          push({
            tipo: 'correr-sem-espaco',
            elementoId: outra.id,
            mensagem: `Abertura "${o.id}": a folha não tem espaço para correr; a esquadria "${outra.id}" está no percurso.`,
          });
        }
      }
    }
  }

  const vistos = new Set<string>();
  return out.filter((c) => {
    const k = chaveDoConflito(c);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/** Aberturas do mesmo nível, exceto a própria; paredes de outros níveis não disputam a planta. */
function aberturasDoNivel(p: Project, propia: Opening, levelId: Id): Opening[] {
  return Object.values(p.elements)
    .filter(isOpening)
    .filter((o) => o.id !== propia.id)
    .filter((o) => {
      const host = p.elements[o.hostId];
      return isWall(host) && host.levelId === levelId;
    });
}
