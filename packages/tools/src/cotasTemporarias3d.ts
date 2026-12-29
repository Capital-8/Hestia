import {
  isComponent,
  type Component,
  isFloor,
  isSlab,
  isWall,
  levelElevation,
  openingsOfWall,
  resolveDimRef,
  wallHeight,
  wallThicknessOf,
  wallType,
  type Id,
  type Project,
  type Wall,
} from '@hestia/model';
import { caixaLocalDoComponente, deslocamentoDoCentroEmPlanta } from '@hestia/engine';
import { eixosDoPlano, type PlanoTrabalho3D } from './planoTrabalho3d.ts';
import type { SegmentoPrevia3D } from './types.ts';

/*
 * COTAS TEMPORÁRIAS NO 3D (0.2.9). Para um ponto sobre o plano de trabalho (absoluto), calcula as distâncias até os elementos
 * próximos, em quatro direções do plano, e devolve linhas de cota prontas para a prévia 3D. Reaproveita o modelo das cotas de
 * planta (`TempDim`: grandeza em SI, linha a→b, valor editável): aqui a→b são pontos 3D e `valor` é em metros.
 *
 *  - Plano horizontal (nível ativo / outro nível / laje, piso, forro): distâncias em X± e Y± até parede, quina, borda de laje e peça;
 *  - Plano vertical (face de parede): ao longo da parede até as quinas e as bordas das aberturas, e na vertical até o piso e o topo.
 *
 * Editar uma cota ("clicar e digitar") move o PONTO: `pontoPorCota(cota, valor)` devolve o ponto que deixa a distância igual ao valor
 * digitado; a ferramenta usa o ponto como se o cursor tivesse ido ali (o elemento é movido na prévia e no clique).
 * Funções puras: não alteram o projeto e não lançam.
 */

export type V3t = [number, number, number];
export type DirecaoCota3D = 'u+' | 'u-' | 'v+' | 'v-';
export type TipoAlvoCota3D = 'parede' | 'quina' | 'borda' | 'peca' | 'abertura' | 'piso' | 'topo';

export interface CotaTemp3D {
  /** Estável entre quadros: `${direcao}:${alvoId}`. */
  key: string;
  /** Ponto de partida (o ponto do cursor no plano) e ponto do elemento. */
  a: V3t;
  b: V3t;
  /** Distância (m). */
  valor: number;
  direcao: DirecaoCota3D;
  /** Direção unitária de a para b (no plano). */
  dir: V3t;
  tipo: TipoAlvoCota3D;
  alvoId?: Id;
  /** Sempre editável: clicar e digitar o novo valor move o ponto. */
  editavel: true;
}

export interface OpcoesCotas3D {
  /** Alcance máximo (m); padrão 6. */
  maxM?: number;
  /** Ignora elementos (ocultos/bloqueados, o próprio elemento em colocação). */
  ignorar?: (id: Id) => boolean;
}

const EPS = 1e-9;
const MAX_PADRAO = 6;

const dot2 = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]!;

/** Interseção do raio 2D (o, d) com o segmento (p, q): distância t > EPS ou null. */
function raioSegmento(o: readonly [number, number], d: readonly [number, number], p: readonly [number, number], q: readonly [number, number]): number | null {
  const ex = q[0] - p[0];
  const ey = q[1] - p[1];
  const den = d[0] * ey - d[1] * ex;
  if (Math.abs(den) < EPS) return null;
  const wx = p[0] - o[0];
  const wy = p[1] - o[1];
  const t = (wx * ey - wy * ex) / den;
  const s = (wx * d[1] - wy * d[0]) / den;
  if (t <= EPS || s < -EPS || s > 1 + EPS) return null;
  return t;
}

/** Retângulo da parede reta (faces e testas) em planta. */
function retanguloDaParede(p: Project, w: Wall): [number, number][] | null {
  const dx = w.b.x - w.a.x;
  const dy = w.b.y - w.a.y;
  const L = Math.hypot(dx, dy);
  if (L < EPS) return null;
  const e = wallThicknessOf(wallType(p, w)) / 2;
  const nx = (-dy / L) * e;
  const ny = (dx / L) * e;
  return [[w.a.x + nx, w.a.y + ny], [w.b.x + nx, w.b.y + ny], [w.b.x - nx, w.b.y - ny], [w.a.x - nx, w.a.y - ny]];
}

function arestas(anel: readonly (readonly [number, number])[]): Array<[readonly [number, number], readonly [number, number]]> {
  return anel.map((q, i) => [q, anel[(i + 1) % anel.length]!]);
}

interface Candidato {
  t: number;
  tipo: TipoAlvoCota3D;
  alvoId: Id;
}

/** Ponto de referência do componente em planta: o centro da caixa local quando a família tem origem no centro; senão a origem. */
const CENTRO_DA_PECA = new WeakMap<Component, { x: number; y: number }>();
function pontoDoComponenteNaPlanta(p: Project, e: Component): { x: number; y: number } {
  const familia = p.componentFamilies?.[e.familyId];
  if (familia?.origem !== 'centro') return { x: e.x, y: e.y };
  const guardado = CENTRO_DA_PECA.get(e);
  if (guardado) return guardado;
  const caixa = caixaLocalDoComponente(p, e);
  if (!caixa) return { x: e.x, y: e.y };
  const [dx, dy] = deslocamentoDoCentroEmPlanta(e, caixa);
  const centro = { x: e.x + dx, y: e.y + dy };
  CENTRO_DA_PECA.set(e, centro);
  return centro;
}

function cotasHorizontais(p: Project, plano: PlanoTrabalho3D, ponto: V3t, o: OpcoesCotas3D): CotaTemp3D[] {
  const { u, v } = eixosDoPlano(plano.normal);
  const nivel = plano.nivelId;
  const max = o.maxM ?? MAX_PADRAO;
  const cands: Array<{ anel: [number, number][]; tipo: TipoAlvoCota3D; id: Id }> = [];
  const pontosPeca: Array<{ x: number; y: number; id: Id }> = [];
  for (const e of Object.values(p.elements)) {
    if (o.ignorar?.(e.id)) continue;
    const lv = (e as { levelId?: Id }).levelId;
    if (lv !== nivel) continue;
    if (isWall(e)) {
      const r = e.sag === 0 ? retanguloDaParede(p, e) : null;
      if (r) cands.push({ anel: r, tipo: 'parede', id: e.id });
    } else if (isSlab(e) || isFloor(e)) {
      if (e.boundary.length >= 3) cands.push({ anel: e.boundary.map((q) => [q.x, q.y] as [number, number]), tipo: 'borda', id: e.id });
    } else if (isComponent(e)) {
      const centro = pontoDoComponenteNaPlanta(p, e);
      pontosPeca.push({ x: centro.x, y: centro.y, id: e.id });
    }
  }
  const o2: [number, number] = [ponto[0], ponto[1]];
  const saida: CotaTemp3D[] = [];
  const direcoes: Array<[DirecaoCota3D, [number, number]]> = [
    ['u+', [u[0], u[1]]], ['u-', [-u[0], -u[1]]], ['v+', [v[0], v[1]]], ['v-', [-v[0], -v[1]]],
  ];
  for (const [nome, d] of direcoes) {
    let melhor: Candidato | null = null;
    for (const c of cands) {
      for (const [pa, pb] of arestas(c.anel)) {
        const t = raioSegmento(o2, d, pa, pb);
        if (t === null || t > max) continue;
        if (!melhor || t < melhor.t) {
          // Quina: o acerto fica a menos de 5 cm de um canto do anel.
          const hit: [number, number] = [o2[0] + d[0] * t, o2[1] + d[1] * t];
          const noCanto = c.anel.some((q) => Math.hypot(q[0] - hit[0], q[1] - hit[1]) < 0.05);
          melhor = { t, tipo: noCanto && c.tipo === 'parede' ? 'quina' : c.tipo, alvoId: c.id };
        }
      }
    }
    for (const q of pontosPeca) {
      const rel: [number, number] = [q.x - o2[0], q.y - o2[1]];
      const ao = dot2(rel, d);
      const perp = Math.abs(rel[0] * d[1] - rel[1] * d[0]);
      if (ao > EPS && ao <= max && perp < 0.3 && (!melhor || ao < melhor.t)) melhor = { t: ao, tipo: 'peca', alvoId: q.id };
    }
    if (!melhor) continue;
    saida.push({
      key: `${nome}:${melhor.alvoId}`,
      a: [ponto[0], ponto[1], ponto[2]],
      b: [ponto[0] + d[0] * melhor.t, ponto[1] + d[1] * melhor.t, ponto[2]],
      valor: melhor.t,
      direcao: nome,
      dir: [d[0], d[1], 0],
      tipo: melhor.tipo,
      alvoId: melhor.alvoId,
      editavel: true,
    });
  }
  return saida;
}

function cotasNaParede(p: Project, plano: PlanoTrabalho3D, ponto: V3t, o: OpcoesCotas3D): CotaTemp3D[] {
  const w = plano.elementoId ? p.elements[plano.elementoId] : undefined;
  if (!isWall(w) || w.sag !== 0) return [];
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  if (L < EPS) return [];
  const d: V3t = [(w.b.x - w.a.x) / L, (w.b.y - w.a.y) / L, 0];
  const s = (ponto[0] - w.a.x) * d[0] + (ponto[1] - w.a.y) * d[1];
  const max = o.maxM ?? MAX_PADRAO;
  const saida: CotaTemp3D[] = [];
  const empurrar = (nome: DirecaoCota3D, delta: number, dir: V3t, tipo: TipoAlvoCota3D, alvoId: Id): void => {
    if (delta <= EPS || delta > max) return;
    const anterior = saida.find((c) => c.direcao === nome);
    if (anterior && anterior.valor <= delta) return;
    const nova: CotaTemp3D = {
      key: `${nome}:${alvoId}`,
      a: [ponto[0], ponto[1], ponto[2]],
      b: [ponto[0] + dir[0] * delta, ponto[1] + dir[1] * delta, ponto[2] + dir[2] * delta],
      valor: delta, direcao: nome, dir, tipo, alvoId, editavel: true,
    };
    if (anterior) saida.splice(saida.indexOf(anterior), 1);
    saida.push(nova);
  };
  empurrar('u-', s, [-d[0], -d[1], 0], 'quina', w.id);
  empurrar('u+', L - s, d, 'quina', w.id);
  for (const op of openingsOfWall(p, w.id)) {
    if (o.ignorar?.(op.id)) continue;
    const ea = resolveDimRef(p, { elementId: op.id, feature: 'opening-edge-a' });
    const eb = resolveDimRef(p, { elementId: op.id, feature: 'opening-edge-b' });
    if (!ea || !eb) continue;
    const sa = (ea.x - w.a.x) * d[0] + (ea.y - w.a.y) * d[1];
    const sb = (eb.x - w.a.x) * d[0] + (eb.y - w.a.y) * d[1];
    const [ini, fim] = sa <= sb ? [sa, sb] : [sb, sa];
    if (s < ini) empurrar('u+', ini - s, d, 'abertura', op.id);
    else if (s > fim) empurrar('u-', s - fim, [-d[0], -d[1], 0], 'abertura', op.id);
  }
  const piso = levelElevation(p, w.levelId);
  const topo = piso + (w.baseOffset ?? 0) + wallHeight(p, w);
  empurrar('v-', ponto[2] - piso, [0, 0, -1], 'piso', w.id);
  empurrar('v+', topo - ponto[2], [0, 0, 1], 'topo', w.id);
  return saida;
}

/** Cotas temporárias do ponto `ponto` (absoluto) no plano de trabalho. */
export function cotasDoPlano(p: Project, plano: PlanoTrabalho3D, ponto: readonly number[], opcoes: OpcoesCotas3D = {}): CotaTemp3D[] {
  const pt: V3t = [ponto[0] ?? 0, ponto[1] ?? 0, ponto[2] ?? 0];
  const vertical = Math.abs(plano.normal[2]) < 0.5;
  return vertical ? cotasNaParede(p, plano, pt, opcoes) : cotasHorizontais(p, plano, pt, opcoes);
}

/**
 * Ponto que faz a cota valer `valorM`: o ponto se afasta ou se aproxima do elemento da cota ao longo da direção dela
 * (o elemento fica onde está). É o "clicar e digitar": a ferramenta trata o resultado como o novo cursor.
 */
export function pontoPorCota(c: CotaTemp3D, valorM: number): V3t {
  const delta = c.valor - valorM;
  return [c.a[0] + c.dir[0] * delta, c.a[1] + c.dir[1] * delta, c.a[2] + c.dir[2] * delta];
}

/** Linhas e rótulos das cotas para a prévia 3D: o rótulo (já formatado por quem chama) fica no meio, e a linha é a cota. */
export function segmentosDasCotas(cotas: readonly CotaTemp3D[], formatar: (valorM: number) => string): SegmentoPrevia3D[] {
  const out: SegmentoPrevia3D[] = [];
  for (const c of cotas) {
    out.push({ a: c.a, b: c.b });
    const m: V3t = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, (c.a[2] + c.b[2]) / 2];
    out.push({ a: m, b: m, point: m, label: formatar(c.valor) });
  }
  return out;
}
