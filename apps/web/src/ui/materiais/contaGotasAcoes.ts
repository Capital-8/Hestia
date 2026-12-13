import {
  baseEntityIdDe,
  baseMaterialIdDe,
  comandosSubstituirMaterial,
  comandosTornarMaterialUnico,
  resumirUsoMaterial,
  type AlvoMaterialElemento,
  type Command,
  type Material,
  type Project,
  type ResumoUsoMaterial,
} from '@hestia/model';

/**
 * Ações do conta-gotas (3D normal, Render e editor de móveis). Funções puras sobre o projeto e um `store` mínimo:
 * cada ação vira UM lote de comandos, então um desfazer a reverte inteira.
 */

export interface LojaMateriais {
  readonly project: Project;
  exec(command: Command, label?: string): void;
}

/** Contagem do aviso: faces, elementos e pavimentos que usam o material. */
export function resumoDoConta(project: Project, materialId: string): ResumoUsoMaterial {
  return resumirUsoMaterial(project, baseMaterialIdDe(materialId));
}

export interface ResultadoAcao {
  /** Id do material resultante (cópia ou destino); `null` se nada mudou. */
  materialId: string | null;
  /** Elementos afetados. */
  afetados: number;
}

const NADA: ResultadoAcao = { materialId: null, afetados: 0 };

/** "Tornar único": copia o material (entra na biblioteca do projeto como "… (cópia)") só para o elemento clicado. */
export function acaoTornarUnico(
  loja: LojaMateriais,
  alvo: AlvoMaterialElemento,
  escopo: 'elemento' | 'face',
  nomeDaCopia: (nomeOriginal: string) => string,
  base?: Material | null,
): ResultadoAcao {
  const original = loja.project.materials[baseMaterialIdDe(alvo.materialId)] ?? base ?? null;
  const novoNome = nomeDaCopia(original?.name ?? alvo.materialId);
  const res = comandosTornarMaterialUnico(loja.project, alvo, { novoNome, escopo }, base);
  if (!res) return NADA;
  loja.exec({ type: 'batch', commands: res.commands }, 'render.materials.makeUnique');
  return { materialId: res.novoMaterial.id, afetados: 1 };
}

/** "Substituir por outro": em todos os elementos que usam o material ou só nos `elementIds`. */
export function acaoSubstituir(
  loja: LojaMateriais,
  deId: string,
  para: Material,
  elementIds?: readonly string[],
): ResultadoAcao {
  const cmds = comandosSubstituirMaterial(loja.project, deId, para, elementIds ? { elementIds } : {});
  if (cmds.length === 0) return NADA;
  const antes = resumirUsoMaterial(loja.project, deId).elementIds.length;
  loja.exec({ type: 'batch', commands: cmds }, 'render.materials.replace');
  const depois = resumirUsoMaterial(loja.project, deId).elementIds.length;
  return { materialId: para.id, afetados: Math.max(0, antes - depois) };
}

/** Elementos que usam o material, para "Selecionar todos que usam". */
export function elementosQueUsam(project: Project, materialId: string): string[] {
  return resumirUsoMaterial(project, baseMaterialIdDe(materialId)).elementIds;
}

/** Id base do elemento clicado (sem sufixo de sub-peça). */
export function elementoDoAlvo(alvo: AlvoMaterialElemento): string {
  return baseEntityIdDe(alvo.entityId);
}
