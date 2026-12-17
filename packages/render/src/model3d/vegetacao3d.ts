import * as THREE from 'three';
import { folhasDaTrepadeira, plantasAssentadas, type PlantaDoProjeto } from '@hestia/engine';
import { isEspalhamento, isPlanta, isTrepadeira, type Id, type Project } from '@hestia/model';
import { obterEspecieVegetacao, type EspecieVegetacao } from '../vegetacao/catalogo.ts';
import { gerarMalhaVegetacao, type GeometriaMalhaVegetacao, type SlotVegetacao } from '../vegetacao/gerador.ts';

/**
 * Vegetação na vista 3D de trabalho (0.3.0): UMA malha instanciada por espécie (muitas posições, uma geometria), com
 * o nível de detalhe médio ou baixo conforme a quantidade. O desenho é leve de propósito (cor da espécie por parte,
 * sem textura de folha): a vista de trabalho tem de ficar fluida com milhares de plantas; a textura entra no render.
 * Só refaz quando a vegetação do projeto (ou a visibilidade) muda: a assinatura é calculada sem gerar as plantas.
 */

const LIMITE_LOD_ALTO = 400;

/** Assinatura barata da vegetação do projeto: muda só com plantas, espalhamentos, trepadeiras, visibilidade ou o que as afeta. */
export function assinaturaVegetacao(p: Project, ocultos: ReadonlySet<Id>): string {
  const partes: string[] = [];
  for (const e of Object.values(p.elements)) {
    if (isPlanta(e) || isEspalhamento(e) || isTrepadeira(e)) {
      if (ocultos.has(e.id)) continue;
      partes.push(JSON.stringify(e));
      // Trepadeira depende da parede, das esquadrias; espalhamento, das construções do nível: entram pelo nível e pela contagem.
    }
  }
  if (partes.length === 0) return '';
  const construcao = Object.values(p.elements)
    .filter((e) => e.kind === 'wall' || e.kind === 'door' || e.kind === 'window' || e.kind === 'floor' || e.kind === 'slab' || e.kind === 'pool')
    .map((e) => JSON.stringify(e));
  return `${partes.sort().join('|')}#${construcao.length}#${hash(construcao.join('|'))}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

function geometriaThree(g: GeometriaMalhaVegetacao): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
  geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
  for (const grp of g.groups) geo.addGroup(grp.start, grp.count, ordemSlot(grp.slot));
  return geo;
}

const SLOTS: SlotVegetacao[] = ['casca', 'folha', 'flor', 'capitel', 'fruto', 'vaso', 'solo'];
const ordemSlot = (s: SlotVegetacao): number => SLOTS.indexOf(s);

function corDoSlot(sp: EspecieVegetacao, s: SlotVegetacao): string {
  switch (s) {
    case 'casca':
    case 'capitel':
      return sp.corCascaTint;
    case 'folha':
      return sp.corFolhaTint;
    case 'flor':
      return sp.corFlorTint ?? sp.corFolhaTint;
    case 'fruto':
      return '#2a182d';
    case 'vaso':
      return '#b4a595';
    case 'solo':
      return '#3a2c20';
  }
}

export class Vegetacao3d {
  readonly grupo = new THREE.Group();
  private assinatura = '';
  private recursos: Array<{ dispose(): void }> = [];
  /** Contagem do último desenho: diagnóstico e testes. */
  instancias = 0;
  trepadeiras = 0;

  constructor() {
    this.grupo.name = 'vegetacao';
  }

  /** Reconstrói só se a vegetação mudou. Devolve verdadeiro se refez. */
  atualizar(p: Project, ocultos: ReadonlySet<Id>, visivel: boolean): boolean {
    const ass = visivel ? assinaturaVegetacao(p, ocultos) : '';
    if (ass === this.assinatura) return false;
    this.assinatura = ass;
    this.limpar();
    if (!ass) return true;
    this.montarPlantas(p, ocultos);
    this.montarTrepadeiras(p, ocultos);
    return true;
  }

  private limpar(): void {
    for (const c of [...this.grupo.children]) this.grupo.remove(c);
    for (const r of this.recursos) r.dispose();
    this.recursos = [];
    this.instancias = 0;
    this.trepadeiras = 0;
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
      const mats = SLOTS.map((s) => {
        const m = new THREE.MeshLambertMaterial({ color: corDoSlot(sp, s), side: s === 'folha' || s === 'flor' ? THREE.DoubleSide : THREE.FrontSide });
        this.recursos.push(m);
        return m;
      });
      const mesh = new THREE.InstancedMesh(geo, mats, lista.length);
      mesh.name = `vegetacao:${sp.id}`;
      // `naoRender`: o exportador de cena pula esta malha; a vegetação vai ao render por instâncias (`conteudoDeVegetacao`).
      mesh.userData = { kind: 'planta', especieId: sp.id, naoRender: true };
      lista.forEach((q, i) => {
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
    }
  }

  private montarTrepadeiras(p: Project, ocultos: ReadonlySet<Id>): void {
    const m4 = new THREE.Matrix4();
    for (const e of Object.values(p.elements)) {
      if (!isTrepadeira(e) || ocultos.has(e.id)) continue;
      const folhas = folhasDaTrepadeira(p, e);
      if (folhas.length === 0) continue;
      const sp = obterEspecieVegetacao(e.especieId);
      const geo = new THREE.PlaneGeometry(0.16, 0.16);
      const mat = new THREE.MeshLambertMaterial({ color: sp.corFolhaTint, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(geo, mat, folhas.length);
      mesh.name = `trepadeira:${e.id}`;
      mesh.userData = { kind: 'trepadeira', id: e.id, naoRender: true };
      const z = new THREE.Vector3(0, 0, 1);
      folhas.forEach((f, i) => {
        // O plano nasce em XY (normal Z): vira para a normal da face (horizontal) e gira em torno dela.
        const alvo = new THREE.Vector3(f.normal.x, f.normal.y, 0.15).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(z, alvo).multiply(new THREE.Quaternion().setFromAxisAngle(z, f.giro));
        m4.compose(new THREE.Vector3(f.pos[0], f.pos[1], f.pos[2]), q, new THREE.Vector3(f.escala, f.escala, f.escala));
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.recursos.push(geo, mat, mesh);
      this.grupo.add(mesh);
      this.trepadeiras += folhas.length;
    }
  }

  dispose(): void {
    this.limpar();
    this.assinatura = '';
  }
}
