import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, pluginViewOverrides } from '@hestia/model';
import { useUi } from '../editor/state.ts';
import { ACTIONS } from '../ui/ribbon/actions.ts';
import { TABS } from '../ui/ribbon/tabs.ts';
import { fromSceneCamera, toSceneCamera } from './cameraConvert.ts';
import { buildSceneContent, extractElementMeshes } from './sceneExport.ts';

describe('Suplementos › Ferramentas externas', () => {
  it('é a única entrada habilitada da aba e abre o diálogo', () => {
    const tab = TABS.find((t) => t.id === 'suplementos')!;
    const items = tab.panels.flatMap((p) => p.items);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'action', action: 'externalTools' });
    useUi.setState({ dialog: null });
    ACTIONS.externalTools.run();
    expect(useUi.getState().dialog).toBe('externalTools');
  });
  it('as demais abas "em breve" continuam desabilitadas e Colaborar expõe ações de sessão', () => {
    const analisar = TABS.find((t) => t.id === 'analisar')!.panels.flatMap((p) => p.items);
    expect(analisar.every((i) => i.kind === 'soon')).toBe(true);

    const sistemas = TABS.find((t) => t.id === 'sistemas')!.panels.flatMap((p) => p.items);
    expect(sistemas.filter((i) => i.kind !== 'soon')).toMatchObject([{ kind: 'action', action: 'lightFixture' }]);

    const aco = TABS.find((t) => t.id === 'aco')!.panels.flatMap((p) => p.items)
      .flatMap((i) => (i.kind === 'stack' ? i.items : [i]));
    expect(aco.every((i) => i.kind === 'soon')).toBe(true);

    const colab = TABS.find((t) => t.id === 'colaborar')!;
    const colabActions = colab.panels.flatMap((p) => p.items)
      .filter((i) => i.kind === 'action')
      .map((i) => i.action);
    expect(colabActions).toEqual([
      'collabSession',
      'collabShare',
      'collabJoin',
      'collabPeers',
      'collabSync',
      'collabActivity',
      'collabWorksets',
    ]);
    const coord = colab.panels.find((p) => p.id === 'col-coordenar')!;
    expect(coord.items.every((i) => i.kind === 'soon')).toBe(true);
  });
});

describe('câmera: conversão sem perda', () => {
  it('órbita → contrato → órbita volta ao mesmo ponto', () => {
    const o = { azimuth: -0.7, elevation: 0.5, distance: 23, target: { x: 3, y: 4, z: 1 }, ortho: false };
    const back = fromSceneCamera(toSceneCamera(o));
    expect(back.azimuth).toBeCloseTo(o.azimuth, 9);
    expect(back.elevation).toBeCloseTo(o.elevation, 9);
    expect(back.distance).toBeCloseTo(o.distance, 9);
    expect(back.target).toEqual(o.target);
  });
});

describe('substituição de visualização no projeto', () => {
  it('grava por plugin e material de origem, sem tocar no material; persiste no JSON; recusa material inexistente', () => {
    const store = new ProjectStore(createEmptyProject('pt'));
    const matId = Object.keys(store.project.materials)[0]!;
    const original = structuredClone(store.project.materials[matId]);
    store.exec({ type: 'setPluginViewOverride', pluginId: 'dev.x.r', materialId: matId, override: { color: '#ABCDEF', params: { rough: 0.3 } } });
    expect(pluginViewOverrides(store.project, 'dev.x.r')[matId]).toEqual({ color: '#abcdef', params: { rough: 0.3 } });
    expect(store.project.materials[matId]).toEqual(original);
    const reloaded = JSON.parse(JSON.stringify(store.project));
    expect(reloaded.plugins.viewOverrides['dev.x.r'][matId].color).toBe('#abcdef');
    expect(() => store.exec({ type: 'setPluginViewOverride', pluginId: 'p', materialId: 'nao-existe', override: { color: '#000000' } })).toThrow();
    expect(() => store.exec({ type: 'setPluginViewOverride', pluginId: 'p', materialId: matId, override: { opacity: 3 } })).toThrow();
    store.exec({ type: 'clearPluginViewOverride', pluginId: 'dev.x.r', materialId: matId });
    expect(pluginViewOverrides(store.project, 'dev.x.r')[matId]).toBeUndefined();
    store.exec({ type: 'ensurePluginProjectUid', uid: 'prj_12345678' });
    store.exec({ type: 'ensurePluginProjectUid', uid: 'outro_87654321' });
    expect(store.project.plugins?.projectUid).toBe('prj_12345678');
  });
});

describe('exportação de cena', () => {
  it('extrai a malha por elemento em coordenadas de mundo a partir das faixas', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1]), 3));
    const mesh = new THREE.Mesh(g);
    mesh.position.set(10, 0, 0);
    mesh.userData = { ranges: [{ id: 'a', start: 0, count: 3 }, { id: 'b', start: 3, count: 3 }] };
    g.setIndex([0, 1, 2, 3, 4, 5]);
    const root = new THREE.Group();
    root.add(mesh);
    const m = extractElementMeshes(root);
    expect([...m.keys()]).toEqual(['a', 'b']);
    expect(m.get('a')!.positions.slice(0, 3)).toEqual([10, 0, 0]);
    expect(m.get('a')!.hash).not.toBe(m.get('b')!.hash);
  });
  it('conteúdo: materiais e entidades com IDs do modelo; sem cena 3D, sem geometria', () => {
    const p = createEmptyProject('pt');
    const c = buildSceneContent(p, null);
    expect(c.materials.map((x) => x.id).sort()).toEqual(Object.keys(p.materials).sort());
    expect(c.entities.every((e) => e.mesh === null)).toBe(true);
  });
});
