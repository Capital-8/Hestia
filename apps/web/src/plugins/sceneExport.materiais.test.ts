/** Um grupo por material: o render recebe a cor/textura de cada peça, não só a da primeira camada. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { extractElementMeshes } from './sceneExport.ts';

function malha(materialId: string | undefined, ranges: Array<{ id: string; start: number; count: number }>, x0: number): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, 0, x0 + 1, 0, 0, x0, 1, 0, x0 + 1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  m.userData = { ranges, ...(materialId ? { materialId } : {}) };
  return m;
}

describe('extractElementMeshes: grupos por material', () => {
  it('um elemento em duas malhas de materiais diferentes vira 2 grupos com os ids certos', () => {
    const raiz = new THREE.Group();
    raiz.add(malha('mad', [{ id: 'e1', start: 0, count: 6 }], 0));
    raiz.add(malha('gran', [{ id: 'e1', start: 0, count: 6 }], 2));
    const out = extractElementMeshes(raiz, () => 'principal', new Set(['mad', 'gran', 'principal']));
    const m = out.get('e1')!;
    expect(m.groups).toEqual([
      { start: 0, count: 6, materialId: 'mad' },
      { start: 6, count: 6, materialId: 'gran' },
    ]);
    expect(m.indexCount).toBe(12);
  });
  it('malha sem materialId usa o principal; id desconhecido cai no principal; variante #vidro cai no base', () => {
    const raiz = new THREE.Group();
    raiz.add(malha(undefined, [{ id: 'e2', start: 0, count: 6 }], 0));
    raiz.add(malha('fantasma', [{ id: 'e2', start: 0, count: 6 }], 2));
    raiz.add(malha('vid#fume', [{ id: 'e2', start: 0, count: 6 }], 4));
    const out = extractElementMeshes(raiz, () => 'principal', new Set(['vid', 'principal']));
    expect(out.get('e2')!.groups.map((g) => g.materialId)).toEqual(['principal', 'principal', 'vid']);
  });
});

/** Malha unitária (cubo de 1 m, 24 vértices) em coordenadas locais, com enrolamento anti-horário visto de fora. */
function cuboUnitario(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  return g;
}

describe('extractElementMeshes: instâncias de cortina, avulsas e espelho (W9)', () => {
  it('InstancedMesh de cortina: uma entrada por instância (mundo × instância), agrupada por dono e material', () => {
    const raiz = new THREE.Group();
    const im = new THREE.InstancedMesh(cuboUnitario(), new THREE.MeshBasicMaterial(), 3);
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0));
    im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(10, 0, 0));
    im.setMatrixAt(2, new THREE.Matrix4().makeTranslation(0, 5, 0));
    im.userData = { kind: 'wall', semPick: true, cortina: true, donos: ['cA', 'cA', 'cB'], materialId: 'mat_aluminio' };
    raiz.add(im);
    raiz.position.set(0, 0, 100); // o grupo do nível também conta
    const out = extractElementMeshes(raiz, () => null, new Set(['mat_aluminio']));
    expect([...out.keys()].sort()).toEqual(['cA', 'cB']);
    const a = out.get('cA')!;
    expect(a.vertexCount).toBe(48);
    expect(a.indexCount).toBe(72);
    expect(a.groups).toEqual([{ start: 0, count: 72, materialId: 'mat_aluminio' }]);
    // 1ª instância centrada em (0,0,100), 2ª em (10,0,100): as caixas dos X vão de -0,5..0,5 e 9,5..10,5
    const xs = a.positions.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(-0.5, 6);
    expect(Math.max(...xs)).toBeCloseTo(10.5, 6);
    const zs = a.positions.filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBeCloseTo(99.5, 6);
    expect(out.get('cB')!.vertexCount).toBe(24);
  });

  it('peça avulsa de cortina (donoCortina) entra com o material; a caixa de picking da cortina (semRealce) fica de fora', () => {
    const raiz = new THREE.Group();
    const avulsa = new THREE.Mesh(cuboUnitario(), new THREE.MeshBasicMaterial());
    avulsa.userData = { kind: 'wall', semPick: true, cortina: true, avulsa: true, donoCortina: 'cA', materialId: 'mat_vidro' };
    const pick = new THREE.Mesh(cuboUnitario(), new THREE.MeshBasicMaterial());
    pick.userData = { kind: 'wall', semRealce: true, ranges: [{ id: 'cA', start: 0, count: 36 }] };
    raiz.add(avulsa, pick);
    const out = extractElementMeshes(raiz, () => null, new Set(['mat_vidro']));
    const a = out.get('cA')!;
    expect(a.indexCount).toBe(36); // só a avulsa, não a caixa de picking
    expect(a.groups).toEqual([{ start: 0, count: 36, materialId: 'mat_vidro' }]);
  });

  it('pai espelhado (determinante < 0) inverte o enrolamento: o sólido no mundo continua com volume positivo', () => {
    const volume = (m: { positions: number[]; indices: number[] }): number => {
      let v = 0;
      for (let t = 0; t < m.indices.length; t += 3) {
        const P = (k: number) => new THREE.Vector3(m.positions[3 * m.indices[t + k]!]!, m.positions[3 * m.indices[t + k]! + 1]!, m.positions[3 * m.indices[t + k]! + 2]!);
        v += P(0).dot(P(1).clone().cross(P(2))) / 6;
      }
      return v;
    };
    const normal = new THREE.Group();
    const espelhado = new THREE.Group();
    espelhado.scale.set(-1, 1, 1);
    for (const [g, id] of [[normal, 'n'], [espelhado, 'e']] as const) {
      const m = new THREE.Mesh(cuboUnitario(), new THREE.MeshBasicMaterial());
      m.userData = { ranges: [{ id, start: 0, count: 36 }] };
      g.add(m);
    }
    const raiz = new THREE.Group();
    raiz.add(normal, espelhado);
    const out = extractElementMeshes(raiz);
    expect(volume(out.get('n')!)).toBeCloseTo(1, 6);
    expect(volume(out.get('e')!)).toBeCloseTo(1, 6);
  });
});
