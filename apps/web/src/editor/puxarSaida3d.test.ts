import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { conferirDentroDaConstrucao } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeSlab, ProjectStore, type Component, type SlabType } from '@hestia/model';
import { raioDaCamera3d } from '@hestia/render';
import { extremosDoTubo, opcoesEletroduto, saidasDaPeca, type PointerInfo } from '@hestia/tools';
import { editor } from './controller.ts';
import { comecarPuxada, estadoDaPuxada, moverPuxada, soltarPuxada } from './puxarSaida3d.ts';
import { pontoNaTela } from './saidas3dTela.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';

/* O gesto de puxar a alça no 3D: quatro luminárias em sequência ficam ligadas pelas saídas laterais das caixas, dentro da laje. */

/** Desalinhadas nos dois eixos. */
const POSICOES = [[1, 1.2], [3.4, 2.3], [5.7, 1.1], [6.4, 3.6]] as const;
const TOPO_DA_LAJE = 3;
const rect = { width: 1200, height: 900 };

const camera = (() => {
  const c = new PerspectiveCamera(45, rect.width / rect.height, 0.1, 100);
  c.position.set(3.7, 0.4, 12);
  c.lookAt(3.7, 2.2, 2.9);
  c.updateMatrixWorld(true);
  return c;
})();

function cena(): Component[] {
  const s = new ProjectStore(createEmptyProject('puxar'));
  const camada = (fn: 'finish1' | 'structure' | 'finish2', thickness: number) => ({ function: fn, materialId: 'mat_concreto_armado', thickness, wraps: false });
  const tipo: SlabType = { id: 'ls_t', name: 'Laje', code: 'L', description: '', cost: 0, layers: [camada('finish1', 0.02), camada('structure', 0.12), camada('finish2', 0.01)] };
  s.exec({ type: 'upsertSlabType', slabType: tipo });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: tipo.id, levelId: 'lv_1', boundary: [{ x: -1, y: -1 }, { x: 9, y: -1 }, { x: 9, y: 6 }, { x: -1, y: 6 }] }) });
  s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_luz_plafon')!) });
  editor.load(s.project, 'teste.hestia.json');
  useUi.setState({ view: 'plan', levelId: 'lv_0', selection: [], options: { ...DEFAULT_OPTIONS, componentFamilyId: 'fam_luz_plafon', componentTypeId: null } });
  editor.setTool('component');
  for (const [x, y] of POSICOES) editor.pointer('click', { raw: { x, y }, shift: false, ctrl: false, alt: false });
  editor.setTool('select');
  useUi.setState({ view: '3d', selection: [] });
  return componentes().filter((c) => c.familyId === 'fam_luz_plafon');
}

const componentes = (): Component[] => Object.values(editor.project.elements).filter(isComponent);
const caixaDe = (l: Component): Component => editor.project.elements[l.caixaId!] as Component;
const usadas = (c: Component): number => Object.keys(c.ligacoes ?? {}).length;

/** O ponteiro da vista: o raio da câmera e, como na tela, o ponto sobre a face de cima da laje. */
function ponteiro(pt: { x: number; y: number }): PointerInfo {
  const ndc = { x: (pt.x / rect.width) * 2 - 1, y: 1 - (pt.y / rect.height) * 2 };
  const ray3d = raioDaCamera3d(camera, ndc);
  const t = (TOPO_DA_LAJE - ray3d.origem[2]) / ray3d.direcao[2];
  const raw = { x: ray3d.origem[0] + ray3d.direcao[0] * t, y: ray3d.origem[1] + ray3d.direcao[1] * t };
  const superficies3d = [{ elementId: 'laje', ponto: [raw.x, raw.y, TOPO_DA_LAJE], distancia: t }] as unknown as NonNullable<PointerInfo['superficies3d']>;
  return { raw, shift: false, ctrl: false, alt: false, ray3d, superficies3d, hitZ: TOPO_DA_LAJE };
}

/** Puxa a alça `indice` da luminária e solta em `destino` (tela). */
function puxar(luminaria: Component, indice: number, destino: { x: number; y: number }, sob: string | null): void {
  useUi.setState({ selection: [luminaria.id] });
  const saida = saidasDaPeca(editor.project, luminaria.id).filter((q) => !q.ocupada)[indice]!;
  expect(comecarPuxada(saida.componentId, saida.ligacaoId)).toBe(true);
  moverPuxada(destino, ponteiro(destino), sob, camera, rect);
  soltarPuxada(ponteiro(destino));
  expect(estadoDaPuxada()).toBeNull();
  expect(useUi.getState().selection).toEqual([luminaria.id]);
}

/** Trechos e curvas de eletroduto (caixas e luminárias também têm duas pontas, mas não são trechos). */
const eletrodutos = (): Component[] => componentes().filter((c) => editor.project.componentFamilies?.[c.familyId]?.categoria === 'eletroduto');

function conferirTrechos(): number {
  let n = 0;
  for (const c of eletrodutos()) {
    const e = extremosDoTubo(editor.project, c);
    if (!e) continue;
    n++;
    expect(conferirDentroDaConstrucao(editor.project, 'lv_0', [{ a: e.a, b: e.b }], 0.0125)).toBeNull();
    expect(Math.max(e.a[2], e.b[2]) + 0.0125).toBeLessThanOrEqual(TOPO_DA_LAJE + 1e-6);
  }
  return n;
}

describe('puxar a alça de saída no 3D', () => {
  for (const familiaId of ['fam_eletrica_tubo_corte', 'fam_eletroduto_corrugado_amarelo']) {
    it(`quatro luminárias em sequência (${familiaId}) ficam ligadas dos dois lados, dentro da laje`, () => {
      const antes = opcoesEletroduto.familiaId;
      opcoesEletroduto.familiaId = familiaId;
      try {
        const lum = cena();
        expect(lum).toHaveLength(4);
        for (let i = 0; i < 3; i++) {
          const b = lum[i + 1]!;
          const [x, y] = POSICOES[i + 1]!;
          // Solta sobre a luminária de destino, puxando sempre a mesma alça (mesmo que ela aponte para o outro lado).
          puxar(lum[i]!, 0, pontoNaTela(camera, rect, [x, y, 2.9])!, b.id);
        }
        const atuais = componentes().filter((c) => c.familyId === 'fam_luz_plafon');
        expect(atuais.map((l) => usadas(caixaDe(l)))).toEqual([1, 2, 2, 1]);
        expect(conferirTrechos()).toBeGreaterThanOrEqual(3);
        for (const c of eletrodutos()) expect(usadas(c)).toBe(2);
      } finally {
        opcoesEletroduto.familiaId = antes;
      }
    });
  }

  for (const [onde, cota, sobe] of [['enterrada', -0.6, false], ['sobre o piso', 0, true]] as const) it(`o esgoto do vaso solto na caixa ${onde} liga numa entrada dela, dos dois lados`, () => {
    const s = new ProjectStore(createEmptyProject('vaso'));
    for (const [id, familyId, x, y] of [['vaso1', 'fam_vaso_sanitario', 1, 4.3], ['cxs1', 'fam_caixa_sifonada', 1.9, 3.3]] as const) {
      const f = familiaDaBiblioteca(familyId)!;
      s.exec({ type: 'upsertFamily', family: structuredClone(f) });
      const t = f.tipos.find((q) => q.id === f.tipoPadrao) ?? f.tipos[0]!;
      s.exec({ type: 'addComponent', component: { id, kind: 'component', familyId, typeId: t.id, levelId: 'lv_0', order: 0, x, y, z: id === 'cxs1' ? cota : 0, rotation: 0, mirrored: false, values: { ...t.valores }, mark: id } as Component });
    }
    editor.load(s.project, 'teste.hestia.json');
    editor.setTool('select');
    const esgoto = saidasDaPeca(editor.project, 'vaso1').find((q) => q.dominio === 'esgoto')!;
    const entradas = saidasDaPeca(editor.project, 'cxs1').filter((q) => q.ligacaoId.startsWith('entrada'));
    // Sobre o centro da caixa e sobre cada uma das saídas dela, inclusive as que não recebem.
    const centro = [0, 1].map((k) => saidasDaPeca(editor.project, 'cxs1').reduce((a, q) => a + q.pos[k]!, 0) / 6);
    for (const alvo of [[centro[0]!, centro[1]!, cota + 0.32], ...saidasDaPeca(editor.project, 'cxs1').map((q) => q.pos)]) {
      useUi.setState({ view: '3d', selection: ['vaso1'] });
      expect(comecarPuxada('vaso1', esgoto.ligacaoId)).toBe(true);
      const destino = pontoNaTela(camera, rect, alvo)!;
      moverPuxada(destino, ponteiro(destino), null, camera, rect);
      expect(estadoDaPuxada()!.plano?.bloqueado).toBeUndefined();
      expect(estadoDaPuxada()!.sobe).toBe(sobe);
      soltarPuxada(ponteiro(destino));
      const ligadas = Object.keys((editor.project.elements['cxs1'] as Component).ligacoes ?? {});
      expect(ligadas).toHaveLength(1);
      expect(entradas.map((q) => q.ligacaoId)).toContain(ligadas[0]);
      expect(Object.keys((editor.project.elements['vaso1'] as Component).ligacoes ?? {})).toEqual([esgoto.ligacaoId]);
      editor.store.undo();
      expect((editor.project.elements['cxs1'] as Component).ligacoes ?? {}).toEqual({});
    }
  });

  it('destino sem entrada compatível: a prévia diz o motivo antes de soltar e nada é criado', () => {
    const s = new ProjectStore(createEmptyProject('dois-vasos'));
    const f = familiaDaBiblioteca('fam_vaso_sanitario')!;
    s.exec({ type: 'upsertFamily', family: structuredClone(f) });
    const t = f.tipos[0]!;
    for (const [id, x] of [['vaso1', 1], ['vaso2', 3]] as const) {
      s.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: f.id, typeId: t.id, levelId: 'lv_0', order: 0, x, y: 3, z: 0, rotation: 0, mirrored: false, values: { ...t.valores }, mark: id } as Component });
    }
    editor.load(s.project, 'teste.hestia.json');
    editor.setTool('select');
    useUi.setState({ view: '3d', selection: ['vaso1'] });
    const esgoto = saidasDaPeca(editor.project, 'vaso1').find((q) => q.dominio === 'esgoto')!;
    expect(comecarPuxada('vaso1', esgoto.ligacaoId)).toBe(true);
    const destino = pontoNaTela(camera, rect, saidasDaPeca(editor.project, 'vaso2').find((q) => q.dominio === 'esgoto')!.pos)!;
    moverPuxada(destino, ponteiro(destino), null, camera, rect);
    expect(estadoDaPuxada()!.plano?.bloqueado).toBeTruthy();
    soltarPuxada(ponteiro(destino));
    expect(componentes()).toHaveLength(2);
  });

  it('solto no vazio, o trecho fica na cota da caixa, sem subir à face da laje', () => {
    const lum = cena();
    const saidas = saidasDaPeca(editor.project, lum[0]!.id);
    expect(saidas.every((q) => q.dir[2] < 0.7)).toBe(true);
    const i = saidas.findIndex((q) => q.dir[0] > 0.7);
    const z = saidas[i]!.pos[2];
    puxar(lum[0]!, i, pontoNaTela(camera, rect, [2.4, 1.2, z])!, null);
    expect(conferirTrechos()).toBe(1);
    const trecho = extremosDoTubo(editor.project, eletrodutos()[0]!)!;
    expect(trecho.a[2]).toBeCloseTo(z, 3);
    expect(trecho.b[2]).toBeCloseTo(z, 3);
  });
});
