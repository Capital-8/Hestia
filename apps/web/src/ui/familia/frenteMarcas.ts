import {
  folhaDoVaoNaGrade,
  frenteDosMarcados,
  type FolhaVao,
  type VaoResolvido,
} from '@hestia/model';

/*
 * Marcação dos vãos do modo Frente no 3D (F3D-3): funções puras, sem estado. Vive num módulo à parte para que a store
 * possa usar `marcarOuDesmarcar` sem importar o clique (que depende da store). `frente3dClique.ts` a reexporta.
 */

/** Alterna a marcação de `id`, preservando a ordem em que os vãos foram marcados e sem duplicar. */
export function marcarOuDesmarcar(marcados: readonly string[], id: string): string[] {
  return marcados.includes(id) ? marcados.filter((item) => item !== id) : [...marcados, id];
}

/** Vãos folha da família como células da grade (mm), para a área da frente dos vãos marcados. */
export function folhasDosVaos(vaos: readonly VaoResolvido[], grade: { xs: number[]; zs: number[] }): FolhaVao[] {
  const folhas: FolhaVao[] = [];
  for (const vao of vaos) {
    if (!vao.folha) continue;
    const folha = folhaDoVaoNaGrade(
      {
        id: vao.id,
        x0: vao.min[0] * 1000,
        x1: vao.max[0] * 1000,
        z0: vao.min[2] * 1000,
        z1: vao.max[2] * 1000,
      },
      grade,
    );
    if (folha !== null) folhas.push(folha);
  }
  return folhas;
}

/** Aviso da marcação atual (ou `null` quando ela forma uma frente): é o motivo que o fantasma vermelho mostra. */
export function avisoDaMarcacao(
  marcados: readonly string[],
  vaos: readonly VaoResolvido[],
  grade: { xs: number[]; zs: number[] },
): string | null {
  if (marcados.length === 0) return null;
  const area = frenteDosMarcados(marcados, folhasDosVaos(vaos, grade));
  return typeof area === 'string' ? area : null;
}
