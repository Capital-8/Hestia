/**
 * Vistas salvas da câmera do render (W28-C3b + G-video): slots 1–24 no projeto (`Ctrl+1…9` nos 9 primeiros).
 *
 * O projeto guarda a pose no bloco `render.views` (aditivo, fora do contrato do fio). Este módulo é
 * puro: converte a câmera da sessão para a forma persistida, valida o que veio do arquivo, reordena,
 * duplica e devolve a pose do slot. Nada aqui abre o app nem fala com o backend.
 */

import { RENDER_MAX_SAVED_VIEWS, type RenderSavedView, type RenderSavedViewPose } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';

/** Todos os slots de cena aceitos (1…24). */
export const SLOTS_VISTA: readonly number[] = Array.from({ length: RENDER_MAX_SAVED_VIEWS }, (_, i) => i + 1);
/** Os 9 slots ligados aos atalhos de teclado Ctrl+1…9 / 1…9. */
export const SLOTS_ATALHO: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const slotDeVistaValido = (slot: number): boolean =>
  Number.isInteger(slot) && slot >= 1 && slot <= RENDER_MAX_SAVED_VIEWS;

const THUMB_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const THUMB_MAX_CHARS = 131_072;

function ordenacaoVistas(a: RenderSavedView, b: RenderSavedView): number {
  const oa = a.order ?? a.slot;
  const ob = b.order ?? b.slot;
  return oa !== ob ? oa - ob : a.slot - b.slot;
}

const finito = (valor: unknown): valor is number => typeof valor === 'number' && Number.isFinite(valor);

function vetorValido(valor: unknown): valor is { x: number; y: number; z: number } {
  if (valor === null || typeof valor !== 'object') return false;
  const v = valor as Record<string, unknown>;
  return finito(v.x) && finito(v.y) && finito(v.z);
}

/** Pose persistida válida; qualquer campo faltando/NaN devolve `null` (nunca lança). */
export function poseDeVista(valor: unknown): SceneCamera | null {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  if (!vetorValido(v.position) || !vetorValido(v.target) || !vetorValido(v.up)) return null;
  const projection = v.projection === 'orthographic' ? 'orthographic' : v.projection === 'perspective' ? 'perspective' : null;
  if (!projection || !finito(v.fovY) || v.fovY <= 0 || !finito(v.orthoHeight) || v.orthoHeight < 0 ||
      !finito(v.near) || v.near <= 0 || !finito(v.far) || v.far <= v.near) {
    return null;
  }
  return {
    projection,
    position: { x: v.position.x, y: v.position.y, z: v.position.z },
    target: { x: v.target.x, y: v.target.y, z: v.target.z },
    up: { x: v.up.x, y: v.up.y, z: v.up.z },
    fovY: v.fovY,
    orthoHeight: v.orthoHeight,
    near: v.near,
    far: v.far,
  };
}

/** Pose da sessão copiada para a forma do projeto (sem compartilhar objetos com a sessão). */
export function poseParaVista(camera: SceneCamera): RenderSavedViewPose {
  return {
    projection: camera.projection === 'orthographic' ? 'orthographic' : 'perspective',
    position: { ...camera.position },
    target: { ...camera.target },
    up: { ...camera.up },
    fovY: camera.fovY,
    orthoHeight: camera.orthoHeight,
    near: camera.near,
    far: camera.far,
  };
}

/** Lista de vistas do projeto (ausente = nenhuma), validada e ordenada por `order` (ou `slot` em arquivos antigos). */
export function vistasDoProjeto(views: readonly RenderSavedView[] | undefined): RenderSavedView[] {
  if (!views) return [];
  const porSlot = new Map<number, RenderSavedView>();
  for (const vista of views) {
    if (!vista || !slotDeVistaValido(vista.slot)) continue;
    const pose = poseDeVista(vista.camera);
    if (!pose) continue;
    const thumb = typeof vista.thumb === 'string' && vista.thumb.length <= THUMB_MAX_CHARS && THUMB_RE.test(vista.thumb)
      ? vista.thumb
      : undefined;
    const order = typeof vista.order === 'number' && Number.isInteger(vista.order) && vista.order >= 0
      ? vista.order
      : undefined;
    const limpa: RenderSavedView = {
      ...(vista.name ? { name: vista.name } : {}),
      ...(vista.atmosphere ? { atmosphere: vista.atmosphere } : {}),
      ...(vista.savedAt ? { savedAt: vista.savedAt } : {}),
      ...(thumb ? { thumb } : {}),
      ...(order !== undefined ? { order } : {}),
      slot: vista.slot,
      camera: poseParaVista(pose),
    };
    porSlot.set(vista.slot, limpa);
  }
  return [...porSlot.values()].sort(ordenacaoVistas);
}

/** Câmera do slot N, ou `null` quando a vista não existe/é inválida. */
export function cameraDaVista(views: readonly RenderSavedView[] | undefined, slot: number): SceneCamera | null {
  if (!slotDeVistaValido(slot)) return null;
  const vista = vistasDoProjeto(views).find((entrada) => entrada.slot === slot);
  return vista ? poseDeVista(vista.camera) : null;
}

/** Salva (ou regrava) a pose no slot N, mantendo ordem e devolvendo a lista ordenada — o patch do `setRender`. */
export function salvarVista(
  views: readonly RenderSavedView[] | undefined,
  slot: number,
  camera: SceneCamera,
  extras: Pick<RenderSavedView, 'name' | 'atmosphere' | 'savedAt' | 'thumb' | 'order'> = {},
): RenderSavedView[] {
  const atuais = vistasDoProjeto(views);
  if (!slotDeVistaValido(slot)) return atuais;
  const porSlot = new Map<number, RenderSavedView>();
  for (const vista of atuais) porSlot.set(vista.slot, vista);
  const existente = porSlot.get(slot);
  // Regravar mantém o nome, a miniatura anterior (se não vier outra) e a posição na faixa.
  const nome = extras.name ?? existente?.name;
  const thumb = extras.thumb ?? existente?.thumb;
  const maxOrder = atuais.reduce((acc, v) => Math.max(acc, v.order ?? v.slot), 0);
  const order = extras.order ?? existente?.order ?? maxOrder + 1;
  porSlot.set(slot, {
    ...(extras.atmosphere ? { atmosphere: extras.atmosphere } : {}),
    ...(extras.savedAt ? { savedAt: extras.savedAt } : {}),
    ...(nome ? { name: nome } : {}),
    ...(thumb ? { thumb } : {}),
    order,
    slot,
    camera: poseParaVista(camera),
  });
  return [...porSlot.values()].sort(ordenacaoVistas);
}

/** Renomeia a cena do slot N (nome vazio volta ao padrão "Cena N"). */
export function renomearVista(views: readonly RenderSavedView[] | undefined, slot: number, nome: string): RenderSavedView[] {
  return vistasDoProjeto(views).map((vista) => {
    if (vista.slot !== slot) return vista;
    const { name: _antigo, ...resto } = vista;
    const limpo = nome.trim().slice(0, 80);
    return limpo ? { ...resto, name: limpo } : resto;
  });
}

/** Remove a cena do slot N. */
export function removerVista(views: readonly RenderSavedView[] | undefined, slot: number): RenderSavedView[] {
  return vistasDoProjeto(views).filter((vista) => vista.slot !== slot);
}

/** Move a cena `origemSlot` para a posição da cena `destinoSlot`, renumerando `order` consecutivamente (0..n-1). */
export function reordenarVistas(
  views: readonly RenderSavedView[] | undefined,
  origemSlot: number,
  destinoSlot: number,
): RenderSavedView[] {
  const lista = vistasDoProjeto(views);
  if (origemSlot === destinoSlot) return lista;
  const de = lista.findIndex((v) => v.slot === origemSlot);
  const para = lista.findIndex((v) => v.slot === destinoSlot);
  if (de < 0 || para < 0) return lista;
  const reordenada = [...lista];
  const [movida] = reordenada.splice(de, 1);
  if (!movida) return lista;
  reordenada.splice(para, 0, movida);
  return reordenada.map((vista, idx) => ({ ...vista, order: idx }));
}

/** Duplica a cena de `slot` para o próximo slot livre logo após ela na ordem visual (ou devolve inalterado se cheio). */
export function duplicarVista(
  views: readonly RenderSavedView[] | undefined,
  slot: number,
  padraoNome: (n: number) => string = (n) => `Cena ${n}`,
  sufixoCopia = '(cópia)',
): RenderSavedView[] {
  const lista = vistasDoProjeto(views);
  const livre = slotLivre(lista);
  const origemIdx = lista.findIndex((v) => v.slot === slot);
  if (livre === null || origemIdx < 0) return lista;
  const origem = lista[origemIdx]!;
  const nomeBase = origem.name ?? padraoNome(origem.slot);
  const nomeCopia = `${nomeBase} ${sufixoCopia}`.trim().slice(0, 80);
  const copia: RenderSavedView = {
    ...origem,
    camera: poseParaVista(origem.camera),
    slot: livre,
    name: nomeCopia,
    savedAt: new Date().toISOString(),
  };
  const proxima = [...lista];
  proxima.splice(origemIdx + 1, 0, copia);
  return proxima.map((vista, idx) => ({ ...vista, order: idx }));
}

/** Próximo slot livre (1…24), ou `null` quando todos os 24 estiverem ocupados. */
export function slotLivre(views: readonly RenderSavedView[] | undefined): number | null {
  const usados = new Set(vistasDoProjeto(views).map((vista) => vista.slot));
  return SLOTS_VISTA.find((slot) => !usados.has(slot)) ?? null;
}
