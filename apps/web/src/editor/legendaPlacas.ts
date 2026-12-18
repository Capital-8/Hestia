import { combinacoesPlaca, ehFamiliaPlacaParametrica, projectSheets, sheetOf, type Id, type Lang, type Project, type ProjectStore, type Sheet } from '@hestia/model';
import { t, useI18n } from './i18n.ts';
import { addViewsAction } from './sheetInsert.ts';
import { addSheetAction } from './sheetActions.ts';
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

/** Níveis do projeto que têm placas de sinalização (uma legenda possível por nível), numa só passada pelos elementos. */
export function niveisComPlacas(p: Project): Array<{ levelId: Id; nome: string; quantidade: number }> {
  const familias = p.componentFamilies;
  if (!familias || !Object.values(familias).some((f) => ehFamiliaPlacaParametrica(f))) return [];
  const porNivel = new Map<Id, number>();
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || !ehFamiliaPlacaParametrica(familias[e.familyId])) continue;
    porNivel.set(e.levelId, (porNivel.get(e.levelId) ?? 0) + 1);
  }
  return p.levels.filter((l) => porNivel.has(l.id)).map((l) => ({ levelId: l.id, nome: l.name, quantidade: porNivel.get(l.id)! }));
}

export const nomeDaPranchaNaLegenda = (s: Pick<Sheet, 'number' | 'name'>): string => [s.number, s.name].filter((x) => x !== '').join(' · ');

const temLegendaNoNivel = (s: Sheet, levelId: Id): boolean => s.viewports.some((v) => v.view.kind === 'mepLegend' && v.view.levelId === levelId);

/** Prancha de destino: a informada, a aberta, uma que já tem a planta do nível, a primeira ou uma nova. */
function pranchaDeDestino(store: ProjectStore, levelId: Id, sheetId?: Id | null): Id {
  const p = store.project;
  if (sheetId && sheetOf(p, sheetId)) return sheetId;
  const ui = useUi.getState();
  if (ui.view === 'sheet' && ui.sheetId && sheetOf(p, ui.sheetId)) return ui.sheetId;
  const pranchas = projectSheets(p);
  const comPlanta = pranchas.find((s) => s.viewports.some((v) => v.view.kind === 'plan' && v.view.levelId === levelId));
  return comPlanta?.id ?? pranchas[0]?.id ?? addSheetAction(store);
}

/** Coloca a legenda de placas do nível na prancha (num passo de desfazer). `null` quando o nível não tem placas. */
export function inserirLegendaDePlacas(store: ProjectStore, levelId: Id, sheetId?: Id | null): ResultadoLegendaPlacas | null {
  if (combinacoesPlaca(store.project, { levelId }).length === 0) return null;
  const alvo = pranchaDeDestino(store, levelId, sheetId);
  const antes = sheetOf(store.project, alvo);
  if (antes && temLegendaNoNivel(antes, levelId)) return { sheetId: alvo, nome: nomeDaPranchaNaLegenda(antes), jaExistia: true };
  addViewsAction(store, alvo, [{ view: { kind: 'mepLegend', levelId } }]);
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
