import { levelElevation, findPileType, makePile, pilePolygon, pileTypeMap, type Id, type Pile, type PileType, type Project } from '@hestia/model';
import { ToolBase, makeId } from './base.ts';
import { ServicoSnap3D } from './servicoSnap3d.ts';
import { volumeDaEstrutura } from './estrutura3d.ts';
import type { PointerInfo, SegmentoPrevia3D } from './types.ts';

export function defaultPileTypeId(p: Project): Id {
  const map = pileTypeMap(p);
  return Object.keys(map)[0] ?? 'pt_conc_30';
}

/** Ferramenta de colocação de estaca isolada: clique único na planta ou no 3D (topo no nível, fuste abaixo). */
export class PileTool extends ToolBase {
  readonly id = 'pile';
  readonly label = 'Estaca';
  readonly pick3d = true;
  readonly hover3d = true;

  override get hint(): string {
    return this.t('tl_hint_pile');
  }

  private readonly snap3d = new ServicoSnap3D();
  private segs3d: SegmentoPrevia3D[] = [];
  private atual3d: Pile | null = null;

  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.snap3d.reiniciar();
    this.segs3d = [];
    this.atual3d = null;
  }

  protected busy(): boolean {
    return false;
  }

  private activeType(): PileType {
    const p = this.env.project();
    const typeId = this.env.options().pileTypeId ?? defaultPileTypeId(p);
    return findPileType(p, typeId);
  }

  private length(): number {
    const v = this.env.options().pileLengthM ?? 4;
    return Number.isFinite(v) && v > 0 ? v : 4;
  }

  private est3d(p: PointerInfo): boolean {
    return p.ray3d !== undefined || p.hitZ !== undefined;
  }

  private pileAt(at: { x: number; y: number }, levelId: Id, topOffset: number): Pile {
    const o = this.env.options();
    return {
      ...makePile({
        id: makeId('pe'),
        typeId: this.activeType().id,
        levelId,
        at,
        rotation: o.pileRotation ?? 0,
        length: this.length(),
        topOffset,
        mark: o.placementMark ?? '',
        comments: o.placementComments ?? '',
      }),
      order: 0,
    };
  }

  preview3d(): SegmentoPrevia3D[] {
    return this.segs3d;
  }

  override move(p: PointerInfo): void {
    if (this.est3d(p)) {
      this.items = [];
      this.mover3d(p);
      return;
    }
    this.segs3d = [];
    this.atual3d = null;
    const inf = this.snap(p);
    const ring = pilePolygon({ at: inf.point }, this.activeType());
    this.items = [{ kind: 'polygon', ring }, { kind: 'point', at: inf.point }];
    this.env.say(this.hint);
  }

  private mover3d(p: PointerInfo): void {
    const o = this.env.options();
    const r = this.snap3d.resolver(this.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      lang: this.uiLang(),
    });
    const proj = this.env.project();
    const at = { x: r.x, y: r.y };
    const topOffset = r.ponto[2] - levelElevation(proj, r.levelId);
    const pile = this.pileAt(at, r.levelId, Math.round(topOffset * 1000) / 1000);
    this.atual3d = pile;
    const type = this.activeType();
    const z1 = levelElevation(proj, pile.levelId) + (pile.topOffset ?? 0);
    const z0 = z1 - pile.length;
    const ring = pilePolygon(pile, type);
    const topo: [number, number, number] = [at.x, at.y, z1];
    this.segs3d = [
      ...r.guias.filter((s) => !s.point),
      { a: topo, b: topo, point: topo },
      ...volumeDaEstrutura(ring, z0, z1),
    ];
    this.env.say(this.hint);
  }

  override click(p: PointerInfo): void {
    if (this.est3d(p)) {
      this.mover3d(p);
      const pile = this.atual3d;
      if (!pile) return;
      this.atual3d = null;
      this.segs3d = [];
      this.env.transaction('Criar estaca', () => {
        this.env.exec({ type: 'addPile', pile });
      });
      this.env.say(this.hint);
      return;
    }
    const inf = this.snap(p);
    const o = this.env.options();
    const levelId = this.env.levelId();
    const pile = this.pileAt(inf.point, levelId, o.pileTopOffset ?? 0);
    this.env.transaction('Criar estaca', () => {
      this.env.exec({ type: 'addPile', pile });
    });
    this.env.say(this.hint);
  }
}
