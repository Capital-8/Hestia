/**
 * Vistas salvas da câmera do render (W28-C3b): slots 1–9 no projeto.
 *
 * O projeto guarda a pose no bloco `render.views` (aditivo, fora do contrato do fio). Este módulo é
 * puro: converte a câmera da sessão para a forma persistida, valida o que veio do arquivo e devolve a
 * pose do slot. Nada aqui abre o app nem fala com o backend.
 */

import type { RenderSavedView, RenderSavedViewPose } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';

/** Slots válidos (Ctrl+N grava, N restaura). */
export const SLOTS_VISTA: readonly RenderSavedView['slot'][] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const slotDeVistaValido = (slot: number): slot is RenderSavedView['slot'] =>
  Number.isInteger(slot) && slot >= 1 && slot <= 9;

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

/** Lista de vistas do projeto (ausente = nenhuma), só com entradas válidas e ordenada por slot. */
export function vistasDoProjeto(views: readonly RenderSavedView[] | undefined): RenderSavedView[] {
  if (!views) return [];
  const porSlot = new Map<number, RenderSavedView>();
  for (const vista of views) {
    if (!vista || !slotDeVistaValido(vista.slot)) continue;
    const pose = poseDeVista(vista.camera);
    if (!pose) continue;
    porSlot.set(vista.slot, { ...vista, slot: vista.slot, camera: poseParaVista(pose) });
  }
  return [...porSlot.values()].sort((a, b) => a.slot - b.slot);
}

/** Câmera do slot N, ou `null` quando a vista não existe/é inválida. */
export function cameraDaVista(views: readonly RenderSavedView[] | undefined, slot: number): SceneCamera | null {
  if (!slotDeVistaValido(slot)) return null;
  const vista = vistasDoProjeto(views).find((entrada) => entrada.slot === slot);
  return vista ? poseDeVista(vista.camera) : null;
}

/** Salva (ou regrava) a pose no slot N, devolvendo a lista ordenada — o patch do `setRender`. */
export function salvarVista(
  views: readonly RenderSavedView[] | undefined,
  slot: number,
  camera: SceneCamera,
  extras: Pick<RenderSavedView, 'name' | 'atmosphere' | 'savedAt'> = {},
): RenderSavedView[] {
  if (!slotDeVistaValido(slot)) return vistasDoProjeto(views);
  const porSlot = new Map<number, RenderSavedView>();
  for (const vista of vistasDoProjeto(views)) porSlot.set(vista.slot, vista);
  // Regravar mantém o nome que o usuário deu, salvo se vier um novo.
  const nome = extras.name ?? porSlot.get(slot)?.name;
  porSlot.set(slot, { ...extras, ...(nome ? { name: nome } : {}), slot, camera: poseParaVista(camera) });
  return [...porSlot.values()].sort((a, b) => a.slot - b.slot);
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

/** Próximo slot livre (1…9), ou `null` quando as nove estão ocupadas. */
export function slotLivre(views: readonly RenderSavedView[] | undefined): RenderSavedView['slot'] | null {
  const usados = new Set(vistasDoProjeto(views).map((vista) => vista.slot));
  return SLOTS_VISTA.find((slot) => !usados.has(slot)) ?? null;
}
