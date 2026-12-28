import { annotationIdsIn, type Id, type SectionAnnotations } from '@hestia/model';
import { ToolBase, viewPlanId } from './base.ts';
import { avisaGuardaCorpoHospedado, guardaCorposBloqueados } from './guardaCorpoEdicao.ts';
import { selectedGrids } from './gridGeom.ts';
import { selectedMovables, selectedOpenings, selectedViews } from './edit.ts';
import { membrosMep } from './mepTransformTools.ts';

/** Quantas anotações móveis da vista de corte/elevação estão na seleção (o Mover/Copiar trata as da vista). */
function anotacoesDaVistaNaSelecao(a: SectionAnnotations, selection: readonly Id[]): number {
  const want = new Set(selection);
  let n = 0;
  for (const list of [a.dimensions, a.texts, a.detailLines, a.detailRegions, a.tags]) {
    for (const x of list) if (want.has(x.id)) n += 1;
  }
  return n;
}

/** Base das ferramentas que exigem seleção prévia. */
export abstract class SelectionTool extends ToolBase {
  /** Paredes e pisos selecionados: entram em mover, copiar, girar, espelhar e matriz. */
  protected movables(): Id[] {
    return selectedMovables(this.env.project(), this.env.selection());
  }
  protected openings(): Id[] {
    return selectedOpenings(this.env.project(), this.env.selection());
  }
  /** Vistas de corte/elevação selecionadas: marcas de anotação também movem, copiam, giram e espelham. */
  protected views(): Id[] {
    return selectedViews(this.env.project(), this.env.selection());
  }
  protected hasSelection(): boolean {
    const sec = this.env.section?.();
    const anotacoes = sec
      ? anotacoesDaVistaNaSelecao(sec.annotations(), this.env.selection())
      : annotationIdsIn(this.env.project(), this.env.levelId(), this.env.selection(), viewPlanId(this.env)).length;
    return membrosMep(this.env).length > 0 || this.movables().length + this.openings().length + this.views().length + anotacoes + selectedGrids(this.env.project(), this.env.selection()).length > 0;
  }
  override start(): void {
    this.reset();
    if (!this.hasSelection()) {
      // Sair para Selecionar põe a dica dela na barra: o aviso vem depois, para não ser apagado.
      this.env.done();
      if (guardaCorposBloqueados(this.env.project(), this.env.selection()).length) avisaGuardaCorpoHospedado(this.env);
      else this.env.say(`${this.label}: selecione elementos antes (Selecionar) e escolha a ferramenta de novo.`);
      return;
    }
    this.env.say(this.hint);
  }
}
