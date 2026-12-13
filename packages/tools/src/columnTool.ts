import { columnPolygon, findColumnType, levelElevation, makeColumn, type Column, type ColumnType, type Id, type Project } from '@hestia/model';
import { ToolBase, makeId } from './base.ts';
import { TracoPilar3d } from './columnTool3d.ts';
import {
  columnAnchorOffset,
  isAnchorNumKey,
  nextBoundaryPreset,
  PRESET_BY_NUMKEY,
  STRUCTURAL_BOUNDARY_CYCLE,
  type StructuralAnchorPreset,
} from './structuralPresets.ts';
import type { PointerInfo } from './types.ts';

export function defaultColumnTypeId(p: Project): Id {
  if (p.columnTypes) {
    const ids = Object.keys(p.columnTypes);
    if (ids.length > 0) return ids[0]!;
  }
  return 'ct_conc_20x40';
}

/**
 * Ferramenta de colocação de pilares estruturais por clique único na planta.
 * O pilar acompanha a rotação definida na barra de opções ou rotaciona a cada toque na barra de Espaço (+90°).
 */
export class ColumnTool extends ToolBase {
  readonly id = 'column';
  readonly label = 'Pilar';
  readonly pick3d = true;
  readonly hover3d = true;

  override get hint(): string {
    return this.t('tl_hint_column');
  }

  private tempRotation = 0;
  private lastPointer: PointerInfo | null = null;

  /** Traço 3D (onda 2): plano de trabalho, snaps e prévia da base comum, com a mesma transação da planta. */
  private readonly t3d = new TracoPilar3d({
    env: this.env,
    lang: () => this.uiLang(),
    texto: (chave, args) => this.t(chave, args),
    tipo: () => this.activeType(),
    rotacao: () => this.effectiveRotation(),
    deslocamento: () => columnAnchorOffset(this.activeType(), this.effectiveRotation(), this.activeAnchor()),
    pilar: (at, rotacao, levelId, zBase) => this.pilarNoNivel(at, rotacao, levelId, zBase),
    gravar: (pilar) => {
      this.env.transaction('Criar pilar', () => this.env.exec({ type: 'addColumn', column: pilar }));
    },
  });

  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.tempRotation = 0;
    this.lastPointer = null;
    this.t3d.reiniciar();
  }

  protected busy(): boolean {
    return false;
  }

  override tab(reverso?: boolean): void {
    const all: readonly StructuralAnchorPreset[] = ['center', ...STRUCTURAL_BOUNDARY_CYCLE];
    const idx = all.indexOf(this.activeAnchor());
    const delta = reverso ? -1 : 1;
    const next = all[(idx + delta + all.length) % all.length]!;
    this.setAnchor(next);
  }

  override space(): void {
    const anchor = this.activeAnchor();
    if (anchor !== 'center') {
      this.setAnchor(nextBoundaryPreset(anchor));
      return;
    }
    this.rotateStep();
  }

  onKey(k: string): boolean {
    if (k === ' ') {
      this.space();
      return true;
    }
    if (isAnchorNumKey(k)) {
      this.setAnchor(PRESET_BY_NUMKEY[k]);
      return true;
    }
    return false;
  }

  private activeAnchor(): StructuralAnchorPreset {
    return this.env.options().columnAnchor ?? 'center';
  }

  private setAnchor(columnAnchor: StructuralAnchorPreset): void {
    if (this.env.setOptions) {
      this.env.setOptions({ columnAnchor });
    } else {
      this.env.options().columnAnchor = columnAnchor;
    }
    if (this.lastPointer) {
      this.move(this.lastPointer);
    }
  }

  private rotateStep(): void {
    this.tempRotation = (this.tempRotation + Math.PI / 2) % (2 * Math.PI);
    if (this.lastPointer) {
      this.move(this.lastPointer);
    }
  }

  private effectiveRotation(): number {
    const base = this.env.options().columnRotation ?? 0;
    return (base + this.tempRotation) % (2 * Math.PI);
  }

  private activeType(): ColumnType {
    const p = this.env.project();
    const typeId = this.env.options().columnTypeId ?? defaultColumnTypeId(p);
    return findColumnType(p, typeId);
  }

  /**
   * Vão do pilar no nível do plano 3D: a base na cota clicada (mais o deslocamento da barra) e o topo no próximo nível
   * acima — ou na altura da barra quando não há nível acima, como a planta faz a partir do nível ativo.
   */
  private spanNoNivel(levelId: Id, zBase: number): { topLevelId: Id | null; baseOffset: number; topOffset: number; height: number } {
    const o = this.env.options();
    const p = this.env.project();
    const baseOffset = zBase + (o.columnBaseOffset ?? 0);
    const topOffset = o.columnTopOffset ?? 0;

    if (o.columnTopLevelId !== undefined) {
      const topLevelId = o.columnTopLevelId;
      return { topLevelId, baseOffset, topOffset: topLevelId ? topOffset : 0, height: o.columnHeight ?? 2.8 };
    }
    if (o.columnDepthMode === 'depth') {
      return { topLevelId: null, baseOffset, topOffset: 0, height: o.columnHeight ?? 2.8 };
    }
    const levels = [...p.levels].sort((a, b) => a.elevation - b.elevation);
    const idx = levels.findIndex((l) => l.id === levelId);
    if (idx >= 0 && idx + 1 < levels.length) {
      const next = levels[idx + 1]!;
      return {
        topLevelId: next.id,
        baseOffset,
        topOffset,
        height: Math.max(0.05, next.elevation + topOffset - (levelElevation(p, levelId) + baseOffset)),
      };
    }
    return { topLevelId: null, baseOffset, topOffset: 0, height: o.columnHeight ?? 2.8 };
  }

  /** Pilar montado no nível do plano 3D (a prévia e o clique usam o mesmo objeto). */
  private pilarNoNivel(at: { x: number; y: number }, rotacao: number, levelId: Id, zBase: number): Column {
    const o = this.env.options();
    const span = this.spanNoNivel(levelId, zBase);
    return {
      ...makeColumn({
        id: makeId('col'),
        typeId: this.activeType().id,
        levelId,
        at,
        rotation: rotacao,
        baseOffset: span.baseOffset,
        topLevelId: span.topLevelId,
        topOffset: span.topOffset,
        height: span.height,
        mark: o.placementMark ?? '',
        comments: o.placementComments ?? '',
      }),
      order: 0,
    };
  }

  /** O ponteiro veio da vista 3D? (a planta e o corte não mandam raio nem cota sob o cursor) */
  private est3d(p: PointerInfo): boolean {
    return p.ray3d !== undefined || p.hitZ !== undefined;
  }

  /** Prévia da ferramenta no 3D (volume do pilar + guias de snap). */
  preview3d() {
    return this.t3d.previsao();
  }

  override move(p: PointerInfo): void {
    this.lastPointer = p;
    if (this.est3d(p)) {
      this.items = [];
      this.t3d.mover(p);
      return;
    }
    const inf = this.snap(p);
    const rot = this.effectiveRotation();
    const type = this.activeType();
    const anchor = this.activeAnchor();
    const off = columnAnchorOffset(type, rot, anchor);
    const at = { x: inf.point.x + off.x, y: inf.point.y + off.y };
    const ring = columnPolygon({ at, rotation: rot }, type);
    this.items = anchor !== 'center'
      ? [{ kind: 'polygon', ring }, { kind: 'point', at: inf.point }]
      : [{ kind: 'polygon', ring }];
    this.env.say(this.hint);
  }

  override click(p: PointerInfo): void {
    this.lastPointer = p;
    if (this.est3d(p)) {
      this.items = [];
      this.t3d.clique(p);
      return;
    }
    const inf = this.snap(p);
    const o = this.env.options();
    const span = this.spanNoNivel(this.env.levelId(), 0);
    const type = this.activeType();
    const rot = this.effectiveRotation();
    const off = columnAnchorOffset(type, rot, this.activeAnchor());
    const at = { x: inf.point.x + off.x, y: inf.point.y + off.y };

    const column = makeColumn({
      id: makeId('col'),
      typeId: type.id,
      levelId: this.env.levelId(),
      at,
      rotation: rot,
      baseOffset: span.baseOffset,
      topLevelId: span.topLevelId,
      topOffset: span.topOffset,
      height: span.height,
      mark: o.placementMark ?? '',
      comments: o.placementComments ?? '',
    });

    this.env.transaction('Criar pilar', () => {
      this.env.exec({ type: 'addColumn', column });
    });

    this.env.say(this.hint);
  }
}
