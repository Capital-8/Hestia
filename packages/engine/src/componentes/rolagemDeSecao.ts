import { familiaDaBiblioteca, isComponent, type Component, type Id } from '@hestia/model';
import { TIPOS_ELETROCALHA } from './tiposTubulacaoEletrocalha.ts';

/*
 * Seção que não é redonda (calha, leito, duto retangular) tem um "lado de cima". No trecho horizontal ele aponta para cima; ao
 * passar por uma curva vertical ele acompanha a curva (gira no plano dela, sem torção), então no trecho em pé aponta para trás
 * (subindo) ou para a frente (descendo). Aqui ficam a escolha da curva vertical e o giro `inclinacao[1]` dos trechos.
 */

type V3 = [number, number, number];

const soma = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vezes = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norma = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => vezes(a, 1 / (norma(a) || 1));

/** Desnível (seno) a partir do qual o trecho ou o encontro deixa de ser de planta. */
const INCLINADO = 0.1;

/** Id da peça vertical que corresponde à curva de planta `id` num nó com saídas `ua` e `ub`, ou o próprio id (curva de planta ou sem peça vertical). */
export function curvaDoPlano(id: string, ua: readonly number[], ub: readonly number[]): string {
  if (Math.abs(ua[2] ?? 0) < INCLINADO && Math.abs(ub[2] ?? 0) < INCLINADO) return id;
  // Centro do arco: soma das saídas do nó. Para cima = o aberto (em cima no trecho de planta) olha para o centro.
  const interna = (ua[2] ?? 0) + (ub[2] ?? 0) > 0;
  for (const sufixo of [interna ? '_vert_int' : '_vert_ext', '_vert']) {
    if (familiaDaBiblioteca(id + sufixo)) return id + sufixo;
  }
  return id;
}

/** Ids das peças verticais das curvas `ids` (as que o traçado precisa carregar no projeto junto com as de planta). */
export function curvasVerticaisDe(ids: readonly string[]): string[] {
  return ids.flatMap((id) => ['_vert_int', '_vert_ext', '_vert'].map((s) => id + s)).filter((id) => familiaDaBiblioteca(id) !== undefined);
}

const CALHAS_RETAS = new Set(TIPOS_ELETROCALHA.map((t) => t.regras.tubo));
const DUTO_RETANGULAR = 'fam_duto_retangular';

/** A família tem lado de cima (calha, leito ou duto de seção não quadrada)? */
export function temLadoDeCima(familiaId: string, secaoDuto?: { L: number; A: number } | null): boolean {
  if (familiaId === DUTO_RETANGULAR) return !secaoDuto || secaoDuto.L !== secaoDuto.A;
  return CALHAS_RETAS.has(familiaId);
}

interface Trecho {
  c: Component;
  duto: boolean;
  a: V3;
  b: V3;
  dir: V3;
  largura: number;
}

function trechoDe(c: Component): Trecho | null {
  const duto = c.familyId === DUTO_RETANGULAR;
  if (!duto && !CALHAS_RETAS.has(c.familyId)) return null;
  const padrao = (id: string): number => Number(familiaDaBiblioteca(c.familyId)?.parametros.find((p) => p.id === id)?.padrao ?? 0);
  const num = (id: string): number => Number(c.values?.[id] ?? padrao(id));
  if (duto && num('L') === num('A')) return null;
  const comp = num(duto ? 'P' : 'L') / 1000;
  const i0 = c.inclinacao?.[0] ?? 0;
  const rot = c.rotation ?? 0;
  if (!(comp > 0)) return null;
  const dir: V3 = [Math.sin(i0) * Math.cos(rot), Math.sin(i0) * Math.sin(rot), Math.cos(i0)];
  const a: V3 = [c.x, c.y, c.z ?? 0];
  return { c, duto, a, b: soma(a, vezes(dir, comp)), dir, largura: num(duto ? 'L' : 'P') / 1000 };
}

/** Do local (sem o giro) para o mundo: `Rz(rotation) · Ry(i0)`. */
function paraMundo(c: Component, v: V3): V3 {
  const i0 = c.inclinacao?.[0] ?? 0;
  const rot = c.rotation ?? 0;
  const x = Math.cos(i0) * v[0] + Math.sin(i0) * v[2];
  const z = -Math.sin(i0) * v[0] + Math.cos(i0) * v[2];
  return [Math.cos(rot) * x - Math.sin(rot) * v[1], Math.sin(rot) * x + Math.cos(rot) * v[1], z];
}

/** Lado de cima do trecho no mundo (calha: −X local; duto: +Y local). */
export function ladoDeCima(c: Component): V3 {
  const i1 = c.inclinacao?.[1] ?? 0;
  return c.familyId === DUTO_RETANGULAR ? paraMundo(c, [-Math.sin(i1), Math.cos(i1), 0]) : paraMundo(c, [-Math.cos(i1), -Math.sin(i1), 0]);
}

/** Giro `inclinacao[1]` que põe o lado de cima do trecho em `n` (perpendicular ao eixo). */
function giroPara(t: Trecho, n: V3): number {
  const x = dot(n, paraMundo(t.c, [1, 0, 0]));
  const y = dot(n, paraMundo(t.c, [0, 1, 0]));
  return t.duto ? Math.atan2(-x, y) : Math.atan2(-y, -x);
}

/** Gira `n` pela menor rotação que leva a direção `de` para `para`. */
function transporta(n: V3, de: V3, para: V3): V3 {
  const eixo = cross(de, para);
  const s = norma(eixo);
  if (s < 1e-6) return n;
  const k = vezes(eixo, 1 / s);
  const c = dot(de, para);
  return soma(soma(vezes(n, c), vezes(cross(k, n), s)), vezes(k, dot(k, n) * (1 - c)));
}

/** Os dois trechos se encontram num nó? Devolve o rumo de chegada por `s` e o de saída por `t`. */
function encontro(s: Trecho, t: Trecho): { de: V3; para: V3 } | null {
  if (s.duto !== t.duto) return null;
  const alcance = Math.max(s.largura, t.largura) * 2.5 + 0.35;
  const paralelos = norma(cross(s.dir, t.dir)) < 1e-3;
  let no: V3;
  if (paralelos) {
    let melhor: V3 | null = null;
    for (const p of [s.a, s.b]) for (const q of [t.a, t.b]) if (norma(sub(p, q)) < 0.005) melhor = p;
    if (!melhor) return null;
    no = melhor;
  } else {
    const w = sub(s.a, t.a);
    const b = dot(s.dir, t.dir);
    const d = dot(s.dir, w);
    const e = dot(t.dir, w);
    const den = 1 - b * b;
    const p = soma(s.a, vezes(s.dir, (b * e - d) / den));
    const q = soma(t.a, vezes(t.dir, (e - b * d) / den));
    if (norma(sub(p, q)) > 0.005) return null;
    no = p;
  }
  const perto = (r: Trecho): { dist: number; longe: V3 } => {
    const da = norma(sub(r.a, no));
    const db = norma(sub(r.b, no));
    return da <= db ? { dist: da, longe: r.b } : { dist: db, longe: r.a };
  };
  const ps = perto(s);
  const pt = perto(t);
  if (ps.dist > alcance || pt.dist > alcance) return null;
  return { de: unit(sub(no, ps.longe)), para: unit(sub(pt.longe, no)) };
}

export interface Rolagens {
  /** Giro novo de cada trecho em pé ou inclinado que precisa mudar. */
  giros: Map<Id, number>;
  /** Trechos onde dois vizinhos pedem lados de cima incompatíveis (a seção teria de torcer). */
  torcidos: Set<Id>;
}

const horizontal = (t: Trecho): boolean => Math.abs(t.dir[2]) < INCLINADO / 2;

/** Propaga o lado de cima dos trechos de planta para os inclinados e verticais ligados a eles. */
export function rolagensDeSecao(componentes: readonly unknown[]): Rolagens {
  const trechos = (componentes as Component[]).filter((c) => isComponent(c as never)).map(trechoDe).filter((t): t is Trecho => t !== null);
  const giros = new Map<Id, number>();
  const torcidos = new Set<Id>();
  const emPe = trechos.filter((t) => !horizontal(t));
  if (emPe.length === 0) return { giros, torcidos };
  const cima = new Map<Id, V3>();
  const fila: Trecho[] = trechos.filter(horizontal);
  for (const t of fila) cima.set(t.c.id, ladoDeCima(t.c));
  for (let i = 0; i < fila.length; i++) {
    const s = fila[i] as Trecho;
    for (const t of trechos) {
      // Planta com planta não muda nada aqui.
      if (t === s || (horizontal(s) && horizontal(t))) continue;
      const enc = encontro(s, t);
      if (!enc) continue;
      const n = transporta(cima.get(s.c.id) as V3, enc.de, enc.para);
      const atual = cima.get(t.c.id);
      if (atual) {
        if (dot(atual, n) < 0.9) torcidos.add(t.c.id).add(s.c.id);
        continue;
      }
      cima.set(t.c.id, n);
      fila.push(t);
    }
  }
  for (const t of emPe) {
    const n = cima.get(t.c.id);
    if (!n) continue;
    const giro = giroPara(t, n);
    const antigo = t.c.inclinacao?.[1] ?? 0;
    if (Math.abs(Math.atan2(Math.sin(giro - antigo), Math.cos(giro - antigo))) > 1e-6) giros.set(t.c.id, giro);
  }
  return { giros, torcidos };
}
