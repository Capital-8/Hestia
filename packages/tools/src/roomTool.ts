import { dist, pointInPolygon, polygonArea, type Polygon, type Vec2 } from '@hestia/geom';
import { roomRegionAt, type RoomProblem } from '@hestia/engine';
import { formatQuantity, levelElevation, roomsOnLevel, unitsOf, type Id, type ResolvedUnits, type TagField } from '@hestia/model';
import { ToolBase } from './base.ts';
import { interiorPoint, nextRoomNumber, roomDraft } from './roomCreate.ts';
import { nivelDaSuperficie } from './planoTrabalho3d.ts';
import { intersecaoRaioPlano } from './planoTrabalho3d.ts';
import type { PointerInfo, SegmentoPrevia3D } from './types.ts';
import { podeUsarNoPlano } from './visibilidade.ts';

/** Motivo, em português, de o cursor não estar num circuito fechado (`problem` do motor). */
export const ROOM_PROBLEM_TEXT: Record<RoomProblem, string> = {
  fora: 'Fora de circuito fechado: feche o contorno com paredes ou com o Separador de ambiente, depois clique dentro dele.',
  aberto: 'Circuito aberto: há um vão entre as paredes, feche-o para criar o ambiente.',
};

const fmtArea = (u: ResolvedUnits, a: number): string => formatQuantity(u, 'area', a);

/** Intervalo, em ms, em que um segundo clique no mesmo ponto é tratado como o duplo clique do mouse. */
const DUPLO_CLIQUE_MS = 600;

/**
 * Ambiente (Revit: Room). Passe o cursor num circuito fechado de paredes: a região é pré-visualizada com o nome e a
 * área; o clique cria o ambiente no nível ativo (um passo de desfazer). A ferramenta só emite `addRoom`.
 */
export class RoomTool extends ToolBase {
  readonly id = 'room';
  readonly label = 'Ambiente';
  readonly pick3d = true;
  readonly hover3d = true;
  override get hint(): string {
    return this.t('tl_hint_room');
  }
  /** Último clique que criou ambiente (ponto e instante), para reconhecer o duplo clique. */
  private ultimo: { at: Vec2; quando: number } | null = null;
  /** Prévia na vista 3D (onda 2): contorno do recinto no nível e a etiqueta com nome e área. */
  private segs3d: SegmentoPrevia3D[] = [];

  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.segs3d = [];
  }

  protected busy(): boolean {
    return false;
  }

  /** A vista 3D manda raio/cota sob o cursor; a planta, não. */
  private est3d(p: PointerInfo): boolean {
    return p.ray3d !== undefined || p.hit3d !== undefined || p.hitZ !== undefined;
  }

  /** Nível do ambiente no 3D: o da superfície apontada (piso/laje/forro do pavimento); sem superfície, o nível ativo. */
  private nivelDoPonteiro(p: PointerInfo): Id {
    const proj = this.env.project();
    const lista = [...(p.superficies3d ?? [])].sort((a, b) => a.distancia - b.distancia);
    for (const s of lista) {
      if (!podeUsarNoPlano(this.env, s.elementId)) continue;
      const n = nivelDaSuperficie(proj, s.elementId, s.ponto[2]);
      if (n) return n;
    }
    return this.env.levelId();
  }

  /** Ponto do raio no plano horizontal do nível (o mesmo ponto que a planta usaria naquele pavimento). */
  private pontoNoNivel(p: PointerInfo, nivel: Id): Vec2 {
    const elev = levelElevation(this.env.project(), nivel);
    const hit = p.ray3d ? intersecaoRaioPlano(p.ray3d, [0, 0, elev], [0, 0, 1]) : null;
    return hit ? { x: hit[0], y: hit[1] } : p.raw;
  }

  preview3d(): SegmentoPrevia3D[] {
    return this.segs3d;
  }

  override move(p: PointerInfo): void {
    this.raw = p.raw;
    if (this.est3d(p)) {
      this.showAt3d(p);
      return;
    }
    this.showAt(p.raw);
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    if (this.est3d(p)) {
      const nivel = this.nivelDoPonteiro(p);
      this.criar(nivel, this.pontoNoNivel(p, nivel));
      this.segs3d = [];
      return;
    }
    this.criar(this.env.levelId(), p.raw);
  }

  /** Cria o ambiente no nível e no ponto (planta e 3D usam o MESMO caminho). */
  private criar(levelId: Id, at: Vec2): void {
    const project = this.env.project();
    const region = roomRegionAt(project, levelId, at);
    if (!region.polygon) {
      this.items = [{ kind: 'point', at }];
      this.env.say(ROOM_PROBLEM_TEXT[region.problem ?? 'fora']);
      return;
    }
    // Duplo clique: o navegador manda dois cliques no mesmo ponto, e o segundo não cria outro ambiente (um Ctrl+Z desfaz o único).
    const agora = Date.now();
    if (this.ultimo && agora - this.ultimo.quando < DUPLO_CLIQUE_MS && dist(this.ultimo.at, at) <= 4 * this.env.metersPerPixel()) return;
    this.ultimo = { at, quando: agora };
    const polygon = region.polygon;
    const repeated = roomsOnLevel(project, levelId).some((r) => pointInPolygon(r.point, polygon));
    const draft = roomDraft(project, levelId, at);
    const options = this.env.options();
    const room = {
      ...draft,
      name: options.roomName?.trim() || draft.name,
      number: options.roomNumber?.trim() || draft.number,
      heightOffset: options.roomHeightOffset ?? 0,
      ceilingHeight: options.roomCeilingHeight,
      floorFinish: options.roomFloorFinish ?? '',
      wallFinish: options.roomWallFinish ?? '',
      ceilingFinish: options.roomCeilingFinish ?? '',
      // Ambiente novo já nasce com nome e área no rótulo (#42); o ambiente salvo sem campo mantém o padrão antigo (só o nome).
      labelFields: ['name', 'area'] as TagField[],
      ...(options.roomColor ? { color: options.roomColor } : {}),
    };
    this.env.exec({ type: 'addRoom', room });
    this.env.setSelection([room.id]);
    this.env.say(this.t('tl_msg_room_created', {
      number: room.number,
      area: fmtArea(unitsOf(this.env.project()), polygonArea(polygon)),
      warning: repeated ? this.t('tl_msg_room_repeated') : '',
    }));
    this.items = [];
  }

  /** Pré-visualização no 3D: contorno no plano do nível, furos tracejados e etiqueta com nome/área na cota. */
  private showAt3d(p: PointerInfo): void {
    this.segs3d = [];
    const nivel = this.nivelDoPonteiro(p);
    const at = this.pontoNoNivel(p, nivel);
    const region = roomRegionAt(this.env.project(), nivel, at);
    if (!region.polygon) {
      this.segs3d.push({ a: [at.x, at.y, levelElevation(this.env.project(), nivel)], b: [at.x, at.y, levelElevation(this.env.project(), nivel)], point: [at.x, at.y, levelElevation(this.env.project(), nivel)] });
      this.env.say(ROOM_PROBLEM_TEXT[region.problem ?? 'fora']);
      return;
    }
    const z = levelElevation(this.env.project(), nivel);
    this.segs3d.push(...this.anel3d(region.polygon, z));
    const n = nextRoomNumber(this.env.project(), nivel);
    const label = interiorPoint(region.polygon) ?? at;
    this.segs3d.push({ a: [label.x, label.y, z], b: [label.x, label.y, z], point: [label.x, label.y, z], label: `${this.t('tl_tool_room')} ${n} · ${fmtArea(unitsOf(this.env.project()), polygonArea(region.polygon))}` });
    this.env.say(this.t('tl_msg_room_click'));
  }

  /** Contorno externo e furos no plano horizontal do nível (furos tracejados, como na planta). */
  private anel3d(poly: Polygon, z: number): SegmentoPrevia3D[] {
    const out: SegmentoPrevia3D[] = [];
    poly.forEach((ring, i) => {
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k]!;
        const b = ring[(k + 1) % ring.length]!;
        out.push({ a: [a.x, a.y, z], b: [b.x, b.y, z], ...(i > 0 ? { dashed: true } : {}) });
      }
    });
    return out;
  }

  /** Pré-visualização: contorno da região (furos tracejados), nome, número e área; fora de circuito, só o motivo. */
  private showAt(at: Vec2): void {
    this.items = [];
    const region = roomRegionAt(this.env.project(), this.env.levelId(), at);
    if (!region.polygon) {
      this.items.push({ kind: 'point', at });
      this.env.say(ROOM_PROBLEM_TEXT[region.problem ?? 'fora']);
      return;
    }
    this.items.push({ kind: 'polygon', ring: region.polygon[0]! });
    for (const h of region.polygon.slice(1)) this.items.push({ kind: 'polygon', ring: h, dashed: true });
    const n = nextRoomNumber(this.env.project(), this.env.levelId());
    const label = interiorPoint(region.polygon) ?? at;
    this.items.push({ kind: 'label', at: label, text: `Ambiente ${n} · ${fmtArea(unitsOf(this.env.project()), polygonArea(region.polygon))}` });
    this.env.say(this.t('tl_msg_room_click'));
  }
}
