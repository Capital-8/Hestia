/**
 * Atualização incremental mínima de cena (Bloco 3).
 *
 * Quando uma edição altera apenas o posicionamento (`x`, `y`, `z`, `rotation`, `mirrored`) de
 * um ou mais componentes não-placa já presentes na cena enviada, atualiza somente as matrizes
 * `transform` dessas entidades, preservando as referências de todas as demais entidades,
 * materiais, texturas e luzes. Assim `diffCenaV2` roda por identidade em O(N) (< 1 ms) e envia
 * um único `entity.update` com `mesh.shared: true` (0 bytes de geometria).
 *
 * Controlado por `usarEdicaoIncremental` (`?incEdit=0` desativa); qualquer caso fora do
 * atalho ou erro devolve `null` para cair no caminho completo.
 */

import {
  ehFamiliaPlacaParametrica,
  isComponent,
  levelElevation,
  matrizDoComponente,
  type Component,
  type Project,
} from '@hestia/model';
import type { SceneEntity, SceneSnapshot } from '@hestia/plugin-api';
import { blocoVisivel, type EstadoDaVista } from './sceneVisibilidade.ts';

function lerChaveInicial(): boolean {
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search;
    if (search && new URLSearchParams(search).get('incEdit') === '0') return false;
  } catch {
    /* ambiente sem location */
  }
  return true;
}

let incrementalAtiva = lerChaveInicial();

export function usarEdicaoIncremental(): boolean {
  return incrementalAtiva;
}

export function definirEdicaoIncremental(ativa: boolean): void {
  incrementalAtiva = ativa;
}

const CAMPOS_TRANSFORM = new Set(['x', 'y', 'z', 'rotation', 'mirrored', 'order', 'mark']);

function somenteTransformMudou(a: Component, b: Component): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) {
    for (const k of new Set([...ka, ...kb])) {
      if (CAMPOS_TRANSFORM.has(k)) continue;
      if ((a as unknown as Record<string, unknown>)[k] !== (b as unknown as Record<string, unknown>)[k]) return false;
    }
    return true;
  }
  for (const k of ka) {
    if (CAMPOS_TRANSFORM.has(k)) continue;
    if ((a as unknown as Record<string, unknown>)[k] !== (b as unknown as Record<string, unknown>)[k]) return false;
  }
  return true;
}

/**
 * Tenta aplicar uma edição incremental direta sobre `cenaAntes` sem remontar `ModelScene`
 * nem acionar o worker de cena. Devolve `null` quando a edição precisa do caminho completo.
 */
export function tentarAtualizarCenaIncremental(
  projetoAntes: Project | null,
  cenaAntes: SceneSnapshot | null,
  projetoAgora: Project,
  revision: number,
  camera: SceneSnapshot['camera'],
  visibilidade?: EstadoDaVista,
): SceneSnapshot | null {
  if (!incrementalAtiva || !projetoAntes || !cenaAntes) return null;
  if (projetoAntes === projetoAgora) return null;
  if (projetoAntes.elements === projetoAgora.elements) return null;

  try {
    // Qualquer mudança fora de `elements` (além de `render`/`vento`) vai pelo caminho completo.
    const a = projetoAntes as unknown as Record<string, unknown>;
    const b = projetoAgora as unknown as Record<string, unknown>;
    let refCompartilhada = false;
    for (const chave of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (chave === 'elements' || chave === 'render' || chave === 'vento') continue;
      if (a[chave] !== b[chave]) return null;
      if (typeof a[chave] === 'object' && a[chave] !== null) refCompartilhada = true;
    }
    if (!refCompartilhada) return null;

    const elemsAntes = projetoAntes.elements;
    const elemsAgora = projetoAgora.elements;
    const idsAntes = Object.keys(elemsAntes);
    const idsAgora = Object.keys(elemsAgora);
    if (idsAgora.length > idsAntes.length) return null;

    const removidosIds = new Set<string>();
    const removidosVisiveis = new Set<string>();
    if (idsAgora.length < idsAntes.length) {
      for (const id of idsAntes) {
        if (elemsAgora[id] !== undefined) continue;
        const prev = elemsAntes[id];
        if (!prev || !isComponent(prev)) return null;
        if (ehFamiliaPlacaParametrica(projetoAntes.componentFamilies?.[prev.familyId])) return null;
        removidosIds.add(id);
        if (blocoVisivel(prev, visibilidade)) removidosVisiveis.add(id);
      }
      if (removidosIds.size === 0) return null;
    }

    const alterados: Component[] = [];
    for (const id of idsAgora) {
      const prev = elemsAntes[id];
      const next = elemsAgora[id];
      if (prev === next) {
        if (removidosIds.size > 0 && next) {
          const hostId = (next as unknown as { hostId?: string }).hostId;
          if (hostId && removidosIds.has(hostId)) return null;
        }
        continue;
      }
      if (!prev || !next) return null;
      if (!isComponent(prev) || !isComponent(next)) return null;
      if (ehFamiliaPlacaParametrica(projetoAgora.componentFamilies?.[next.familyId])) return null;
      if (!somenteTransformMudou(prev, next)) return null;
      if (blocoVisivel(prev, visibilidade) !== blocoVisivel(next, visibilidade)) return null;
      if (!blocoVisivel(next, visibilidade)) continue;
      alterados.push(next);
    }

    if (alterados.length === 0 && removidosIds.size === 0) return null;

    // Monta mapa rápido só dos ids alterados; entidades não alteradas mantêm a mesma referência.
    const novosTransforms = new Map<string, number[]>();
    for (const comp of alterados) {
      const cota = levelElevation(projetoAgora, comp.levelId);
      novosTransforms.set(comp.id, Array.from(matrizDoComponente({ ...comp, z: cota + comp.z })));
    }

    let atualizados = 0;
    let removidosNaCena = 0;
    const entities: SceneEntity[] = [];
    for (const ent of cenaAntes.entities) {
      if (removidosVisiveis.has(ent.id)) {
        removidosNaCena += 1;
        continue;
      }
      const novoXf = novosTransforms.get(ent.id);
      if (!novoXf) {
        entities.push(ent);
        continue;
      }
      atualizados += 1;
      // Garante que não estamos patchando uma malha que foi assada em coordenadas de mundo.
      const eraIdentidade =
        ent.transform.length === 16 &&
        ent.transform[0] === 1 && ent.transform[5] === 1 && ent.transform[10] === 1 && ent.transform[15] === 1 &&
        ent.transform[12] === 0 && ent.transform[13] === 0 && ent.transform[14] === 0 &&
        ent.transform[1] === 0 && ent.transform[2] === 0 && ent.transform[4] === 0 &&
        ent.transform[6] === 0 && ent.transform[8] === 0 && ent.transform[9] === 0;
      if (eraIdentidade && ent.mesh && ent.mesh.vertexCount > 0) {
        // Se a matriz anterior era identidade exata e a nova não é, só é seguro se a malha era local
        // (i.e., `comp.x/y/z` já era 0,0,0 e `rotation === 0` e `!mirrored`).
        const prev = elemsAntes[ent.id] as Component | undefined;
        if (!prev || prev.x !== 0 || prev.y !== 0 || prev.z + levelElevation(projetoAntes, prev.levelId) !== 0 || prev.rotation !== 0 || prev.mirrored) {
          throw new Error('malha em espaço de mundo detectada');
        }
      }
      entities.push({ ...ent, transform: novoXf });
    }

    if (atualizados !== alterados.length) return null;
    if (removidosNaCena !== removidosVisiveis.size) return null;

    return {
      ...cenaAntes,
      revision,
      camera,
      entities,
    };
  } catch {
    return null;
  }
}
