import { combinacoesPlaca, ehFamiliaPlacaDePlanta, projectSheets, sheetOf, type Id, type Lang, type Project, type ProjectStore, type Sheet } from '@hestia/model';
import { t, useI18n } from './i18n.ts';
import { addViewsAction, planViewsInsertion } from './sheetInsert.ts';
import { newSheet } from './sheetActions.ts';
import { useUi } from './state.ts';

/*
 * Legenda numerada das placas de sinalização na prancha (mesmo número da chamada na planta). A legenda da vista já existe
 * (`mepLegend`); aqui só se coloca numa prancha, pela interface: botão "Legenda de placas" do painel Incêndio e nó "Legendas" do
 * navegador. Nada é recalculado fora do clique.
 */

export interface ResultadoLegendaPlacas {
  sheetId: Id;
  nome: string;
  jaExistia: boolean;
}

const CACHE_NIVEIS_COM_PLACAS = new Map<string, { fontes: readonly unknown[]; valor: Array<{ levelId: Id; nome: string; quantidade: number }> }>();

function mesmasFontesPlacas(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Níveis do projeto que têm placas de sinalização (uma legenda possível por nível), numa só passada pelos elementos. */
export function niveisComPlacas(p: Project): Array<{ levelId: Id; nome: string; quantidade: number }> {
  const familias = p.componentFamilies;
  if (!familias || !Object.values(familias).some((f) => ehFamiliaPlacaDePlanta(f))) return [];
  const fontes: unknown[] = [];
  for (const k of Object.keys(p).sort()) {
    if (k === 'elements' || k === 'name' || k === 'thumbnail' || k === 'nextOrder') continue;
    fontes.push((p as unknown as Record<string, unknown>)[k]);
  }
  const placas: Array<{ id: Id; levelId: Id }> = [];
  for (const id of Object.keys(p.elements)) {
    const e = p.elements[id];
    if (e?.kind === 'component' && ehFamiliaPlacaDePlanta(familias[e.familyId])) placas.push(e);
  }
  fontes.push(...placas);
  const guardado = CACHE_NIVEIS_COM_PLACAS.get('*');
  if (guardado && mesmasFontesPlacas(guardado.fontes, fontes)) return guardado.valor;
  const porNivel = new Map<Id, number>();
  for (const e of placas) porNivel.set(e.levelId, (porNivel.get(e.levelId) ?? 0) + 1);
  const valor = p.levels.filter((l) => porNivel.has(l.id)).map((l) => ({ levelId: l.id, nome: l.name, quantidade: porNivel.get(l.id)! }));
  CACHE_NIVEIS_COM_PLACAS.set('*', { fontes, valor });
  return valor;
}

export const nomeDaPranchaNaLegenda = (s: Pick<Sheet, 'number' | 'name'>): string => [s.number, s.name].filter((x) => x !== '').join(' · ');

const temLegendaNoNivel = (s: Sheet, levelId: Id): boolean => s.viewports.some((v) => v.view.kind === 'mepLegend' && v.view.levelId === levelId);

/** Prancha de destino: a informada, a aberta, uma que já tem a planta do nível, a primeira ou uma nova (ainda não gravada). */
function pranchaDeDestino(store: ProjectStore, levelId: Id, sheetId?: Id | null): { id: Id; nova?: Sheet } {
  const p = store.project;
  if (sheetId && sheetOf(p, sheetId)) return { id: sheetId };
  const ui = useUi.getState();
  if (ui.view === 'sheet' && ui.sheetId && sheetOf(p, ui.sheetId)) return { id: ui.sheetId };
  const pranchas = projectSheets(p);
  const comPlanta = pranchas.find((s) => s.viewports.some((v) => v.view.kind === 'plan' && v.view.levelId === levelId));
  if (comPlanta) return { id: comPlanta.id };
  if (pranchas[0]) return { id: pranchas[0].id };
  const nova = newSheet(p);
  return { id: nova.id, nova };
}

/** Coloca a legenda de placas do nível na prancha (num passo de desfazer). `null` quando o nível não tem placas. */
export function inserirLegendaDePlacas(store: ProjectStore, levelId: Id, sheetId?: Id | null): ResultadoLegendaPlacas | null {
  if (combinacoesPlaca(store.project, { levelId }).length === 0) return null;
  const destino = pranchaDeDestino(store, levelId, sheetId);
  const alvo = destino.id;
  const antes = sheetOf(store.project, alvo);
  if (antes && temLegendaNoNivel(antes, levelId)) return { sheetId: alvo, nome: nomeDaPranchaNaLegenda(antes), jaExistia: true };
  const view = { kind: 'mepLegend' as const, levelId };
  if (destino.nova) {
    const lang = useI18n.getState().lang;
    // Planeja antes de gravar: se a legenda não couber, nenhuma prancha vazia fica criada.
    const { planned } = planViewsInsertion(store.project, destino.nova, [{ view }], lang);
    const pronta: Sheet = { ...destino.nova, viewports: planned };
    store.exec({ type: 'addSheet', sheet: pronta }, t(lang, 'cvs_undo_add_views'));
  } else {
    addViewsAction(store, alvo, [{ view }]);
  }
  const depois = sheetOf(store.project, alvo);
  return { sheetId: alvo, nome: depois ? nomeDaPranchaNaLegenda(depois) : '', jaExistia: false };
}

/** Rótulo do item de legenda no navegador. */
export const rotuloLegendaDoNivel = (lang: Lang, nivel: string): string => t(lang, 'm99_legenda_no', { nivel });

/** Botão e nó do navegador: coloca a legenda do nível ativo e avisa na barra. */
export function legendaDePlacasDoNivel(store: ProjectStore, levelId: Id = useUi.getState().levelId): void {
  const lang = useI18n.getState().lang;
  try {
    const r = inserirLegendaDePlacas(store, levelId);
    if (!r) { useUi.setState({ status: t(lang, 'm99_legenda_sem_placas') }); return; }
    useUi.setState({ status: t(lang, r.jaExistia ? 'm99_legenda_ja' : 'm99_legenda_inserida', { nome: r.nome }) });
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : String(e) });
  }
}
