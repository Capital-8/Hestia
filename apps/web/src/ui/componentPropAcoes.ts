import { resolverComponente, type ErroResolucao } from '@hestia/engine';
import {
  ANGULO_ESPELHO_ABERTO_PADRAO,
  ANGULO_PORTA_ABERTA_PADRAO,
  dimensoesTipicasQuadro,
  ehComponenteQuadroPorta,
  isComponent,
  normalizarAngulo,
  parametrosDeMontagemDoQuadro,
  sincronizarInteriorComTamanhoDoQuadro,
  type ChaveAcabamentoInstancia,
  type Component,
  type Familia,
  type Id,
  type MontagemQuadro,
  type Parametro,
  type Project,
  type ProjectStore,
  type Valor,
  valoresDaPortaDoQuadro,
} from '@hestia/model';
import { alinharFrenteEProfundidade } from './viewport/gizmoComponenteOps.ts';
import { garantirMateriaisDoPacoteNoStore } from '../editor/garantirMateriaisPacote.ts';
import { useI18n } from '../editor/i18n.ts';

/*
 * Ações do painel de propriedades de um componente colocado (E8-web-b). Ficam fora do JSX para poderem ser testadas
 * sem DOM: cada edição vira um comando `updateComponent` dentro de UMA transação (um só desfazer).
 */

/** Valor comum aos itens da seleção; `misto` quando algum difere do primeiro. A lista precisa ter ao menos um item. */
export interface Comum<T> {
  valor: T;
  misto: boolean;
}

export function comumDe<T, K>(itens: readonly T[], obter: (t: T) => K): Comum<K> {
  const primeiro = obter(itens[0]!);
  return { valor: primeiro, misto: itens.some((t, i) => i > 0 && obter(t) !== primeiro) };
}

/** Componentes da seleção, ignorando ids que não existem (ou que não são componentes). */
export function componentesDaSelecao(p: Project, ids: readonly Id[]): Component[] {
  return ids.map((id) => p.elements[id]).filter(isComponent);
}

/** Parâmetros que cada instância pode mudar: escopo `instancia` e sem fórmula (o valor vem do tipo ou do padrão). */
export function parametrosDeInstancia(familia: Familia): Parametro[] {
  return familia.parametros.filter((p) => p.escopo === 'instancia' && p.formula === undefined);
}

export function radianosParaGraus(radianos: number): number {
  return (radianos * 180) / Math.PI;
}

export function grausParaRadianos(graus: number): number {
  return normalizarAngulo((graus * Math.PI) / 180);
}

/** Metros (SI) → milímetros inteiros com 3 casas, a unidade em que o texto da família guarda os comprimentos. */
export function metrosParaMilimetros(metros: number): number {
  return Math.round(metros * 1e6) / 1e3;
}

export function milimetrosParaMetros(milimetros: number): number {
  return milimetros / 1000;
}

export type PatchComponente = Partial<Omit<Component, 'id' | 'kind' | 'order'>>;

/** Aplica o mesmo campo a uma ou várias instâncias em uma única transação. */
export function aplicarPatchDeComponente(store: ProjectStore, ids: readonly Id[], patch: PatchComponente, rotulo: string): void {
  if (ids.length === 0) return;
  store.transaction(rotulo, () => {
    for (const id of ids) store.exec({ type: 'updateComponent', id, patch });
  });
}

function chaveDoErro(e: ErroResolucao): string {
  return `${e.onde}\u0000${e.mensagem}`;
}

/** Erros que apareceram na resolução candidata e não existiam na atual. É o que a resolução "recusa". */
export function errosNovos(antes: readonly ErroResolucao[], depois: readonly ErroResolucao[]): ErroResolucao[] {
  const vistos = new Set(antes.map(chaveDoErro));
  const novos = new Map<string, ErroResolucao>();
  for (const e of depois) {
    const chave = chaveDoErro(e);
    if (!vistos.has(chave)) novos.set(chave, e);
  }
  return [...novos.values()];
}

/** Cópia da instância com `values` trocado (mm); `null` remove a sobreposição e volta ao valor do tipo. */
export function comValorDeParametro(c: Component, paramId: string, valor: Valor | null): Component {
  const values = { ...(c.values ?? {}) };
  if (valor === null) delete values[paramId];
  else values[paramId] = valor;
  return { ...c, values: Object.keys(values).length > 0 ? values : undefined };
}

/**
 * Ao trocar o número de módulos DIN ou a montagem do quadro, aplica também L, A, P e posições típicos da tabela de
 * referência, sem apagar dimensões que o usuário já tenha editado para outro valor. Demais parâmetros passam direto.
 */
function comValorDeParametroDoQuadro(p: Project, c: Component, paramId: string, valor: Valor | null): Component {
  const familia = p.componentFamilies?.[c.familyId];
  const base = comValorDeParametro(c, paramId, valor);
  if (!familia || valor === null || (paramId !== 'modulosDIN' && paramId !== 'montagem') || !familia.parametros.some((q) => q.id === 'modulosDIN')) return base;
  const antes = parametrosDeMontagemDoQuadro(p, c);
  const novoDin = paramId === 'modulosDIN' && typeof valor === 'number' ? valor : antes.modulosDIN;
  const novaMontagem: MontagemQuadro = paramId === 'montagem' && typeof valor === 'string' && valor === 'sobrepor' ? 'sobrepor' : paramId === 'montagem' ? 'embutir' : antes.montagem;
  const antigoTip = dimensoesTipicasQuadro(antes.modulosDIN, antes.montagem);
  const novoTip = dimensoesTipicasQuadro(novoDin, novaMontagem);
  const values = { ...(base.values ?? {}) };
  for (const dim of ['L', 'A', 'P'] as const) {
    const explicito = c.values?.[dim];
    const usandoTipico = explicito === undefined || (typeof explicito === 'number' && Math.abs(explicito - antigoTip[dim]) < 1e-6);
    if (usandoTipico) values[dim] = novoTip[dim];
  }
  const posExplicita = c.values?.posicoes;
  if (posExplicita === undefined || (typeof posExplicita === 'number' && posExplicita === antigoTip.posicoes)) values.posicoes = novoTip.posicoes;
  const comTipicos: Component = { ...base, values: Object.keys(values).length > 0 ? values : undefined };
  return sincronizarInteriorComTamanhoDoQuadro(p, c, comTipicos);
}

export type ResultadoDoValor = { ok: true } | { ok: false; erro: string };

/**
 * Grava um parâmetro de instância (em mm) em um ou vários componentes. Antes de gravar, resolve cada candidato e
 * recusa tudo se a mudança criar erro de resolução (valor fora das opções, dimensão ≤ 0, fórmula quebrada...).
 */
export function aplicarValorDeParametro(store: ProjectStore, ids: readonly Id[], paramId: string, valor: Valor | null, session?: object): ResultadoDoValor {
  const p = store.project;
  const candidatos: Array<{ original: Component; candidato: Component }> = [];
  const erros: ErroResolucao[] = [];
  for (const id of ids) {
    const atual = p.elements[id];
    if (atual?.kind !== 'component') continue;
    const candidato = comValorDeParametroDoQuadro(p, atual, paramId, valor);
    erros.push(...errosNovos(resolverComponente(p, atual).erros, resolverComponente(p, candidato).erros));
    candidatos.push({ original: atual, candidato });
  }
  const primeiro = erros[0];
  if (primeiro) return { ok: false, erro: primeiro.mensagem };
  if (candidatos.length > 0) {
    store.transaction('mov_undo_parametro', () => {
      for (const { original, candidato } of candidatos) {
        const patch: PatchComponente = { values: candidato.values };
        if (candidato.trilhosQuadro !== original.trilhosQuadro) patch.trilhosQuadro = candidato.trilhosQuadro;
        if (candidato.barramentosQuadro !== original.barramentosQuadro) patch.barramentosQuadro = candidato.barramentosQuadro;
        store.exec({ type: 'updateComponent', id: candidato.id, patch });
      }
    }, session);
  }
  return { ok: true };
}

/**
 * Alinha a frente e a profundidade dos componentes selecionados em uma única transação:
 * com 2+ selecionados, alinha os demais ao primeiro selecionado; com 1, ao vizinho paralelo mais próximo.
 */
export function aplicarAlinhamentoFrente(store: ProjectStore, ids: readonly Id[]): number {
  const patches = alinharFrenteEProfundidade(store.project, ids);
  if (patches.length === 0) return 0;
  store.transaction('Alinhar frente / profundidade', () => {
    for (const { id, patch } of patches) {
      store.exec({ type: 'updateComponent', id, patch });
    }
  });
  return patches.length;
}

/**
 * Grava ou limpa (`acabamentoId === ''`) uma chave de acabamento 3D (`acabCorpo`, `acabPorta` ou `acabTampo`)
 * em `values` dos componentes selecionados dentro de uma única transação.
 */
export function aplicarAcabamentoComponentes(
  store: ProjectStore,
  ids: readonly Id[],
  chave: ChaveAcabamentoInstancia,
  acabamentoId: string,
): void {
  const candidatos: Component[] = [];
  for (const id of ids) {
    const atual = store.project.elements[id];
    if (!isComponent(atual)) continue;
    candidatos.push(comValorDeParametro(atual, chave, acabamentoId === '' ? null : acabamentoId));
  }
  if (candidatos.length === 0) return;
  const rotulo = acabamentoId === '' ? 'mov_undo_acab_padrao' : 'mov_undo_acab';
  store.transaction(rotulo, () => {
    if (acabamentoId !== '') garantirMateriaisDoPacoteNoStore(store, [acabamentoId], useI18n.getState().lang);
    for (const c of candidatos) store.exec({ type: 'updateComponent', id: c.id, patch: { values: c.values } });
  });
}


function gravarValoresDoQuadro(store: ProjectStore, ids: readonly Id[], mudar: (c: Component) => Record<string, Valor> | null, rotulo: string, session?: object): void {
  const p = store.project;
  const patches: Array<{ id: Id; values: Component['values'] }> = [];
  for (const id of ids) {
    const c = p.elements[id];
    if (!isComponent(c) || !ehComponenteQuadroPorta(p, c)) continue;
    const mudanca = mudar(c);
    if (!mudanca) continue;
    const values = { ...(c.values ?? {}), ...mudanca };
    patches.push({ id, values: Object.keys(values).length > 0 ? values : undefined });
  }
  if (patches.length === 0) return;
  store.transaction(rotulo, () => {
    for (const { id, values } of patches) store.exec({ type: 'updateComponent', id, patch: { values } });
  }, session);
}

/** Abre (90°) ou fecha (0°) a porta do quadro com um clique; entra no desfazer. */
export function alternarPortaDoQuadro(store: ProjectStore, ids: readonly Id[], session?: object): void {
  gravarValoresDoQuadro(store, ids, (c) => {
    const v = valoresDaPortaDoQuadro(store.project, c);
    const aberta = v.anguloPorta > 0 || v.mostrarInterior;
    const resultado: Record<string, Valor> = { anguloPorta: aberta ? 0 : ANGULO_PORTA_ABERTA_PADRAO };
    if (aberta) resultado.mostrarInterior = false;
    return resultado;
  }, 'Abrir/fechar porta do quadro', session);
}

/** Abre (90°) ou fecha (0°) o espelho interno do quadro; entra no desfazer. */
export function alternarEspelhoDoQuadro(store: ProjectStore, ids: readonly Id[], session?: object): void {
  gravarValoresDoQuadro(store, ids, (c) => {
    const v = valoresDaPortaDoQuadro(store.project, c);
    return { anguloEspelho: v.anguloEspelho > 0 ? 0 : ANGULO_ESPELHO_ABERTO_PADRAO };
  }, 'Abrir/fechar espelho do quadro', session);
}

/** Duplo clique no quadro 3D: alterna a porta do componente `id` se ele aceitar os parâmetros da porta. */
export function alternarPortaDoQuadroNoElemento(store: ProjectStore, id: Id): boolean {
  const c = store.project.elements[id];
  if (!isComponent(c) || !ehComponenteQuadroPorta(store.project, c)) return false;
  alternarPortaDoQuadro(store, [id]);
  return true;
}

// Ações do modo Montagem do quadro (ficha elet-quadro-montagem), reexportadas para quem importa as ações do painel.
export * from './quadroMontagemAcoes.ts';
