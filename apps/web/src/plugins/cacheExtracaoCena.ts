/**
 * Cache incremental de extração de malhas por entidade (`Three.Object3D` -> `SceneMesh`).
 *
 * Evita re-transformar vértices e recalcular o BLAKE3 canônico (`HSM1`) de elementos cuja
 * geometria, versão de buffers, matriz de mundo e material não mudaram entre edições do projeto.
 */

import * as THREE from 'three';
import type { SceneMesh } from '@hestia/plugin-api';

export interface ContribExtracao {
  chaveMat: string;
  materialGrupo: string | null;
  origem: string;
  mesh: THREE.Mesh;
  matrix: THREE.Matrix4;
  desde: number;
  quantos: number;
}

/**
 * Assinatura determinística de todos os trechos de geometria que compõem a malha de uma entidade.
 * Mudança em qualquer `BufferAttribute.version`, `geometry.uuid`, faixa, matriz ou material gera
 * uma assinatura diferente sem copiar arrays nem calcular BLAKE3.
 */
export function assinaturaContribsEntidade(
  materialPrincipal: string | null,
  contribs: readonly ContribExtracao[],
): string {
  const partes: string[] = [materialPrincipal ?? ''];
  for (const c of contribs) {
    const geom = c.mesh.geometry;
    const pos = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    const idx = geom.index;
    const e = c.matrix.elements;
    const mat =
      `${e[0]},${e[1]},${e[2]},${e[3]},` +
      `${e[4]},${e[5]},${e[6]},${e[7]},` +
      `${e[8]},${e[9]},${e[10]},${e[11]},` +
      `${e[12]},${e[13]},${e[14]},${e[15]}`;
    const posVer = pos && 'version' in pos ? pos.version : -1;
    const uvVer = uv && 'version' in uv ? uv.version : -1;
    partes.push(
      `${c.chaveMat}|${c.materialGrupo ?? ''}|${c.origem}|${geom.uuid}|` +
        `${posVer}|${uvVer}|${idx?.version ?? -1}|` +
        `${c.desde}:${c.quantos}|${mat}`,
    );
  }
  return partes.join(';');
}

export class CacheExtracaoCena {
  private readonly entradas = new Map<string, { chave: string; mesh: SceneMesh }>();
  acertos = 0;
  faltas = 0;

  obter(id: string, chave: string): SceneMesh | null {
    const item = this.entradas.get(id);
    if (item && item.chave === chave) {
      this.acertos += 1;
      return item.mesh;
    }
    this.faltas += 1;
    return null;
  }

  definir(id: string, chave: string, mesh: SceneMesh): void {
    this.entradas.set(id, { chave, mesh });
  }

  /** Remove do cache entidades que deixaram de existir na cena extraída. */
  podar(idsAtivos: ReadonlySet<string>): void {
    for (const id of this.entradas.keys()) {
      if (!idsAtivos.has(id)) this.entradas.delete(id);
    }
  }

  estatisticas(): { acertos: number; faltas: number; tamanho: number } {
    return { acertos: this.acertos, faltas: this.faltas, tamanho: this.entradas.size };
  }

  resetarEstatisticas(): void {
    this.acertos = 0;
    this.faltas = 0;
  }

  limpar(): void {
    this.entradas.clear();
    this.acertos = 0;
    this.faltas = 0;
  }
}
