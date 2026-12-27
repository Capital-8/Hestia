import * as THREE from 'three';
import { plantasAssentadas, type PlantaDoProjeto } from '@hestia/engine';
import { isEspalhamento, isPlanta, isTrepadeira, type Id, type Project } from '@hestia/model';
import { obterEspecieVegetacao, type EspecieVegetacao } from '../vegetacao/catalogo.ts';
import { malhaDeLonge } from '../vegetacao/malhaLonge.ts';
import { gerarMalhaVegetacao, type GeometriaMalhaVegetacao, type SlotVegetacao } from '../vegetacao/gerador.ts';
import { corDoSlot, texturaDoSlot } from '../vegetacao/coresTexturas.ts';
import { trepadaComEspecie } from '../vegetacao/trepadeiraFolha.ts';
import { geometriaDoCartao, matrizesDasFolhas, ramosDaTrepada, tonsDasFolhas } from './trepadeira3d.ts';
import type { CameraLod } from './componentSolidsLod.ts';
import { DetalheDaEspecie } from './detalheVegetacao3d.ts';
import type { TexturasProvedor3D } from './texturas3d.ts';

/**
 * Vegetação na vista 3D de trabalho (0.3.0): malhas instanciadas por espécie (muitas posições, uma geometria), com
 * o nível de detalhe médio ou baixo conforme a quantidade; plantas pequenas na tela usam uma malha reduzida. Cada parte usa o mapa de cor de `texturas-vegetacao`
 * (com a cor média da textura como reserva enquanto carrega), compartilhado por espécie; a vista de trabalho tem de
 * ficar fluida com milhares de plantas. Só refaz quando a vegetação do projeto, a visibilidade ou as texturas mudam:
 * a assinatura é calculada sem gerar as plantas.
 */

const LIMITE_LOD_ALTO = 400;

/**
 * Identidade estável por objeto imutável (elemento do projeto com compartilhamento estrutural): a assinatura da
 * vegetação compara referências em O(elementos), sem `JSON.stringify` de milhares de plantas a cada atualização.
 */
const REFERENCIA = new WeakMap<object, number>();
let proximaReferencia = 1;
function refDe(o: object): number {
  let r = REFERENCIA.get(o);
  if (r === undefined) {
    r = proximaReferencia++;
    REFERENCIA.set(o, r);
  }
  return r;
}

const CACHE_ASSINATURA = new WeakMap<Project, { ocultos: ReadonlySet<Id> | undefined; assinatura: string }>();

function misturar(h: number, n: number): number {
  return (Math.imul(h ^ (n & 0xffff), 16777619) ^ (n >>> 16)) >>> 0;
}

/** Assinatura barata da vegetação do projeto: muda só com plantas, espalhamentos, trepadeiras, visibilidade ou o que as afeta. */
export function assinaturaVegetacao(p: Project, ocultos: ReadonlySet<Id>): string {
  const guardada = CACHE_ASSINATURA.get(p);
  if (guardada && guardada.ocultos === ocultos) return guardada.assinatura;
  let hVegetacao = 2166136261;
  let nVegetacao = 0;
  for (const e of Object.values(p.elements)) {
    if (!(isPlanta(e) || isEspalhamento(e) || isTrepadeira(e))) continue;
    if (ocultos.has(e.id)) continue;
    hVegetacao = misturar(hVegetacao, refDe(e));
    nVegetacao += 1;
    // Trepadeira depende da parede, das esquadrias; espalhamento, das construções do nível: entram pela contagem/hash.
  }
  if (nVegetacao === 0) {
    CACHE_ASSINATURA.set(p, { ocultos, assinatura: '' });
    return '';
  }
  let hConstrucao = 2166136261;
  let nConstrucao = 0;
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'wall' && e.kind !== 'door' && e.kind !== 'window' && e.kind !== 'floor' && e.kind !== 'slab' && e.kind !== 'pool') continue;
    hConstrucao = misturar(hConstrucao, refDe(e));
    nConstrucao += 1;
  }
  const assinatura = `${nVegetacao}:${hVegetacao}#${nConstrucao}:${hConstrucao}`;
  CACHE_ASSINATURA.set(p, { ocultos, assinatura });
  return assinatura;
}

export function geometriaThree(g: GeometriaMalhaVegetacao): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
  if (g.uvs.length === g.vertexCount * 2) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
  for (const grp of g.groups) geo.addGroup(grp.start, grp.count, ordemSlot(grp.slot));
  return geo;
}

export const SLOTS: SlotVegetacao[] = ['casca', 'folha', 'flor', 'capitel', 'fruto', 'vaso', 'solo'];
const ordemSlot = (s: SlotVegetacao): number => SLOTS.indexOf(s);

export function materialDoSlotVegetacao(sp: EspecieVegetacao, slot: SlotVegetacao, texturas: TexturasProvedor3D | null): THREE.MeshLambertMaterial {
  const uri = texturaDoSlot(sp, slot);
  const map = uri ? texturas?.obter(uri)?.cor : undefined;
  const duplaFace = slot === 'folha' || slot === 'flor';
  const mat = new THREE.MeshLambertMaterial({
    color: map ? '#ffffff' : corDoSlot(sp, slot),
    side: duplaFace ? THREE.DoubleSide : THREE.FrontSide,
    ...(map ? { map } : {}),
    ...(duplaFace ? { alphaTest: sp.alphaCutoff } : {}),
  });
  mat.name = `veg:${sp.id}:${slot}`;
  mat.userData = { kind: 'vegetacao', especieId: sp.id, slot, ...(uri ? { textura: uri } : {}) };
  return mat;
}

export class Vegetacao3d {
  readonly grupo = new THREE.Group();
  /** Provedor de mapas do app (o mesmo da cena 3D); sem ele ou enquanto carrega, vale a cor média da textura. */
  texturas: TexturasProvedor3D | null = null;
  private assinatura = '';
  private baseAssinatura = '';
  private recursos: Array<{ dispose(): void }> = [];
  /** Contagem do último desenho: diagnóstico e testes. */
  instancias = 0;
  trepadeiras = 0;
  private detalhes: DetalheDaEspecie[] = [];
  private camera: CameraLod | null = null;

  constructor() {
    this.grupo.name = 'vegetacao';
  }

  /** Reconstrói só se a vegetação mudou; quando só chegaram texturas novas, atualiza os mapas no lugar sem recriar malhas. */
  atualizar(p: Project, ocultos: ReadonlySet<Id>, visivel: boolean, versaoTexturas?: number): boolean {
    const base = visivel ? assinaturaVegetacao(p, ocultos) : '';
    const versao = versaoTexturas ?? this.texturas?.versao ?? 0;
    const ass = base ? `${base}@${versao}` : '';
    if (ass === this.assinatura) return false;
    this.assinatura = ass;
    if (base && base === this.baseAssinatura) {
      return this.aplicarTexturasNoLugar();
    }
    this.baseAssinatura = base;
    this.limpar();
    if (!base) return true;
    this.montarPlantas(p, ocultos);
    this.montarTrepadeiras(p, ocultos);
    for (const d of this.detalhes) d.ajustar(this.camera);
    return true;
  }

  /** Troca cada planta entre a malha de perto e a de longe conforme a câmera; `true` quando alguma trocou. */
  ajustarDetalhe(camera: CameraLod | null): boolean {
    this.camera = camera;
    let mudou = false;
    for (const d of this.detalhes) mudou = d.ajustar(camera) || mudou;
    return mudou;
  }

  private aplicarTexturasNoLugar(): boolean {
    if (!this.texturas) return false;
    let mudou = false;
    for (const r of this.recursos) {
      if (!(r instanceof THREE.MeshLambertMaterial)) continue;
      const uri = r.userData?.textura as string | undefined;
      if (!uri || r.map) continue;
      const map = this.texturas.obter(uri)?.cor;
      if (!map) continue;
      r.map = map;
      r.color.set('#ffffff');
      r.needsUpdate = true;
      mudou = true;
    }
    return mudou;
  }

  private materialDoSlot(sp: EspecieVegetacao, slot: SlotVegetacao): THREE.MeshLambertMaterial {
    const mat = materialDoSlotVegetacao(sp, slot, this.texturas);
    this.recursos.push(mat);
    return mat;
  }

  private limpar(): void {
    for (const c of [...this.grupo.children]) this.grupo.remove(c);
    for (const r of this.recursos) r.dispose();
    this.recursos = [];
    this.instancias = 0;
    this.trepadeiras = 0;
    this.detalhes = [];
  }

  private montarPlantas(p: Project, ocultos: ReadonlySet<Id>): void {
    const todas = plantasAssentadas(p, ocultos);
    const porEspecie = new Map<string, PlantaDoProjeto[]>();
    for (const q of todas) {
      const l = porEspecie.get(q.especieId);
      if (l) l.push(q);
      else porEspecie.set(q.especieId, [q]);
    }
    const alto = todas.length <= LIMITE_LOD_ALTO;
    const m4 = new THREE.Matrix4();
    const rot = new THREE.Quaternion();
    const eixoZ = new THREE.Vector3(0, 0, 1);
    for (const [id, lista] of porEspecie) {
      const sp = obterEspecieVegetacao(id);
      const malha = gerarMalhaVegetacao({ especieId: sp.id, variacao: 0, idade: 'adulta' });
      const geo = geometriaThree(alto ? malha.lod1 : malha.lod2);
      const mats = SLOTS.map((s) => this.materialDoSlot(sp, s));
      const mesh = new THREE.InstancedMesh(geo, mats, lista.length);
      mesh.name = `vegetacao:${sp.id}`;
      // `naoRender`: o exportador de cena pula esta malha; a vegetação vai ao render por instâncias (`conteudoDeVegetacao`).
      // `instanciaIds`: dono de cada instância (a planta ou o espalhamento) para o clique, a caixa e o realce.
      const donos = lista.map((q) => (q.origem === 'espalhamento' ? q.id.split('#')[0]! : q.id));
      mesh.userData = { kind: 'planta', especieId: sp.id, naoRender: true, instanciaIds: [...donos] };
      const centros = new Float32Array(lista.length * 3);
      const tamanhos = new Float32Array(lista.length);
      lista.forEach((q, i) => {
        centros.set([q.at.x, q.at.y, q.z + q.altura / 2], i * 3);
        tamanhos[i] = Math.max(q.altura, q.copa);
        rot.setFromAxisAngle(eixoZ, q.giro);
        m4.compose(
          new THREE.Vector3(q.at.x, q.at.y, q.z),
          rot,
          new THREE.Vector3(q.copa / malha.diametroCopaM, q.copa / malha.diametroCopaM, q.altura / malha.alturaM),
        );
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.recursos.push(geo, mesh);
      this.grupo.add(mesh);
      this.instancias += lista.length;
      const criarLonge = (): THREE.InstancedMesh => {
        const geoLonge = geometriaThree(malhaDeLonge(malha.lod2));
        const longe = new THREE.InstancedMesh(geoLonge, mats, lista.length);
        longe.name = `vegetacao:${sp.id}:longe`;
        longe.userData = { ...mesh.userData, instanciaIds: [] };
        longe.frustumCulled = false;
        this.recursos.push(geoLonge, longe);
        this.grupo.add(longe);
        return longe;
      };
      const matrizes = (mesh.instanceMatrix.array as Float32Array).slice();
      this.detalhes.push(new DetalheDaEspecie(mesh, criarLonge, matrizes, donos, centros, tamanhos));
    }
  }

  private montarTrepadeiras(p: Project, ocultos: ReadonlySet<Id>): void {
    for (const e of Object.values(p.elements)) {
      if (!isTrepadeira(e) || ocultos.has(e.id)) continue;
      const { trepada, folha, especie } = trepadaComEspecie(p, e);
      if (trepada.folhas.length === 0) continue;
      const mat = this.materialDoSlot(especie, 'folha');
      // Uma malha instanciada por variação do recorte: todas com o material da espécie.
      for (const [celula, matrizes] of matrizesDasFolhas(trepada)) {
        const n = matrizes.length / 16;
        const geo = geometriaDoCartao(folha, celula);
        const mesh = this.adicionarTrepadeira(e.id, celula === 0 ? `trepadeira:${e.id}` : `trepadeira:${e.id}:${celula}`, geo, mat, matrizes, n);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(tonsDasFolhas(trepada).get(celula)!, 3);
      }
      // Ramos e cabinhos: uma malha só por trepadeira, com a casca da espécie.
      const ramos = ramosDaTrepada(trepada);
      this.adicionarTrepadeira(e.id, `trepadeira:${e.id}:ramos`, ramos.geo, this.materialDoSlot(especie, 'casca'), ramos.matriz, 1);
      this.trepadeiras += trepada.folhas.length;
    }
  }

  private adicionarTrepadeira(id: Id, nome: string, geo: THREE.BufferGeometry, mat: THREE.Material, matrizes: Float32Array, n: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = nome;
    mesh.userData = { kind: 'trepadeira', id, naoRender: true, instanciaIds: new Array<Id>(n).fill(id) };
    (mesh.instanceMatrix.array as Float32Array).set(matrizes);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    this.recursos.push(geo, mesh);
    this.grupo.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.limpar();
    this.assinatura = '';
    this.baseAssinatura = '';
  }
}
