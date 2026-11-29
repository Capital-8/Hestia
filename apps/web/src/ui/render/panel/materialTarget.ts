import {
  baseEntityIdDe,
  baseMaterialIdDe,
  deMaterialDeBloco,
  isComponent,
  normalizarMaterial,
  resolverSlotInstancia,
  slotDeBloco,
  type AlvoMaterialElemento,
  type Furniture,
  type Material,
  type Project,
  type UsoMaterialCena,
} from '@hestia/model';
import { MATERIAIS_DE_COMPONENTE } from '@hestia/render';

function blocoParaMaterial(id: string, asset: NonNullable<NonNullable<Project['furniture']>['assets'][string]>, idx: number): Material {
  const fm = asset.materials[idx]!;
  const unico = deMaterialDeBloco(asset, fm);
  return normalizarMaterial({
    id,
    name: fm.name || id,
    color: unico.cor,
    hatch: 'none',
    gloss: unico.gloss,
    opacity: unico.opacidade,
    category: fm.category,
    cost: 0,
    unit: 'm2',
    aparencia: {
      cor: unico.cor,
      rugosidade: 1 - unico.gloss,
      metal: unico.metal,
      opacidade: unico.opacidade,
    },
  });
}

function aplicarAjusteVisual(mat: Material, ajuste: { cor?: string; gloss?: number; metal?: number; opacidade?: number }): Material {
  const nextColor = ajuste.cor ?? mat.color;
  const nextGloss = ajuste.gloss ?? mat.gloss;
  const nextOpacity = ajuste.opacidade ?? mat.opacity;
  return normalizarMaterial({
    ...mat,
    color: nextColor,
    gloss: nextGloss,
    opacity: nextOpacity,
    aparencia: {
      ...mat.aparencia,
      cor: nextColor,
      opacidade: nextOpacity,
      ...(ajuste.gloss !== undefined ? { rugosidade: 1 - ajuste.gloss } : {}),
      ...(ajuste.metal !== undefined ? { metal: ajuste.metal } : {}),
    },
  });
}

export function fallbackMaterialCena(id: string, name: string, color: string): Material {
  return normalizarMaterial({
    id,
    name,
    color,
    hatch: 'none',
    gloss: 0.25,
    opacity: 1,
    cost: 0,
    unit: 'm2',
  });
}

/**
 * Resolve o `Material` editável completo para qualquer origem (`projeto`, `componente` da
 * biblioteca, ou `bloco` importado GLB/SKP/OBJ), incluindo sobreposições de instância existentes.
 */
export function resolverMaterialParaEdicao(opts: {
  project?: Project;
  materialsMap: Readonly<Record<string, Material>>;
  sceneMaterials: readonly UsoMaterialCena[];
  catalog: readonly Material[];
  selectedId: string | null;
  pickedTarget: AlvoMaterialElemento | null;
}): Material | null {
  const { project, materialsMap, sceneMaterials, catalog, selectedId, pickedTarget } = opts;
  const targetMatId = selectedId ?? pickedTarget?.materialId ?? null;
  if (!targetMatId && !pickedTarget) return null;
  const baseMat = targetMatId ? baseMaterialIdDe(targetMatId) : '';

  if (project && pickedTarget) {
    const el = project.elements[baseEntityIdDe(pickedTarget.entityId)];
    const slot = pickedTarget.slotId ?? (el ? resolverSlotInstancia(project, el.id, baseMat) : undefined);
    if (el && (el.kind === 'furniture' || isComponent(el))) {
      const sob = slot ? el.sobreposicoes?.[slot] : undefined;
      if (sob?.tipo === 'ref') {
        const refMat = project.materials[sob.materialId] ?? materialsMap[sob.materialId];
        if (refMat) return refMat;
      }
      let base: Material | null = null;
      if (el.kind === 'furniture') {
        const furn = el as Furniture;
        const asset = project.furniture?.assets[furn.assetId];
        if (asset && asset.materials.length > 0) {
          const idx = asset.materials.findIndex(
            (fm, i) => fm.id === baseMat || fm.name === baseMat || slotDeBloco(asset, i) === slot,
          );
          const resolvedIdx = idx >= 0 ? idx : 0;
          const fm = asset.materials[resolvedIdx]!;
          base = project.materials[fm.id] ?? blocoParaMaterial(fm.id || baseMat || slot || 'mat_bloco', asset, resolvedIdx);
        }
      } else {
        const compId = baseMat || (slot?.startsWith('c:') ? slot.slice(2) : '');
        base = materialsMap[compId] ?? MATERIAIS_DE_COMPONENTE[compId] ?? null;
      }
      if (base) {
        return sob?.tipo === 'ajuste' ? aplicarAjusteVisual(base, sob) : base;
      }
    }
  }

  if (targetMatId) {
    const direct =
      materialsMap[targetMatId] ??
      materialsMap[baseMat] ??
      MATERIAIS_DE_COMPONENTE[targetMatId] ??
      MATERIAIS_DE_COMPONENTE[baseMat] ??
      catalog.find((m) => m.id === targetMatId || m.id === baseMat);
    if (direct) return direct;
  }

  if (project?.furniture?.assets && baseMat) {
    for (const asset of Object.values(project.furniture.assets)) {
      const idx = asset.materials.findIndex(
        (fm, i) => fm.id === baseMat || fm.name === baseMat || slotDeBloco(asset, i) === baseMat,
      );
      if (idx >= 0) {
        const fm = asset.materials[idx]!;
        return blocoParaMaterial(fm.id || baseMat, asset, idx);
      }
    }
  }

  const uso = targetMatId
    ? sceneMaterials.find((u) => u.materialId === targetMatId || u.materialId === baseMat)
    : undefined;
  return uso ? fallbackMaterialCena(uso.materialId, uso.name, uso.color) : null;
}
