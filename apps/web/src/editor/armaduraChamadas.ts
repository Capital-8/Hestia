/**
 * "Etiquetar armaduras" na vista ativa: cria as chamadas (posições N da tabela de ferros) com líder até a barra e as
 * cotas de cobrimento/espaçamento como anotações normais da vista (elementos do modelo, desfazer e arraste já conhecidos).
 * Sem cálculo nem verificação: só desenha as armaduras que o usuário já montou.
 */
import type { Vec2 } from '@hestia/geom';
import {
  areaPlanOf,
  caixaChamadaComFormaMm,
  chamadasDoElemento,
  cotasArmaduraDoElemento,
  isElementoEstrutural,
  levelDimensions,
  newId,
  planAnnotationsOf,
  planViewById,
  posicionarChamadasArmadura,
  sectionAnnotationsOf,
  type Command,
  type Dimension,
  type ElementTag,
  type ElementoEstrutural,
  type Id,
  type Project,
} from '@hestia/model';
import {
  FONTE_CHAMADA_ARMADURA_MM,
  RESERVA_FORMA_ALTURA_MM,
  RESERVA_FORMA_MM,
  ancoraDaChamadaArmadura,
  planosDaSecaoView,
  projetarComQuadro,
  quadroDaVista,
  sectionItems,
  type CaixaVista,
  type ContextoAncoraChamada,
  type PlanoDeVista,
} from '@hestia/render';
import { pedirConfirmacao } from './confirmacaoPrompt.ts';
import { editor } from './controller.ts';
import { t as translate, useI18n } from './i18n.ts';
import { useUi } from './state.ts';
import { planViewIdDe } from './viewIdentity.ts';

export type SelecaoEtiquetarArmaduras = 'auto' | 'todas' | 'selecionadas';

export interface OpcoesEtiquetarArmaduras {
  /** `auto` (padrão): usa a seleção quando ela tem elementos estruturais; senão etiqueta a vista toda. */
  selecao?: SelecaoEtiquetarArmaduras;
  /** Sobrescreve o rótulo do passo de desfazer (testes/interface). */
  rotuloUndo?: string;
}

export interface ResultadoEtiquetarArmaduras {
  /** Chamadas novas criadas. */
  tags: number;
  /** Cotas novas criadas. */
  cotas: number;
  /** Elementos alcançados (com armadura e na vista). */
  elementos: number;
}

interface AlvoVista {
  levelId: Id;
  planId?: Id;
  sectionId?: Id;
  scale: number;
  modo: 'plano' | 'corte';
  /** Planos e janela para projetar a barra no corte/elevação; ausentes na planta. */
  contexto: ContextoAncoraChamada;
  planos?: readonly PlanoDeVista[];
  /** Elementos estruturais visíveis na vista (corte/elevação): só o que aparece no desenho. */
  visiveis?: Set<Id>;
  /** Silhuetas do concreto na vista em coordenadas do desenho: o posicionamento procura lugar fora delas. */
  silhuetas?: Array<{ x: number; y: number; hw: number; hh: number }>;
  /** Janela de recorte da vista (corte/elevação) para aceitar âncoras visíveis. */
  limites?: CaixaVista;
}


function limitesDaSecao(project: Project, view: { a: { x: number; y: number }; b: { x: number; y: number } }): CaixaVista {
  const len = Math.hypot(view.b.x - view.a.x, view.b.y - view.a.y);
  let zMin = Infinity, zMax = -Infinity;
  for (const l of project.levels) {
    if (Number.isFinite(l.elevation)) {
      zMin = Math.min(zMin, l.elevation);
      zMax = Math.max(zMax, l.elevation);
    }
  }
  if (!Number.isFinite(zMin)) { zMin = 0; zMax = 10; }
  return { uMin: -0.8, uMax: len + 2.2, vMin: zMin - 0.5, vMax: zMax + 8 };
}

function contextoDaSecao(): AlvoVista | null {
  const st = useUi.getState();
  if (!st.sectionId) return null;
  const view = editor.project.views.find((v) => v.id === st.sectionId);
  if (!view) return null;
  const scale = editor.viewScale();
  const result = editor.sectionOf(st.sectionId);
  let janela: CaixaVista = limitesDaSecao(editor.project, view);
  let visiveis: Set<Id> | undefined;
  let silhuetas: Array<{ x: number; y: number; hw: number; hh: number }> | undefined;
  if (result) {
    janela = { uMin: -0.8, uMax: result.length + 2.2, vMin: result.zMin - 0.5, vMax: result.zMax + 0.5 };
    visiveis = new Set<Id>();
    silhuetas = [];
    for (const item of sectionItems(result, undefined, editor.project)) {
      const box = item.box;
      const hw = Math.max(0, (box.maxX - box.minX) / 2);
      const hh = Math.max(0, (box.maxY - box.minY) / 2);
      if (hw > 0 || hh > 0) silhuetas.push({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, hw, hh });
      for (const owner of item.owners) {
        const el = editor.project.elements[owner.id];
        if (el && isElementoEstrutural(el)) visiveis.add(owner.id);
      }
    }
  }
  const planos = planosDaSecaoView(editor.project, view, { janela });
  return {
    levelId: st.levelId,
    sectionId: st.sectionId,
    scale,
    modo: 'corte',
    planos,
    limites: janela,
    ...(visiveis ? { visiveis } : {}),
    ...(silhuetas ? { silhuetas } : {}),
    contexto: { planos, janela },
  };
}

function contextoDaVista(): AlvoVista | null {
  const st = useUi.getState();
  const scale = editor.viewScale();
  if (st.view === 'section') return contextoDaSecao();
  if (st.view !== 'plan') return null;
  const pvId = planViewIdDe(st);
  const areaId = st.planKind === 'area' && st.areaPlanId ? st.areaPlanId : undefined;
  const planId = areaId ?? pvId ?? undefined;
  return {
    levelId: st.levelId,
    ...(planId ? { planId } : {}),
    scale,
    modo: 'plano',
    contexto: {},
  };
}

/** Texto das etiquetas já presentes (para servirem de obstáculo ao afastamento das chamadas novas). */
function textoDeTag(p: Project, tag: ElementTag): string {
  if (tag.armadura) {
    const el = p.elements[tag.hostId];
    if (!el || !isElementoEstrutural(el)) return '';
    return chamadasDoElemento(p, el).find((c) => c.chave === tag.armadura!.chave)?.chamada ?? '';
  }
  return '';
}

/** Caixa em coordenadas do modelo de uma etiqueta existente (estimativa de papel coerente com o desenho). */
function caixaDeTag(at: Vec2, texto: string, escala: number): { x: number; y: number; hw: number; hh: number } {
  const box = caixaChamadaComFormaMm(texto, FONTE_CHAMADA_ARMADURA_MM, RESERVA_FORMA_MM, RESERVA_FORMA_ALTURA_MM);
  const mPorMm = escala / 1000;
  return { x: at.x + (RESERVA_FORMA_MM / 2) * mPorMm, y: at.y, hw: (box.w / 2) * mPorMm, hh: (box.h / 2) * mPorMm };
}

function tagsDaVista(p: Project, ctx: AlvoVista): ElementTag[] {
  if (ctx.sectionId) return [...sectionAnnotationsOf(p.views.find((v) => v.id === ctx.sectionId)).tags];
  if (ctx.planId) {
    const area = areaPlanOf(p, ctx.planId);
    if (area) return [...planAnnotationsOf(area).tags];
    const pv = planViewById(p, ctx.planId);
    if (pv && pv.levelId === ctx.levelId) return [...planAnnotationsOf(pv).tags];
  }
  return [...(p.levels.find((l) => l.id === ctx.levelId)?.tags ?? [])];
}

function dimsDaVista(p: Project, ctx: AlvoVista): Dimension[] {
  if (ctx.sectionId) return sectionAnnotationsOf(p.views.find((v) => v.id === ctx.sectionId)).dimensions;
  if (ctx.planId) {
    const area = areaPlanOf(p, ctx.planId);
    if (area) return planAnnotationsOf(area).dimensions;
    const pv = planViewById(p, ctx.planId);
    if (pv && pv.levelId === ctx.levelId) return planAnnotationsOf(pv).dimensions;
  }
  return levelDimensions(p, ctx.levelId);
}

function projetarDaSecao(planos: readonly PlanoDeVista[] | undefined): (p: readonly [number, number, number]) => Vec2 | null {
  if (!planos || planos.length === 0) return () => null;
  const quadros = planos.map((pl) => quadroDaVista(pl)).filter((q): q is NonNullable<typeof q> => !!q);
  return (p) => {
    for (const q of quadros) {
      const pr = projetarComQuadro(q, p);
      return { x: pr.u, y: pr.v };
    }
    return null;
  };
}

/** Selecionados estruturais e modo efetivo de filtragem (seleção ou vista visível). */
function alvosDaEtiquetagem(p: Project, ctx: AlvoVista, opts: OpcoesEtiquetarArmaduras): { candidatos: ElementoEstrutural[]; filtrarSelecao: boolean } {
  const modoSelecao = opts.selecao ?? 'auto';
  const estruturais = Object.values(p.elements).filter(isElementoEstrutural);
  const selecionados = new Set(useUi.getState().selection.filter((id) => isElementoEstrutural(p.elements[id])));
  const filtrarSelecao = modoSelecao === 'selecionadas' || (modoSelecao === 'auto' && selecionados.size > 0);
  if (filtrarSelecao) return { candidatos: estruturais.filter((el) => selecionados.has(el.id)), filtrarSelecao: true };
  const visiveis = estruturais.filter((el) => {
    if (ctx.modo === 'plano') return !('levelId' in el) || el.levelId === ctx.levelId;
    if (ctx.visiveis) return ctx.visiveis.has(el.id);
    return true;
  });
  return { candidatos: visiveis, filtrarSelecao: false };
}

function ancoraDentroDaVista(ancora: Vec2 | null, limites: CaixaVista | undefined): ancora is Vec2 {
  if (!ancora) return false;
  if (!limites) return true;
  return ancora.x >= limites.uMin && ancora.x <= limites.uMax && ancora.y >= limites.vMin && ancora.y <= limites.vMax;
}

/** Quantidade que o botão "Etiquetar armaduras" criaria agora (para a confirmação sem alterar o projeto). */
export function contarChamadasArmaduraVisiveis(opts: OpcoesEtiquetarArmaduras = {}): { tags: number; elementos: number } {
  const p = editor.project;
  const ctx = contextoDaVista();
  if (!ctx) return { tags: 0, elementos: 0 };
  const { candidatos, filtrarSelecao } = alvosDaEtiquetagem(p, ctx, opts);
  const tagsExistentes = tagsDaVista(p, ctx);
  const chaves = new Set(tagsExistentes.filter((t) => t.armadura).map((t) => `${t.hostId}\u0000${t.armadura!.chave}`));
  let tags = 0, elementos = 0;
  for (const el of candidatos) {
    const chamadas = chamadasDoElemento(p, el);
    if (chamadas.length === 0) continue;
    let n = 0;
    for (const c of chamadas) {
      if (chaves.has(`${el.id}\u0000${c.chave}`)) continue;
      if (ctx.modo === 'corte' && !ctx.visiveis && !filtrarSelecao) {
        const pseudo: ElementTag = { id: '__conta', hostId: el.id, at: { x: 0, y: 0 }, property: 'mark', armadura: { chave: c.chave } };
        if (!ancoraDentroDaVista(ancoraDaChamadaArmadura(p, pseudo, ctx.contexto), ctx.limites)) continue;
      }
      n += 1;
    }
    if (n > 0) { tags += n; elementos += 1; }
  }
  return { tags, elementos };
}

/**
 * Cria as chamadas de armadura e as cotas de cobrimento/espaçamento na vista ativa. Idempotente: posições já
 * chamadas e cotas já existentes não são duplicadas. Devolve a contagem do que entrou.
 */
export function etiquetarArmaduras(opts: OpcoesEtiquetarArmaduras = {}): ResultadoEtiquetarArmaduras {
  const p = editor.project;
  const ctx = contextoDaVista();
  if (!ctx) return { tags: 0, cotas: 0, elementos: 0 };
  const { candidatos, filtrarSelecao } = alvosDaEtiquetagem(p, ctx, opts);
  const limites = ctx.modo === 'corte' ? ctx.limites : undefined;

  const tagsExistentes = tagsDaVista(p, ctx);
  const chavesExistentes = new Set(tagsExistentes.filter((t) => t.armadura).map((t) => `${t.hostId}\u0000${t.armadura!.chave}`));
  const dimsExistentes = new Set(dimsDaVista(p, ctx).map((d) => d.id));
  const obstaculos: Array<{ x: number; y: number; hw: number; hh: number }> = [];
  for (const tg of tagsExistentes) {
    const texto = textoDeTag(p, tg);
    if (texto) obstaculos.push(caixaDeTag(tg.at, texto, ctx.scale));
  }

  interface NovaChamada {
    id: Id;
    hostId: Id;
    chave: string;
    texto: string;
    ancora: Vec2;
  }
  const novas: NovaChamada[] = [];
  const porElemento = new Map<Id, Array<{ chave: string; chamada: string; ancora: Vec2 }>>();
  for (const el of candidatos) {
    const chamadas = chamadasDoElemento(p, el);
    if (chamadas.length === 0) continue;
    const itens: Array<{ chave: string; chamada: string; ancora: Vec2 }> = [];
    for (const c of chamadas) {
      if (chavesExistentes.has(`${el.id}\u0000${c.chave}`)) continue;
      const pseudo: ElementTag = { id: `__tmp_${el.id}_${c.chave}`, hostId: el.id, at: { x: 0, y: 0 }, property: 'mark', armadura: { chave: c.chave } };
      const ancora = ancoraDaChamadaArmadura(p, pseudo, ctx.contexto);
      if (!ancora) continue;
      if (ctx.modo === 'corte' && !filtrarSelecao && !ancoraDentroDaVista(ancora, limites)) continue;
      itens.push({ chave: c.chave, chamada: c.chamada, ancora });
    }
    if (itens.length === 0) continue;
    porElemento.set(el.id, itens);
    for (const it of itens) {
      const id = newId('tag');
      novas.push({ id, hostId: el.id, chave: it.chave, texto: it.chamada, ancora: it.ancora });
      tagsExistentes.push({ id, hostId: el.id, at: { ...it.ancora }, property: 'mark', armadura: { chave: it.chave } });
      chavesExistentes.add(`${el.id}\u0000${it.chave}`);
    }
  }

  const posicoes = posicionarChamadasArmadura(
    novas.map((n) => ({ id: n.id, ancora: n.ancora, texto: n.texto })),
    {
      escala: ctx.scale,
      fontMm: FONTE_CHAMADA_ARMADURA_MM,
      obstaculos,
      formaExtraMm: RESERVA_FORMA_MM,
      formaExtraAlturaMm: RESERVA_FORMA_ALTURA_MM,
      ...(ctx.silhuetas ? { silhuetas: ctx.silhuetas } : {}),
    },
  );

  const comandos: Command[] = [];
  const viewFields = {
    levelId: ctx.levelId,
    ...(ctx.planId ? { planId: ctx.planId } : {}),
    ...(ctx.sectionId ? { sectionId: ctx.sectionId } : {}),
  };
  for (const n of novas) {
    const at = posicoes.get(n.id) ?? { x: n.ancora.x + 0.2, y: n.ancora.y + 0.08 };
    comandos.push({
      type: 'addTag',
      ...viewFields,
      item: { id: n.id, hostId: n.hostId, at, property: 'mark', leader: true, orientation: 'horizontal', armadura: { chave: n.chave } } as ElementTag,
    });
  }
  let nCotas = 0;
  for (const [elementoId, itens] of porElemento) {
    void itens;
    const el = p.elements[elementoId];
    if (!el || !isElementoEstrutural(el)) continue;
    const cotas = cotasArmaduraDoElemento(p, elementoId, {
      modo: ctx.modo === 'corte' ? 'corte' : (el.kind === 'column' ? 'secaoPilar' : 'planta'),
      ...(ctx.modo === 'corte' ? { projetar: projetarDaSecao(ctx.planos) } : {}),
    });
    for (const d of cotas) {
      if (dimsExistentes.has(d.id)) continue;
      dimsExistentes.add(d.id);
      comandos.push({ type: 'addDimension', ...viewFields, dimension: d });
      nCotas += 1;
    }
  }

  const nTags = comandos.filter((c) => c.type === 'addTag').length;
  if (comandos.length > 0) {
    const rotulo = opts.rotuloUndo ?? translate(useI18n.getState().lang, 'arm_chamadas_undo');
    editor.store.transaction(rotulo, () => {
      for (const cmd of comandos) editor.store.exec(cmd);
    });
  }
  if (nTags === 0 && nCotas === 0) {
    useUi.setState({ status: { key: 'arm_chamadas_nenhuma' } });
  } else {
    useUi.setState({
      status: {
        key: nTags === 1 ? 'arm_chamadas_uma' : 'arm_chamadas_varias',
        args: { n: nTags, c: nCotas },
      },
    });
  }
  return { tags: nTags, cotas: nCotas, elementos: porElemento.size };
}

/**
 * Ação da faixa: com seleção estrutural etiqueta só os selecionados; sem seleção etiqueta só o que está visível na
 * vista atual e pede confirmação mostrando a quantidade.
 */
export async function acaoEtiquetarArmaduras(): Promise<void> {
  const selecionados = useUi.getState().selection.filter((id) => isElementoEstrutural(editor.project.elements[id]));
  if (selecionados.length > 0) {
    etiquetarArmaduras();
    return;
  }
  const previa = contarChamadasArmaduraVisiveis();
  if (previa.tags === 0) {
    etiquetarArmaduras();
    return;
  }
  const lang = useI18n.getState().lang;
  const confirmado = await pedirConfirmacao(
    translate(lang, 'arm_chamadas_confirmar', { n: previa.tags, e: previa.elementos }),
  );
  if (confirmado) etiquetarArmaduras();
}
