import { caixaDoComponente, resolverComponente } from '@hestia/engine';
import {
  ambientePlaca,
  dadosPlacaDesenho,
  desenharChamadaPreventivo,
  desenharPlacaPlanta,
  ehFamiliaPlacaParametrica,
  ehFamiliaPreventivoComChamada,
  itensLegendaPreventivo,
  type Component,
  type Id,
  type Project,
  type ProjectStore,
} from '@hestia/model';

/*
 * Chamada numerada arrastável dos itens do preventivo na planta: acha o círculo da chamada sob o ponteiro e grava a
 * nova posição em `chamadaPlaca` numa transação de desfazer (com sessão, o arrasto inteiro é um passo só). O número é o
 * mesmo da legenda única e das placas.
 */

export interface ChamadaNaPlanta {
  componenteId: Id;
  numero: number;
  centro: [number, number];
}

function ancoraDoComponente(p: Project, c: Component): [number, number] {
  const res = resolverComponente(p, c);
  const caixa = caixaDoComponente(p, c, res);
  return caixa ? [(caixa.min[0] + caixa.max[0]) / 2, (caixa.min[1] + caixa.max[1]) / 2] : [c.x, c.y];
}

/** Posição atual (centro) da chamada de um componente do preventivo, com o mesmo cálculo da planta. */
export function centroDaChamadaNaPlanta(p: Project, c: Component, numero: number, escala: number): [number, number] | null {
  const familia = p.componentFamilies?.[c.familyId];
  if (ehFamiliaPlacaParametrica(familia)) {
    const dados = dadosPlacaDesenho(familia!, ambientePlaca(familia!, c.typeId, c.values), p.lang ?? 'pt');
    if (!dados) return null;
    return desenharPlacaPlanta(c, dados, { escala, numero, lang: p.lang ?? 'pt' }).chamada.centro;
  }
  if (!ehFamiliaPreventivoComChamada(c.familyId)) return null;
  return desenharChamadaPreventivo(c, { ancora: ancoraDoComponente(p, c), escala, numero }).centro;
}

/** Cache por projeto imutável, nível e escala: o clique e o redesenho não refazem a lista inteira. */
const CACHE_CHAMADAS = new WeakMap<Project, Map<string, ChamadaNaPlanta[]>>();

function chamadasBaseNaPlanta(p: Project, levelId: Id, escala: number): ChamadaNaPlanta[] {
  const chave = `${levelId}|${escala}`;
  let porChave = CACHE_CHAMADAS.get(p);
  if (!porChave) {
    porChave = new Map();
    CACHE_CHAMADAS.set(p, porChave);
  }
  const guardada = porChave.get(chave);
  if (guardada) return guardada;
  const itens = itensLegendaPreventivo(p, { levelId, lang: p.lang ?? 'pt' });
  const numeroPorComponente = new Map<Id, number>();
  for (const item of itens) for (const id of item.componentes) numeroPorComponente.set(id, item.numero);
  const componentes = Object.values(p.elements)
    .filter((e): e is Component => e.kind === 'component' && e.levelId === levelId)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: ChamadaNaPlanta[] = [];
  for (const c of componentes) {
    const numero = numeroPorComponente.get(c.id);
    if (numero === undefined) continue;
    const familia = p.componentFamilies?.[c.familyId];
    if (!ehFamiliaPlacaParametrica(familia) && !ehFamiliaPreventivoComChamada(c.familyId)) continue;
    const centro = centroDaChamadaNaPlanta(p, c, numero, escala);
    if (centro) out.push({ componenteId: c.id, numero, centro });
  }
  porChave.set(chave, out);
  return out;
}

/** Chamadas do nível, com o número único da legenda; ordenadas por criação/id. */
export function chamadasPreventivoNaPlanta(p: Project, levelId: Id, escala: number, hidden?: ReadonlySet<Id>): ChamadaNaPlanta[] {
  const todas = chamadasBaseNaPlanta(p, levelId, escala);
  return hidden && hidden.size > 0 ? todas.filter((x) => !hidden.has(x.componenteId)) : todas;
}

/** Componente da chamada sob o ponto (m, no plano do nível) dentro da tolerância; `null` quando nenhuma. */
export function pickChamadaPreventivo(p: Project, levelId: Id, ponto: { x: number; y: number }, toleranciaM: number, escala: number, hidden?: ReadonlySet<Id>): Id | null {
  let melhor: Id | null = null;
  let menor = toleranciaM;
  for (const chamada of chamadasPreventivoNaPlanta(p, levelId, escala, hidden)) {
    const d = Math.hypot(chamada.centro[0] - ponto.x, chamada.centro[1] - ponto.y);
    if (d <= menor) {
      menor = d;
      melhor = chamada.componenteId;
    }
  }
  return melhor;
}

/** Move a chamada do componente (m, no plano do nível) numa transação; `sessao` reaproveita o passo de desfazer do arrasto. */
export function moverChamadaPreventivo(store: ProjectStore, id: Id, at: { x: number; y: number }, sessao?: object): boolean {
  const alvo = store.project.elements[id];
  if (!alvo || alvo.kind !== 'component' || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return false;
  const familia = store.project.componentFamilies?.[alvo.familyId];
  if (!ehFamiliaPlacaParametrica(familia) && !ehFamiliaPreventivoComChamada(alvo.familyId)) return false;
  store.transaction('Chamada: mover', () => {
    store.exec({ type: 'updateComponent', id, patch: { chamadaPlaca: { x: at.x, y: at.y } } });
  }, sessao);
  return true;
}
