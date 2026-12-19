import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { createTool, opcoesEletroduto, opcoesTubo, type Tool, type ToolEnv, type ToolId } from '@hestia/tools';
import { buildComponentSolids, pickElement } from '@hestia/render';
import { alcaLigacao3dSob } from '../../editor/ligacao3dSelecao.ts';
import { iniciarTuboDaLigacao } from '../../editor/tuboAqui.ts';
import { editor } from '../../editor/controller.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import { conectorLigaNoClique } from './clique3dMep.ts';

/*
 * D10: na Vista 3D, fora de Tubo/Eletroduto, o clique na peça seleciona a peça (o conector não rouba o clique);
 * o conector só entra no pick com a ferramenta de traçado ativa ou no gesto explícito da peça selecionada.
 */

const SPOT = 'fam_luz_spot_embutir';

function projetoComSpots(n: number): Project {
  const base = createEmptyProject('spots-web-d10');
  const fam = structuredClone(familiaDaBiblioteca(SPOT)!) as Familia;
  const levelId = base.levels[0]!.id;
  const elements: Record<string, Component> = {};
  for (let i = 0; i < n; i++) {
    const id = `spot${i}`;
    elements[id] = {
      id,
      kind: 'component',
      familyId: fam.id,
      typeId: fam.tipoPadrao ?? null,
      levelId,
      order: i + 1,
      x: i * 0.6,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: id,
    };
  }
  return { ...base, componentFamilies: { [fam.id]: fam }, elements };
}

const LARGURA = 800;
const ALTURA = 600;

function cenaDe(p: Project): THREE.Scene {
  const scene = new THREE.Scene();
  for (const lote of buildComponentSolids(p, p.levels[0]!.id)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(lote.positions), 3));
    g.setIndex(Array.from(lote.indices));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.userData = { kind: lote.category, ranges: lote.ids };
    scene.add(m);
  }
  return scene;
}

function cameraParaSpot(p: Project, id: string, distancia: number): THREE.PerspectiveCamera {
  const c = p.elements[id] as Component;
  const cx = c.x + 0.045;
  const cy = c.y + 0.045;
  const cz = c.z + 0.045;
  const cam = new THREE.PerspectiveCamera(40, LARGURA / ALTURA, 0.1, 500);
  cam.position.set(cx, cy - distancia, cz);
  cam.up.set(0, 0, 1);
  cam.lookAt(cx, cy, cz);
  cam.updateMatrixWorld(true);
  return cam;
}

function editorFalso(store: ProjectStore) {
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => store.project.levels[0]!.id,
    selection: () => [],
    setSelection: () => {},
    exec: (c) => store.exec(c),
    transaction: (l, fn) => store.transaction(l, fn),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.01,
    say: () => {},
    done: () => {},
    options: () => useUi.getState().options,
  };
  const estado: { tool: Tool; id: ToolId } = { tool: createTool('select', env), id: 'select' };
  return {
    get project() { return store.project; },
    get activeTool() { return estado.tool; },
    setTool: (id: ToolId) => { estado.id = id; estado.tool = createTool(id, env); estado.tool.start(); },
    estado,
  };
}

beforeEach(() => {
  useUi.setState({ options: { ...DEFAULT_OPTIONS } });
  opcoesTubo.dn = 50;
  opcoesTubo.z = 0;
  opcoesTubo.familiaId = undefined;
  opcoesEletroduto.dn = 25;
  opcoesEletroduto.z = 0;
  opcoesEletroduto.familiaId = undefined;
});

describe('clique 3D no conector: só a ferramenta de ligação inicia a ligação pelo clique', () => {
  it('Selecionar (e outras ferramentas fora do traçado) não trata o conector como alvo de ligação', () => {
    expect(conectorLigaNoClique('select')).toBe(false);
    expect(conectorLigaNoClique('wall')).toBe(false);
    expect(conectorLigaNoClique('eletroduto')).toBe(true);
    expect(conectorLigaNoClique('tubo')).toBe(true);
    expect(conectorLigaNoClique('ligar')).toBe(true);
  });

  it('15 spots a 9/6/4 m: o pick devolve o spot e a seleção mantém a ferramenta Selecionar', () => {
    const p = projetoComSpots(15);
    const store = new ProjectStore(structuredClone(p));
    editor.load(store.project, 'spots.hestia.json');
    editor.setTool('select');
    useUi.setState({ view: '3d', tool: 'select', selection: [] });
    const cena = cenaDe(store.project);
    for (const distancia of [9, 6, 4]) {
      for (let i = 0; i < 15; i++) {
        const id = `spot${i}`;
        const cam = cameraParaSpot(store.project, id, distancia);
        const hit = pickElement(cena, cam, { x: 0, y: 0 }, { viewportWidth: LARGURA, viewportHeight: ALTURA });
        expect(hit?.id, `${id} a ${distancia} m`).toBe(id);
        // O mesmo caminho do clique da Selecionar na Vista 3D: seleciona a peça e não troca a ferramenta.
        editor.selecionarNaVista(hit!.id, false);
      }
    }
    expect(useUi.getState().tool).toBe('select');
    expect(useUi.getState().selection).toEqual(['spot14']);
  });

  it('com Eletroduto ativo o clique no conector continua iniciando a ligação', () => {
    const store = new ProjectStore(projetoComSpots(2));
    const ed = editorFalso(store);
    const fam = store.project.componentFamilies![SPOT]!;
    const p = store.project;
    const c = p.elements.spot0 as Component;
    const z = (c.z) + 0.085; // topo do corpo: z = A = 85 mm (ligação de eletroduto no topo)
    const pos = [c.x + 0.045, c.y + 0.045, z] as [number, number, number];
    const cam = new THREE.PerspectiveCamera(45, 16 / 10, 0.1, 100);
    cam.position.set(pos[0], pos[1] - 4, pos[2] + 1.2);
    cam.lookAt(pos[0], pos[1], pos[2]);
    cam.updateMatrixWorld(true);
    const rect = { width: 1000, height: 700 };
    const centro = { x: rect.width / 2, y: rect.height / 2 };
    const alca = alcaLigacao3dSob(p, cam, rect, centro);
    expect(alca?.componentId).toBe('spot0');
    expect(fam.ligacoes?.length).toBeGreaterThan(0);
    expect(iniciarTuboDaLigacao(ed, alca!.componentId, alca!.ligacaoId)).toBeNull();
    expect(ed.estado.id).toBe('eletroduto');
  });

  it('o conector só aparece no pick da peça selecionada (não varre as outras)', () => {
    const p = projetoComSpots(2);
    const c = p.elements.spot0 as Component;
    const pos = [c.x + 0.045, c.y + 0.045, c.z + 0.085] as [number, number, number];
    const cam = new THREE.PerspectiveCamera(45, 16 / 10, 0.1, 100);
    cam.position.set(pos[0], pos[1] - 4, pos[2] + 1.2);
    cam.lookAt(pos[0], pos[1], pos[2]);
    cam.updateMatrixWorld(true);
    const rect = { width: 1000, height: 700 };
    const centro = { x: rect.width / 2, y: rect.height / 2 };
    expect(alcaLigacao3dSob(p, cam, rect, centro, { selection: ['spot0'] })?.componentId).toBe('spot0');
    expect(alcaLigacao3dSob(p, cam, rect, centro, { selection: ['spot1'] })).toBeNull();
  });

  it('ViewportCanvas: o clique da Selecionar não chama o pick de conector; a alça só inicia traçado após o arrasto', () => {
    const aqui = path.dirname(fileURLToPath(import.meta.url));
    const fonte = readFileSync(path.resolve(aqui, '..', 'ViewportCanvas.tsx'), 'utf8');
    expect(fonte).not.toMatch(/selecionarLigacao3dNoClique\(/);
    expect(fonte).toMatch(/conectorLigaNoClique\(t\.id\)/);
    expect(fonte).toMatch(/mode: 'alca'/);
    expect(fonte).toMatch(/passouDoLimiar\(Math\.hypot\(s\.x - d\.start\.x, s\.y - d\.start\.y\)\)/);
    expect(fonte).toMatch(/editor\.selecionarNaVista\(el\.id, !comum\)/);
  });
});
