/* eslint-disable max-lines -- extração da cena do projeto reúne malhas, materiais, luzes e blocos no mesmo contrato de exportação. */
import * as THREE from 'three';
import { aplicarTexturaDoMaterial, decodificarChaveMaterialDaCamada, dimmerDaLuzDaInstancia, familiaDoComponente, isComponent, isTerrain, isTerrainRegion, ajusteDoVeio, lerMapeamento, lerVeio, luzDaInstancia, luzDaInstanciaAcesa, materialDaRegiaoNoRender, materialDoCatalogoUnico, materialDoTerrenoNoRender, meshHashOf, metalDoMaterial, parseSlot, pbrEstendidoDoContrato, slotDeComponente, tipoDoTerreno, type Material, type Project, type SobreposicoesDe, type Terrain, type TerrainRegion } from '@hestia/model';
import { esquadriasDaCortina, lerIdEsquadriaCortina } from '@hestia/engine';
import type { SceneContent, SceneEntity, SceneLight, SceneMaterial, SceneMesh } from '@hestia/plugin-api';
import { IDENTITY_MATRIX } from '@hestia/plugin-api';
import type { SceneTexture } from '@hestia/plugin-api';
import { ACABAMENTOS_PROCEDURAIS, APARENCIA_VIDRO, MATERIAIS_DE_COMPONENTE, type AparenciaVidro } from '@hestia/render';
import type { TexturasCatalogo } from '@hestia/io';
import type { AvisoTextura } from '../render/integracao/avisosTextura.ts';
import { texturaProceduralDoMaterial, texturasDoMaterial } from './sceneTexturas.ts';
import { blocosDaCena, type OpcoesBlocos } from './sceneBlocos.ts';
import { avisarSobreposicao, glossDoContrato, resolverMaterial, type ContextoMaterial, type MaterialResolvido } from './resolverMaterial.ts';
import { blocoVisivel, type EstadoDaVista } from '../render/integracao/sceneVisibilidade.ts';
import { luzesDaCena, type AvisoDeLuz } from './luzesDaCena.ts';
import { assinaturaContribsEntidade, ordenarContribs, type CacheExtracaoCena, type ContribExtracao } from './cacheExtracaoCena.ts';

/**
 * Malha do contrato a partir das listas extraídas: um grupo com o material principal do elemento e o
 * hash real `HSM1`/BLAKE3 (`CONTRATO-CENA §5.1`). O renderizador recusa hash fora do formato.
 * W74: quando a geometria de origem tem `uv`, ela viaja e entra no hash (a UV da família vence a
 * projeção planar no render); sem UV, a saída é idêntica à de antes.
 */
function malhaDoContrato(
  pos: number[],
  idx: number[],
  materialId: string | null,
  grupos?: Array<{ start: number; count: number; materialId: string | null }>,
  uvs?: number[],
): SceneMesh {
  const groups = grupos && grupos.length > 0 ? grupos : [{ start: 0, count: idx.length, materialId }];
  return {
    vertexCount: pos.length / 3,
    indexCount: idx.length,
    positions: pos,
    ...(uvs ? { uvs } : {}),
    indices: idx,
    groups,
    hash: meshHashOf({ positions: pos, indices: idx, groups, ...(uvs ? { uvs } : {}) }),
  };
}

/** Aparência do tipo de vidro (`smoke`, `bronze`…) da tabela única do 3D; ausente = id não é variante de vidro. */
function aparenciaDoTipo(tipo: string): AparenciaVidro | undefined {
  return (APARENCIA_VIDRO as Readonly<Record<string, AparenciaVidro>>)[tipo];
}

interface Range { id: string; start: number; count: number }

/** Acumulador de um elemento: posições do mundo (vértices deduplicados por origem) e um trecho de índices por material. */
interface Acumulado {
  pos: number[];
  /** UV da geometria de origem (pares u,v; W74). Só entra no contrato se TODAS as malhas tiverem. */
  uvs: number[];
  temUv: boolean;
  remap: Map<string, number>;
  segs: Map<string, number[]>;
}

/**
 * Malhas por elemento, em coordenadas de mundo, lidas da cena 3D viva (as mesmas que a GPU desenha). Entram:
 *  - malhas do modelo com `userData.ranges` (faixas de índice por elemento), uma por material (`userData.materialId`);
 *  - W9: malhas instanciadas das paredes cortina (`userData.donos`: cortina de cada instância; matriz = mundo × instância)
 *    e as peças avulsas delas (`userData.donoCortina`). Antes só a caixa de picking das cortinas chegava ao render.
 * Variantes de vidro tingido (`<base>#<tipo>`, ver `glassAppearance.ts`) mantêm o id da variante no grupo; o
 * `SceneMaterial` dela é sintetizado por `buildSceneContent`.
 * Ficam de fora: datum, chão, grade, realces, a malha de picking dos móveis (`moveisPick`: só caixas; a geometria real dos
 * blocos vem do modelo, `sceneBlocos.ts`) e a caixa de picking das cortinas (`semRealce`; vale a geometria das instâncias).
 * Matriz com determinante negativo (pai espelhado) inverte o enrolamento dos triângulos: a posição já está no mundo.
 */
export function extractElementMeshes(
  root: THREE.Object3D,
  materialIdOf: (id: string) => string | null = () => null,
  materialIdsValidos?: ReadonlySet<string>,
  cache?: CacheExtracaoCena,
): Map<string, SceneMesh> {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const instancia = new THREE.Matrix4();

  const adicionar = (a: Acumulado, chaveMat: string, origem: string, mesh: THREE.Mesh, m: THREE.Matrix4, desde: number, quantos: number): void => {
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    // W74: a UV própria da malha de família acompanha a geometria; malhas sem UV mantêm o caminho planar.
    const uv = mesh.geometry.getAttribute('uv');
    a.temUv &&= uv !== undefined;
    let seg = a.segs.get(chaveMat);
    if (!seg) { seg = []; a.segs.set(chaveMat, seg); }
    const inverte = m.determinant() < 0;
    const destino = (i: number): number => {
      const vi = index ? index.getX(i) : i;
      const key = `${origem}:${vi}`;
      let to = a.remap.get(key);
      if (to === undefined) {
        v.fromBufferAttribute(pos, vi).applyMatrix4(m);
        to = a.pos.length / 3;
        a.pos.push(v.x, v.y, v.z);
        a.uvs.push(uv ? uv.getX(vi) : 0, uv ? uv.getY(vi) : 0);
        a.remap.set(key, to);
      }
      return to;
    };
    const fim = desde + quantos;
    for (let i = desde; i < fim; i += 3) {
      if (i + 2 >= fim) { for (let k = i; k < fim; k++) seg.push(destino(k)); break; }
      const t0 = destino(i);
      const t1 = destino(i + 1);
      const t2 = destino(i + 2);
      if (inverte) seg.push(t0, t2, t1);
      else seg.push(t0, t1, t2);
    }
  };

  /**
   * Material de um grupo: id do projeto quando existe; variante de vidro `<base>#<tipo>` com tipo conhecido mantém o id
   * (o `SceneMaterial` sintetizado sai de `buildSceneContent`); outro id derivado cai no material base e, sem base, no
   * principal do elemento.
   */
  const materialDoGrupo = (chave: string, id: string): string | null => {
    if (chave === '') return materialIdOf(id);
    if (!materialIdsValidos || materialIdsValidos.has(chave)) return chave;
    const mapa = lerMapeamento(chave);
    if (mapa !== null && materialIdsValidos.has(mapa.base)) return chave;
    const veio = lerVeio(chave);
    if (veio !== null && materialIdsValidos.has(veio.base)) return chave;
    const dec = decodificarChaveMaterialDaCamada(chave);
    if (dec.baseId !== chave && materialIdsValidos.has(dec.baseId)) return chave;
    const i = chave.lastIndexOf('#');
    if (i > 0) {
      const base = chave.slice(0, i);
      if (materialIdsValidos.has(base) && aparenciaDoTipo(chave.slice(i + 1))) return chave;
      if (materialIdsValidos.has(base)) return base;
    }
    return materialIdOf(id);
  };

  const contribsPorId = new Map<string, ContribExtracao[]>();
  const registrar = (id: string, chaveMat: string, origem: string, mesh: THREE.Mesh, matrix: THREE.Matrix4, desde: number, quantos: number): void => {
    let lista = contribsPorId.get(id);
    if (!lista) { lista = []; contribsPorId.set(id, lista); }
    lista.push({ chaveMat, materialGrupo: materialDoGrupo(chaveMat, id), origem, mesh, matrix, desde, quantos });
  };

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || o.userData.ghost || o.userData.moveisPick || o.userData.semRealce || o.userData.naoRender === true || !mesh.geometry.getAttribute('position')) return;
    const matDaMalha = typeof mesh.userData.materialId === 'string' ? (mesh.userData.materialId as string) : '';
    const total = mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.getAttribute('position').count;
    const donos = mesh.userData.donos as string[] | undefined;
    const ranges = mesh.userData.ranges as Range[] | undefined;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh && donos) {
      const im = mesh as THREE.InstancedMesh;
      for (let k = 0; k < Math.min(im.count, donos.length); k++) {
        im.getMatrixAt(k, instancia);
        const mundo = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, instancia);
        registrar(donos[k]!, matDaMalha, `${o.id}:${k}`, mesh, mundo, 0, total);
      }
    } else if (typeof mesh.userData.donoCortina === 'string') {
      registrar(mesh.userData.donoCortina as string, matDaMalha, `${o.id}`, mesh, mesh.matrixWorld, 0, total);
    } else if (ranges) {
      for (const r of ranges) registrar(r.id, matDaMalha, `${o.id}`, mesh, mesh.matrixWorld, r.start, r.count);
    }
  });

  const out = new Map<string, SceneMesh>();
  const ativos = new Set<string>();
  const memoImpressao = new Map<string, string>();
  for (const [id, contribs] of contribsPorId) {
    ativos.add(id);
    const matPrincipal = materialIdOf(id);
    // Com cache (cena do render, cache por entidade) a ordem dos trechos é a do CONTEÚDO, igual no incremental e no zero;
    // sem cache (exportações) segue a ordem de varredura da cena, como sempre.
    if (cache) ordenarContribs(contribs, memoImpressao);
    const chave = cache ? assinaturaContribsEntidade(matPrincipal, contribs) : '';
    const emCache = cache ? cache.obter(id, chave) : null;
    if (emCache) {
      out.set(id, emCache);
      continue;
    }
    const a: Acumulado = { pos: [], uvs: [], temUv: true, remap: new Map(), segs: new Map() };
    for (const c of contribs) adicionar(a, c.chaveMat, c.origem, c.mesh, c.matrix, c.desde, c.quantos);
    const idx: number[] = [];
    const grupos: Array<{ start: number; count: number; materialId: string | null }> = [];
    for (const [chaveMat, seg] of a.segs) {
      grupos.push({ start: idx.length, count: seg.length, materialId: materialDoGrupo(chaveMat, id) });
      for (const t of seg) idx.push(t);
    }
    const built = malhaDoContrato(a.pos, idx, matPrincipal, grupos, a.temUv ? a.uvs : undefined);
    if (cache) cache.definir(id, chave, built);
    out.set(id, built);
  }
  cache?.podar(ativos);
  return out;
}

type Typed = { typeId?: string; levelId?: string; kind: string; id: string; name?: string };

/** Materiais das camadas (ou da esquadria) do tipo do elemento (em ordem, sem repetir). */
function materialIdsOf(p: Project, e: Typed): string[] {
  if (e.kind === 'terrain') return [materialDoTerrenoNoRender(p, e as unknown as Terrain)];
  if (e.kind === 'terrainRegion') return [materialDaRegiaoNoRender(p, e as unknown as TerrainRegion)];
  if (e.kind === 'door' || e.kind === 'window') {
    const ot = e.typeId ? p.openingTypes[e.typeId] : undefined;
    if (!ot) return [];
    const list = [
      ot.frameMaterialId,
      ot.leafMaterialId,
      ot.glassMaterialId,
      ot.hardwareMaterialId,
      ot.threshold?.materialId,
    ].filter((id): id is string => typeof id === 'string' && id.length > 0);
    return [...new Set(list)];
  }
  const tipos = [p.wallTypes, p.floorTypes, p.slabTypes, p.ceilingTypes, p.roofTypes, p.stairTypes, p.rampTypes] as unknown as Array<Record<string, { layers?: Array<{ materialId: string }> } | undefined>>;
  const t = e.typeId ? tipos.map((m) => m[e.typeId!]).find(Boolean) : undefined;
  return [...new Set((t?.layers ?? []).map((l) => l.materialId))];
}

/** Texturas de catálogo disponíveis para a cena (a mesma fonte dos materiais do projeto). */
export interface TexturasDaCena {
  catalogo: TexturasCatalogo | null;
  base: string;
  /**
   * B3.6: emite as texturas procedurais (`comp_*`, `proc:`, `basica:`) no contrato. Padrão `true`; `false` reproduz
   * exatamente a saída anterior à B3.6 (ouro antigo). O armazém de texturas as materializa em PNG.
   */
  procedurais?: boolean;
}

/** Número finito da aparência; qualquer outra coisa (ausente, `NaN`, infinito) conta como ausente. */
const numeroDaAparencia = (x: number | undefined): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/**
 * Propriedades PBR do contrato que o 3D usa (`Materiais3D.face`, `materiais3d.ts:135`): `aparencia.rugosidade` é a
 * `roughness` do `MeshStandardMaterial` e o contrato guarda o brilho complemento dela; ausente, a rugosidade do 3D é
 * `1 − gloss·0,75` e o contrato leva `gloss = 0,75·gloss` para o sidecar (`1 − gloss`) igualar o 3D — a regra única é
 * `glossDoContrato` (`resolverMaterial.ts`, W9r). `aparencia.metal` é o `metalness`; na falta dela, material da categoria
 * metal recebe 1 (W50, `metalDoMaterial`); a opacidade é a do material, como no 3D.
 */
export function propriedadesPbr(m: Material): Pick<SceneMaterial, 'gloss' | 'opacity' | 'metalness' | 'alphaMode'> {
  const a = m.aparencia;
  const rugosidade = numeroDaAparencia(a?.rugosidade);
  const metal = metalDoMaterial(m);
  return {
    gloss: glossDoContrato(m.gloss, rugosidade),
    opacity: m.opacity,
    ...(metal !== 0 || numeroDaAparencia(a?.metal) !== undefined ? { metalness: metal } : {}),
    // W48: opacidade < 1 é transparência no glTF; o padrão do contrato é `opaque`, então o vidro precisa de `blend`.
    ...(m.opacity < 1 ? { alphaMode: 'blend' as const } : {}),
  };
}

/**
 * `SceneMaterial` do contrato a partir de um material do modelo (projeto ou componente da biblioteca): cor, as
 * propriedades PBR de `propriedadesPbr` (brilho, metal e opacidade, as mesmas do 3D) e textura de catálogo quando o
 * material tem `aparencia.textura`, no mesmo mapeamento planar em metros dos materiais do projeto.
 */
export function materialDaCena(m: Material, texturas: TexturasDaCena): { material: SceneMaterial; texturas: SceneTexture[] } {
  // W55: o caminho legado também leva sheen/anisotropia/altura (mesma fonte do `resolverMaterial`).
  const base: SceneMaterial = { id: m.id, name: m.name, color: m.color, ...propriedadesPbr(m), ...pbrEstendidoDoContrato(m) };
  const tx = texturasDoMaterial(m, texturas.catalogo, texturas.base);
  if (!tx) return { material: base, texturas: [] };
  return { material: { ...base, ...tx.campos }, texturas: tx.texturas };
}

/** Opções da cena fora das texturas (B4.4): avisos de sobreposição por instância e de luz descartada (L2b). */
export interface OpcoesSobreposicoes {
  /**
   * Aviso estruturado de sobreposição (`sobreposicao_orfa`: slot órfão ou `ref` inexistente), emitido uma vez por
   * sessão pelo sistema único de avisos (`avisosTextura.ts`). Padrão: `console.warn`.
   */
  aviso?: (a: AvisoTextura) => void;
  /**
   * Aviso estruturado de luz descartada (`luzesDaCena.ts`: falhou no `validateSceneLight` do contrato 1.3), uma vez
   * por sessão. Padrão: uma linha em `console.warn`; a montagem nunca lança.
   */
  avisoDeLuz?: (a: AvisoDeLuz) => void;
}

/** Conteúdo da cena do `sceneExport` com as luzes do contrato 1.3 (ausente = nenhuma luminária no projeto). */
export interface SceneContentComLuzes extends SceneContent {
  lights?: SceneLight[];
}

/**
 * O que a extração de malhas precisa do projeto, sem a cena 3D: o material principal de cada elemento (e das esquadrias
 * virtuais das cortinas) e o conjunto de materiais válidos. Função pura do projeto: serve à thread principal e ao worker
 * que extrai a geometria (`geometriaCena.ts`), com o mesmo resultado.
 */
export function contextoDeExtracao(project: Project): {
  materialPrincipal: Map<string, string | null>;
  materiaisCena: Record<string, Material>;
  materiaisValidos: Set<string>;
  virtuais: Map<string, Typed>;
} {
  const materialPrincipal = new Map<string, string | null>();
  for (const el of Object.values(project.elements)) {
    const e = el as unknown as Typed;
    materialPrincipal.set(e.id, materialIdsOf(project, e)[0] ?? null);
  }
  // Portas e janelas das células da parede cortina: não são elementos do projeto (o 3D as desenha com um id virtual), mas
  // são sólidos da cena como qualquer esquadria.
  const virtuais = new Map(esquadriasDaCortina(project).map((q) => [q.id, q.opening as unknown as Typed] as const));
  for (const [id, o] of virtuais) materialPrincipal.set(id, materialIdsOf(project, o)[0] ?? null);
  // Os componentes da biblioteca desenham com os ids de `MATERIAIS_DE_COMPONENTE` (acabamentos e as cinco bases), que não
  // estão em `project.materials`: sem eles no conjunto válido o grupo cairia no material principal (null). O `SceneMaterial`
  // de cada um é sintetizado abaixo, uma vez por id, no mesmo formato dos materiais do projeto. Terrenos e regiões usam a
  // biblioteca única (grama, terra, brita, cascalho) mesmo quando o projeto ainda não tem o material gravado.
  const materiaisCena: Record<string, Material> = { ...project.materials };
  const incluirMaterialTerreno = (id: string | undefined): void => {
    if (!id || materiaisCena[id]) return;
    const m = materialDoCatalogoUnico(id);
    if (m) materiaisCena[id] = m;
  };
  for (const el of Object.values(project.elements)) {
    if (isTerrain(el)) {
      incluirMaterialTerreno(materialDoTerrenoNoRender(project, el));
      incluirMaterialTerreno(el.materialId);
      const tipo = tipoDoTerreno(project.settings, el);
      incluirMaterialTerreno(tipo?.superficieMaterialId);
      incluirMaterialTerreno(tipo?.soloMaterialId);
    } else if (isTerrainRegion(el)) {
      incluirMaterialTerreno(materialDaRegiaoNoRender(project, el));
      incluirMaterialTerreno(el.materialId);
    }
  }
  const materiaisValidos = new Set([...Object.keys(materiaisCena), ...Object.keys(MATERIAIS_DE_COMPONENTE)]);
  return { materialPrincipal, materiaisCena, materiaisValidos, virtuais };
}

/**
 * Projeto + malhas da cena → conteúdo do contrato. Sem cena 3D montada, as entidades vão sem geometria (`mesh: null`).
 * Os blocos (móveis) vêm do modelo: uma malha por definição e uma entidade por instância (`sceneBlocos.ts`);
 * `blocos: false` não envia a textura embutida deles (consumidores que não leem o cache de texturas do app).
 * `visibilidade` (A5) é o estado da vista: blocos e componentes da biblioteca que o 3D esconde (oculto por id, categoria
 * de bloco desligada, nível fora da vista) não entram na cena — e a mudança chega ao render como `entity.remove`/`add` do
 * `diffScene`, sem campo novo no contrato. Ausente = tudo visível (saída idêntica à de antes da A5).
 * Luminárias (L2b): cada instância de família com bloco `luz` visível vira uma `SceneLight` no contrato 1.3
 * // units-ok: comentario tecnico sobre unidade do contrato de cena
 * (`luzesDaCena.ts`, já em cd/cd/m²); sem luminária o campo `lights` fica ausente e a saída é a mesma de antes.
 */
export function buildSceneContent(
  project: Project,
  root: THREE.Object3D | null,
  texturas: TexturasDaCena = { catalogo: null, base: '' },
  blocos: OpcoesBlocos | false = {},
  sobreposicoes: OpcoesSobreposicoes = {},
  visibilidade?: EstadoDaVista,
  cacheExtracao?: CacheExtracaoCena,
  /** Malhas já extraídas (em outro lugar, p.ex. o worker): dispensa `root`. Não é alterado. */
  meshesProntas?: ReadonlyMap<string, SceneMesh>,
  /** Matrizes local→mundo por entidade (ex.: componentes deduplicados em espaço local). */
  transformsProntos?: ReadonlyMap<string, number[]>,
): SceneContentComLuzes {
  const { materialPrincipal, materiaisCena, materiaisValidos, virtuais } = contextoDeExtracao(project);
  const meshes = meshesProntas
    ? new Map(meshesProntas)
    : root
      ? extractElementMeshes(root, (id) => materialPrincipal.get(id) ?? null, materiaisValidos, cacheExtracao)
      : new Map<string, SceneMesh>();
  const sceneTextures = new Map<string, SceneTexture>();
  const materiais = new Map<string, SceneMaterial>();
  // B3.6 liga as procedurais por padrão; `false` é o caminho de compatibilidade (mesma saída da B2).
  const procedurais = texturas.procedurais ?? true;
  // Um único resolvedor para projeto, componentes e vidro (`docs/render/MATERIAL-UNICO.md §2`): a tabela de
  // componentes e a de vidro entram injetadas, o catálogo é o mesmo dos materiais.
  const ctx: ContextoMaterial = {
    materiais: materiaisCena,
    componentes: MATERIAIS_DE_COMPONENTE,
    vidro: APARENCIA_VIDRO,
    assets: project.furniture?.assets ?? {},
    catalogo: texturas.catalogo,
    base: texturas.base,
    procedurais,
    acabamentosProcedurais: ACABAMENTOS_PROCEDURAIS,
    aviso: (a) => avisarSobreposicao({ codigo: a.codigo, ...(a.materialId ? { materialId: a.materialId } : {}), detalhe: a.detalhe ?? '' }, sobreposicoes.aviso),
  };
  const guardar = (r: MaterialResolvido | null): void => {
    if (!r) return;
    materiais.set(r.id, r.scene);
    // A `SceneTexture` procedural nasce aqui, provisória (`proc:<receita>@<versão>`): o armazém grava o PNG e troca
    // `uri`/`hash` pelos bytes antes do sidecar.
    const procedural = procedurais ? texturaProceduralDoMaterial(r.material) : null;
    if (procedural) sceneTextures.set(procedural.id, procedural);
  };

  // B4.4 — sobreposições por instância dos componentes da biblioteca. A geometria vem da cena 3D viva; aqui só os
  // `groups` do elemento são remapeados para o id da variante (`<id>~<chave>`), como o `sceneBlocos.ts` faz nos blocos.
  // Sem sobreposição os grupos continuam idênticos e a malha (mesmo objeto/hash) é a compartilhada.
  const variantesDeComponente = new Map<string, { materialId: string; instancia: SobreposicoesDe }>();
  const difusoresEmissivos = new Map<string, { baseId: string; color: string; intensity: number }>();
  for (const [id, malha] of [...meshes]) {
    const el = project.elements[id];
    if (!isComponent(el)) continue;
    // A5: componente oculto na vista não gera material de variante (a entidade não entra na cena).
    if (!blocoVisivel(el, visibilidade)) continue;
    const fam = familiaDoComponente(project, el);
    const luzCena = fam?.luz && luzDaInstanciaAcesa(el) ? luzDaInstancia(el, fam) : null;
    const dimmer = dimmerDaLuzDaInstancia(el);
    const brilhoDifusor = luzCena?.visibleLamp === true && dimmer > 0 ? Math.round(18 * dimmer * 100) / 100 : 0;
    const corDifusor = luzCena?.diffuserColor ?? luzCena?.color ?? '#ffffff';
    const instancia = el.sobreposicoes;
    const temVeio = malha.groups.some((g) => typeof g.materialId === 'string' && lerVeio(g.materialId) !== null);
    const temMapa = malha.groups.some((g) => typeof g.materialId === 'string' && lerMapeamento(g.materialId) !== null);
    if (!instancia && !(brilhoDifusor > 0) && !temVeio && !temMapa) continue;
    const gruposDoElemento = new Set(malha.groups.map((g) => g.materialId).filter((x): x is string => typeof x === 'string'));
    if (instancia) {
      for (const slot of Object.keys(instancia).sort()) {
        const a = parseSlot(slot);
        if (a?.tipo === 'componente' && gruposDoElemento.has(a.materialId)) continue;
        // Slot órfão (material que não está mais nos grupos da família/instância): sem sobreposição + aviso único.
        avisarSobreposicao({ codigo: 'sobreposicao_orfa', materialId: a?.tipo === 'componente' ? a.materialId : slot, detalhe: `sobreposição ${slot} não existe no componente ${id}` }, sobreposicoes.aviso);
      }
    }
    let mudou = false;
    const grupos = malha.groups.map((g) => {
      let materialId = g.materialId;
      if (!materialId) return g;
      const mapa = lerMapeamento(materialId);
      if (mapa !== null) {
        const slot = slotDeComponente(mapa.base);
        const r0 = resolverMaterial(ctx, { tipo: 'componente', materialId: mapa.base, ...(instancia ? { instancia } : {}) }, slot);
        const m0 = r0?.material;
        if (r0 === null || m0 === undefined || Object.keys(m0.texturas).length === 0) {
          materialId = r0?.id ?? mapa.base;
        } else {
          const sintetica: SobreposicoesDe = {
            ...(instancia ?? {}),
            [slot]: {
              tipo: 'ajuste',
              mapeamento: {
                ...(mapa.mapeamento.escalaMetros !== undefined ? { sizeM: mapa.mapeamento.escalaMetros } : {}),
                ...(mapa.mapeamento.rotacaoGraus !== undefined ? { rotacaoGraus: m0.mapeamento.rotacaoGraus + mapa.mapeamento.rotacaoGraus } : {}),
              },
            },
          };
          const r = resolverMaterial(ctx, { tipo: 'componente', materialId: mapa.base, instancia: sintetica }, slot);
          if (r) {
            variantesDeComponente.set(r.id, { materialId: mapa.base, instancia: sintetica });
            materialId = r.id;
          } else materialId = mapa.base;
        }
        mudou = true;
        return { ...g, materialId };
      }
      const veio = lerVeio(materialId);
      if (veio !== null) {
        // Veio variado por tábua: a mesma textura deslocada (mesma conta do 3D), sem trocar material nem cor.
        const slot = slotDeComponente(veio.base);
        const r0 = resolverMaterial(ctx, { tipo: 'componente', materialId: veio.base, ...(instancia ? { instancia } : {}) }, slot);
        const m0 = r0?.material;
        if (r0 === null || m0 === undefined || Object.keys(m0.texturas).length === 0 || instancia?.[slot] !== undefined) {
          materialId = r0?.id ?? veio.base;
          if (r0 !== null && r0.id !== veio.base && instancia) variantesDeComponente.set(r0.id, { materialId: veio.base, instancia });
          mudou = true;
          return { ...g, materialId };
        }
        const a = ajusteDoVeio(veio.tipo, veio.variante, m0.mapeamento.sizeM);
        const sintetica: SobreposicoesDe = {
          ...(instancia ?? {}),
          [slot]: { tipo: 'ajuste', mapeamento: { deslocamentoM: [m0.mapeamento.deslocamentoM[0] + a.dx, m0.mapeamento.deslocamentoM[1] + a.dy], rotacaoGraus: m0.mapeamento.rotacaoGraus + a.rotacaoExtra } },
        };
        const r = resolverMaterial(ctx, { tipo: 'componente', materialId: veio.base, instancia: sintetica }, slot);
        if (r) {
          variantesDeComponente.set(r.id, { materialId: veio.base, instancia: sintetica });
          materialId = r.id;
        } else materialId = veio.base;
        mudou = true;
        return { ...g, materialId };
      }
      if (instancia) {
        const r = resolverMaterial(ctx, { tipo: 'componente', materialId, instancia }, slotDeComponente(materialId));
        if (r && r.id !== materialId) {
          variantesDeComponente.set(r.id, { materialId, instancia });
          materialId = r.id;
          mudou = true;
        }
      }
      const ehDifusor =
        materialId === 'comp_vidro_incolor' ||
        materialId === 'mat_vidro_incolor' ||
        materialId === 'comp_difusor_branco_aceso' ||
        materialId === 'mat_difusor_branco_aceso' ||
        materialId === 'comp_difusor_prismatico' ||
        materialId === 'mat_difusor_prismatico' ||
        (fam?.id === 'fam_luz_fita_led' && (materialId === 'comp_branco' || materialId === 'mat_eletro'));
      if (brilhoDifusor > 0 && ehDifusor) {
        // units-ok: identificador interno de material emissivo
        const emissiveId = `${materialId}~lum_${corDifusor.slice(1).toLowerCase()}_${brilhoDifusor.toFixed(2)}`;
        difusoresEmissivos.set(emissiveId, { baseId: materialId, color: corDifusor, intensity: brilhoDifusor });
        mudou = true;
        return { ...g, materialId: emissiveId };
      }
      return { ...g, materialId };
    });
    if (mudou) {
      meshes.set(id, {
        ...malha,
        groups: grupos,
        hash: meshHashOf({ positions: malha.positions, indices: malha.indices, groups: grupos, ...(malha.uvs ? { uvs: malha.uvs } : {}) }),
      });
    }
  }

  const entities: SceneEntity[] = [];
  for (const el of Object.values(project.elements)) {
    const e = el as unknown as Typed;
    if (e.kind === 'furniture') continue; // blocos: entidades por instância, abaixo
    // A linha de divisa do lote é anotação da vista 3D de trabalho: não entra no render fotorrealista.
    if (e.kind === 'lot') continue;
    // Vegetação (0.3.0) não tem malha por elemento: vai ao render por instâncias, em `conteudoDeVegetacao` (cenaHost).
    if (e.kind === 'planta' || e.kind === 'espalhamento' || e.kind === 'trepadeira') continue;
    // A5: componente da biblioteca com a mesma visibilidade do 3D (`buildComponentSolids` desenha na categoria genérica).
    // Oculto ⇒ não vira entidade (o `diffScene` manda `entity.remove`; reexibir manda `entity.add`).
    if (isComponent(el) && !blocoVisivel(el, visibilidade)) continue;
    const mesh = meshes.get(e.id) ?? null;
    if (!mesh && e.kind === 'room') continue; // ambientes são anotação, não sólido
    const mats = materialIdsOf(project, e);
    const transform = transformsProntos?.get(e.id);
    entities.push({
      id: e.id,
      kind: e.kind,
      ...(e.name ? { name: e.name } : {}),
      ...(e.levelId ? { levelId: e.levelId } : {}),
      ...(mats.length ? { materialIds: mats } : {}),
      transform: transform ? [...transform] : [...IDENTITY_MATRIX],
      mesh,
      visible: true,
    });
  }
  // Só as que o 3D desenhou: cortina oculta não tem malha, e a esquadria dela também não vira entidade.
  for (const [id, mesh] of meshes) {
    const celula = lerIdEsquadriaCortina(id);
    if (!celula) continue;
    const o = virtuais.get(id);
    const parede = project.elements[celula.wallId] as unknown as Typed | undefined;
    const mats = o ? materialIdsOf(project, o) : [];
    entities.push({
      id,
      kind: o?.kind ?? 'door',
      ...(parede?.levelId ? { levelId: parede.levelId } : {}),
      ...(mats.length ? { materialIds: mats } : {}),
      transform: [...IDENTITY_MATRIX],
      mesh,
      visible: true,
    });
  }
  for (const m of Object.values(materiaisCena)) {
    // As `SceneTexture` continuam vindo do mesmo catálogo (textura de cor do material do projeto ou da biblioteca de terreno).
    const tx = texturasDoMaterial(m, texturas.catalogo, texturas.base);
    if (tx) for (const t of tx.texturas) sceneTextures.set(t.id, t);
    guardar(resolverMaterial(ctx, { tipo: 'projeto', materialId: m.id }));
  }
  // Componentes da biblioteca (móveis prontos): o 3D desenha com `MATERIAIS_DE_COMPONENTE` (as cinco bases por papel e o
  // catálogo de acabamentos), ids que não existem em `project.materials`. O material do projeto vence quando o id coincide
  // (`materialNoProjeto`); o contrato recebe um `SceneMaterial` por id.
  const componentesUsados = new Set<string>();
  for (const e of entities) {
    for (const g of e.mesh?.groups ?? []) {
      const id = g.materialId;
      if (id && !materiais.has(id) && (MATERIAIS_DE_COMPONENTE[id] || project.materials[id])) componentesUsados.add(id);
    }
  }
  for (const id of [...componentesUsados].sort()) {
    const m = project.materials[id] ?? MATERIAIS_DE_COMPONENTE[id];
    if (!m) continue;
    const tx = texturasDoMaterial(m, texturas.catalogo, texturas.base);
    if (tx) for (const t of tx.texturas) sceneTextures.set(t.id, t);
    guardar(resolverMaterial(ctx, { tipo: 'componente', materialId: id }));
  }
  // Materiais das variantes `~chave` (só as que algum grupo referencia): um por conteúdo, determinístico.
  for (const [id, v] of [...variantesDeComponente].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const r = resolverMaterial(ctx, { tipo: 'componente', materialId: v.materialId, instancia: v.instancia }, slotDeComponente(v.materialId));
    if (r && r.id === id) guardar(r);
  }
  // Difusores iluminados por luminárias com `lampadaVisivel: true` (`G-luminarias`).
  for (const [id, d] of [...difusoresEmissivos].sort(([a], [b]) => (a < b ? -1 : 1))) {
    let base = materiais.get(d.baseId);
    if (!base) {
      // O difusor herda a textura do material base; se o base não entrou na cena por outro caminho, a `SceneTexture`
      // procedural dele precisa entrar aqui, senão o material referencia uma textura que não existe no snapshot e o
      // sidecar recusa a cena inteira (primeiro frame que nunca chega).
      const r = resolverMaterial(ctx, { tipo: 'componente', materialId: d.baseId }) ?? resolverMaterial(ctx, { tipo: 'projeto', materialId: d.baseId });
      if (r) {
        const procedural = procedurais ? texturaProceduralDoMaterial(r.material) : null;
        if (procedural) sceneTextures.set(procedural.id, procedural);
        base = r.scene;
      }
    }
    const sceneMat: SceneMaterial = {
      ...(base ?? { id, name: id, color: d.color, gloss: 0.3, opacity: 1 }),
      id,
      color: d.color,
      opacity: 1,
      alphaMode: 'opaque',
      emissive: { color: d.color, intensity: d.intensity },
    };
    materiais.set(id, sceneMat);
  }
  // Variante de vidro tingido (`<base>#<tipo>`, gerada por `materialDoVidro`/`glassAppearance.ts`): o 3D desenha a cor e
  // a opacidade do tipo; o contrato recebe o mesmo material sintetizado sobre o do projeto, uma vez por variante. Tipo
  // desconhecido não chega aqui: `extractElementMeshes` o manda para o material base.
  const variantes = new Set<string>();
  for (const e of entities) for (const g of e.mesh?.groups ?? []) if (g.materialId?.includes('#')) variantes.add(g.materialId);
  for (const id of [...variantes].sort()) {
    if (materiais.has(id)) continue;
    const i = id.lastIndexOf('#');
    const materialId = id.slice(0, i);
    if (!ctx.materiais[materialId] || !aparenciaDoTipo(id.slice(i + 1))) continue;
    guardar(resolverMaterial(ctx, { tipo: 'projeto', materialId, vidro: id.slice(i + 1) }));
  }
  // Variantes por camada com escala/rotação de textura (`<baseId>@tx:<escala>:<rotacao>`).
  const camadasTx = new Set<string>();
  for (const e of entities) for (const g of e.mesh?.groups ?? []) if (g.materialId?.includes('@tx:')) camadasTx.add(g.materialId);
  for (const id of [...camadasTx].sort()) {
    if (materiais.has(id)) continue;
    const dec = decodificarChaveMaterialDaCamada(id);
    const base = project.materials[dec.baseId];
    if (!base) continue;
    const ajustado = aplicarTexturaDoMaterial(base, dec);
    const tx = texturasDoMaterial(ajustado, texturas.catalogo, texturas.base);
    if (tx) for (const t of tx.texturas) sceneTextures.set(t.id, t);
    guardar(resolverMaterial(ctx, { tipo: 'projeto', materialId: id }));
  }
  const doBloco = blocosDaCena(project, ctx, blocos, visibilidade);
  entities.push(...doBloco.entities);
  for (const [id, m] of doBloco.materials) materiais.set(id, m);
  for (const t of doBloco.textures) sceneTextures.set(t.id, t);
  entities.sort((a, b) => (a.id < b.id ? -1 : 1));
  const materials = [...materiais.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const textures = [...sceneTextures.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  // Luzes das instâncias com bloco `luz` (L2b): mesma visibilidade da A5 das entidades; sem luminária o campo fica
  // AUSENTE (a saída e o `sceneHash` são os de antes da 1.3, `CONTRATO-CENA §5.3`).
  const lights = luzesDaCena(project, visibilidade, sobreposicoes.avisoDeLuz);
  return { projectName: project.name, entities, materials, textures, ...(lights.length > 0 ? { lights } : {}) };
}
