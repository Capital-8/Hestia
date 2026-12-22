import { montarArvoreSistemas, type NoArvore } from '@hestia/engine';
import { disciplineOfElement, type Component, type Project } from '@hestia/model';
import type { Espessura, PlanTheme, StrokeOp } from './types.ts';

/** Tema das redes: o traço sai na tinta cheia, e não no cinza dos móveis, para não sumir na folha impressa. */
const TEMA_DAS_REDES = new WeakMap<PlanTheme, PlanTheme>();
export function temaDasRedes(theme: PlanTheme): PlanTheme {
  let t = TEMA_DAS_REDES.get(theme);
  if (!t) {
    t = { ...theme, inkSoft: theme.ink };
    TEMA_DAS_REDES.set(theme, t);
  }
  return t;
}

/** Peça de instalação (tubo, duto, eletroduto, conexão, aparelho de rede). A louça segue como mobiliário, em cinza. */
export function ehDeInstalacao(p: Project, c: Component): boolean {
  if (p.componentFamilies?.[c.familyId]?.categoria === 'loucas') return false;
  const d = disciplineOfElement(c, p);
  return d === 'hidrossanitario' || d === 'eletrico' || d === 'hvac';
}

/** Linha própria das instalações na tabela de penas (espessura e cor); símbolo com peso definido na família mantém o dele. */
export function aplicarPenaDasRedes(strokes: StrokeOp[], inicio: number, pena: Espessura & { color?: string }): void {
  for (let i = inicio; i < strokes.length; i++) {
    const s = strokes[i]!;
    if (!s.papel && s.widthPx <= 1.2) strokes[i] = { ...s, ...pena };
  }
}

/** Nome do sistema de cada elemento (árvore de sistemas, F7); o primeiro sistema que o contém vale. */
export function sistemaPorElemento(p: Project): Map<string, string> {
  const out = new Map<string, string>();
  const percorre = (no: NoArvore): void => {
    if (no.tipo === 'sistema') for (const id of no.ids) if (!out.has(id)) out.set(id, no.rotulo);
    for (const f of no.filhos) percorre(f);
  };
  for (const raiz of montarArvoreSistemas(p).raizes) percorre(raiz);
  return out;
}
