import { arcFromSagitta, arcLocal, arcPointAt, type Arc, type Vec2 } from '@hestia/geom';
import { isCurtainType, isWall, wallThicknessOf, wallType, wallsOnLevel, type Id, type Project, type Wall } from '@hestia/model';
import { tangenteDoCanto } from '../componentes/curvaturaFlexivel.ts';

/*
 * Peças do planejador de rota por tipo de tubo (`rotaPorTubo.ts`): modelo das paredes (retas e curvas segmentadas), grafo de caminhos
 * com custos e a busca com regras de curva (rígido: 90°, ou 45° com a peça; flexível: tangentes do raio mínimo). Funções puras.
 */

export type V3 = [number, number, number];

export const EPS = 1e-6;
export const RAIO_PADRAO_M = 0.12;
export const TRECHO_MINIMO_RIGIDO_M = 0.16;
export const FOLGA_FACE_M = 0.03;
export const ALCANCE_LIGACAO_M = 0.6;
export const CUSTO_DENTRO = 0.35;
export const CUSTO_DENTRO_ALHEIO = 0.6;
export const CUSTO_LIGA = 0.3;
export const CUSTO_CURVA = 0.12;
export const CUSTO_FURO = 0.6;
export const MAX_TENTATIVAS = 14;
export const TOL_ANGULO_RAD = (2 * Math.PI) / 180;

export interface ModeloParede {
  id: Id;
  meia: number;
  comprimento: number;
  amostras: number[];
  ponto(t: number, s: number): Vec2;
  proj(q: Vec2): { t: number; s: number };
  arc: Arc | null;
}

/** Modelo da parede para embutir tubo. Pele de vidro não embute nada: fica de fora do traçado e da conferência. */
export function modeloDaParede(p: Project, w: Wall): ModeloParede | null {
  const tipo = wallType(p, w);
  if (isCurtainType(tipo)) return null;
  const meia = wallThicknessOf(tipo) / 2;
  if (!(meia > 0)) return null;
  const arc = w.sag !== 0 ? arcFromSagitta(w.a, w.b, w.sag) : null;
  if (arc) {
    const passo = Math.max(0.2, arc.radius * 2 * Math.acos(Math.max(0, 1 - 0.04 / arc.radius)));
    const n = Math.max(4, Math.ceil(arc.length / passo));
    return {
      id: w.id, meia, comprimento: arc.length, arc,
      amostras: Array.from({ length: n + 1 }, (_, i) => (arc.length * i) / n),
      ponto: (t, s) => arcPointAt(arc, t, s),
      proj: (q) => arcLocal(arc, q),
    };
  }
  const dx = w.b.x - w.a.x;
  const dy = w.b.y - w.a.y;
  const comprimento = Math.hypot(dx, dy);
  if (comprimento < EPS) return null;
  const ux = dx / comprimento;
  const uy = dy / comprimento;
  return {
    id: w.id, meia, comprimento, arc: null,
    amostras: [0, comprimento],
    ponto: (t, s) => ({ x: w.a.x + ux * t - uy * s, y: w.a.y + uy * t + ux * s }),
    proj: (q) => ({ t: (q.x - w.a.x) * ux + (q.y - w.a.y) * uy, s: -(q.x - w.a.x) * uy + (q.y - w.a.y) * ux }),
  };
}

/** O nível tem parede curva ou com direção que não é múltipla de 90° em planta (chanfro, ângulo qualquer)? */
export function nivelTemParedeObliqua(p: Project, nivelId: Id): boolean {
  return wallsOnLevel(p, nivelId).some((w) => {
    if (!isWall(w)) return false;
    if (w.sag !== 0) return true;
    const ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
    const resto = Math.abs(((ang * 2) / Math.PI) % 1);
    return Math.min(resto, 1 - resto) > 0.005;
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Grafo de caminhos

export type Tipo = 'dentro' | 'face' | 'liga' | 'conector';

export interface Arco {
  id: number;
  de: number;
  para: number;
  custo: number;
  tipo: Tipo;
  /** A aresta cruza o corpo de uma parede de um lado ao outro (furo). */
  furo: boolean;
  hx: number;
  hy: number;
  /** Aresta física (as duas direções compartilham o número, para banir o par). */
  aresta: number;
  /** Lado das linhas nas pontas (-1/+1 = fora da parede, de um ou do outro lado; 0 = dentro ou livre). */
  lado: [number, number];
}

export class Grafo {
  nos: Vec2[] = [];
  saidas: Arco[][] = [];
  arcos: Arco[] = [];
  private celulas = new Map<string, number[]>();
  private arestas = 0;

  no(q: Vec2): number {
    const cx = Math.round(q.x * 500);
    const cy = Math.round(q.y * 500);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const id of this.celulas.get(`${cx + i},${cy + j}`) ?? []) {
          const n = this.nos[id]!;
          if (Math.hypot(n.x - q.x, n.y - q.y) < 1.5e-3) return id;
        }
      }
    }
    const id = this.nos.length;
    this.nos.push({ x: q.x, y: q.y });
    this.saidas.push([]);
    const k = `${cx},${cy}`;
    this.celulas.set(k, [...(this.celulas.get(k) ?? []), id]);
    return id;
  }

  aresta(a: number, b: number, custo: number, tipo: Tipo, furo = false, lado: [number, number] = [0, 0]): void {
    if (a === b) return;
    const pa = this.nos[a]!;
    const pb = this.nos[b]!;
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (l < 1e-4) return;
    const ar = this.arestas++;
    const add = (de: number, para: number, hx: number, hy: number, ld: [number, number]): void => {
      const arco: Arco = { id: this.arcos.length, de, para, custo, tipo, furo, hx, hy, aresta: ar, lado: ld };
      this.arcos.push(arco);
      this.saidas[de]!.push(arco);
    };
    add(a, b, (pb.x - pa.x) / l, (pb.y - pa.y) / l, lado);
    add(b, a, (pa.x - pb.x) / l, (pa.y - pb.y) / l, [lado[1], lado[0]]);
  }
}

export function intersecaoSegmentos(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2 | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: a.x + t * rx, y: a.y + t * ry };
}

export const dentroDoCorpo = (m: ModeloParede, q: Vec2, folga = 1e-3): boolean => {
  const { t, s } = m.proj(q);
  return t >= -folga && t <= m.comprimento + folga && Math.abs(s) < m.meia - folga;
};

export function arranque(xyz: readonly number[], direcao: readonly number[] | undefined, passo: number): { saida: V3; rumo: [number, number] | null; dir: V3 | null } {
  const p: V3 = [xyz[0] ?? 0, xyz[1] ?? 0, xyz[2] ?? 0];
  if (!direcao) return { saida: p, rumo: null, dir: null };
  const n = Math.hypot(direcao[0] ?? 0, direcao[1] ?? 0, direcao[2] ?? 0);
  if (n < EPS) return { saida: p, rumo: null, dir: null };
  const d: V3 = [(direcao[0] ?? 0) / n, (direcao[1] ?? 0) / n, (direcao[2] ?? 0) / n];
  const h = Math.hypot(d[0], d[1]);
  return { saida: [p[0] + d[0] * passo, p[1] + d[1] * passo, p[2] + d[2] * passo], rumo: h > 0.5 ? [d[0] / h, d[1] / h] : null, dir: d };
}

/** Heap mínimo simples. */
export class Fila<T> {
  private v: Array<{ k: number; x: T }> = [];
  get tamanho(): number { return this.v.length; }
  push(k: number, x: T): void {
    const v = this.v;
    v.push({ k, x });
    let i = v.length - 1;
    while (i > 0) {
      const pai = (i - 1) >> 1;
      if (v[pai]!.k <= v[i]!.k) break;
      [v[pai], v[i]] = [v[i]!, v[pai]!];
      i = pai;
    }
  }
  pop(): { k: number; x: T } | undefined {
    const v = this.v;
    if (v.length === 0) return undefined;
    const topo = v[0]!;
    const ultimo = v.pop()!;
    if (v.length > 0) {
      v[0] = ultimo;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < v.length && v[l]!.k < v[m]!.k) m = l;
        if (r < v.length && v[r]!.k < v[m]!.k) m = r;
        if (m === i) break;
        [v[m], v[i]] = [v[i]!, v[m]!];
        i = m;
      }
    }
    return topo;
  }
}

export const anguloEntre = (ax: number, ay: number, bx: number, by: number): number => Math.acos(Math.max(-1, Math.min(1, ax * bx + ay * by)));

export interface Regra {
  flexivel: boolean;
  curva45: boolean;
  /** Rígido: onde nenhuma curva do tipo serve, a mudança de direção ganha uma caixa de passagem (custo maior). */
  caixas?: boolean;
}

/** Custo de uma mudança de direção por caixa de passagem (mais cara que curva, para só entrar quando preciso). */
export const CUSTO_CAIXA = 1.2;
/** Ângulo máximo (graus) de um canto com caixa de passagem. */
export const ANGULO_MAXIMO_CAIXA = 150;

/** A mudança de direção `ang` (rad) vale para o tipo? E quanto custa. */
export function custoDaCurva(ang: number, r: Regra): number | null {
  if (ang <= TOL_ANGULO_RAD) return 0;
  if (ang > (r.flexivel ? (140 * Math.PI) / 180 : r.caixas === true ? (ANGULO_MAXIMO_CAIXA * Math.PI) / 180 : Math.PI / 2 + TOL_ANGULO_RAD)) return null;
  if (!r.flexivel) {
    const ok90 = Math.abs(ang - Math.PI / 2) <= TOL_ANGULO_RAD;
    const ok45 = r.curva45 && Math.abs(ang - Math.PI / 4) <= TOL_ANGULO_RAD;
    if (!ok90 && !ok45) return r.caixas === true ? CUSTO_CAIXA + 0.1 * (ang / (Math.PI / 2)) : null;
  }
  return CUSTO_CURVA + 0.15 * (ang / (Math.PI / 2));
}

/** Tangente (m) que o canto de `ang` rad consome de cada trecho vizinho. */
export function tangenteDoCantoM(ang: number, r: Regra, raioM: number, minimoRigido: number): number {
  if (ang <= TOL_ANGULO_RAD) return 0;
  return r.flexivel ? tangenteDoCanto(raioM * 1000, (ang * 180) / Math.PI) / 1000 : minimoRigido / 2;
}

export interface Estado {
  custo: number;
  /** Comprimento reto acumulado desde o último canto (ou da porta). */
  corrida: number;
  /** Tangente do último canto (já consumida da corrida). */
  tangente: number;
}

export function buscar(
  g: Grafo,
  ini: number,
  rumoIni: [number, number] | null,
  corridaIni: number,
  fim: number,
  rumoFim: [number, number] | null,
  banidas: ReadonlySet<number>,
  regra: Regra,
  raioM: number,
  minimoRigido: number,
): Arco[] | null {
  const estado = new Map<number, Estado>();
  const pai = new Map<number, number>();
  const fila = new Fila<{ arco: Arco | null; est: Estado }>();
  let melhorFinal: { custo: number; arco: Arco | null } | null = null;
  const finalDe = (arco: Arco | null, est: Estado): number | null => {
    if (!rumoFim) return est.custo;
    const h = arco ? [arco.hx, arco.hy] : rumoIni;
    if (!h) return est.custo;
    const ang = anguloEntre(h[0]!, h[1]!, rumoFim[0], rumoFim[1]);
    const c = custoDaCurva(ang, regra);
    if (c === null) return null;
    if (ang > TOL_ANGULO_RAD && est.corrida + 1e-9 < est.tangente + tangenteDoCantoM(ang, regra, raioM, minimoRigido)) return null;
    return est.custo + c;
  };
  if (ini === fim) {
    return finalDe(null, { custo: 0, corrida: corridaIni, tangente: 0 }) === null ? null : [];
  }
  fila.push(0, { arco: null, est: { custo: 0, corrida: corridaIni, tangente: 0 } });
  while (fila.tamanho > 0) {
    const cur = fila.pop()!;
    const { arco, est } = cur.x;
    const chave = arco ? arco.id : -1;
    const guardado = estado.get(chave);
    if (guardado && est.custo > guardado.custo + 1e-12) continue;
    if (melhorFinal && est.custo >= melhorFinal.custo) break;
    const no = arco ? arco.para : ini;
    if (arco && no === fim) {
      const total = finalDe(arco, est);
      if (total !== null && (!melhorFinal || total < melhorFinal.custo)) melhorFinal = { custo: total, arco };
    }
    const rumo: [number, number] | null = arco ? [arco.hx, arco.hy] : rumoIni;
    for (const prox of g.saidas[no]!) {
      if (banidas.has(prox.aresta)) continue;
      if (arco && prox.aresta === arco.aresta) continue;
      const pa = g.nos[prox.de]!;
      const pb = g.nos[prox.para]!;
      const comp = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      let extra = 0;
      let corrida = est.corrida + comp;
      let tangente = est.tangente;
      if (rumo) {
        const ang = anguloEntre(rumo[0], rumo[1], prox.hx, prox.hy);
        const c = custoDaCurva(ang, regra);
        if (c === null) continue;
        if (ang > TOL_ANGULO_RAD) {
          const t = tangenteDoCantoM(ang, regra, raioM, minimoRigido);
          if (est.corrida + 1e-9 < est.tangente + t) continue;
          extra = c;
          corrida = comp;
          tangente = t;
        }
      }
      const nc = est.custo + prox.custo + extra + (prox.furo ? CUSTO_FURO : 0);
      const ant = estado.get(prox.id);
      if (!ant || nc + 1e-12 < ant.custo) {
        const novo: Estado = { custo: nc, corrida, tangente };
        estado.set(prox.id, novo);
        pai.set(prox.id, chave);
        fila.push(nc, { arco: prox, est: novo });
      }
    }
  }
  if (!melhorFinal) return null;
  const rev: Arco[] = [];
  let a: Arco | null = melhorFinal.arco;
  while (a) {
    rev.push(a);
    const pid: number = pai.get(a.id) ?? -1;
    a = pid < 0 ? null : g.arcos[pid]!;
  }
  return rev.reverse();
}

// ---------------------------------------------------------------------------------------------------------------------------------

