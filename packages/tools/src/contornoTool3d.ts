import type { SketchDraft, Vec2 } from '@hestia/geom';
import {
  DEFAULT_CEILING_HEIGHT,
  ceilingTypeThickness,
  floorTypeThickness,
  roofTypeThickness,
  slabTypeThickness,
  type Id,
} from '@hestia/model';
import { ToolBase } from './base.ts';
import { TracoContorno3d, type AlvoContorno3d } from './contorno3d.ts';
import type { DictKey } from './i18n.ts';
import { commitPerimeter, type CommitPerimeterOptions } from './perimeterCommit.ts';
import { roofAutoOffset } from './roofGeom.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Ferramentas de contorno na vista 3D (onda 2): piso, laje, forro e telhado desenham direto no 3D em vez de abrir o
 * esboço na planta. Cada uma só declara o alvo; o traço, o plano na cota do elemento e a prévia vêm de `contorno3d`.
 */

const HINTS: Record<AlvoContorno3d, DictKey> = {
  floor: 'tl_hint_floor',
  slab: 'tl_hint_slab',
  ceiling: 'tl_hint_ceiling',
  roof: 'tl_hint_roof',
};

export abstract class ContornoTool3d extends ToolBase {
  readonly pick3d = true;
  readonly hover3d = true;
  protected abstract readonly alvo: AlvoContorno3d;
  /** Rótulo do passo de desfazer. */
  protected abstract readonly undoLabel: string;
  private readonly traco: TracoContorno3d;

  constructor(env: ToolEnv) {
    super(env);
    this.traco = new TracoContorno3d({
      env: this.env,
      lang: () => this.uiLang(),
      texto: (chave, args) => this.t(chave, args),
      alvo: () => this.alvo,
      tipoId: () => this.tipoId(),
      cota: (nivelId) => this.cota(nivelId),
      espessura: () => this.espessuraDoTipo(),
      escolherParedes: () => this.env.options().outlinePickWalls === true,
      inclinacao: () => this.env.options().roofSlope ?? 30,
      beiral: () => this.env.options().roofOverhang ?? 0.5,
      gravar: (draft, nivelId) => this.gravar(draft, nivelId),
      paineisPrevia: (ring, zAbs, fechado, nivelId) => this.paineisPrevia(ring, zAbs, fechado, nivelId),
    });
  }

  override get hint(): string {
    return this.t(HINTS[this.alvo]);
  }

  protected reset(): void {
    this.traco.reiniciar();
  }

  protected busy(): boolean {
    return this.traco.ativo();
  }

  override move(p: PointerInfo): void {
    this.raw = p.raw;
    this.traco.mover(p);
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    this.traco.clique(p);
  }

  override type(text: string): boolean {
    return this.traco.digitou(text);
  }

  override tab(): void {
    this.traco.tab();
  }

  override inputPrompt(): string | null {
    return this.traco.prompt();
  }

  override confirm(): void {
    if (this.traco.ativo()) return;
    super.confirm();
  }

  override cancel(): void {
    if (this.traco.ativo()) {
      this.traco.cancelar();
      return;
    }
    super.cancel();
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último). */
  onKey(tecla: string): boolean {
    return this.traco.tecla(tecla);
  }

  preview3d() {
    return this.traco.previsao();
  }

  /** Hook opcional da prévia dos painéis (a Laje usa para mostrar os painéis divididos no contorno fechado). */
  protected paineisPrevia(_ring: readonly Vec2[], _zAbs: number, _fechado: boolean, _nivelId: Id): SegmentoPrevia3D[] {
    return [];
  }

  /** Tipo ativo da barra (o primeiro do projeto quando a barra não escolheu). */
  private tipoId(): Id {
    const o = this.env.options();
    const p = this.env.project();
    if (this.alvo === 'floor') return o.floorTypeId;
    if (this.alvo === 'slab') return o.slabTypeId;
    if (this.alvo === 'ceiling') return o.ceilingTypeId ?? Object.keys(p.ceilingTypes)[0] ?? '';
    return o.roofTypeId ?? Object.keys(p.roofTypes)[0] ?? '';
  }

  /** Cota do plano de desenho, relativa ao nível (topo do elemento). */
  private cota(nivelId: Id): number {
    const o = this.env.options();
    if (this.alvo === 'floor') return o.floorOffset;
    if (this.alvo === 'slab') return o.slabOffset;
    if (this.alvo === 'ceiling') return o.ceilingOffset ?? DEFAULT_CEILING_HEIGHT;
    return o.roofOffset ?? roofAutoOffset(this.env.project(), nivelId);
  }

  private espessuraDoTipo(): number {
    const p = this.env.project();
    const id = this.tipoId();
    if (this.alvo === 'floor') {
      const t = p.floorTypes[id];
      return t ? floorTypeThickness(t) : 0.05;
    }
    if (this.alvo === 'slab') {
      const t = p.slabTypes[id];
      return t ? slabTypeThickness(t) : 0.12;
    }
    if (this.alvo === 'ceiling') {
      const t = p.ceilingTypes[id];
      return t ? ceilingTypeThickness(t) : 0.03;
    }
    const t = p.roofTypes[id];
    return t ? roofTypeThickness(t) : 0.05;
  }

  protected opcoesDeGravacao(nivelId: Id): CommitPerimeterOptions {
    const o = this.env.options();
    const base = { typeId: this.tipoId(), levelId: nivelId };
    if (this.alvo === 'floor') return { ...base, heightOffset: o.floorOffset, extendToCore: o.floorCore === true };
    if (this.alvo === 'slab') return { ...base, heightOffset: o.slabOffset };
    if (this.alvo === 'ceiling') return { ...base, heightOffset: o.ceilingOffset ?? DEFAULT_CEILING_HEIGHT };
    return { ...base, heightOffset: this.cota(nivelId), slopePct: o.roofSlope ?? 30, overhang: o.roofOverhang ?? 0.5 };
  }

  /** Grava o contorno fechado: um só passo de desfazer, como o Concluir do perímetro da planta. */
  private gravar(draft: SketchDraft, nivelId: Id): { ok: boolean; message: string; id?: Id } {
    const r = commitPerimeter(this.env.project(), draft, this.opcoesDeGravacao(nivelId), this.uiLang());
    if (!r.ok) return { ok: false, message: r.message };
    this.env.transaction(this.undoLabel, () => {
      for (const c of r.commands) this.env.exec(c);
    });
    return { ok: true, message: r.message, id: r.id };
  }
}
