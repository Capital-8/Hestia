import {
  TEXTURAS_BASICAS_MAPAS,
  aplicarAjusteCorHex,
  inferirTipoMaterial,
  normalizarMaterial,
  rugosidadeEfetiva,
  type Id,
  type Material,
  type MaterialTipoRender,
  type Project,
} from '@hestia/model';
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
import { idTexturaProcedural, texturaProcedural, texturaProceduralDoMaterial, texturasDoMaterial } from '../../plugins/sceneTexturas.ts';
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

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function atenuarVidroPorEspessura(hex: string, espessuraMm: number): string {
  const power = Math.min(3.0, Math.max(0.4, espessuraMm / 8));
  const r = Math.pow(parseInt(hex.slice(1, 3), 16) / 255, power);
  const g = Math.pow(parseInt(hex.slice(3, 5), 16) / 255, power);
  const b = Math.pow(parseInt(hex.slice(5, 7), 16) / 255, power);
  const ch = (v: number): string => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

const CATEGORIA_DO_TIPO: Partial<Record<MaterialTipoRender, Material['category']>> = {
  vidro: 'glass',
  agua: 'water',
  metal: 'metal',
  tecido: 'fabric',
  vegetacao: 'foliage',
};

/**
 * Projeta os campos do editor profissional (ajuste de albedo, inversão de rugosidade, espessura
 * óptica do vidro, tipo de relevo e predefinição do tipo) antes da conversão para o contrato.
 */
export function aplicarAjustesEditorNoMaterial(material: Material): Material {
  const ap = material.aparencia;
  if (!ap) return material;
  const copy = structuredClone(material);
  const nextAp = { ...(copy.aparencia ?? {}) };
  const tipo = inferirTipoMaterial(copy);

  let corEfetiva = aplicarAjusteCorHex(nextAp.cor ?? copy.color, nextAp.ajusteCor);
  if ((tipo === 'vidro' || tipo === 'agua') && nextAp.transparenciaCor) {
    corEfetiva = aplicarAjusteCorHex(nextAp.transparenciaCor, nextAp.ajusteCor);
  }
  if ((tipo === 'vidro' || tipo === 'agua') && nextAp.espessuraMm !== undefined) {
    corEfetiva = atenuarVidroPorEspessura(corEfetiva, nextAp.espessuraMm);
  }
  copy.color = corEfetiva;
  nextAp.cor = corEfetiva;

  if (nextAp.rugosidadeInverter || nextAp.rugosidade !== undefined) {
    const rough = rugosidadeEfetiva(copy);
    nextAp.rugosidade = rough;
    // units-ok: arredondamento interno de gloss adimensional 0..1
    copy.gloss = Number(clamp01(1 - rough).toFixed(4));
  }

  if (nextAp.relevoTipo === 'altura') {
    nextAp.altura = { escalaMetros: nextAp.altura?.escalaMetros ?? 0.02 };
  }

  if (tipo === 'tecido' && !nextAp.sheen) {
    nextAp.sheen = { cor: corEfetiva, rugosidade: 0.65, intensidade: 0.55 };
  }

  if (nextAp.tipo && CATEGORIA_DO_TIPO[nextAp.tipo]) {
    copy.category = CATEGORIA_DO_TIPO[nextAp.tipo];
  }

  copy.aparencia = nextAp;
  return normalizarMaterial(copy);
}

function anexarMapasExplicitoBasico(
  sceneMat: SceneMaterial,
  texturasMap: Map<string, SceneTexture>,
  material: Material,
  desktop: boolean,
): SceneMaterial {
  if (!desktop) return sceneMat;
  const ap = material.aparencia;
  if (!ap?.rugosidadeMapa && !ap?.relevoMapa) return sceneMat;

  const list = [...(sceneMat.textures ?? [])];
  const replaceSlot = (
    slot: 'roughness' | 'normal' | 'height',
    receita: string,
    normalConvention?: 'gl',
  ): void => {
    const texId = idTexturaProcedural(receita);
    const filtered = list.filter((t) => t.slot !== slot);
    list.length = 0;
    list.push(...filtered, { slot, textureId: texId });
    if (!texturasMap.has(texId)) {
      texturasMap.set(texId, texturaProcedural(receita, 'linear', normalConvention));
    }
  };

  if (ap.rugosidadeMapa?.startsWith('basica:')) {
    const baseId = ap.rugosidadeMapa.slice('basica:'.length);
    if (TEXTURAS_BASICAS_MAPAS[baseId]) {
      replaceSlot('roughness', `basica:${baseId}_Roughness`);
    }
  }
  if (ap.relevoMapa?.startsWith('basica:')) {
    const baseId = ap.relevoMapa.slice('basica:'.length);
    if (TEXTURAS_BASICAS_MAPAS[baseId]) {
      if (ap.relevoTipo === 'altura') {
        replaceSlot('height', `basica:${baseId}_Roughness`);
      } else {
        replaceSlot('normal', `basica:${baseId}_NormalGL`, 'gl');
      }
    }
  }

  const texMapping = sceneMat.textureMapping ?? {
    scaleMeters: ap.textura?.escalaMetros ?? 1,
    rotationDeg: ap.textura?.rotacao ?? 0,
    offsetMeters: ap.textura?.deslocamento ? [ap.textura.deslocamento[0], ap.textura.deslocamento[1]] : [0, 0],
    repeat: ap.textura?.repetir ?? true,
  };
  return { ...sceneMat, textures: list, textureMapping: texMapping };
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
  const matEfetivo = aplicarAjustesEditorNoMaterial(material);
  const materiais: Record<Id, Material> = {
    ...projeto.materials,
    [matEfetivo.id]: matEfetivo,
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
  const res = resolverMaterial(ctx, { tipo: 'projeto', materialId: matEfetivo.id });
  if (!res) return null;

  const texturasMap = new Map<string, SceneTexture>();
  const tx = texturasDoMaterial(matEfetivo, catalogo, base);
  if (tx) {
    for (const t of tx.texturas) texturasMap.set(t.id, t);
  }
  const procedural = desktop ? texturaProceduralDoMaterial(res.material) : null;
  if (procedural) texturasMap.set(procedural.id, procedural);

  const sceneWithExplicit = anexarMapasExplicitoBasico(res.scene, texturasMap, matEfetivo, desktop);
  const projetoComMaterial = { ...projeto, materials: materiais };
  const completado = completarMapasDaBiblioteca(
    { projectName: projeto.name || 'Projeto', entities: [], materials: [sceneWithExplicit], textures: [...texturasMap.values()] },
    projetoComMaterial,
    { catalogo, base, locais: desktop },
  );
  return {
    material: completado.materials[0] ?? sceneWithExplicit,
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
