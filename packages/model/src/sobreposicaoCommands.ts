import { MAPA_ACABAMENTOS } from './familia/acabamentos.ts';
import { isFurniture } from './furniture/geometry.ts';
import type { Furniture } from './furniture/types.ts';
import { textFor, type Lang } from './i18n.ts';
import { normalizarSobreposicao, parseSlot, SLOT_RE, type Sobreposicao, type SlotId } from './sobreposicoes.ts';
import { isComponent, type Component, type Id, type Project } from './types.ts';

/**
 * Comando da sobreposição de material por instância (`docs/render/MATERIAL-UNICO.md §4`). Um `exec` = um passo de
 * desfazer/refazer, inclusive com `aplicarATodas` (B4.5). O painel do render (B5) só despacha este comando; nada do 3D.
 */
export type SobreposicaoCommand = {
  type: 'setSobreposicao';
  alvo: { kind: 'furniture' | 'component'; id: Id };
  slot: SlotId;
  /** `null` remove a sobreposição do slot. */
  valor: Sobreposicao | null;
  /**
   * Copia o mesmo valor para todas as instâncias EXISTENTES do mesmo asset (bloco) ou família (componente), no mesmo
   * passo de desfazer. Não cria padrão: instâncias futuras não herdam.
   */
  aplicarATodas?: boolean;
};

/** Guarda de tipo: usada por `applyCommand` e `labelOf`. */
export function isSobreposicaoCommand(c: { type: string }): c is SobreposicaoCommand {
  return c.type === 'setSobreposicao';
}

export function sobreposicaoLabel(c: SobreposicaoCommand, lang: Lang = 'pt'): string {
  return c.valor === null
    ? textFor(lang, 'Remover sobreposição de material', 'Remove material override')
    : textFor(lang, 'Sobrepor material', 'Override material');
}

function fail(lang: Lang, pt: string, en: string): never {
  throw new Error(textFor(lang, pt, en));
}

/** Materiais de grupo que existem sem estar no projeto (os cinco papéis do `componentSolids`). */
const MATERIAIS_DE_GRUPO = new Set(['comp_corpo', 'comp_porta', 'comp_tampo', 'comp_fundo', 'comp_rodape']);

function materialDeGrupoConhecido(p: Project, id: Id): boolean {
  return MATERIAIS_DE_GRUPO.has(id) || MAPA_ACABAMENTOS[id] !== undefined || p.materials[id] !== undefined;
}

/**
 * Confere que o slot pertence MESMO ao alvo: para bloco, o hash do asset e o índice de material; para componente, o
 * material do grupo (catálogo de acabamentos, papéis base ou material do projeto). Lança antes de alterar.
 */
function validarSlot(p: Project, alvo: Furniture | Component, slot: SlotId, lang: Lang): void {
  if (!SLOT_RE.test(slot)) fail(lang, `Slot de sobreposição inválido: ${slot}`, `Invalid material override slot: ${slot}`);
  const analisado = parseSlot(slot);
  if (!analisado) fail(lang, `Slot de sobreposição inválido: ${slot}`, `Invalid material override slot: ${slot}`);
  if (alvo.kind === 'furniture') {
    if (analisado.tipo !== 'bloco') fail(lang, 'Slot de componente num móvel importado.', 'Component slot on an imported furniture.');
    const asset = p.furniture?.assets[alvo.assetId];
    if (!asset) fail(lang, `Móvel importado inexistente: ${alvo.assetId}`, `Furniture asset not found: ${alvo.assetId}`);
    if (asset.contentHash.slice(0, 12).toLowerCase() !== analisado.hash) {
      fail(lang, 'O slot de sobreposição pertence a outro móvel.', 'The material override slot belongs to another furniture asset.');
    }
    if (analisado.indice < 0 || analisado.indice >= asset.materials.length) {
      fail(lang, `Material do slot não existe no móvel: ${analisado.indice}`, `Material override slot index not in asset: ${analisado.indice}`);
    }
    return;
  }
  if (analisado.tipo !== 'componente') fail(lang, 'Slot de móvel importado num componente.', 'Furniture slot on a component.');
  if (!materialDeGrupoConhecido(p, analisado.materialId)) {
    fail(lang, `Material do slot não existe no componente: ${analisado.materialId}`, `Material override slot not in component: ${analisado.materialId}`);
  }
}

/** Instâncias existentes que recebem `aplicarATodas`: mesmo asset (bloco) ou mesma família (componente), em ordem estável. */
function instanciasSemelhantes(p: Project, alvo: Furniture | Component): Array<Furniture | Component> {
  const out: Array<Furniture | Component> = [];
  for (const id of Object.keys(p.elements).sort()) {
    const e = p.elements[id];
    if (alvo.kind === 'furniture') {
      if (isFurniture(e) && e.assetId === alvo.assetId) out.push(e);
    } else if (isComponent(e) && e.familyId === alvo.familyId) {
      out.push(e);
    }
  }
  return out;
}

/** Escreve (ou remove com `null`) a sobreposição; o campo desaparece quando o mapa fica vazio. */
function escrever(inst: Furniture | Component, slot: SlotId, valor: Sobreposicao | null): void {
  const atual: Record<SlotId, Sobreposicao> = inst.sobreposicoes ? { ...inst.sobreposicoes } : {};
  if (valor === null) delete atual[slot];
  else atual[slot] = normalizarSobreposicao(valor)!;
  if (Object.keys(atual).length === 0) delete inst.sobreposicoes;
  else inst.sobreposicoes = atual;
}

/** Aplica o comando no rascunho do histórico; devolve `true` quando reconheceu o tipo. */
export function applySobreposicaoCommand(p: Project, c: { type: string }, lang: Lang = 'pt'): boolean {
  if (!isSobreposicaoCommand(c)) return false;
  const alvo = p.elements[c.alvo.id];
  if (c.alvo.kind === 'furniture') {
    if (!isFurniture(alvo)) fail(lang, `Não é um móvel: ${c.alvo.id}`, `Not a furniture element: ${c.alvo.id}`);
  } else if (!isComponent(alvo)) {
    fail(lang, `Não é um componente: ${c.alvo.id}`, `Not a component: ${c.alvo.id}`);
  }
  if (!alvo || (alvo.kind !== 'furniture' && alvo.kind !== 'component')) return true;

  validarSlot(p, alvo, c.slot, lang);

  let limpo: Sobreposicao | null = null;
  if (c.valor !== null) {
    limpo = normalizarSobreposicao(c.valor);
    if (!limpo) fail(lang, 'Sobreposição de material inválida.', 'Invalid material override.');
    if (limpo.tipo === 'ref' && !p.materials[limpo.materialId]) {
      fail(lang, `Material inexistente: ${limpo.materialId}`, `Material not found: ${limpo.materialId}`);
    }
  }

  for (const inst of c.aplicarATodas ? instanciasSemelhantes(p, alvo) : [alvo]) escrever(inst, c.slot, limpo);
  return true;
}
