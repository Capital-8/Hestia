import type { FaceLayerTarget, FaceSlot, Id, Project } from '@hestia/model';
import { renderHabilitado } from './recursos.ts';
import { normalizaPlanViewId } from './viewIdentity.ts';

/**
 * Sessão da aba: o que reabrir quando a página é recarregada (F5) e o que NÃO deve sobreviver ao fechamento.
 *
 * Fica em `sessionStorage`, que é o único armazenamento com o tempo de vida certo: sobrevive ao recarregar e morre
 * quando a aba (ou o app) fecha. Assim "recarreguei" volta no projeto aberto e "abri o programa de novo" cai na tela de
 * projetos — sem depender de truque com o tipo de navegação.
 *
 * O que guarda: o projeto (pasta da biblioteca ou `null` para o autosave) e a vista — planta/corte/3D, nível, abas
 * abertas — para o F5 devolver a tela exatamente como estava.
 */

const CHAVE = 'hestia.sessao';

export type VistaDaSessao = 'plan' | '3d' | 'section' | 'sheet' | 'detalhe' | 'face' | 'render';

/** Aba de vista aberta (mesmo formato de `OpenView`), guardada como JSON simples. */
export type AbaDaSessao =
  | { kind: 'plan'; levelId: Id; planKind?: string; areaPlanId?: Id; planViewId?: Id }
  | { kind: '3d' }
  | { kind: 'section'; viewId: Id }
  | { kind: 'sheet'; sheetId: Id }
  | { kind: 'detalhe'; elementId: Id }
  | { kind: 'face'; elementId: Id; face: FaceSlot; layer: FaceLayerTarget }
  | { kind: 'render' };

/** Tudo o que volta ao recarregar. */
export interface Sessao {
  /** Pasta do projeto na biblioteca; `null` quando o projeto é avulso/novo e vive no autosave. */
  pasta: string | null;
  view: VistaDaSessao;
  levelId: Id;
  planKind: string;
  areaPlanId: Id | null;
  /** Planta de disciplina ativa; só é gravada quando definida (sessão antiga não tem o campo e abre a planta padrão). */
  planViewId?: Id | null;
  sectionId: Id | null;
  /** Elemento da aba de desenho do detalhamento quando `view` é 'detalhe'. */
  detalheElementId?: Id | null;
  faceView?: { elementId: Id; face: FaceSlot; layer: FaceLayerTarget } | null;
  /** Abas de vista abertas, na ordem. */
  openViews: AbaDaSessao[];
}

/** `sessionStorage` do ambiente, ou `null` (modo restrito, worker, ambiente sem DOM). */
function armazem(): Storage | null {
  try {
    return (globalThis as { sessionStorage?: Storage }).sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** Aba válida, ou `null` quando o formato não é de uma vista conhecida. */
function abaValida(valor: unknown): AbaDaSessao | null {
  if (!valor || typeof valor !== 'object') return null;
  const o = valor as Record<string, unknown>;
  switch (o.kind) {
    case '3d':
      return { kind: '3d' };
    case 'render':
      return { kind: 'render' };
    case 'plan':
      return typeof o.levelId === 'string'
        ? { kind: 'plan', levelId: o.levelId, ...(typeof o.planKind === 'string' ? { planKind: o.planKind } : {}), ...(typeof o.areaPlanId === 'string' ? { areaPlanId: o.areaPlanId } : {}), ...(typeof o.planViewId === 'string' && o.planViewId !== '' ? { planViewId: o.planViewId } : {}) }
        : null;
    case 'section':
      return typeof o.viewId === 'string' ? { kind: 'section', viewId: o.viewId } : null;
    case 'sheet':
      return typeof o.sheetId === 'string' ? { kind: 'sheet', sheetId: o.sheetId } : null;
    case 'detalhe':
      return typeof o.elementId === 'string' && o.elementId !== '' ? { kind: 'detalhe', elementId: o.elementId } : null;
    case 'face':
      return typeof o.elementId === 'string' && typeof o.face === 'string' && (o.layer === 'all' || (typeof o.layer === 'number' && Number.isInteger(o.layer) && o.layer >= 0))
        ? { kind: 'face', elementId: o.elementId, face: o.face as FaceSlot, layer: o.layer as FaceLayerTarget }
        : null;
    default:
      return null;
  }
}

function faceViewValida(valor: unknown): { elementId: Id; face: FaceSlot; layer: FaceLayerTarget } | null {
  if (!valor || typeof valor !== 'object') return null;
  const o = valor as Record<string, unknown>;
  if (typeof o.elementId !== 'string' || typeof o.face !== 'string') return null;
  if (o.layer !== 'all' && !(typeof o.layer === 'number' && Number.isInteger(o.layer) && o.layer >= 0)) return null;
  return { elementId: o.elementId, face: o.face as FaceSlot, layer: o.layer as FaceLayerTarget };
}

/**
 * Com o Render desligado na versão (`recursos.ts`), a sessão guardada abre sem ele: a aba some e, se era a vista ativa,
 * a vista vira a planta do nível guardado. Com o Render ligado devolve a própria sessão. Função pura.
 */
export function semRenderSeDesligado(s: Sessao): Sessao {
  if (renderHabilitado()) return s;
  const abas = s.openViews.filter((a) => a.kind !== 'render');
  if (s.view !== 'render' && abas.length === s.openViews.length) return s;
  if (s.view !== 'render') return { ...s, openViews: abas };
  // Era a vista ativa: cai na planta de piso do nível guardado, com a aba dela garantida.
  const planta: AbaDaSessao = { kind: 'plan', levelId: s.levelId };
  const temPlanta = abas.some((a) => a.kind === 'plan' && a.levelId === s.levelId && a.planKind === undefined && a.areaPlanId === undefined && a.planViewId === undefined);
  return { ...s, view: 'plan', planKind: 'floor', areaPlanId: null, sectionId: null, openViews: temPlanta ? abas : [...abas, planta] };
}

/** Valida o que veio do armazenamento: sessão estragada não pode travar a abertura. */
export function sessaoValida(valor: unknown): Sessao | null {
  if (!valor || typeof valor !== 'object') return null;
  const o = valor as Record<string, unknown>;
  const view = o.view;
  const vistas: VistaDaSessao[] = ['plan', '3d', 'section', 'sheet', 'detalhe', 'face', 'render'];
  if (typeof view !== 'string' || !vistas.includes(view as VistaDaSessao)) return null;
  if (typeof o.levelId !== 'string' || o.levelId === '') return null;
  if (typeof o.planKind !== 'string') return null;
  const pasta = typeof o.pasta === 'string' && o.pasta !== '' ? o.pasta : null;
  const abas = Array.isArray(o.openViews) ? o.openViews.map(abaValida).filter((a): a is AbaDaSessao => a !== null) : [];
  const fv = faceViewValida(o.faceView);
  return semRenderSeDesligado({
    pasta,
    view: view as VistaDaSessao,
    levelId: o.levelId,
    planKind: o.planKind,
    areaPlanId: typeof o.areaPlanId === 'string' ? o.areaPlanId : null,
    ...(typeof o.planViewId === 'string' && o.planViewId !== '' ? { planViewId: o.planViewId } : {}),
    sectionId: typeof o.sectionId === 'string' ? o.sectionId : null,
    ...(typeof o.detalheElementId === 'string' && o.detalheElementId !== '' ? { detalheElementId: o.detalheElementId } : {}),
    ...(fv ? { faceView: fv } : {}),
    openViews: abas,
  });
}

/**
 * Sessão pronta para o projeto aberto: planta de disciplina que não existe mais (ou que é de outro nível) vira planta
 * padrão, na vista ativa e nas abas; abas que ficam iguais depois disso não se repetem. Função pura.
 */
export function sessaoNoProjeto(s: Sessao, p: Pick<Project, 'planViews'>): Sessao {
  const { planViewId: ativa, openViews, ...resto } = s;
  const pv = normalizaPlanViewId(p, s.levelId, s.planKind, ativa);
  const vistos = new Set<string>();
  const abas: AbaDaSessao[] = [];
  for (const aba of openViews) {
    let a = aba;
    if (a.kind === 'plan' && a.planViewId !== undefined) {
      const { planViewId, ...sem } = a;
      const valido = normalizaPlanViewId(p, a.levelId, a.planKind, planViewId);
      a = valido ? { ...sem, planViewId: valido } : sem;
    }
    const chave = JSON.stringify(a);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    abas.push(a);
  }
  return semRenderSeDesligado({ ...resto, ...(pv ? { planViewId: pv } : {}), openViews: abas });
}

/** Grava a sessão (falha silenciosa: sem armazenamento, o F5 cai na tela de projetos). */
export function guardarSessao(sessao: Sessao): void {
  const s = armazem();
  if (!s) return;
  try {
    s.setItem(CHAVE, JSON.stringify(sessao));
  } catch {
    // Cota cheia ou armazenamento bloqueado: sem retomada, nada quebra.
  }
}

/** Sessão guardada, ou `null` quando esta é uma abertura nova (aba/app fechado). */
export function lerSessao(): Sessao | null {
  const s = armazem();
  if (!s) return null;
  try {
    const texto = s.getItem(CHAVE);
    return texto ? sessaoValida(JSON.parse(texto)) : null;
  } catch {
    return null;
  }
}

/** Esquece a sessão: usado ao voltar de propósito para a tela de projetos. */
export function limparSessao(): void {
  const s = armazem();
  if (!s) return;
  try {
    s.removeItem(CHAVE);
  } catch {
    // Sem armazenamento não há o que limpar.
  }
}

const CHAVE_GRAVIDADE = 'hestia.sessao.gravidade';

/** Guarda o botão Gravidade na sessão da aba (falha silenciosa). */
export function guardarGravidade(ligada: boolean): void {
  const s = armazem();
  if (!s) return;
  try {
    s.setItem(CHAVE_GRAVIDADE, ligada ? '1' : '0');
  } catch {
    // Sem armazenamento a escolha vale só até recarregar.
  }
}

/** Botão Gravidade guardado na sessão; desligado quando não há nada guardado ou o valor é inválido. */
export function lerGravidade(): boolean {
  const s = armazem();
  if (!s) return false;
  try {
    return s.getItem(CHAVE_GRAVIDADE) === '1';
  } catch {
    return false;
  }
}
