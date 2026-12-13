import { cross, dist, norm, sub, type Vec2 } from '@hestia/geom';
import type { Wall } from '@hestia/model';
import type { DictKey, Lang } from './i18n.ts';
import type { PointerInfo, PreviewItem, ToolEnv } from './types.ts';
import { arcCenterEnds, arcTangent } from './sketchShapesArc.ts';
import { circleSegments, ellipseSegments, polygonSegments, splineSegments, type WallSegment } from './wallShapes.ts';

/*
 * Formas da ferramenta Parede desenhadas por pontos (polígono, círculo, elipse, spline, arco pelo centro/tangente).
 * Saiu de `wallTool.ts` (limite de linhas) sem mudança de comportamento: o traço reto/arco/retângulo continua no host.
 */

export type PointShape = 'polygon' | 'circle' | 'ellipse' | 'spline' | 'arc-center' | 'arc-tangent';

/** O que a ferramenta Parede empresta às formas por pontos (o traço reto continua no host). */
export interface DonoFormasParede {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Captura/inferência da planta, com o mesmo caminho do traço reto. */
  snap(p: PointerInfo, extra?: { from?: Vec2 }): { point: Vec2 };
  band(): { thickness: number; sMid: number };
  parede(a: Vec2, b: Vec2, sag: number): Omit<Wall, 'order'>;
  /** Cria a forma inteira numa transação; false se recusada (nada é criado e a forma continua valendo). */
  criarForma(rotulo: string, paredes: Omit<Wall, 'order'>[]): boolean;
  /** Zera o estado da ferramenta (a forma terminou ou foi cancelada). */
  reiniciar(): void;
  /** Publica a prévia da forma na vista. */
  preview(items: PreviewItem[]): void;
}

export class FormasParedeTool {
  /** Centro/pontos já clicados. */
  private pts: Vec2[] = [];

  constructor(private readonly dono: DonoFormasParede) {}

  reiniciar(): void {
    this.pts = [];
  }

  /** Já há pontos clicados (a forma está em andamento). */
  emAndamento(): boolean {
    return this.pts.length > 0;
  }

  /** Modo de forma por pontos ativo, ou null (reta, arco e retângulo têm caminho próprio). */
  ativa(): boolean {
    return this.shape() !== null;
  }

  private shape(): PointShape | null {
    const s = this.dono.env.options().wallShape;
    return s === 'polygon' || s === 'circle' || s === 'ellipse' || s === 'spline' || s === 'arc-center' || s === 'arc-tangent' ? s : null;
  }

  /** Segmentos da forma com o cursor em `c` (null: ainda faltam pontos). `closeSpline`: o cursor fecha a spline. */
  private segments(c: Vec2): WallSegment[] | null {
    const o = this.dono.env.options();
    const tol = o.wallFitTol ?? 0.005;
    const k = this.shape();
    const p0 = this.pts[0];
    if (!k || !p0) return null;
    if (k === 'arc-center' || k === 'arc-tangent') {
      const p1 = this.pts[1];
      // Antes do segundo ponto não há arco; a prévia fica só com os pontos (raio / tangente).
      if (!p1) return null;
      const segs = k === 'arc-center'
        // Percurso para o lado do cursor em relação ao raio inicial (arco de até 180°).
        ? arcCenterEnds(p0, p1, c, cross(sub(p1, p0), sub(c, p0)) > 0)
        : arcTangent(p0, sub(p1, p0), c);
      return segs.map((s) => ({ a: s.a, b: s.b, sag: s.sag ?? 0 }));
    }
    if (k === 'polygon') return polygonSegments(p0, c, o.wallPolygonSides ?? 6, o.wallPolygonCircumscribed ?? false);
    if (k === 'circle') return circleSegments(p0, dist(p0, c), Math.atan2(c.y - p0.y, c.x - p0.x));
    if (k === 'ellipse') {
      const p1 = this.pts[1];
      // Segundo ponto: semieixo e rotação. Antes dele, a prévia é o círculo pelo cursor.
      if (!p1) return circleSegments(p0, dist(p0, c), Math.atan2(c.y - p0.y, c.x - p0.x));
      const rx = dist(p0, p1);
      const u = norm(sub(p1, p0));
      const ry = Math.abs((c.x - p0.x) * -u.y + (c.y - p0.y) * u.x);
      return ellipseSegments(p0, rx, ry, Math.atan2(u.y, u.x), tol);
    }
    const closed = this.pts.length >= 3 && this.splineCloses(c);
    const pts = closed || dist(this.pts[this.pts.length - 1]!, c) < 1e-6 ? this.pts : [...this.pts, c];
    return splineSegments(pts, closed, tol, undefined);
  }

  private splineCloses(c: Vec2): boolean {
    return this.pts.length >= 3 && dist(c, this.pts[0]!) < Math.max(0.02, this.dono.env.metersPerPixel() * 8);
  }

  move(p: PointerInfo): void {
    const { env } = this.dono;
    const ultimo = this.pts[this.pts.length - 1];
    const inf = this.dono.snap(p, ultimo ? { from: ultimo } : {});
    const items: PreviewItem[] = [];
    if (this.pts.length === 0) {
      items.push({ kind: 'point', at: inf.point });
      env.say(this.shape() === 'arc-center' ? this.dono.texto('tl_msg_arc_center_c') : this.dono.texto('tl_hint_wall'));
      this.dono.preview(items);
      return;
    }
    const segs = this.segments(inf.point);
    const { thickness, sMid } = this.dono.band();
    const arcK = this.shape();
    if ((arcK === 'arc-center' || arcK === 'arc-tangent') && this.pts.length === 1) {
      // Segundo ponto ainda por clicar: mostra o raio (centro→cursor) ou a direção da tangente (início→cursor).
      items.push({ kind: 'point', at: this.pts[0]! }, { kind: 'wallBand', a: this.pts[0]!, b: inf.point, thickness, sMid });
      env.say(arcK === 'arc-center' ? this.dono.texto('tl_msg_arc_center_s') : this.dono.texto('tl_msg_arc_tan_t'));
      this.dono.preview(items);
      return;
    }
    for (const s of segs ?? []) items.push({ kind: 'wallBand', a: s.a, b: s.b, thickness, sMid, sag: s.sag });
    env.say(
      arcK === 'arc-center' ? this.dono.texto('tl_msg_arc_center_e')
        : arcK === 'arc-tangent' ? this.dono.texto('tl_msg_arc_tan_e')
        : arcK === 'spline' ? this.dono.texto('tl_msg_shape_spline')
        : arcK === 'ellipse' ? (this.pts.length === 1 ? this.dono.texto('tl_msg_shape_axis_tip') : this.dono.texto('tl_msg_shape_axis_second'))
        : this.dono.texto('tl_msg_shape_radius'),
    );
    this.dono.preview(items);
  }

  click(p: PointerInfo): void {
    const ultimo = this.pts[this.pts.length - 1];
    const inf = this.dono.snap(p, ultimo ? { from: ultimo } : {});
    const c = inf.point;
    const k = this.shape()!;
    const last = this.pts[this.pts.length - 1];
    if (!last) {
      this.pts = [c];
      return;
    }
    if (k === 'spline') {
      if (this.splineCloses(c)) return this.commit(c);
      if (dist(last, c) < 0.02) return;
      this.pts = [...this.pts, c];
      return;
    }
    if ((k === 'arc-center' || k === 'arc-tangent' || k === 'ellipse') && this.pts.length === 1) {
      if (dist(last, c) < 0.02) return;
      this.pts = [last, c];
      return;
    }
    this.commit(c);
  }

  /** Cria todas as paredes da forma em UMA transação (um desfazer). Qualquer lado sobreposto ou curto recusa a forma inteira. */
  private commit(c: Vec2): void {
    const segs = this.segments(c);
    if (!segs || segs.length === 0 || segs.some((s) => dist(s.a, s.b) < 0.01)) {
      this.dono.env.say(this.dono.texto('tl_msg_shape_invalid'));
      return;
    }
    const k = this.shape()!;
    const desfazer: Record<PointShape, DictKey> = {
      'arc-center': 'tl_undo_wall_arc_center', 'arc-tangent': 'tl_undo_wall_arc_tangent', polygon: 'tl_undo_wall_polygon',
      circle: 'tl_undo_wall_circle', ellipse: 'tl_undo_wall_ellipse', spline: 'tl_undo_wall_spline',
    };
    const paredes = segs.map((s) => this.dono.parede(s.a, s.b, s.sag));
    this.dono.criarForma(this.dono.texto(desfazer[k]), paredes);
  }

  /** Enter na spline: termina aberta, se já há pontos suficientes. Devolve true quando tratou a tecla. */
  confirmar(): boolean {
    if (this.shape() !== 'spline' || this.pts.length < 2) return false;
    this.commit(this.pts[this.pts.length - 1]!);
    return true;
  }
}
