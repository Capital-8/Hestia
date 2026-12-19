import * as THREE from 'three';
import {
  categoriaDoElemento,
  ehFamiliaPlacaParametrica,
  idComMapeamento,
  idComVeio,
  isComponent,
  normalizarMapeamentoPeca,
  levelElevation,
  MAPA_ACABAMENTOS,
  matrizDoComponente,
  resolverMaterialVisualCorpo,
  resolverMaterialVisualPeca,
  type Component,
  type GraphicsCategory,
  type Id,
  type Material,
  type Project,
  type View3DSettings,
} from '@hestia/model';
import { malhaDasPecas, malhaDosCorpos, resolverComponente, type Malha, type ResolucaoFamilia } from '@hestia/engine';
import { MATERIAIS_DE_COMPONENTE } from './componentSolids.ts';
import { corpoVisivel3d } from '../familia/corposVisual.ts';
import { pecaVisivel } from '../familia/logica.ts';
import type { Materiais3D } from './materiais3d.ts';
import type { PickSource } from './cacheMalhas3d.ts';
import type { ElementRange } from './solids.ts';

/*
 * PLACAS DE SINALIZAÇÃO NO 3D: camada própria, fora da malha do nível. Cada placa é um grupo com a matriz da instância e
 * malhas locais COMPARTILHADAS por resolução (família + tipo + valores): placas iguais usam as mesmas `BufferGeometry`.
 * Mover uma placa só atualiza a matriz do grupo; inserir uma placa igual só cria as malhas apontando para a geometria já
 * existente; o nível (paredes, pisos, outros componentes) não é remontado. A geometria de cada placa continua sendo
 * desenhada com o mesmo material e arestas do caminho geral (`componentSolids`).
 */

const EDGE_ANGLE = 28;

interface GrupoLocal { materialId: Id; positions: number[]; normals: number[]; indices: number[]; indicesMirror: number[] }
interface ConjuntoPlaca { grupos: GrupoLocal[] }
interface GeometriaPlaca { geo: THREE.BufferGeometry; edges: THREE.EdgesGeometry | null; edgesProntas: boolean; }

interface MeshDaPlaca { mesh: THREE.Mesh; materialId: Id }

interface EntradaPlaca {
  id: Id;
  comp: Component;
  res: ResolucaoFamilia;
  cat: GraphicsCategory;
  mirrored: boolean;
  halftone: boolean;
  chaveFrame: string;
  materiaisRef: unknown;
  materiaisChave: object;
  familiasRef: unknown;
  grupo: THREE.Group;
  meshes: MeshDaPlaca[];
  linhas: THREE.LineSegments[];
  ranges: ElementRange[];
  materialIds: Id[];
}

export interface AmbientePlacas {
  view: View3DSettings;
  levels: readonly { levelId: Id }[];
  ocultos: ReadonlySet<Id>;
  revelados: ReadonlySet<Id>;
  halftoneCats: ReadonlySet<GraphicsCategory>;
  chaveFrame: string;
  edges: boolean;
  shadows: boolean;
  wireframe: boolean;
  mats: Materiais3D;
  materialOf: (id: Id) => Material | undefined;
}

const MALHA_PECAS_LOCAL = new WeakMap<ResolucaoFamilia, Malha>();
const MALHA_CORPOS_LOCAL = new WeakMap<ResolucaoFamilia, Malha>();

function materialDoCorpo(p: Project, material: string | null): Id {
  return resolverMaterialVisualCorpo(material, p.materials, (id) => MAPA_ACABAMENTOS[id] !== undefined);
}

function grupoDe(grupos: Map<Id, GrupoLocal>, materialId: Id): GrupoLocal {
  let g = grupos.get(materialId);
  if (!g) {
    g = { materialId, positions: [], normals: [], indices: [], indicesMirror: [] };
    grupos.set(materialId, g);
  }
  return g;
}

/** Copia um triângulo da malha local para o grupo do material (vértices próprios por triângulo, como no caminho geral). */
function acrescentarTriangulo(g: GrupoLocal, malha: Malha, t: number): void {
  for (let k = 0; k < 3; k++) {
    const vi = malha.indices[t * 3 + k]!;
    g.positions.push(malha.positions[vi * 3]!, malha.positions[vi * 3 + 1]!, malha.positions[vi * 3 + 2]!);
    g.normals.push(malha.normals[vi * 3]!, malha.normals[vi * 3 + 1]!, malha.normals[vi * 3 + 2]!);
  }
}

/** Agrupa a geometria local da placa (peças + face/face dupla + hastes) por material, uma vez por resolução. */
function construirGruposLocais(p: Project, c: Component, res: ResolucaoFamilia): GrupoLocal[] {
  const grupos = new Map<Id, GrupoLocal>();
  const corpos = res.corpos ?? [];
  const fam = p.componentFamilies?.[c.familyId];
  const ocultarPecas = fam?.corposSubstituemPecas3d === true && corpos.length > 0 && corpos.some((x) => !x.vazio && corpoVisivel3d(x, 'fino'));

  if (!ocultarPecas && res.pecas.length > 0) {
    let malha = MALHA_PECAS_LOCAL.get(res);
    if (!malha) {
      malha = malhaDasPecas(res.pecas).solidas;
      MALHA_PECAS_LOCAL.set(res, malha);
    }
    for (let t = 0; t < malha.pecaDoTriangulo.length; t++) {
      const indicePeca = malha.pecaDoTriangulo[t]!;
      const peca = res.pecas[indicePeca];
      if (!peca || peca.vazio || !pecaVisivel(peca, 'fino', true)) continue;
      const face = malha.faceDoTriangulo?.[t];
      const explicito = (face === undefined ? undefined : peca.faces?.[face]?.material) ?? peca.material ?? undefined;
      const baseId =
        explicito !== undefined && (MATERIAIS_DE_COMPONENTE[explicito] !== undefined || p.materials[explicito] !== undefined)
          ? explicito
          : resolverMaterialVisualPeca(c, peca.papel, explicito);
      const mapa = normalizarMapeamentoPeca(peca.mapeamento);
      const materialId = mapa === undefined ? baseId : idComMapeamento(baseId, mapa);
      acrescentarTriangulo(grupoDe(grupos, materialId), malha, t);
    }
  }

  if (corpos.length > 0) {
    let malha = MALHA_CORPOS_LOCAL.get(res);
    if (!malha) {
      malha = malhaDosCorpos(corpos).solidas;
      MALHA_CORPOS_LOCAL.set(res, malha);
    }
    for (let t = 0; t < malha.pecaDoTriangulo.length; t++) {
      const indiceCorpo = malha.pecaDoTriangulo[t]!;
      const corpo = corpos[indiceCorpo];
      if (!corpo || !corpoVisivel3d(corpo, 'fino')) continue;
      const materialId = corpo.variarVeio !== undefined
        ? idComVeio(materialDoCorpo(p, corpo.material), corpo.variarVeio, corpo.indice)
        : materialDoCorpo(p, corpo.material);
      acrescentarTriangulo(grupoDe(grupos, materialId), malha, t);
    }
  }

  const saida = [...grupos.values()];
  for (const g of saida) {
    const n = g.positions.length / 3;
    g.indices = new Array<number>(n);
    for (let i = 0; i < n; i++) g.indices[i] = i;
    g.indicesMirror = g.indices.slice();
    for (let i = 0; i + 2 < g.indicesMirror.length; i += 3) {
      const b = g.indicesMirror[i + 1]!;
      g.indicesMirror[i + 1] = g.indicesMirror[i + 2]!;
      g.indicesMirror[i + 2] = b;
    }
  }
  return saida;
}

/** Camada das placas na cena 3D: geometrias compartilhadas e atualização só das instâncias alteradas. */
export class PlacasDaCena {
  readonly grupo = new THREE.Group();
  /** Fontes de picking só no estilo arame (fora do modelo, ver `ModelScene.buildPickLayer`). */
  picks: PickSource[] = [];
  private readonly entradas = new Map<Id, EntradaPlaca>();
  private readonly conjuntos = new WeakMap<object, WeakMap<ResolucaoFamilia, ConjuntoPlaca>>();
  private readonly geoms = new WeakMap<ConjuntoPlaca, Map<string, GeometriaPlaca>>();
  private readonly geometrias: THREE.BufferGeometry[] = [];
  private construcoes = 0;

  constructor() {
    this.grupo.userData = { placas: true };
  }

  /** Contadores para testes e diagnóstico: geometrias construídas e georreferências reaproveitadas. */
  estatisticas(): { geometrias: number; construcoes: number; instancias: number } {
    return { geometrias: this.geometrias.length, construcoes: this.construcoes, instancias: this.entradas.size };
  }

  private conjuntoDe(p: Project, c: Component, res: ResolucaoFamilia): ConjuntoPlaca {
    const chaveMateriais = (p.materials ?? p) as object;
    let porRes = this.conjuntos.get(chaveMateriais);
    if (!porRes) {
      porRes = new WeakMap();
      this.conjuntos.set(chaveMateriais, porRes);
    }
    let conjunto = porRes.get(res);
    if (!conjunto) {
      conjunto = { grupos: construirGruposLocais(p, c, res) };
      porRes.set(res, conjunto);
    }
    return conjunto;
  }

  private geometriaDe(conjunto: ConjuntoPlaca, g: GrupoLocal, mirrored: boolean): GeometriaPlaca {
    let porChave = this.geoms.get(conjunto);
    if (!porChave) {
      porChave = new Map();
      this.geoms.set(conjunto, porChave);
    }
    const chave = `${g.materialId}|${mirrored ? 1 : 0}`;
    const guardada = porChave.get(chave);
    if (guardada) return guardada;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.normals, 3));
    geo.setIndex(mirrored ? g.indicesMirror : g.indices);
    geo.computeBoundingSphere();
    this.geometrias.push(geo);
    this.construcoes++;
    const nova: GeometriaPlaca = { geo, edges: null, edgesProntas: false };
    porChave.set(chave, nova);
    return nova;
  }

  private arestasDe(gp: GeometriaPlaca): THREE.EdgesGeometry | null {
    if (gp.edgesProntas) return gp.edges;
    gp.edgesProntas = true;
    const edges = new THREE.EdgesGeometry(gp.geo, EDGE_ANGLE);
    if (edges.getAttribute('position').count === 0) {
      edges.dispose();
      gp.edges = null;
    } else {
      gp.edges = edges;
      this.geometrias.push(edges);
    }
    return gp.edges;
  }

  private montarFilhos(entrada: EntradaPlaca, ambiente: AmbientePlacas, conjunto: ConjuntoPlaca): void {
    entrada.grupo.clear();
    entrada.meshes = [];
    entrada.linhas = [];
    entrada.materialIds = conjunto.grupos.map((g) => g.materialId);
    entrada.halftone = ambiente.halftoneCats.has(entrada.cat);
    const ranges: ElementRange[] = [];
    for (const g of conjunto.grupos) {
      const gp = this.geometriaDe(conjunto, g, entrada.mirrored);
      const material = ambiente.materialOf(g.materialId);
      const mat3d = ambiente.mats.face(material, entrada.cat);
      const faixa: ElementRange = { id: entrada.id, start: 0, count: gp.geo.index?.count ?? 0 };
      ranges.push(faixa);
      if (!ambiente.wireframe) {
        const mesh = new THREE.Mesh(gp.geo, mat3d);
        mesh.castShadow = ambiente.shadows;
        mesh.receiveShadow = ambiente.shadows;
        mesh.userData = {
          kind: entrada.cat,
          ranges: entrada.halftone ? [] : [faixa],
          materialId: g.materialId,
          placaId: entrada.id,
        };
        entrada.grupo.add(mesh);
        entrada.meshes.push({ mesh, materialId: g.materialId });
      }
      if (ambiente.edges) {
        const edges = this.arestasDe(gp);
        if (edges) {
          const linha = new THREE.LineSegments(edges, ambiente.mats.edge());
          linha.userData = { placaId: entrada.id };
          entrada.grupo.add(linha);
          entrada.linhas.push(linha);
        }
      }
    }
    entrada.ranges = ranges;
  }

  /** Atualiza as placas visíveis: reusa instâncias inalteradas, atualiza matriz das movidas e só cria malhas novas quando muda a geometria. */
  atualizar(p: Project, ambiente: AmbientePlacas): void {
    const nivelDe = new Set(ambiente.levels.map((l) => l.levelId));
    const vistos = new Set<Id>();
    this.picks = [];
    for (const e of Object.values(p.elements)) {
      if (!isComponent(e) || !nivelDe.has(e.levelId) || !ehFamiliaPlacaParametrica(p.componentFamilies?.[e.familyId])) continue;
      if (ambiente.ocultos.has(e.id)) continue;
      const cat = categoriaDoElemento(e, p);
      if (!cat || !ambiente.view.overrides?.[cat]?.visible) continue;
      const res = resolverComponente(p, e);
      const mir = e.mirrored === true;
      const halftone = ambiente.halftoneCats.has(cat);
      let entrada = this.entradas.get(e.id);
      const estrutural = entrada
        && entrada.res === res
        && entrada.cat === cat
        && entrada.mirrored === mir
        && entrada.halftone === halftone
        && entrada.chaveFrame === ambiente.chaveFrame
        && entrada.materiaisRef === p.materials
        && entrada.familiasRef === p.componentFamilies;
      if (!entrada) {
        const grupo = new THREE.Group();
        grupo.matrixAutoUpdate = false;
        grupo.userData = { placaId: e.id };
        entrada = {
          id: e.id,
          comp: e,
          res,
          cat,
          mirrored: mir,
          halftone,
          chaveFrame: ambiente.chaveFrame,
          materiaisRef: p.materials,
          materiaisChave: (p.materials ?? p) as object,
          familiasRef: p.componentFamilies,
          grupo,
          meshes: [],
          linhas: [],
          ranges: [],
          materialIds: [],
        };
        this.entradas.set(e.id, entrada);
        this.grupo.add(grupo);
      }
      if (!estrutural) {
        // Mudou geometria/estilo/categoria: refaz as malhas da instância, compartilhando as geometrias por resolução.
        const conjunto = this.conjuntoDe(p, e, res);
        entrada.comp = e;
        entrada.res = res;
        entrada.cat = cat;
        entrada.mirrored = mir;
        entrada.chaveFrame = ambiente.chaveFrame;
        entrada.materiaisRef = p.materials;
        entrada.materiaisChave = (p.materials ?? p) as object;
        entrada.familiasRef = p.componentFamilies;
        this.montarFilhos(entrada, ambiente, conjunto);
      } else {
        entrada.comp = e;
      }
      const matriz = matrizDoComponente({ ...e, z: levelElevation(p, e.levelId) + e.z });
      entrada.grupo.matrix.fromArray(matriz);
      entrada.grupo.matrixWorldNeedsUpdate = true;
      // Marca os materiais usados nesta atualização (o descarte do fim da atualização não os remove).
      for (const materialId of entrada.materialIds) {
        const def = ambiente.materialOf(materialId);
        ambiente.mats.face(def, entrada.cat);
      }
      if (ambiente.edges) ambiente.mats.edge();
      vistos.add(e.id);
    }
    for (const [id, entrada] of this.entradas) {
      if (vistos.has(id)) continue;
      this.grupo.remove(entrada.grupo);
      entrada.grupo.clear();
      this.entradas.delete(id);
    }
    if (ambiente.wireframe) this.coletarPicks(ambiente);
  }

  private coletarPicks(ambiente: AmbientePlacas): void {
    // Fontes de picking do arame: uma por geometria compartilhada, com o dono sendo o grupo da instância.
    for (const entrada of this.entradas.values()) {
      if (!entrada.ranges.length) continue;
      // As geometrias estão no conjunto da resolução; a lista de materialIds acompanha `ranges`.
      const porRes = this.conjuntos.get(entrada.materiaisChave);
      const conjunto = porRes?.get(entrada.res);
      if (!conjunto) continue;
      for (let i = 0; i < conjunto.grupos.length; i++) {
        const g = conjunto.grupos[i]!;
        const gp = this.geometriaDe(conjunto, g, entrada.mirrored);
        const faixa = entrada.ranges[i];
        if (!faixa) continue;
        const ranges = entrada.halftone ? [] : [faixa];
        this.picks.push({ geo: gp.geo, owner: entrada.grupo, kind: entrada.cat, ranges, materialId: g.materialId });
      }
      void ambiente;
    }
  }

  /** Libera as geometrias compartilhadas desta cena (chamado no `dispose`). */
  dispose(): void {
    for (const entrada of this.entradas.values()) entrada.grupo.clear();
    this.entradas.clear();
    for (const g of this.geometrias) g.dispose();
    this.geometrias.length = 0;
    this.picks = [];
  }
}
