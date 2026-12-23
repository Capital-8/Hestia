/**
 * Ações de escala dos desenhos de detalhamento: uma única configuração (padrão do projeto + escala por peça/tipo e,
 * opcionalmente, por desenho) editada na aba do detalhamento, nas propriedades do projeto e na prancha. Cada mudança
 * é um passo de desfazer e reajusta os quadros das vistas de detalhamento já colocadas nas pranchas, mantendo o centro.
 */
import {
  projectSheets,
  sheetInnerBox,
  sheetOf,
  TIPOS_ESCALA_DETALHAMENTO,
  type EscalaDetalhamentoPeca,
  type EscalasDetalhamento,
  type Id,
  type Project,
  type ProjectStore,
  type Sheet,
  type SheetViewport,
  type TipoEscalaDetalhamento,
} from '@hestia/model';
import { configuracaoEscalasDaPeca, desenhosDaVista, gruposDePecasIguais, tamanhoDaVista, tipoEscalaDoDesenho, viewportModelPoint } from '@hestia/render';
import { t, useI18n, type Lang } from './i18n.ts';

interface Candidato {
  sheetId: Id;
  vpId: Id;
  elementoId: Id;
  desenho: string;
  baseAntiga: { w: number; h: number };
}

const candidatosDe = (
  project: Project,
  lang: Lang,
  predicado: (info: { elementoId: Id; desenho: string; tipo: TipoEscalaDetalhamento }) => boolean,
): Candidato[] => {
  const out: Candidato[] = [];
  for (const sheet of projectSheets(project)) {
    for (const vp of sheet.viewports) {
      if (vp.view.kind !== 'armaduraDetail' || vp.view.elementId === undefined || vp.view.desenho === undefined) continue;
      const tipo = tipoEscalaDoDesenho(vp.view.desenho);
      if (!tipo) continue;
      if (!predicado({ elementoId: vp.view.elementId, desenho: vp.view.desenho, tipo })) continue;
      const base = tamanhoDaVista(project, { elementId: vp.view.elementId, desenho: vp.view.desenho }, lang);
      if (!base) continue;
      out.push({ sheetId: sheet.id, vpId: vp.id, elementoId: vp.view.elementId, desenho: vp.view.desenho, baseAntiga: base });
    }
  }
  return out;
};

const limitar = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), max);

/** Caixa nova com o mesmo centro (e o mesmo respiro em volta do bloco), encaixada na folha. */
function patchDoNovoTamanho(
  project: Project,
  sheet: Sheet,
  vp: SheetViewport,
  baseAntiga: { w: number; h: number },
  baseNova: { w: number; h: number },
  escalaNova: number,
  ajustarMoldura: boolean,
): Partial<Omit<SheetViewport, 'id'>> {
  const ancoraModel = vp.anchorModel ?? viewportModelPoint(project, vp);
  if (!ajustarMoldura) return { scale: escalaNova, anchorModel: ancoraModel };
  const margemW = Math.max(0, vp.size.w - baseAntiga.w);
  const margemH = Math.max(0, vp.size.h - baseAntiga.h);
  const box = sheetInnerBox(sheet);
  const w = Math.min(baseNova.w + margemW, box.x1 - box.x0);
  const h = Math.min(baseNova.h + margemH, box.y1 - box.y0);
  const cx = vp.at.x + vp.size.w / 2;
  const cy = vp.at.y + vp.size.h / 2;
  const at = {
    x: limitar(cx - w / 2, box.x0, box.x1 - w),
    y: limitar(cy - h / 2, box.y0, box.y1 - h),
  };
  return {
    at,
    size: { w, h },
    scale: escalaNova,
    anchorModel: ancoraModel,
    ...(vp.anchor ? { anchor: { x: at.x + w / 2, y: at.y + h / 2 } } : {}),
  };
}

function atualizarViewports(
  store: ProjectStore,
  candidatos: readonly Candidato[],
  lang: Lang,
  rotulo: string,
  ajustarMoldura: boolean,
  escalaPorDesenho?: ReadonlyMap<string, number>,
): void {
  for (const c of candidatos) {
    const sheet = sheetOf(store.project, c.sheetId);
    const vp = sheet?.viewports.find((v) => v.id === c.vpId);
    if (!sheet || !vp) continue;
    const baseNova = tamanhoDaVista(store.project, { elementId: c.elementoId, desenho: c.desenho }, lang);
    if (!baseNova) continue;
    const desenhos = desenhosDaVista(store.project, { elementId: c.elementoId, desenho: c.desenho }, lang);
    const escalaNova = escalaPorDesenho?.get(c.desenho) ?? desenhos[0]?.escala ?? vp.scale;
    if (
      Math.abs(baseNova.w - c.baseAntiga.w) < 1e-6
      && Math.abs(baseNova.h - c.baseAntiga.h) < 1e-6
      && Math.abs(escalaNova - vp.scale) < 1e-6
    ) continue;
    store.exec({ type: 'updateViewport', sheetId: c.sheetId, id: c.vpId, patch: patchDoNovoTamanho(store.project, sheet, vp, c.baseAntiga, baseNova, escalaNova, ajustarMoldura) }, rotulo);
  }
}

const erroEscala = (lang: Lang, escala: number | undefined): string | null =>
  escala !== undefined && !(typeof escala === 'number' && Number.isFinite(escala) && escala > 0) ? t(lang, 'cvs_scale_positive') : null;

const rotuloPadrao = (lang: Lang, rotulo = ''): string => rotulo || t(lang, 'det031_escala_undo');

/** Grava (ou remove, com `undefined`) a escala padrão de um tipo de desenho no projeto, ajustando as pranchas. */
export function definirEscalaDetalhamentoProjeto(
  store: ProjectStore,
  tipo: TipoEscalaDetalhamento,
  escala: number | undefined,
  rotulo?: string,
): string | null {
  const lang = useI18n.getState().lang;
  const erro = erroEscala(lang, escala);
  if (erro) return erro;
  const rot = rotuloPadrao(lang, rotulo);
  try {
    const antes = candidatosDe(store.project, lang, (i) => i.tipo === tipo);
    const cfg: EscalasDetalhamento = { ...(store.project.detalhamentoEscalas ?? {}) };
    if (escala === undefined) delete cfg[tipo];
    else cfg[tipo] = escala;
    const vazio = TIPOS_ESCALA_DETALHAMENTO.every((tp) => cfg[tp] === undefined);
    store.transaction(rot, () => {
      store.exec({ type: 'setEscalasDetalhamento', escalas: vazio ? undefined : cfg }, rot);
      atualizarViewports(store, antes, lang, rot, true);
    });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_change_scale');
  }
}

/** Escalas dos elementos do grupo de peças iguais (a gravação acompanha o grupo). */
function idsDoGrupo(store: ProjectStore, elementoId: Id): Id[] {
  return gruposDePecasIguais(store.project).porId.get(elementoId)?.ids ?? [elementoId];
}

function limparConfig(cfg: EscalaDetalhamentoPeca): EscalaDetalhamentoPeca | undefined {
  const out: EscalaDetalhamentoPeca = {};
  for (const tipo of TIPOS_ESCALA_DETALHAMENTO) {
    const v = cfg[tipo];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[tipo] = v;
  }
  if (cfg.desenhos) {
    const desenhos = Object.fromEntries(Object.entries(cfg.desenhos).filter(([k, v]) => k.trim() !== '' && typeof v === 'number' && Number.isFinite(v) && v > 0));
    if (Object.keys(desenhos).length > 0) out.desenhos = desenhos;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const configDoGrupo = (project: Project, elementoId: Id): EscalaDetalhamentoPeca => {
  const c = configuracaoEscalasDaPeca(project, elementoId);
  return { ...c, ...(c.desenhos ? { desenhos: { ...c.desenhos } } : {}) };
};

const semOverridesDoTipo = (cfg: EscalaDetalhamentoPeca, tipo: TipoEscalaDetalhamento): void => {
  if (!cfg.desenhos) return;
  for (const id of Object.keys(cfg.desenhos)) if (tipoEscalaDoDesenho(id) === tipo) delete cfg.desenhos[id];
  if (Object.keys(cfg.desenhos).length === 0) delete cfg.desenhos;
};

/** Grava (ou remove, com `undefined`) a escala de um tipo de desenho da peça (e das iguais), ajustando as pranchas. */
export function definirEscalaDetalhamentoElemento(
  store: ProjectStore,
  elementoId: Id,
  tipo: TipoEscalaDetalhamento,
  escala: number | undefined,
  rotulo?: string,
): string | null {
  const lang = useI18n.getState().lang;
  const erro = erroEscala(lang, escala);
  if (erro) return erro;
  if (!store.project.elements[elementoId]) return t(lang, 'det031_erro_missing');
  const rot = rotuloPadrao(lang, rotulo);
  try {
    const ids = idsDoGrupo(store, elementoId);
    const doGrupo = new Set(ids);
    const antes = candidatosDe(store.project, lang, (i) => doGrupo.has(i.elementoId) && i.tipo === tipo);
    const cfg = configDoGrupo(store.project, elementoId);
    if (escala === undefined) delete cfg[tipo];
    else cfg[tipo] = escala;
    semOverridesDoTipo(cfg, tipo);
    const limpa = limparConfig(cfg);
    store.transaction(rot, () => {
      store.exec({ type: 'setEscalasDetalhamentoElemento', ids, escalas: limpa }, rot);
      atualizarViewports(store, antes, lang, rot, true);
    });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_change_scale');
  }
}

/**
 * Na prancha: muda a escala do desenho de detalhamento selecionado gravando na configuração da peça. Sem
 * `aplicarTodos`, só aquele desenho (id do bloco) muda; com `aplicarTodos`, todos os desenhos do mesmo tipo da peça.
 */
export function definirEscalaDetalhamentoNaPrancha(
  store: ProjectStore,
  sheetId: Id,
  vpId: Id,
  escala: number,
  opts: { aplicarTodos?: boolean; rotulo?: string; fitFrame?: boolean } = {},
): string | null {
  const lang = useI18n.getState().lang;
  const erro = erroEscala(lang, escala);
  if (erro) return erro;
  const sheet = sheetOf(store.project, sheetId);
  const vp = sheet?.viewports.find((v) => v.id === vpId);
  if (!sheet || !vp) return t(lang, 'cvs_view_missing');
  const view = vp.view;
  if (view.kind !== 'armaduraDetail' || view.desenho === undefined || view.elementId === undefined) return t(lang, 'cvs_view_missing');
  if (!store.project.elements[view.elementId]) return t(lang, 'det031_erro_missing');
  if (vp.locked === true) return t(lang, 'cvs_locked_scale');
  const tipo = tipoEscalaDoDesenho(view.desenho);
  if (!tipo) return t(lang, 'cvs_locked_scale');
  const elementoId = view.elementId;
  const desenho = view.desenho;
  const rot = rotuloPadrao(lang, opts.rotulo);
  try {
    if (opts.aplicarTodos === true) return definirEscalaDetalhamentoElemento(store, elementoId, tipo, escala, rot);
    const ids = idsDoGrupo(store, elementoId);
    const doGrupo = new Set(ids);
    const antes = candidatosDe(store.project, lang, (i) => doGrupo.has(i.elementoId) && i.desenho === desenho);
    const cfg = configDoGrupo(store.project, elementoId);
    cfg.desenhos = { ...(cfg.desenhos ?? {}), [desenho]: escala };
    const limpa = limparConfig(cfg);
    store.transaction(rot, () => {
      store.exec({ type: 'setEscalasDetalhamentoElemento', ids, escalas: limpa }, rot);
      // O desenho de detalhamento é regerado: o quadro sempre acompanha o novo tamanho (mesmo com o ajuste automático desligado).
      atualizarViewports(store, antes, lang, rot, true, new Map([[desenho, escala]]));
    });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_change_scale');
  }
}
