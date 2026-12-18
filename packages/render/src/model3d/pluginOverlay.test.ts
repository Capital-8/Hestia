import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { resolveLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, type Project } from '@hestia/model';
import {
  CamadaSobreposicoesPlugin,
  ORDEM_SOBREPOSICAO_PLUGIN,
  type SobreposicaoPlugin,
} from './pluginOverlay.ts';
import { ModelScene } from './scene3d.ts';

function raizComMalha(): { raiz: THREE.Group; mesh: THREE.Mesh } {
  const raiz = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  // Triângulo 1 e triângulo 2 (índices 0..5) no mesmo elemento w1.
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1], 3));
  geo.setIndex([0, 1, 2, 3, 4, 5]);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.userData = { kind: 'wall', ranges: [{ id: 'w1', start: 0, count: 6 }] };
  mesh.position.set(10, 0, 0);
  raiz.add(mesh);
  return { raiz, mesh };
}

function casa(): Project {
  const s = new ProjectStore(createEmptyProject());
  const pts = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  const lados: Array<[string, number, number]> = [
    ['a', 0, 1],
    ['b', 1, 2],
    ['c', 2, 3],
    ['d', 3, 0],
  ];
  for (const [id, i, j] of lados) {
    s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: pts[i]!, b: pts[j]! }) });
  }
  return s.project;
}

const overlayDe = (...layers: SobreposicaoPlugin['layers']): Array<{ pluginId: string; overlay: SobreposicaoPlugin }> => [
  { pluginId: 'dev.teste', overlay: { layers } },
];

describe('CamadaSobreposicoesPlugin: geometria de overlay', () => {
  it('colore elementos com triângulos no mundo, sem entrar na raiz do modelo', () => {
    const { raiz } = raizComMalha();
    const camada = new CamadaSobreposicoesPlugin();
    camada.atualizar(
      overlayDe({ kind: 'elements', colors: { w1: { color: '#ff0000', opacity: 0.5 } } }),
      null,
      raiz,
    );
    expect(camada.grupo.children).toHaveLength(1);
    const mesh = camada.grupo.children[0] as THREE.Mesh;
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(mesh.geometry.getAttribute('position').count).toBe(6);
    const arr = mesh.geometry.getAttribute('position').array as Float32Array;
    // Transladado em x=10 pela matriz do objeto de origem.
    expect(arr[0]).toBeCloseTo(10);
    expect(arr[12]).toBeCloseTo(11);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    expect(mat.color.getHexString()).toBe('ff0000');
    expect(mat.opacity).toBe(0.5);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.depthTest).toBe(true);
    expect(mesh.renderOrder).toBe(ORDEM_SOBREPOSICAO_PLUGIN);
    expect(mesh.userData.semPick).toBe(true);
    expect(mesh.userData.pluginOverlay).toBe(true);
    expect(camada.triangulosElementos).toBe(2);
    expect(raiz.children.some((c) => c === camada.grupo)).toBe(false);

    // Mesma cor/opacidade em dois ids compartilha um só objeto; cores diferentes geram objetos distintos.
    camada.atualizar(
      overlayDe({ kind: 'elements', colors: { w1: '#00ff00', w2: '#0000ff' } }),
      null,
      raiz,
    );
    // w2 não existe na malha: só o w1 vira objeto.
    expect(camada.grupo.children).toHaveLength(1);
    expect((camada.grupo.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).toMatchObject({ opacity: 0.55 });
  });

  it('libera geometrias/materiais no limpar e aceita mapa de plugins', () => {
    const { raiz } = raizComMalha();
    const camada = new CamadaSobreposicoesPlugin();
    camada.atualizar(
      new Map([
        ['dev.a', { layers: [{ kind: 'elements', colors: { w1: '#ff0000' } }] }],
        ['dev.b', { layers: [{ kind: 'points', points: [[0, 0, 0]] }] }],
      ]),
      null,
      raiz,
    );
    expect(camada.quantidadeObjetos).toBe(2);
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    for (const c of camada.grupo.children) {
      const x = c as THREE.Mesh;
      geos.push(x.geometry);
      mats.push(x.material as THREE.Material);
    }
    const spies = [...geos.map((g) => vi.spyOn(g, 'dispose')), ...mats.map((m) => vi.spyOn(m, 'dispose'))];
    camada.limpar();
    expect(camada.grupo.children).toHaveLength(0);
    for (const s of spies) expect(s).toHaveBeenCalled();
    expect(camada.quantidadeObjetos).toBe(0);
  });

  it('desenha mesh, lines e points com contagens e materiais esperados', () => {
    const camada = new CamadaSobreposicoesPlugin();
    camada.atualizar(
      [
        {
          pluginId: 'dev.teste',
          overlay: {
            layers: [
              { kind: 'mesh', positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2], color: '#112233', opacity: 0.3 },
              { kind: 'lines', segments: [[[0, 0, 0], [1, 0, 0]], [[0, 0, 0], [0, 1, 0]]], color: '#445566', width: 2 },
              { kind: 'points', points: [[0, 0, 0], [1, 2, 3]], color: '#778899', size: 10, opacity: 0.8 },
            ],
          },
        },
      ],
      null,
      null,
    );
    expect(camada.quantidadeObjetos).toBe(3);
    const [mesh, linhas, pontos] = camada.grupo.children as [THREE.Mesh, THREE.LineSegments, THREE.Points];
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(mesh.geometry.getIndex()?.count).toBe(3);
    expect(mesh.geometry.getAttribute('position').count).toBe(3);
    expect((mesh.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('112233');
    expect(linhas).toBeInstanceOf(THREE.LineSegments);
    expect(linhas.geometry.getAttribute('position').count).toBe(4);
    expect((linhas.material as THREE.LineBasicMaterial).linewidth).toBe(2);
    expect(pontos).toBeInstanceOf(THREE.Points);
    expect(pontos.geometry.getAttribute('position').count).toBe(2);
    expect((pontos.material as THREE.PointsMaterial).size).toBe(10);
    expect((pontos.material as THREE.PointsMaterial).sizeAttenuation).toBe(false);
    expect(pontos.renderOrder).toBe(ORDEM_SOBREPOSICAO_PLUGIN);
  });

  it('colore faces paramétricas de parede/piso via faceHighlightMesh e conta as ignoradas', () => {
    const p = casa();
    const camada = new CamadaSobreposicoesPlugin();
    camada.atualizar(
      overlayDe({
        kind: 'faces',
        faces: [
          { elementId: 'a', face: 'sideExt', color: '#00ff00', opacity: 0.4 },
          { elementId: 'a', face: 'faceQueNaoExiste', color: '#0000ff' },
        ],
      }),
      p,
      null,
    );
    expect(camada.facesIgnoradas).toBe(1);
    expect(camada.grupo.children).toHaveLength(1);
    const mesh = camada.grupo.children[0] as THREE.Mesh;
    expect(mesh.userData.overlayKind).toBe('faces');
    expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect((mesh.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('00ff00');
    expect((mesh.material as THREE.MeshBasicMaterial).opacity).toBe(0.4);
    expect((mesh.material as THREE.MeshBasicMaterial).depthWrite).toBe(false);
    expect((mesh.material as THREE.MeshBasicMaterial).polygonOffset).toBe(true);
    // Sem projeto as faces degradam e são contadas.
    camada.atualizar(overlayDe({ kind: 'faces', faces: [{ elementId: 'a', face: 'sideExt', color: '#00ff00' }] }), null, null);
    expect(camada.facesIgnoradas).toBe(1);
    expect(camada.grupo.children).toHaveLength(0);
  });

  it('ModelScene: overlay fica fora do modelo, não altera bounds/exportação e limpa no dispose', () => {
    const p = casa();
    const ms = new ModelScene({ instanciar: false });
    ms.update(p, [resolveLevel(p, 'lv_0')], { edges: false, shadows: false, dark: false });
    const antesVetores = ms.exportarVetores();
    const antesBox = ms.bounds().clone();
    const antesModelo = ms.scene.children.find((c) => c instanceof THREE.Group)?.['children']?.length;

    ms.setPluginOverlays(
      overlayDe(
        { kind: 'elements', colors: { a: '#ff0000', f: '#00ff00' } },
        { kind: 'lines', segments: [[[0, 0, 0], [1, 0, 0]]], color: '#ffffff' },
        { kind: 'points', points: [[1, 1, 1]], color: '#0000ff' },
      ),
    );
    // O grupo de overlay está na cena, fora do grupo do modelo (que continua com os mesmos filhos).
    expect(ms.scene.children).toContain(ms.camadaSobreposicoes.grupo);
    expect(ms.camadaSobreposicoes.quantidadeObjetos).toBeGreaterThanOrEqual(2);
    const modeloDepois = ms.scene.children.find((c) => c instanceof THREE.Group)?.['children']?.length;
    expect(modeloDepois).toBe(antesModelo);
    expect(ms.bounds().equals(antesBox)).toBe(true);
    expect(ms.exportarVetores().trianglePositions.length).toBe(antesVetores.trianglePositions.length);
    expect(ms.exportarVetores().trianglePositions.length).toBeGreaterThan(0);
    for (const o of ms.camadaSobreposicoes.grupo.children) expect(o.userData.semPick).toBe(true);
    expect((ms.camadaSobreposicoes.grupo.children[0] as THREE.Mesh).geometry.userData?.ranges).toBeUndefined();

    ms.clearPluginOverlays();
    expect(ms.camadaSobreposicoes.grupo.children).toHaveLength(0);
    ms.setPluginOverlays(overlayDe({ kind: 'elements', colors: { a: '#ff0000' } }));
    expect(ms.camadaSobreposicoes.grupo.children.length).toBeGreaterThan(0);
    ms.dispose();
    expect(ms.camadaSobreposicoes.grupo.children).toHaveLength(0);
    expect(ms.scene.children).not.toContain(ms.camadaSobreposicoes.grupo);
  });
});
