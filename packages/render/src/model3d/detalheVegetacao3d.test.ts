import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePlanta, ProjectStore } from '@hestia/model';
import { donosDasInstancias } from './pickVegetacao3d.ts';
import { Vegetacao3d } from './vegetacao3d.ts';

function duasArvores(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('detalhe'));
  for (const [id, x] of [['a', 0], ['b', 200]] as const) {
    store.exec({ type: 'addPlanta', planta: makePlanta({ id, levelId: 'lv_0', especieId: 'oiti', at: { x, y: 0 }, altura: 5, copa: 4 }) });
  }
  return store;
}

const camera = (x: number, y: number) => ({ x, y, z: 2, fovGraus: 38, alturaTelaPx: 800 });
const malhas = (v: Vegetacao3d): THREE.InstancedMesh[] => v.grupo.children.filter((o) => o.visible) as THREE.InstancedMesh[];
const triangulos = (v: Vegetacao3d): number => malhas(v).reduce((s, m) => s + (m.geometry.index!.count / 3) * m.count, 0);

describe('detalhe das plantas pelo tamanho na tela', () => {
  it('sem câmera fica a malha de perto; de longe usa menos da metade dos triângulos; perto volta igual', () => {
    const v = new Vegetacao3d();
    v.atualizar(duasArvores().project, new Set(), true);
    const cheia = triangulos(v);
    const geometria = malhas(v)[0]!.geometry;
    expect(v.ajustarDetalhe(camera(100, -150))).toBe(true);
    expect(triangulos(v)).toBeLessThan(cheia / 2);
    expect(v.ajustarDetalhe(camera(100, -150))).toBe(false);
    v.ajustarDetalhe(camera(0, -8));
    const [perto, longe] = [malhas(v).find((m) => m.name === 'vegetacao:oiti')!, malhas(v).find((m) => m.name === 'vegetacao:oiti:longe')!];
    expect(perto.geometry).toBe(geometria);
    expect(donosDasInstancias(perto)).toEqual(['a']);
    expect(donosDasInstancias(longe)).toEqual(['b']);
    v.dispose();
  });

  it('indo e voltando reaproveita as mesmas malhas e geometrias', () => {
    const v = new Vegetacao3d();
    v.atualizar(duasArvores().project, new Set(), true);
    v.ajustarDetalhe(camera(100, -150));
    const antes = v.grupo.children.map((o) => [o.uuid, (o as THREE.Mesh).geometry.uuid]);
    v.ajustarDetalhe(camera(0, -8));
    v.ajustarDetalhe(camera(100, -150));
    expect(v.grupo.children.map((o) => [o.uuid, (o as THREE.Mesh).geometry.uuid])).toEqual(antes);
    v.dispose();
  });

  it('forração a poucos metros continua na malha de perto; só troca quando vira um ponto', () => {
    const store = new ProjectStore(createEmptyProject('forração'));
    store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'f', levelId: 'lv_0', especieId: 'barba_de_serpente', at: { x: 0, y: 0 }, altura: 0.34, copa: 0.45 }) });
    const v = new Vegetacao3d();
    v.atualizar(store.project, new Set(), true);
    expect(v.ajustarDetalhe(camera(0, -11))).toBe(false);
    expect(v.ajustarDetalhe(camera(0, -60))).toBe(true);
    v.dispose();
  });
});
