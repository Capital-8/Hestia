import type { SceneEntity, SceneSnapshot } from '@hestia/plugin-api';

/**
 * W9: instâncias do mesmo bloco repetem a malha (mesmo hash). No fio, só a primeira entidade leva os arrays; as demais
 * vão com o hash e `shared: true` (`CONTRATO-CENA §3.3`), o que corta o JSON do snapshot de N cópias para uma. A cena
 * guardada pelo host continua completa (a caixa de enquadramento da câmera varre as posições de todas as instâncias).
 */
export function compartilharMalhasRepetidas(entities: SceneEntity[]): SceneEntity[] {
  const vistas = new Set<string>();
  let mudou = false;
  const out = entities.map((entity) => {
    const mesh = entity.mesh;
    if (!mesh || mesh.shared) return entity;
    if (!vistas.has(mesh.hash)) {
      vistas.add(mesh.hash);
      return entity;
    }
    mudou = true;
    return { ...entity, mesh: { vertexCount: mesh.vertexCount, indexCount: mesh.indexCount, positions: [], indices: [], groups: mesh.groups, hash: mesh.hash, shared: true } };
  });
  return mudou ? out : entities;
}

/** Cópia do snapshot pronta para o fio, com as malhas repetidas só pelo hash. */
export function snapshotParaOFio(cena: SceneSnapshot): SceneSnapshot {
  const entities = compartilharMalhasRepetidas(cena.entities);
  return entities === cena.entities ? cena : { ...cena, entities };
}
