import type { Id, Material, Project } from '@hestia/model';
import {
  RENDER_CONTRACT,
  SCENE_AXES,
  SCENE_UNITS,
  type SceneMaterial,
  type SceneSnapshot,
  type SceneTexture,
} from '@hestia/plugin-api';
import {
  ACABAMENTOS_PROCEDURAIS,
  APARENCIA_VIDRO,
  MATERIAIS_DE_COMPONENTE,
} from '@hestia/render';
import { baseAtual, catalogoEmCache } from '../../editor/texturasOnline.ts';
import { resolverMaterial, type ContextoMaterial } from '../../plugins/resolverMaterial.ts';
import { texturaProceduralDoMaterial, texturasDoMaterial } from '../../plugins/sceneTexturas.ts';
import { emDesktopComRender } from '../portaTauri.ts';
import { prepararTexturasDaCena } from '../integracao/aberturaQuente.ts';
import { completarMapasDaBiblioteca } from '../integracao/complementosTextura.ts';
import { cameraInicial } from '../camera/orbit.ts';

export interface MaterialSceneBundle {
  material: SceneMaterial;
  textures: SceneTexture[];
}

export interface MaterialSceneBatch {
  materials: SceneMaterial[];
  textures: SceneTexture[];
}

function clonarVarianteSceneMaterial(base: SceneMaterial, idVariante: string, existente?: SceneMaterial): SceneMaterial {
  const sufixo = idVariante.slice(base.id.length);
  const semUv = sufixo.includes('#nu');
  const duplaFace = sufixo.includes('#ds') || existente?.doubleSided === true || base.doubleSided === true;
  const semTexturasUv = semUv ? base.textures?.filter((t) => {
    const tex = t.textureId;
    return !tex.startsWith('bloco-');
  }) : base.textures;
  return {
    ...base,
    id: idVariante,
    ...(duplaFace ? { doubleSided: true } : {}),
    ...(semUv ? {
      ...(semTexturasUv && semTexturasUv.length > 0 ? { textures: semTexturasUv } : {}),
      ...(semTexturasUv && semTexturasUv.length === 0 ? { textures: undefined, textureMapping: undefined } : {}),
    } : {}),
  };
}

/**
 * Expande um `Material` editado para o lote de `SceneMaterial` necessário em `scene.materials.update`:
 * inclui o id base, quaisquer variantes geradas na cena (`<id>#nu`, `<id>#ds`, `<id>#<vidro>`) e
 * ids explícitos de instância/alvo repassados pelo conta-gotas (`alvosExtras`).
 */
export function expandirMateriaisParaScene(
  projeto: Project,
  material: Material,
  cenaAtual: SceneSnapshot | null,
  opcoes: { desktop?: boolean; idsAlvo?: Iterable<string> } = {},
): MaterialSceneBatch | null {
  const bundle = converterMaterialParaScene(projeto, material, opcoes);
  if (!bundle) return null;
  const saida = new Map<string, SceneMaterial>();
  saida.set(bundle.material.id, bundle.material);

  const prefixo = `${material.id}#`;
  if (cenaAtual) {
    for (const sm of cenaAtual.materials) {
      if (sm.id === material.id || sm.id.startsWith(prefixo)) {
        saida.set(sm.id, clonarVarianteSceneMaterial(bundle.material, sm.id, sm));
      }
    }
  }
  if (opcoes.idsAlvo) {
    for (const idAlvo of opcoes.idsAlvo) {
      if (!idAlvo) continue;
      const existente = cenaAtual?.materials.find((sm) => sm.id === idAlvo);
      saida.set(idAlvo, idAlvo === bundle.material.id
        ? bundle.material
        : clonarVarianteSceneMaterial(bundle.material, idAlvo, existente));
    }
  }
  return {
    materials: [...saida.values()],
    textures: bundle.textures,
  };
}

/**
 * Converte um `Material` do projeto para `{ material, textures }` do contrato
 * usando o mesmo caminho único de `buildSceneContent` + `completarMapasDaBiblioteca`,
 * porém sem remontar geometria da cena.
 */
export function converterMaterialParaScene(
  projeto: Project,
  material: Material,
  opcoes: { desktop?: boolean } = {},
): MaterialSceneBundle | null {
  const desktop = opcoes.desktop ?? emDesktopComRender();
  const base = desktop ? baseAtual() : '';
  const catalogo = desktop ? catalogoEmCache(base) : null;
  const materiais: Record<Id, Material> = {
    ...projeto.materials,
    [material.id]: material,
  };
  const ctx: ContextoMaterial = {
    materiais,
    componentes: MATERIAIS_DE_COMPONENTE,
    vidro: APARENCIA_VIDRO,
    assets: projeto.furniture?.assets ?? {},
    catalogo,
    base,
    procedurais: desktop,
    acabamentosProcedurais: ACABAMENTOS_PROCEDURAIS,
  };
  const res = resolverMaterial(ctx, { tipo: 'projeto', materialId: material.id });
  if (!res) return null;

  const texturasMap = new Map<string, SceneTexture>();
  const tx = texturasDoMaterial(material, catalogo, base);
  if (tx) {
    for (const t of tx.texturas) texturasMap.set(t.id, t);
  }
  const procedural = desktop ? texturaProceduralDoMaterial(res.material) : null;
  if (procedural) texturasMap.set(procedural.id, procedural);

  const projetoComMaterial = { ...projeto, materials: materiais };
  const completado = completarMapasDaBiblioteca(
    { projectName: projeto.name || 'Projeto', entities: [], materials: [res.scene], textures: [...texturasMap.values()] },
    projetoComMaterial,
    { catalogo, base, locais: desktop },
  );
  return {
    material: completado.materials[0] ?? res.scene,
    textures: completado.textures,
  };
}

/**
 * Se a mudança no projeto tocou APENAS entradas já existentes em `project.materials`
 * (ou seja, nenhuma geometria/entidade/sobreposição/luz foi alterada e nenhum material
 * novo foi adicionado nem removido), devolve a lista de materiais alterados para ir pelo
 * caminho rápido `scene.materials.update`.
 */
export function materiaisMudaramSomente(
  antes: Project | null,
  agora: Project,
): Material[] | null {
  if (!antes || antes === agora) return null;
  const a = antes as unknown as Record<string, unknown>;
  const b = agora as unknown as Record<string, unknown>;
  let refCompartilhada = false;
  for (const chave of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (chave === 'render' || chave === 'materials') continue;
    if (a[chave] !== b[chave]) return null;
    if (typeof a[chave] === 'object' && a[chave] !== null) refCompartilhada = true;
  }
  if (!refCompartilhada) return null;
  if (antes.materials === agora.materials) return null;

  const antesIds = Object.keys(antes.materials);
  const agoraIds = Object.keys(agora.materials);
  if (antesIds.length !== agoraIds.length) return null;

  const alterados: Material[] = [];
  for (const id of agoraIds) {
    const prev = antes.materials[id];
    const next = agora.materials[id];
    if (!prev || !next) return null;
    if (prev !== next) alterados.push(next);
  }
  return alterados.length > 0 ? alterados : null;
}

/**
 * Materializa texturas procedurais ou remotas ainda pendentes de um ou mais materiais
 * em desktop e reenvia somente o pacote atualizado por `scene.materials.update`.
 */
export async function prepararTexturasDeMaterial(
  projeto: Project,
  materials: SceneMaterial[],
  textures: SceneTexture[],
  enviar: (mats: SceneMaterial[], texs: SceneTexture[]) => void,
): Promise<void> {
  if (textures.length === 0) return;
  const miniCena: SceneSnapshot = {
    contract: RENDER_CONTRACT,
    projectId: `projeto:${projeto.name}`,
    projectName: projeto.name,
    revision: 1,
    units: SCENE_UNITS,
    axes: SCENE_AXES,
    sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
    entities: [],
    materials,
    textures,
    camera: cameraInicial(null),
    terrain: { planeFallback: { color: '#9d9c96', roughness: 0.95 } },
    overrides: {},
  };
  const pronta = await prepararTexturasDaCena(miniCena, projeto);
  if (pronta !== miniCena) {
    enviar(pronta.materials, pronta.textures);
  }
}
