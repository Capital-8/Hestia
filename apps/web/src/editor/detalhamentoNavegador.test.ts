import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  makePile,
  makeSlab,
  type ArmaduraDef,
} from '@hestia/model';
import { compararMarcas, detalharElemento, marcasIguaisDoElemento } from '@hestia/render';
import { editor } from './controller.ts';
import { abrirDetalhamentoDaSelecao, comAbrirDetalhamento, ID_ABRIR_DETALHAMENTO, mostrarNoModelo } from './detalhamentoAcoes.ts';
import { estadoDetalhe, estatisticasDetalhamento, gerarDetalhe, zerarEstatisticasDetalhamento } from './detalhamentoEstrutural.ts';
import { atualizarEmLote } from './detalhamentoLote.ts';
import { arvoreDeDetalhamento, rotuloDasMarcas } from './detalhamentoNavegador.ts';
import { gerarVirtual, idDoNivel, idDoResumo, rotuloVirtual } from './detalhamentoVirtual.ts';
import { colocarDetalheNaPrancha } from './detalhamentoAcoes.ts';
import { useUi } from './state.ts';

const long: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' };
const estribo: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' };
const malha = (direcao: 'x' | 'y'): ArmaduraDef => ({ papel: 'malha', direcao, face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' });

/** Dois pavimentos; P1, P2 e P10 iguais no térreo, P3 diferente; V1 no pavimento de cima; S1, B1, E1 e L1. */
function projeto(): ProjectStore {
  const base = createEmptyProject('Navegador');
  const s = new ProjectStore({ ...base, levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })] });
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long, estribo] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long, estribo] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...s.project.footingTypes!['ft_iso_100x100']!, armadura: [malha('x'), malha('y')] } });
  s.exec({ type: 'upsertSlabType', slabType: { ...s.project.slabTypes['ls_mac12']!, estrutural: true, armadura: [malha('x'), malha('y')] } as never });
  const pilar = (id: string, marca: string, x: number, height: number): void => {
    s.exec({ type: 'addColumn', column: makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height, marca }) });
  };
  pilar('c10', 'P10', 30, 3);
  pilar('c2', 'P2', 10, 3);
  pilar('c1', 'P1', 0, 3);
  pilar('c3', 'P3', 20, 2.4);
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 5 }, b: { x: 5, y: 5 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 's1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 8 }, marca: 'S1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 4, y: 8 }, length: 4, marca: 'E1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 10 }, { x: 4, y: 10 }, { x: 4, y: 14 }, { x: 0, y: 14 }], marca: 'L1' }) });
  return s;
}

beforeEach(() => {
  useUi.setState({ view: 'plan', levelId: 'lv_0', detalheElementId: null, sheetId: null, selection: [], openViews: [{ kind: 'plan', levelId: 'lv_0' }] });
  zerarEstatisticasDetalhamento();
});

describe('navegador de detalhamentos', () => {
  it('ordena as marcas como números e encurta grupos grandes', () => {
    expect(['P10', 'P2', 'P1'].sort(compararMarcas)).toEqual(['P1', 'P2', 'P10']);
    expect(rotuloDasMarcas(['P3', 'P4'])).toBe('P3=P4');
    expect(rotuloDasMarcas(['P3', 'P4', 'P5', 'P19'])).toBe('P3=P4=…=P19');
  });

  it('agrupa por categoria e pavimento, junta as peças iguais e conta peças', () => {
    const s = projeto();
    const [fundacao, pilar, viga, laje] = arvoreDeDetalhamento(s.project, {}, 'pt');
    expect(fundacao!.linhas.map((l) => l.rotulo)).toEqual(['E1', 'S1']);
    expect(fundacao!.niveis).toEqual([]);
    expect(pilar!.niveis.map((n) => n.nome)).toEqual(['Térreo']);
    expect(pilar!.linhas.map((l) => l.rotulo)).toEqual(['P1=P2=P10', 'P3']);
    expect(pilar!.total).toBe(4);
    // nada foi desenhado ainda: nada está "desatualizado"
    expect(pilar!.desatualizados).toBe(0);
    expect(viga!.niveis.map((n) => n.nome)).toEqual(['Superior']);
    expect(laje!.linhas.map((l) => l.rotulo)).toEqual(['L1']);
    expect(estatisticasDetalhamento().geracoes).toBe(0);
    expect(marcasIguaisDoElemento(s.project, 'c1')).toEqual(['P2', 'P10']);
  });

  it('o título do desenho leva as marcas iguais (pilar e viga)', () => {
    const s = projeto();
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v2', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 20 }, b: { x: 5, y: 20 }, marca: 'V2' }) });
    const titulos = (id: string): string[] => detalharElemento(s.project, id, { marcasIguais: marcasIguaisDoElemento(s.project, id) })!.desenhos.flatMap((d) => d.lista.labels.map((l) => l.text));
    expect(titulos('v1').some((x) => x.includes('V1=V2'))).toBe(true);
    expect(titulos('c1').some((x) => x.includes('P1=P2=P10'))).toBe(true);
  });

  it('filtra por marca, só desatualizados e só sem prancha', () => {
    const s = projeto();
    const rotulos = (f: Parameters<typeof arvoreDeDetalhamento>[1]): string[] => arvoreDeDetalhamento(s.project, f, 'pt').flatMap((g) => g.linhas.map((l) => l.rotulo));
    expect(rotulos({ marca: 'p1' })).toEqual(['P1=P2=P10']);
    gerarDetalhe(s, 'v1', { lang: 'pt' });
    expect(rotulos({ soDesatualizados: true })).not.toContain('V1');
    expect(rotulos({})).toContain('V1');
    colocarDetalheNaPrancha(s, 'c1');
    const semPrancha = rotulos({ soSemPrancha: true });
    expect(semPrancha).not.toContain('P1=P2=P10');
    expect(semPrancha).toContain('P3');
  });

  it('"Atualizar todos" gera em fatias, avisa o andamento e pode ser parado', async () => {
    const s = projeto();
    const passos: (() => void)[] = [];
    let relogio = 0;
    const andamento: number[] = [];
    // Cada consulta ao relógio gasta 20 ms: cabe uma peça por fatia.
    const lote = atualizarEmLote(s, ['c1', 'c3', 'v1'], 'pt', (n) => andamento.push(n), (p) => passos.push(p), () => (relogio += 20));
    while (passos.length) passos.shift()!();
    expect(await lote.fim).toBe(3);
    expect(andamento).toEqual([1, 2, 3]);
    expect(estadoDetalhe(s.project, 'v1')).toBe('atualizado');

    const s2 = projeto();
    const outro = atualizarEmLote(s2, ['c1', 'c3', 'v1'], 'pt', () => {}, (p) => passos.push(p), () => (relogio += 20));
    passos.shift()!();
    outro.cancelar();
    while (passos.length) passos.shift()!();
    expect(await outro.fim).toBe(1);
    expect(estadoDetalhe(s2.project, 'v1')).toBe('naoGerado');
  });

  it('resumos e planta de armação são abas próprias', () => {
    const s = projeto();
    expect(rotuloVirtual(s.project, idDoResumo('pesos'), 'pt')).toBe('Resumo de aço e pesos');
    expect(rotuloVirtual(s.project, idDoNivel('lv_1'), 'pt')).toBe('Planta de armação – Superior');
    expect(rotuloVirtual(s.project, idDoNivel('nao_existe'), 'pt')).toBeNull();
    expect(rotuloVirtual(s.project, 'c1', 'pt')).toBeNull();
    for (const id of [idDoResumo('ferros'), idDoResumo('pesos'), idDoResumo('pilares'), idDoNivel('lv_1')]) {
      expect(gerarVirtual(s.project, id, { lang: 'pt' })!.desenhos.length, id).toBeGreaterThan(0);
    }
  });

  it('"Abrir detalhamento" abre a aba do grupo e "Mostrar no modelo" seleciona as peças', () => {
    const s = projeto();
    editor.load(s.project, 'nav.hestia.json');
    expect(abrirDetalhamentoDaSelecao(editor.project, ['c10'])).toBe(true);
    expect(useUi.getState()).toMatchObject({ view: 'detalhe', detalheElementId: 'c1' });
    expect(abrirDetalhamentoDaSelecao(editor.project, [])).toBe(false);
    const itens = [{ id: 'createSimilar', label: 'x' }];
    expect(comAbrirDetalhamento(itens, 'pt', true).map((i) => i.id)).toEqual(['createSimilar', ID_ABRIR_DETALHAMENTO]);
    expect(comAbrirDetalhamento(itens, 'pt', false)).toBe(itens);
    expect(mostrarNoModelo(['v1'])).toBe(true);
    expect(useUi.getState()).toMatchObject({ view: 'plan', levelId: 'lv_1', selection: ['v1'] });
  });
});
