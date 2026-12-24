import {
  apresentacaoDaCategoria,
  categoriaDoElemento,
  categoriasPorDisciplina,
  disciplineOfElement,
  ehCategoriaDeArquitetura,
  familiaComSimboloDePlanta,
  familiaDaBiblioteca,
  isComponent,
  tomDaCategoria,
  type Apresentacao,
  type Discipline,
  type GraphicsCategory,
  type Id,
  type PlanView,
  type Project,
  type ResolvedPlan,
} from '@hestia/model';

/**
 * Apresentação da disciplina de trabalho por categoria, como a tela a calcula (`apresentacoesPorCategoria`, em
 * `apps/web/src/editor/viewVisibility.ts`). Fica no render porque a prancha, o PDF e o DXF também precisam da mesma
 * regra: sem disciplina (`null`/`'todas'`), nada vira referência e o mapa sai vazio.
 */
export function apresentacoesDaDisciplinaNoDesenho(
  p: Pick<Project, 'disciplineProfiles' | 'categoryDiscipline' | 'disciplines'>,
  trabalho: Discipline | 'todas' | null,
  plano?: Pick<PlanView, 'discipline' | 'tones'>,
): Partial<Record<GraphicsCategory, Apresentacao>> {
  const out: Partial<Record<GraphicsCategory, Apresentacao>> = {};
  if (trabalho === null || trabalho === 'todas') return out;
  // A exceção de tom da própria vista continua valendo dentro de `apresentacaoDaCategoria`.
  const vista = plano?.discipline ? plano : { discipline: trabalho };
  for (const grupo of categoriasPorDisciplina()) {
    for (const categoria of grupo.categorias) out[categoria] = apresentacaoDaCategoria(p, vista, categoria);
  }
  return out;
}

/** Tons efetivos de uma disciplina no desenho: ocultos e meio-tom por elemento e apresentação por categoria. */
export interface TonsDaDisciplinaNoDesenho {
  hidden: ReadonlySet<Id>;
  halftone: ReadonlySet<Id>;
  apresentacoes: Partial<Record<GraphicsCategory, Apresentacao>>;
}

/**
 * Mesma regra de `tonsDaPlanta` (tela): o tom é resolvido por elemento (com a disciplina do próprio elemento) e a
 * apresentação por categoria. Elementos `geral` nunca recebem tom. Serve à planta, à planta de área e ao DXF da planta;
 * o corte/elevação usa só `apresentacoesDaDisciplinaNoDesenho`, porque o desenho dele é por categoria.
 */
export function tonsDaDisciplinaNoDesenho(
  p: Pick<Project, 'elements' | 'componentFamilies' | 'disciplineProfiles' | 'categoryDiscipline' | 'disciplines'>,
  trabalho: Discipline,
  plano?: Pick<ResolvedPlan, 'discipline' | 'tones'>,
): TonsDaDisciplinaNoDesenho {
  const planoDeTrabalho = { discipline: trabalho, tones: plano?.tones ?? {} };
  const apresentacoes = apresentacoesDaDisciplinaNoDesenho(p, planoDeTrabalho.discipline, planoDeTrabalho);
  const hidden = new Set<Id>();
  const halftone = new Set<Id>();
  const arquitetura = trabalho === 'arquitetura';
  const loucaComSimbolo = new Map<string, boolean>();
  for (const e of Object.values(p.elements)) {
    const categoria = categoriaDoElemento(e, p);
    if (categoria === null) continue;
    const disciplina = disciplineOfElement(e, p);
    if (disciplina === 'geral') continue;
    const tom = tomDaCategoria(p, planoDeTrabalho, categoria, disciplina);
    if (tom === 'hidden') hidden.add(e.id);
    else if (tom === 'halftone') {
      if (arquitetura && isComponent(e)) {
        let dispensa = loucaComSimbolo.get(e.familyId);
        if (dispensa === undefined) {
          const familia = p.componentFamilies?.[e.familyId] ?? familiaDaBiblioteca(e.familyId);
          dispensa = ehCategoriaDeArquitetura(familia?.categoria) && familiaComSimboloDePlanta(familia);
          loucaComSimbolo.set(e.familyId, dispensa);
        }
        if (dispensa) continue;
      }
      halftone.add(e.id);
    }
  }
  return { hidden, halftone, apresentacoes };
}
