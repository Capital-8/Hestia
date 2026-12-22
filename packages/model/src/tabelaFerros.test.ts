import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  comprimentoDesenvolvidoM,
  createEmptyProject,
  csvTabelaFerros,
  estatisticasTabelaFerros,
  formaDaBarra,
  formatarChamadaBarra,
  gerarArmaduraEstrutural,
  makeBeam,
  makeColumn,
  makeSlab,
  tabelaFerrosDoProjeto,
  temTabelaFerros,
  zerarEstatisticasTabelaFerros,
  type ArmaduraBarra,
  type ArmaduraDef,
  type Column,
} from './index.ts';

const fixture = (
  pontos: [number, number, number][],
  opts: Partial<Pick<ArmaduraBarra, 'bitolaMm' | 'material' | 'papel' | 'ganchos' | 'comprimentoCorteM'>> = {},
): ArmaduraBarra => ({
  id: 'b',
  papel: opts.papel ?? 'longitudinal',
  bitolaMm: opts.bitolaMm ?? 10,
  material: opts.material ?? 'CA-50',
  pontos,
  comprimentoM: 0,
  pesoKg: 0,
  ...(opts.ganchos ? { ganchos: opts.ganchos } : {}),
  ...(opts.comprimentoCorteM !== undefined ? { comprimentoCorteM: opts.comprimentoCorteM } : {}),
});

const regraLong = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const regraEstribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function cenarioPilarDuplicado(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Tabela de ferros'));
  const tipo = { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [regraLong(), regraEstribo()] };
  s.exec({ type: 'upsertColumnType', columnType: tipo });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P1' }) });
  return s;
}

describe('tabela de ferros: formas, cotas e comprimento desenvolvido', () => {
  it('classifica reta, L, U, gancho 90/135/180 e respeita as cotas dos trechos em mm', () => {
    const reta = fixture([[0, 0, 0], [1.2, 0, 0]], { comprimentoCorteM: 1.2 });
    expect(formaDaBarra(reta)).toMatchObject({ codigo: 'reta', cotasMm: [1200] });
    expect(comprimentoDesenvolvidoM(reta)).toBe(1.2);

    const l = fixture([[0, 0, 0], [1, 0, 0], [1, 0, 0.5]], { comprimentoCorteM: 1.5 });
    expect(formaDaBarra(l)).toMatchObject({ codigo: 'L', cotasMm: [1000, 500] });

    const u = fixture([[0, 0, 0.03], [0, 0, 0], [1, 0, 0], [1, 0, 0.03]], { comprimentoCorteM: 1.06 });
    expect(formaDaBarra(u)).toMatchObject({ codigo: 'U', cotasMm: [30, 1000, 30] });

    const g90 = fixture([[0, 0, 0.1], [0, 0, 0], [1, 0, 0]], {
      comprimentoCorteM: 1.1,
      ganchos: [{ anguloGraus: 90, comprimentoRetoM: 0.1, raioDobraM: 0.025 }],
    });
    expect(formaDaBarra(g90)).toMatchObject({ codigo: 'gancho90', cotasMm: [100, 1000] });

    const g135 = fixture([[0, 0, 1], [0, 0, 0], [0.3536, 0, 0.3536]], {
      comprimentoCorteM: 1.5,
      ganchos: [{ anguloGraus: 135, comprimentoRetoM: 0.5, raioDobraM: 0.025 }],
    });
    expect(formaDaBarra(g135)).toMatchObject({ codigo: 'gancho135', cotasMm: [1000, 500] });

    const g180 = fixture([[0, 0, 1], [0, 0, 0], [0.05, 0, 0.5]], {
      comprimentoCorteM: 1.5,
      ganchos: [{ anguloGraus: 180, comprimentoRetoM: 0.5, raioDobraM: 0.025 }],
    });
    expect(formaDaBarra(g180)).toMatchObject({ codigo: 'gancho180', cotasMm: [1000, 502] });
  });

  it('gera formas conhecidas pelo gerador: reta, U com ganchos 90, estribo retangular 135 e circular', () => {
    const s = new ProjectStore(createEmptyProject('Formas'));
    s.exec({
      type: 'upsertColumnType',
      columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [regraLong(), regraEstribo()] },
    });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    s.exec({
      type: 'upsertColumnType',
      columnType: { ...s.project.columnTypes!['ct_round_30']!, armadura: [regraLong(12.5, 6), regraEstribo()] },
    });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_round_30', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
    s.exec({
      type: 'upsertSlabType',
      slabType: {
        ...s.project.slabTypes['ls_mac12']!,
        estrutural: true,
        armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 }],
      },
    });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', marca: 'LJ1',
        boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
      }),
    });
    const col = gerarArmaduraEstrutural(s.project, s.project.elements.c1!);
    const long = col.barras.find((b) => b.papel === 'longitudinal')!;
    const est = col.barras.find((b) => b.papel === 'estribo')!;
    expect(formaDaBarra(long)).toMatchObject({ codigo: 'reta', cotasMm: [2938] });
    expect(comprimentoDesenvolvidoM(long)).toBeCloseTo(2.9375, 9);
    expect(formaDaBarra(est)).toMatchObject({ codigo: 'estriboRetangular', cotasMm: [145, 345] });
    expect(comprimentoDesenvolvidoM(est)).toBeCloseTo(1.097054193209677, 9);
    expect(est.ganchos?.every((g) => g.anguloGraus === 135)).toBe(true);

    const red = gerarArmaduraEstrutural(s.project, s.project.elements.c2!);
    const circular = red.barras.find((b) => b.papel === 'estribo')!;
    expect(formaDaBarra(circular)).toMatchObject({ codigo: 'estriboCircular', cotasMm: [245] });
    expect(comprimentoDesenvolvidoM(circular)).toBeCloseTo(0.9085708923714009, 9);
    expect(circular.ganchos?.every((g) => g.anguloGraus === 90)).toBe(true); // circular: fecho em U

    const laje = gerarArmaduraEstrutural(s.project, s.project.elements.l1!);
    const malha = laje.barras[0]!;
    expect(formaDaBarra(malha)).toMatchObject({ codigo: 'U', cotasMm: [40, 3902, 40] });
    expect(comprimentoDesenvolvidoM(malha)).toBeCloseTo(4.044428903045161, 9);
  });

  it('formata a chamada de barra em cm inteiros e aceita VAR e grupos simétricos', () => {
    expect(formatarChamadaBarra({ quantidade: 10, posicao: 24, bitolaMm: 8, espacamentoCm: 20, comprimentoM: 2.364 })).toBe('10 N24 ø8,0 c/20 C=236');
    expect(formatarChamadaBarra({ quantidade: 2, posicao: 35, bitolaMm: 10, comprimentoM: 10.04 })).toBe('2 N35 ø10,0 C=1004');
    expect(formatarChamadaBarra({ quantidade: 10, posicao: 22, bitolaMm: 8, gruposSimetricos: 2, variavel: true, comprimentoM: 0 })).toBe('2x10 N22 ø8,0 VAR');
  });
});

describe('tabela de ferros: agrupamento, numeração estável e sobrescrita manual', () => {
  it('agrupa barras idênticas e peças da mesma marca, com ordem natural (longitudinal antes de estribo)', () => {
    const s = cenarioPilarDuplicado();
    expect(temTabelaFerros(s.project)).toBe(true);
    const t = tabelaFerrosDoProjeto(s.project);
    expect(t.grupos).toHaveLength(1);
    const g = t.grupos[0]!;
    expect(g).toMatchObject({ marca: 'P1', kind: 'column', pecas: 2 });
    expect(g.posicoes.map((p) => [p.posicao, p.papel, p.quantidade, p.quantidadeTotal, p.comprimentoUnitarioCm])).toEqual([
      ['N1', 'longitudinal', 4, 8, 294],
      ['N2', 'estribo', 16, 32, 110],
    ]);
    expect(g.posicoes[0]!.comprimentoTotalM).toBeCloseTo(23.5, 9);
    expect(g.posicoes[1]!.comprimentoTotalM).toBeCloseTo(35.10573418270899, 9);
    expect(g.volumeConcretoM3).toBeCloseTo(0.48, 9);
    expect(g.areaFormaM2).toBeCloseTo(7.2, 9);
    expect(t.linhas).toHaveLength(2);
    expect(t.linhas.every((l) => l.marca === 'P1' && l.pecas === 2)).toBe(true);
    expect(g.posicoes[0]!.chamada).toBe('4 N1 ø12,5 C=294');
    expect(g.posicoes[1]!.chamada).toBe('16 N2 ø5,0 c/20 C=110');
  });

  it('a numeração não muda ao editar outro elemento e a sobrescrita manual fica no elemento', () => {
    const s = cenarioPilarDuplicado();
    const antes = tabelaFerrosDoProjeto(s.project).grupos[0]!.posicoes;
    // Outro elemento (outra marca) não mexe nas posições de P1.
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c9', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 9, y: 0 }, height: 3, marca: 'P9' }) });
    const depois = tabelaFerrosDoProjeto(s.project).grupos.find((g) => g.marca === 'P1')!.posicoes;
    expect(depois.map((p) => [p.posicao, p.chave, p.numero])).toEqual(antes.map((p) => [p.posicao, p.chave, p.numero]));

    const chaveEstribo = antes[1]!.chave;
    s.exec({ type: 'setArmaduraPosicoes', ids: ['c1', 'c2'], posicoes: { [chaveEstribo]: 7 } });
    const manual = tabelaFerrosDoProjeto(s.project).grupos.find((g) => g.marca === 'P1')!.posicoes;
    expect(manual.map((p) => [p.posicao, p.numero, p.manual])).toEqual([['N1', 1, false], ['N7', 7, true]]);
    expect((s.project.elements.c1 as Column).armaduraPosicoes).toEqual({ [chaveEstribo]: 7 });

    // Livre após remover a sobrescrita.
    s.exec({ type: 'setArmaduraPosicoes', ids: ['c1', 'c2'], posicoes: null });
    const livre = tabelaFerrosDoProjeto(s.project).grupos.find((g) => g.marca === 'P1')!.posicoes;
    expect(livre.map((p) => p.posicao)).toEqual(['N1', 'N2']);
    expect(livre.every((p) => !p.manual)).toBe(true);

    // Valores inválidos são recusados.
    expect(() => s.exec({ type: 'setArmaduraPosicoes', ids: ['c1'], posicoes: { x: 0 } })).toThrow();
    expect(() => s.exec({ type: 'updateElements', ids: ['c1'], patch: { armaduraPosicoes: { x: 1.5 } } })).toThrow();
  });
});

describe('tabela de ferros: resumo de aço, volume/fôrma e CSV', () => {
  it('resume por bitola e por aço com perda percentual opcional (padrão 0)', () => {
    const s = cenarioPilarDuplicado();
    const t = tabelaFerrosDoProjeto(s.project);
    const bit5 = t.resumo.porBitola.find((b) => b.bitolaMm === 5)!;
    const bit125 = t.resumo.porBitola.find((b) => b.bitolaMm === 12.5)!;
    expect(bit5).toMatchObject({ perdaPct: 0 });
    expect(bit5.comprimentoTotalM).toBeCloseTo(35.10573418, 7);
    expect(bit5.pesoBaseKg).toBeCloseTo(5.411001, 5);
    expect(bit5.pesoKg).toBeCloseTo(5.411001, 5);
    expect(bit125.comprimentoTotalM).toBeCloseTo(23.5, 9);
    expect(bit125.pesoBaseKg).toBeCloseTo(22.638488, 5);
    expect(t.resumo.porAco).toHaveLength(1);
    expect(t.resumo.porAco[0]!.material).toBe('CA-50');
    expect(t.resumo.total.comprimentoTotalM).toBeCloseTo(58.60573418, 7);
    expect(t.resumo.total.pesoBaseKg).toBeCloseTo(28.049489, 5);

    const comPerda = tabelaFerrosDoProjeto(s.project, { perdaPct: 10 });
    const bit5Perda = comPerda.resumo.porBitola.find((b) => b.bitolaMm === 5)!;
    expect(bit5Perda.perdaPct).toBe(10);
    expect(bit5Perda.comprimentoTotalM).toBeCloseTo(35.10573418, 7);
    expect(bit5Perda.pesoKg).toBeCloseTo(5.952101, 5);
    expect(comPerda.resumo.total.pesoKg).toBeCloseTo(30.854439, 5);

    // Volume de concreto e área de fôrma por elemento (viga 15×40 de 5 m: 0,30 m³ e 4,75 m²).
    s.exec({
      type: 'upsertBeamType',
      beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [regraLong(10, 2), regraEstribo()] },
    });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V1' }) });
    const comViga = tabelaFerrosDoProjeto(s.project);
    const v1 = comViga.grupos.find((g) => g.marca === 'V1')!;
    expect(v1.volumeConcretoM3).toBeCloseTo(0.3, 9);
    expect(v1.areaFormaM2).toBeCloseTo(4.75, 9);
  });

  it('exporta CSV com separador ;, decimal com vírgula, cabeçalho nos idiomas e TOTAL por bitola', () => {
    const s = cenarioPilarDuplicado();
    const pt = csvTabelaFerros(s.project, { lang: 'pt' });
    const linhas = pt.split('\n');
    expect(linhas[0]).toBe('Posição;Ø (mm);Aço;Qtd;Comp. unitário (cm);Comp. total (m);Peso por elemento (kg);Marca;Peças');
    expect(linhas[1]).toBe('N1;12,5;CA-50;4;294;23,5;22,638;P1;2');
    expect(linhas[2]).toBe('N2;5,0;CA-50;16;110;35,106;5,411;P1;2');
    expect(linhas).toContain('TOTAL;5,0;;;;35,106;5,411;;');
    expect(linhas).toContain('TOTAL;12,5;;;;23,5;22,638;;');
    const en = csvTabelaFerros(s.project, { lang: 'en' });
    expect(en.split('\n')[0]).toBe('Position;Ø (mm);Steel;Qty;Unit length (cm);Total length (m);Weight per element (kg);Mark;Pieces');
    expect(en.split('\n')[1]).toBe('N1;12.5;CA-50;4;294;23.5;22.638;P1;2');
    expect(csvTabelaFerros(s.project, { lang: 'de' }).split('\n')[0]).toContain('Position;Ø (mm);Stahl;Menge;Einzellänge (cm);Gesamtlänge (m);Gewicht pro Element (kg);Bezeichnung;Stücke');
    expect(csvTabelaFerros(s.project, { lang: 'pt', perdaPct: 10 }).split('\n').at(-1)).toBe('TOTAL;12,5;;;;23,5;24,902;;');
  });
});

describe('fluidez da tabela de ferros em cenário grande', () => {
  function cenarioGrande(n = 120): ProjectStore {
    const s = new ProjectStore(createEmptyProject('Grande'));
    s.exec({
      type: 'upsertColumnType',
      columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [regraLong(), regraEstribo()] },
    });
    for (let i = 0; i < n; i++) {
      s.exec({
        type: 'addColumn',
        column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: (i % 20) * 1.2, y: Math.floor(i / 20) * 1.2 }, height: 3, marca: `P${i + 1}` }),
      });
    }
    return s;
  }

  it('mover, girar, espelhar, copiar, editar ou inserir um recalcula só o elemento afetado', () => {
    const n = 120;
    const s = cenarioGrande(n);
    zerarEstatisticasTabelaFerros();
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros()).toEqual({ geracoes: n, reusos: 0 });

    // Redesenhar/consultar de novo reaproveita todo o cache.
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros()).toEqual({ geracoes: n, reusos: n });

    // "Selecionar" (nenhuma mudança no projeto) não recalcula nada.
    const antesSel = estatisticasTabelaFerros();
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes).toBe(antesSel.geracoes);

    // Mover (transform translate) um elemento: +1 geração; os demais seguem em cache.
    let antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 1, y: 1 } } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(n - 1);

    // Girar: +1.
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['c1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);

    // Espelhar: +1.
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['c2'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);

    // Sobrescrita manual + copiar: a cópia clona `armaduraPosicoes` e só ela é gerada de novo.
    const chave = tabelaFerrosDoProjeto(s.project).grupos[0]!.posicoes[0]!.chave;
    s.exec({ type: 'setArmaduraPosicoes', ids: ['c0'], posicoes: { [chave]: 5 } });
    tabelaFerrosDoProjeto(s.project); // c0 (alterado pela sobrescrita) entra em cache
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 2, y: 0 } }, copy: { idMap: { c0: 'c0copy' } } });
    const copia = s.project.elements.c0copy as Column;
    const original = s.project.elements.c0 as Column;
    expect(copia.armaduraPosicoes).toEqual({ [chave]: 5 });
    expect(copia.armaduraPosicoes).not.toBe(original.armaduraPosicoes);
    expect(copia.marca).not.toBe(original.marca);
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);

    // Editar um elemento (altura) e inserir outro: só os afetados.
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'updateElements', ids: ['c3'], patch: { height: 3.2 } });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'cNovo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 30, y: 0 }, height: 3, marca: 'PNOVO' }) });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(2);
  });

  it('teto de tempo folgado para montar e reconsultar a tabela no cenário grande', () => {
    const s = cenarioGrande(120);
    zerarEstatisticasTabelaFerros();
    const t0 = performance.now();
    const t = tabelaFerrosDoProjeto(s.project);
    const frio = performance.now() - t0;
    expect(t.linhas.length).toBe(240);
    const t1 = performance.now();
    for (let i = 0; i < 10; i++) tabelaFerrosDoProjeto(s.project);
    const quente = (performance.now() - t1) / 10;
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] tabela de ferros 120 pilares: frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(2)} ms`);
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(100);
    expect(estatisticasTabelaFerros()).toMatchObject({ geracoes: 120 });
  }, 60_000);
});
