import { closestOnSegment, dist, type Vec2 } from '@hestia/geom';
import {
  isComponent, isFloor, isRamp, isSlab, isStair, levelElevation,
  type HospedeiroManual, type Id, type PontoCaminhoGC,
} from '@hestia/model';
import { fmtNumLang, type DictKey, type Lang } from './i18n.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Guarda-corpo na vista 3D (onda 2), pela base comum: traço clique-clique sobre pisos/lajes/bordas e, com um clique só,
 * hospedagem automática numa escada, numa rampa ou numa borda de laje. A altura é a do tipo; a prévia mostra a altura
 * real e o caminho que o clique grava. Cada guarda-corpo é UMA transação.
 */

const MIN_DIRECTION = 0.01;
const CLICK_REPEAT_MS = 450;
const CLICK_IGNORE_MS = 350;
/** Tolerância (m) para reconhecer a borda da laje/piso sob o cursor. */
const EDGE_TOL_MIN = 0.12;

/** Ponto do caminho com a cota absoluta (a conversão para `dz` é na gravação). */
interface Ponto3d {
  x: number;
  y: number;
  z: number;
}

/** Hospedeiro sob o cursor: escada, rampa ou borda de laje/piso. */
interface Hospedeiro3d {
  tipo: 'escada' | 'rampa' | 'laje';
  id: Id;
  ponto: [number, number, number];
  /** Borda da laje/piso: o trecho que vira caminho. */
  edge?: [Vec2, Vec2];
}

/** O que a ferramenta Guarda-corpo empresta ao traço 3D. */
export interface DonoGuardaCorpo3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Tipo ativo da barra (o padrão do projeto quando ausente). */
  typeId(): Id | null;
  /** Altura do tipo, para a prévia. */
  altura(): number;
  criarManual(pontos: PontoCaminhoGC[], levelId: Id, cotaBase: number, uso: HospedeiroManual['uso'], referenciaId: Id | undefined): { id: Id } | { error: string };
  criarHospedado(hostId: Id, tipo: 'escada' | 'rampa'): { id: Id } | { error: string };
}

/** Distância de um ponto ao contorno (aresta mais próxima). */
function distToRing(ring: Vec2[], at: Vec2): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, dist(at, closestOnSegment(at, ring[i]!, ring[(i + 1) % ring.length]!)));
  return best;
}

/** Aresta do contorno mais próxima do ponto. */
function edgeDaBorda(ring: Vec2[], at: Vec2): [Vec2, Vec2] | null {
  let best: [Vec2, Vec2] | null = null;
  let bestD = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const d = dist(at, closestOnSegment(at, a, b));
    if (d < bestD) { bestD = d; best = [a, b]; }
  }
  return best;
}

/** Hospedeiro sob o ponteiro: porta de entrada do clique automático. */
function hospedeiroNoPonteiro3d(env: ToolEnv, p: PointerInfo): Hospedeiro3d | null {
  const p0 = env.project();
  const tol = Math.max(EDGE_TOL_MIN, 4 * env.metersPerPixel());
  const surfaces = [...(p.superficies3d ?? [])].sort((a, b) => a.distancia - b.distancia);
  const examinar = (id: Id, ponto: [number, number, number]): Hospedeiro3d | null | undefined => {
    const e = p0.elements[id];
    if (!e) return undefined;
    if (isStair(e)) return { tipo: 'escada', id: e.id, ponto };
    if (isRamp(e)) return { tipo: 'rampa', id: e.id, ponto };
    if (isSlab(e) || isFloor(e)) {
      const at = { x: ponto[0], y: ponto[1] };
      if (distToRing(e.boundary, at) > tol) return null;
      const edge = edgeDaBorda(e.boundary, at);
      return edge ? { tipo: 'laje', id: e.id, ponto, edge } : null;
    }
    if (isComponent(e)) return undefined;
    return null;
  };
  for (const s of surfaces) {
    const r = examinar(s.elementId, [s.ponto[0], s.ponto[1], s.ponto[2]]);
    if (r !== undefined) return r;
  }
  if (p.hit3d && p.hitZ !== undefined) {
    const r = examinar(p.hit3d, [p.raw.x, p.raw.y, p.hitZ]);
    if (r !== undefined) return r;
  }
  return null;
}

export class TracoGuardaCorpo3d {
  private readonly snap = new ServicoSnap3D();
  private pontos: Ponto3d[] = [];
  private levelId: Id | null = null;
  private cotaBaseAbs = 0;
  private host: Hospedeiro3d | null = null;
  private segs: SegmentoPrevia3D[] = [];
  private resultado: ResultadoSnap3D | null = null;
  private ponteiro: PointerInfo | null = null;
  private ultimoClique: { xyz: [number, number, number]; t: number } | null = null;
  private ignorarCliqueAte = 0;

  constructor(private readonly dono: DonoGuardaCorpo3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  ativo(): boolean {
    return this.pontos.length > 0;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.pontos = [];
    this.levelId = null;
    this.cotaBaseAbs = 0;
    this.host = null;
    this.segs = [];
    this.resultado = null;
    this.ponteiro = null;
    this.ultimoClique = null;
    this.ignorarCliqueAte = 0;
  }

  /** Esc cancela o caminho em desenho (nada é gravado). */
  encerrar(): void {
    const havia = this.pontos.length > 0;
    this.reiniciar();
    if (havia) this.dono.env.say(this.dono.texto('tl_3d_railing_cancelled'));
  }

  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    const ultimo = this.pontos[this.pontos.length - 1];
    return this.snap.resolver(this.dono.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      ...(ultimo ? { inicio: [ultimo.x, ultimo.y, ultimo.z] as const } : {}),
      lang: this.dono.lang(),
    });
  }

  /** Rótulo do hospedeiro automático. */
  private rotuloHost(h: Hospedeiro3d): string {
    if (h.tipo === 'escada') return this.dono.texto('tl_3d_host_stair');
    if (h.tipo === 'rampa') return this.dono.texto('tl_3d_host_ramp');
    return this.dono.texto('tl_3d_host_edge');
  }

  /** Prévia do caminho: os pontos, a linha até o cursor, a altura do tipo em cada ponto e a linha do topo. */
  private previaCaminho(cursor: Ponto3d, h: number): SegmentoPrevia3D[] {
    const out: SegmentoPrevia3D[] = [];
    const pts = this.pontos;
    for (let i = 1; i < pts.length; i++) {
      out.push({ a: [pts[i - 1]!.x, pts[i - 1]!.y, pts[i - 1]!.z], b: [pts[i]!.x, pts[i]!.y, pts[i]!.z] });
    }
    const tail = pts[pts.length - 1];
    if (tail) out.push({ a: [tail.x, tail.y, tail.z], b: [cursor.x, cursor.y, cursor.z], dashed: true });
    for (const q of pts) out.push({ a: [q.x, q.y, q.z], b: [q.x, q.y, q.z + h] });
    const chain = tail ? [...pts, cursor] : pts;
    for (let i = 1; i < chain.length; i++) {
      out.push({ a: [chain[i - 1]!.x, chain[i - 1]!.y, chain[i - 1]!.z + h], b: [chain[i]!.x, chain[i]!.y, chain[i]!.z + h] });
    }
    return out;
  }

  mover(p: PointerInfo): void {
    this.ponteiro = p;
    const r = this.resolver(p);
    this.resultado = r;
    const cursor: Ponto3d = { x: r.x, y: r.y, z: r.ponto[2] };
    if (this.pontos.length === 0) {
      this.host = hospedeiroNoPonteiro3d(this.dono.env, p);
      if (this.host) {
        const ponto: [number, number, number] = [this.host.ponto[0], this.host.ponto[1], this.host.ponto[2]];
        this.segs = [...r.guias, { a: ponto, b: ponto, point: ponto, label: this.rotuloHost(this.host) }];
        this.dono.env.say(this.rotuloHost(this.host));
        return;
      }
      this.segs = [...r.guias, { a: [cursor.x, cursor.y, cursor.z], b: [cursor.x, cursor.y, cursor.z], point: [cursor.x, cursor.y, cursor.z] }];
      this.dono.env.say(this.dono.texto('tl_3d_railing_hint'));
      return;
    }
    this.host = null;
    const h = this.dono.altura();
    const label = this.dono.texto('tl_3d_railing_height', { h: fmtNumLang(h, 2, this.dono.lang()) });
    this.segs = [
      ...r.guias.filter((s) => !s.point).map((s) => s),
      ...this.previaCaminho(cursor, h),
      { a: [cursor.x, cursor.y, cursor.z], b: [cursor.x, cursor.y, cursor.z], point: [cursor.x, cursor.y, cursor.z], label },
    ];
    this.dono.env.say(this.dono.texto('tl_3d_railing_end'));
  }

  clique(p: PointerInfo): void {
    const agora = Date.now();
    if (this.pontos.length === 0 && agora < this.ignorarCliqueAte) return;
    this.mover(p);
    const r = this.resultado;
    if (!r) return;
    const pt: [number, number, number] = [r.x, r.y, r.ponto[2]];
    const repetido = this.ultimoClique
      && Math.hypot(pt[0] - this.ultimoClique.xyz[0], pt[1] - this.ultimoClique.xyz[1], pt[2] - this.ultimoClique.xyz[2]) < 1e-6
      && agora - this.ultimoClique.t < CLICK_REPEAT_MS;
    if (repetido && this.pontos.length >= 2) {
      this.finish();
      this.ignorarCliqueAte = agora + CLICK_IGNORE_MS;
      return;
    }
    const host = this.host;
    if (this.pontos.length === 0 && host) {
      if (host.tipo === 'laje') {
        const p0 = this.dono.env.project();
        const elem = p0.elements[host.id];
        const levelId = elem && 'levelId' in elem ? (elem as { levelId: Id }).levelId : r.levelId;
        const edge = host.edge;
        if (!edge) return;
        const cotaBase = host.ponto[2] - levelElevation(p0, levelId);
        const g = this.dono.criarManual(
          [{ x: edge[0].x, y: edge[0].y, dz: 0 }, { x: edge[1].x, y: edge[1].y, dz: 0 }],
          levelId, cotaBase, 'borda-laje', host.id,
        );
        if ('error' in g) {
          this.dono.env.say(g.error);
          return;
        }
        this.dono.env.say(this.dono.texto('tl_3d_railing_created', { n: 1 }));
      } else {
        const g = this.dono.criarHospedado(host.id, host.tipo);
        if ('error' in g) {
          this.dono.env.say(g.error);
          return;
        }
        this.dono.env.say(this.dono.texto('tl_3d_railing_created', { n: 1 }));
      }
      this.reiniciar();
      this.ignorarCliqueAte = agora + CLICK_IGNORE_MS;
      return;
    }
    if (this.pontos.length === 0) {
      this.levelId = r.levelId;
      this.cotaBaseAbs = r.ponto[2];
    }
    const tail = this.pontos[this.pontos.length - 1];
    if (tail && dist({ x: tail.x, y: tail.y }, { x: r.x, y: r.y }) < MIN_DIRECTION) return;
    this.pontos.push({ x: r.x, y: r.y, z: r.ponto[2] });
    this.ultimoClique = { xyz: pt, t: agora };
    this.dono.env.say(this.dono.texto('tl_msg_railing_point', { n: this.pontos.length }));
  }

  tecla(tecla: string): boolean {
    if (this.pontos.length === 0) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.mover(this.ponteiro);
    return true;
  }

  tab(): string {
    const msg = this.snap.tab(this.dono.lang());
    if (this.ponteiro) this.mover(this.ponteiro);
    return msg;
  }

  prompt(): string {
    return this.snap.prompt(this.dono.lang());
  }

  /** Comprimento digitado: acrescenta o ponto na direção do cursor. */
  digitou(text: string): boolean {
    const ultimo = this.pontos[this.pontos.length - 1];
    const r = this.resultado;
    if (!ultimo || !r) return false;
    const alvo = this.snap.digitar(this.dono.env, text, [ultimo.x, ultimo.y, ultimo.z], [r.x, r.y, ultimo.z], this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const b: Vec2 = { x: alvo.xyz[0], y: alvo.xyz[1] };
    if (dist({ x: ultimo.x, y: ultimo.y }, b) < MIN_DIRECTION) return false;
    this.pontos.push({ x: b.x, y: b.y, z: ultimo.z });
    this.dono.env.say(this.dono.texto('tl_msg_railing_point', { n: this.pontos.length }));
    return true;
  }

  /** `C` fecha o caminho e Enter conclui. */
  confirmar(): void {
    if (this.pontos.length >= 2) this.finish();
    else this.dono.env.say(this.dono.texto('tl_msg_railing_min'));
  }

  private finish(): void {
    const levelId = this.levelId;
    if (!levelId) return;
    const cotaBase = this.cotaBaseAbs - levelElevation(this.dono.env.project(), levelId);
    const caminho: PontoCaminhoGC[] = this.pontos.map((q) => ({ x: q.x, y: q.y, dz: q.z - this.cotaBaseAbs }));
    const g = this.dono.criarManual(caminho, levelId, cotaBase, 'livre', undefined);
    if ('error' in g) {
      this.dono.env.say(g.error);
      return;
    }
    this.dono.env.say(this.dono.texto('tl_3d_railing_created', { n: this.pontos.length }));
    this.reiniciar();
  }
}
