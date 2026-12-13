import type { PecaResolvida } from '@hestia/engine';
import { editor } from '../../editor/controller.ts';
import {
  definirMaterialDaFace,
  definirMaterialDaPeca,
  normalizarMaterial,
  type Familia,
  type FacePeca,
  type Material,
} from '@hestia/model';

/**
 * Conta-gotas do editor de móveis: onde um material aparece (peças e faces), e as trocas feitas como UMA receita do
 * histórico da família (um desfazer por ação). A contagem segue o aviso do 3D normal: faces, peças, pavimentos (um móvel
 * é um só pavimento, então a contagem de pavimentos é sempre 1 quando há uso).
 */

export interface UsoMaterialPeca {
  pecaId: string;
  /** Faces com este material explícito; vazio com `inteira` = a peça toda usa. */
  faces: FacePeca[];
  /** A peça usa o material no corpo (não só em faces avulsas). */
  inteira: boolean;
}

export interface ContaGotasFamilia {
  materialId: string;
  pecas: UsoMaterialPeca[];
  /** Peça e face clicadas (alvo do "Tornar único"). */
  clicada: { pecaId: string; face: FacePeca | null } | null;
}

const FACES: readonly FacePeca[] = ['frente', 'fundo', 'topo', 'base', 'esq', 'dir'];

export function usosDoMaterial(pecas: readonly PecaResolvida[], materialId: string): UsoMaterialPeca[] {
  const out: UsoMaterialPeca[] = [];
  for (const p of pecas) {
    const faces = FACES.filter((f) => p.faces?.[f]?.material === materialId);
    const inteira = p.material === materialId;
    if (inteira || faces.length > 0) out.push({ pecaId: p.id, faces, inteira });
  }
  return out;
}

/** Contagem do aviso: cada face destacada conta uma; uma peça inteira conta as seis faces. */
export function resumoFamilia(usos: readonly UsoMaterialPeca[]): { faces: number; elementos: number; pavimentos: number } {
  const faces = usos.reduce((n, u) => n + (u.inteira ? 6 : u.faces.length), 0);
  return { faces, elementos: usos.length, pavimentos: usos.length > 0 ? 1 : 0 };
}

/** Troca `de` por `para` nas peças/faces do uso (todas ou só `somente`). */
export function substituirNaFamilia(f: Familia, usos: readonly UsoMaterialPeca[], para: string, somente?: ReadonlySet<string>): string | null {
  for (const u of usos) {
    if (somente && !somente.has(u.pecaId)) continue;
    if (u.inteira) {
      const erro = definirMaterialDaPeca(f, u.pecaId, para);
      if (erro) return erro;
    }
    for (const face of u.faces) {
      const erro = definirMaterialDaFace(f, u.pecaId, face, para);
      if (erro) return erro;
    }
  }
  return null;
}

/** Aplica `para` só na peça (ou só na face) clicada. */
export function aplicarNaClicada(f: Familia, clicada: NonNullable<ContaGotasFamilia['clicada']>, escopo: 'elemento' | 'face', para: string): string | null {
  if (escopo === 'face' && clicada.face !== null) return definirMaterialDaFace(f, clicada.pecaId, clicada.face, para);
  return definirMaterialDaPeca(f, clicada.pecaId, para);
}

/** Copia o material para a biblioteca única do projeto ("… (cópia)"), com a mesma aparência em todo lugar. */
export function criarCopiaDoMaterial(base: Material, nome: string): Material {
  const existentes = editor.project.materials;
  let id = `${base.id}_copia`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 48);
  for (let i = 2; id in existentes; i += 1) id = `${base.id}_copia_${i}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 48);
  const copia = normalizarMaterial({ ...structuredClone(base), id, name: nome });
  editor.store.exec({ type: 'upsertMaterial', material: copia }, 'matpro_tornar_unico');
  return copia;
}
