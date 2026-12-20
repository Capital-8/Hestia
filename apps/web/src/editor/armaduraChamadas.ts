/**
 * "Etiquetar armaduras" na vista ativa: cria as chamadas (posições N da tabela de ferros) com líder até a barra e as
 * cotas de cobrimento/espaçamento como anotações normais da vista (elementos do modelo, desfazer e arraste já conhecidos).
 * Sem cálculo nem verificação: só desenha as armaduras que o usuário já montou.
 */
import type { Vec2 } from '@hestia/geom';
import {
  areaPlanOf,
  caixaChamadaMm,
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
  type Id,
  type Project,
} from '@hestia/model';
import {
  FONTE_CHAMADA_ARMADURA_MM,
  ancoraDaChamadaArmadura,
  planosDaSecaoView,
  projetarComQuadro,
  quadroDaVista,
  type CaixaVista,
  type ContextoAncoraChamada,
  type PlanoDeVista,
} from '@hestia/render';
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
}

const JANELA_AMPLA: CaixaVista = { uMin: -1e6, uMax: 1e6, vMin: -1e6, vMax: 1e6 };

function contextoDaVista(): AlvoVista | null {
  const st = useUi.getState();
  const scale = editor.viewScale();
  if (st.view === 'section') {
    if (!st.sectionId) return null;
    const view = editor.project.views.find((v) => v.id === st.sectionId);
    if (!view) return null;
    const planos = planosDaSecaoView(editor.project, view, { janela: JANELA_AMPLA });
    return {
      levelId: st.levelId,
      sectionId: st.sectionId,
      scale,
      modo: 'corte',
      planos,
      contexto: { planos, janela: JANELA_AMPLA },
    };
  }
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
  const box = caixaChamadaMm(texto, FONTE_CHAMADA_ARMADURA_MM);
  const mPorMm = escala / 1000;
  return { x: at.x, y: at.y, hw: (box.w / 2) * mPorMm, hh: (box.h / 2) * mPorMm };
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

/** Limites visíveis do viewport em coordenadas de desenho (usado para limitar os alvos do corte). */
function limitesDoViewport(): CaixaVista | null {
  const v = editor.viewport();
  if (!v || !(v.zoom > 0) || !(v.width > 0) || !(v.height > 0)) return null;
  const hw = v.width / (2 * v.zoom);
  const hh = v.height / (2 * v.zoom);
  const margem = Math.max(0.5, Math.max(hw, hh) * 0.1);
  return { uMin: v.cx - hw - margem, uMax: v.cx + hw + margem, vMin: v.cy - hh - margem, vMax: v.cy + hh + margem };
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

/**
 * Cria as chamadas de armadura e as cotas de cobrimento/espaçamento na vista ativa. Idempotente: posições já
 * chamadas e cotas já existentes não são duplicadas. Devolve a contagem do que entrou.
 */
export function etiquetarArmaduras(opts: OpcoesEtiquetarArmaduras = {}): ResultadoEtiquetarArmaduras {
  const p = editor.project;
  const ctx = contextoDaVista();
  if (!ctx) return { tags: 0, cotas: 0, elementos: 0 };
  const modoSelecao = opts.selecao ?? 'auto';
  const estruturais = Object.values(p.elements).filter(isElementoEstrutural);
  const selecionados = new Set(useUi.getState().selection.filter((id) => isElementoEstrutural(p.elements[id])));
  const filtrarSelecao = modoSelecao === 'selecionadas' || (modoSelecao === 'auto' && selecionados.size > 0);
  const limites = ctx.modo === 'corte' ? limitesDoViewport() : null;
  const candidatos = estruturais.filter((el) => {
    if (filtrarSelecao && !selecionados.has(el.id)) return false;
    if (ctx.modo === 'plano' && 'levelId' in el && el.levelId !== ctx.levelId) return false;
    return true;
  });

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
      if (limites && modoSelecao === 'todas') {
        if (ancora.x < limites.uMin || ancora.x > limites.uMax || ancora.y < limites.vMin || ancora.y > limites.vMax) continue;
      }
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
    { escala: ctx.scale, fontMm: FONTE_CHAMADA_ARMADURA_MM, obstaculos },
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

/** Ação da faixa: etiqueta as armaduras da vista ativa (todas ou as selecionadas). */
export function acaoEtiquetarArmaduras(): void {
  etiquetarArmaduras();
}
