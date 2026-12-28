/**
 * Exportação deduplicada de componentes da biblioteca em espaço local + `transform` mundo.
 *
 * Em projetos grandes (`projeto-0.3.0`: 3.400 componentes → 125 layouts únicos), evita assar
 * cada instância em coordenadas de mundo na `ModelScene` headless e reduz drasticamente o blob
 * binário `HSR1` enviado ao motor. Controlado pela chave `usarInstanciasComponentes` (`?compInst=0`
 * desativa para comparação/reserva).
 */

import { isComponent, meshHashOf, type Project } from '@hestia/model';
import type { SceneMesh } from '@hestia/plugin-api';
import { obterMalhaLocalComponente } from '@hestia/render';
import { blocoVisivel, type EstadoDaVista } from './sceneVisibilidade.ts';

const CACHE_NORMALIZADA = new WeakMap<SceneMesh, { validos: ReadonlySet<string>; mesh: SceneMesh }>();

function lerChaveInicial(): boolean {
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search;
    if (search && new URLSearchParams(search).get('compInst') === '0') return false;
  } catch {
    /* ambiente sem location */
  }
  return true;
}

let instanciasAtivas = lerChaveInicial();

export function usarInstanciasComponentes(): boolean {
  return instanciasAtivas;
}

export function definirInstanciasComponentes(ativa: boolean): void {
  instanciasAtivas = ativa;
}

/**
 * Extrai malhas locais compartilhadas e matrizes mundo para todos os componentes visíveis não-placa.
 * Placas paramétricas continuam saindo da camada `placas3d` da `ModelScene`.
 */
export function extrairComponentesLocais(
  p: Project,
  ocultos: ReadonlySet<string> = new Set(),
  categoriasOcultas?: EstadoDaVista['categoriasOcultas'],
  materiaisValidos?: ReadonlySet<string>,
): { meshes: Map<string, SceneMesh>; transforms: Map<string, number[]> } {
  const meshes = new Map<string, SceneMesh>();
  const transforms = new Map<string, number[]>();
  const vis: EstadoDaVista | undefined =
    ocultos.size > 0 || (categoriasOcultas && categoriasOcultas.size > 0)
      ? { ocultos, ...(categoriasOcultas ? { categoriasOcultas } : {}) }
      : undefined;
  for (const el of Object.values(p.elements)) {
    if (!isComponent(el)) continue;
    if (!blocoVisivel(el, vis)) continue;
    const local = obterMalhaLocalComponente(p, el);
    if (!local) continue;
    if (categoriasOcultas?.has(local.category)) continue;
    let mesh: SceneMesh = local.mesh;
    // Garante que nenhum grupo cite material fora do conjunto exportado (mesma regra de `extractElementMeshes`),
    // mantendo hash `HSM1` coerente com os grupos e compartilhamento entre instâncias iguais.
    if (materiaisValidos && mesh.groups.some((g) => g.materialId !== null && !materiaisValidos.has(g.materialId))) {
      const hit = CACHE_NORMALIZADA.get(mesh);
      if (hit && hit.validos === materiaisValidos) {
        mesh = hit.mesh;
      } else {
        const groups = mesh.groups.map((g) => ({
          ...g,
          materialId: g.materialId !== null && materiaisValidos.has(g.materialId) ? g.materialId : null,
        }));
        const normalizada: SceneMesh = {
          ...mesh,
          groups,
          hash: meshHashOf({
            positions: mesh.positions,
            indices: mesh.indices,
            groups,
            ...(mesh.uvs ? { uvs: mesh.uvs } : {}),
          }),
        };
        CACHE_NORMALIZADA.set(mesh, { validos: materiaisValidos, mesh: normalizada });
        mesh = normalizada;
      }
    }
    meshes.set(el.id, mesh);
    transforms.set(el.id, local.transform);
  }
  return { meshes, transforms };
}
