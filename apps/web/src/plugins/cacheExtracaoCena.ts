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
  /** Impressão digital do conteúdo do trecho (preenchida por `ordenarContribs`). */
  impressao?: string;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
let visto = new Uint32Array(1024);
let ordem = new Int32Array(1024);
let geracao = 0;

/**
 * Impressão digital (128 bits, em hex) do CONTEÚDO que a extração lê de um trecho de uma malha: os vértices referenciados
 * (posição e UV) na ordem em que o trecho os usa e o padrão de reaproveitamento de vértices (a extração remapeia por vértice).
 * Não depende de uuid, versão do buffer nem de posição absoluta do vértice no buffer: o lote fundido de um nível editado
 * troca de uuid e desloca índices, mas o trecho de um elemento que não mudou dá a mesma impressão e o cache o reaproveita.
 */
export function impressaoDoTrecho(mesh: THREE.Mesh, desde: number, quantos: number): string {
  const geom = mesh.geometry;
  const pos = geom.getAttribute('position');
  const uv = geom.getAttribute('uv');
  const index = geom.index;
  const nVert = pos.count;
  if (visto.length < nVert) {
    visto = new Uint32Array(Math.max(nVert, visto.length * 2));
    ordem = new Int32Array(visto.length);
  }
  geracao += 1;
  if (geracao >= 0xfffffff0) {
    visto.fill(0);
    geracao = 1;
  }
  let h1 = 0x811c9dc5 ^ quantos;
  let h2 = 0x9e3779b9 ^ (uv ? 1 : 0);
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  const misturar = (w: number): void => {
    h1 = Math.imul(h1 ^ w, 0x01000193);
    h2 = Math.imul((h2 ^ w) + 0x7f4a7c15, 0x85ebca6b);
    h2 ^= h2 >>> 13;
    h3 = Math.imul(h3 + w, 0xcc9e2d51);
    h3 = (h3 << 15) | (h3 >>> 17);
    h4 = Math.imul(h4 ^ (w + 0x165667b1), 0x27d4eb2f);
    h4 ^= h4 >>> 15;
  };
  const flutuante = (v: number): void => {
    f32[0] = v;
    misturar(u32[0]!);
  };
  let proximo = 0;
  const fim = desde + quantos;
  for (let i = desde; i < fim; i++) {
    const vi = index ? index.getX(i) : i;
    if (visto[vi] === geracao) {
      misturar(ordem[vi]!);
      continue;
    }
    visto[vi] = geracao;
    ordem[vi] = proximo;
    misturar(proximo++);
    flutuante(pos.getX(vi));
    flutuante(pos.getY(vi));
    flutuante(pos.getZ(vi));
    if (uv) {
      flutuante(uv.getX(vi));
      flutuante(uv.getY(vi));
    }
  }
  const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2) + hex(h3) + hex(h4);
}

const matrizEmTexto = (m: THREE.Matrix4): string => {
  const e = m.elements;
  return `${e[0]},${e[1]},${e[2]},${e[3]},${e[4]},${e[5]},${e[6]},${e[7]},${e[8]},${e[9]},${e[10]},${e[11]},${e[12]},${e[13]},${e[14]},${e[15]}`;
};

/**
 * Preenche `impressao` de cada trecho e os coloca numa ordem que só depende do CONTEÚDO (material, impressão, matriz), não
 * da ordem em que a cena 3D guardou as malhas. Os lotes por material da `ModelScene` mantêm a ordem de criação entre edições
 * (grupo apagado e recriado vai para o fim), então o lote reaproveitado e o refeito do zero listam as malhas em ordens
 * diferentes; sem isto a malha do contrato (ordem dos grupos e dos vértices, logo o hash) diferiria entre
 * a montagem incremental e a do zero. `memo` evita refazer a impressão do mesmo trecho (instâncias).
 */
export function ordenarContribs(contribs: ContribExtracao[], memo: Map<string, string>): void {
  const mats = new Map<ContribExtracao, string>();
  for (const c of contribs) {
    const geom = c.mesh.geometry;
    const pos = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    const idx = geom.index;
    const chaveMemo = `${geom.uuid}|${'version' in pos ? pos.version : -1}|${uv && 'version' in uv ? uv.version : -1}|${idx?.version ?? -1}|${c.desde}:${c.quantos}`;
    let impressao = memo.get(chaveMemo);
    if (impressao === undefined) {
      impressao = impressaoDoTrecho(c.mesh, c.desde, c.quantos);
      memo.set(chaveMemo, impressao);
    }
    c.impressao = impressao;
    mats.set(c, matrizEmTexto(c.matrix));
  }
  if (contribs.length < 2) return;
  const cmp = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
  contribs.sort(
    (a, b) =>
      cmp(a.chaveMat, b.chaveMat) ||
      cmp(a.materialGrupo ?? '', b.materialGrupo ?? '') ||
      cmp(a.impressao!, b.impressao!) ||
      cmp(mats.get(a)!, mats.get(b)!),
  );
}

/**
 * Assinatura determinística de todos os trechos de geometria que compõem a malha de uma entidade: material, matriz e a
 * impressão digital do CONTEÚDO de cada trecho (não o uuid/versão do buffer, que mudam quando o lote fundido do nível é
 * refeito mesmo para elementos que não mudaram). Os trechos já vêm ordenados e com `impressao` (`ordenarContribs`).
 */
export function assinaturaContribsEntidade(materialPrincipal: string | null, contribs: readonly ContribExtracao[]): string {
  const partes: string[] = [materialPrincipal ?? ''];
  for (const c of contribs) {
    const impressao = c.impressao ?? impressaoDoTrecho(c.mesh, c.desde, c.quantos);
    partes.push(`${c.chaveMat}|${c.materialGrupo ?? ''}|${impressao}|${matrizEmTexto(c.matrix)}`);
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
