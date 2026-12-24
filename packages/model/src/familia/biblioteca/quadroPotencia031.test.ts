import { describe, expect, it } from 'vitest';
import {
  CATALOGO_MODULOS_QUADRO,
  CORRENTES_CAIXA_MOLDADA,
  DIMENSOES_CAIXA_MOLDADA_MM,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  ProjectStore,
  createEmptyProject,
  correntesDoTipoModulo,
  dimensoesModuloQuadro,
  disporModulosQuadro,
  gerarAutoMontagem,
  materiaisDoQuadro,
  migrateProject,
  modulosCabemNoQuadro,
  novoModuloDoCatalogo,
  polosOcupados,
  posicaoLivreParaPotencia,
  problemasDosModulosQuadro,
  tamanhoCarcacaPorCorrente,
  validarMontagemQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from '../../index.ts';

/*
 * Catálogo ampliado do quadro (ficha elet-disjuntores-potencia): itens novos, correntes padrão por lista fechada,
 * curvas/capacidade de interrupção, tabela de carcaças da caixa moldada, posição de potência, auto-montagem acima de
 * 125 A, validações de soma/seção, lista de materiais, bornes grandes e persistência. Valores literais de referência.
 */

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(modulos: ModuloQuadro[] = [], values: Component['values'] = {}, circuitos: Record<string, CircuitoEletrico> = {}): Project {
  const p = createEmptyProject('quadro-potencia');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos, values,
  };
  p.elements.qd = c;
  p.circuitosEletricos = circuitos;
  return p;
}

const circ = (id: string, nome: string, tensao: number, va: number, extra: Partial<CircuitoEletrico> = {}): CircuitoEletrico => ({
  id, nome, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: va }], ...extra,
});

describe('quadro potência: catálogo, correntes, curvas e dimensões', () => {
  it('traz os itens novos com corrente padrão em lista fechada, curva e capacidade de interrupção', () => {
    const ids = CATALOGO_MODULOS_QUADRO.map((x) => x.id);
    for (const id of [
      'disjuntor-4p', 'disjuntor-1p-n', 'disjuntor-din-alto', 'caixa-moldada', 'guarda-motor',
      'fusivel-10x38', 'fusivel-14x51', 'medidor-energia', 'temporizador', 'sinaleiro',
      'voltimetro', 'amperimetro', 'rele-falta-fase', 'borne-passagem',
    ]) expect(ids, id).toContain(id);
    const ccb = CATALOGO_MODULOS_QUADRO.find((x) => x.id === 'caixa-moldada')!;
    expect(ccb.correntes).toEqual([100, 125, 160, 200, 250, 400, 630]);
    expect(ccb.polosOpcoes).toEqual([2, 3, 4]);
    expect(ccb.correntes).toEqual([...CORRENTES_CAIXA_MOLDADA]);
    const fusivel = CATALOGO_MODULOS_QUADRO.find((x) => x.id === 'fusivel-14x51')!;
    expect(fusivel.fusivelPadrao).toBe('14x51');
    expect(correntesDoTipoModulo('CAIXA_MOLDADA', 999)).toContain(999);
    expect(correntesDoTipoModulo('1P')).toEqual([6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125]);
  });

  it('cria os módulos novos com capacidade de interrupção e opções do catálogo', () => {
    const m4 = novoModuloDoCatalogo('disjuntor-4p', 'm1');
    expect(m4).toMatchObject({ tipo: '4P', polos: 4, corrente: 63, curva: 'C', capacidadeInterrupcaoKa: 6 });
    const cc = novoModuloDoCatalogo('caixa-moldada', 'm2', { polos: 4, corrente: 200, curva: 'D', capacidadeInterrupcaoKa: 36 });
    expect(cc).toMatchObject({ tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 200, curva: 'D', capacidadeInterrupcaoKa: 36 });
    const f = novoModuloDoCatalogo('fusivel-14x51', 'm3');
    expect(f).toMatchObject({ tipo: 'FUSIVEL', polos: 1, corrente: 63, fusivel: '14x51' });
    const s = novoModuloDoCatalogo('sinaleiro', 'm4');
    expect(s).toMatchObject({ tipo: 'SINALIZADOR', cor: 'verde' });
    const b = novoModuloDoCatalogo('borne-passagem', 'm5');
    expect(b).toMatchObject({ tipo: 'BORNE_PASSAGEM', cor: 'fase' });
    expect(problemasDosModulosQuadro([{ ...cc, capacidadeInterrupcaoKa: 0 }])[0]!.codigo).toBe('quadro-modulo-capacidade');
    expect(problemasDosModulosQuadro([{ ...cc, tamanhoCarcaca: 'gigante' }])[0]!.codigo).toBe('quadro-modulo-carcaca');
  });

  it('mede os tipos novos em ±0: 4P 72×83, 1P+N 18×83, alta 90, carcaças 75×130/105×160/140×260, fusível e medidor', () => {
    expect(dimensoesModuloQuadro('4P', 4)).toEqual({ larguraMm: 72, alturaMm: 83, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('1P_N', 2)).toEqual({ larguraMm: 18, alturaMm: 83, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('DIN_ALTO', 3)).toEqual({ larguraMm: 54, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('CAIXA_MOLDADA', 3, { corrente: 100 })).toEqual({ larguraMm: 75, alturaMm: 130, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('CAIXA_MOLDADA', 3, { corrente: 160 })).toEqual({ larguraMm: 105, alturaMm: 160, profundidadeMm: 82 });
    expect(dimensoesModuloQuadro('CAIXA_MOLDADA', 3, { corrente: 630 })).toEqual({ larguraMm: 140, alturaMm: 260, profundidadeMm: 105 });
    expect(DIMENSOES_CAIXA_MOLDADA_MM.media).toEqual({ larguraMm: 105, alturaMm: 160, profundidadeMm: 82 });
    expect(tamanhoCarcacaPorCorrente(125)).toBe('pequena');
    expect(tamanhoCarcacaPorCorrente(250)).toBe('media');
    expect(tamanhoCarcacaPorCorrente(400)).toBe('grande');
    expect(dimensoesModuloQuadro('CAIXA_MOLDADA', 3, { corrente: 100, dimensoesPotenciaMm: { larguraMm: 80, alturaMm: 140, profundidadeMm: 72 } })).toEqual({ larguraMm: 80, alturaMm: 140, profundidadeMm: 72 });
    expect(dimensoesModuloQuadro('GUARDA_MOTOR', 3)).toEqual({ larguraMm: 54, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('FUSIVEL', 1, { fusivel: '10x38' })).toEqual({ larguraMm: 18, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('FUSIVEL', 1, { fusivel: '14x51' })).toEqual({ larguraMm: 36, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('MEDIDOR', 4)).toEqual({ larguraMm: 72, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('MEDIDOR', 6)).toEqual({ larguraMm: 108, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('VOLTIMETRO', 4)).toEqual({ larguraMm: 72, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('AMPERIMETRO', 4)).toEqual({ larguraMm: 72, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('RELE_FALTA_FASE', 3)).toEqual({ larguraMm: 54, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('SINALIZADOR', 1)).toEqual({ larguraMm: 18, alturaMm: 83, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('TEMPORIZADOR', 2)).toEqual({ larguraMm: 36, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('BORNE_PASSAGEM', 1)).toEqual({ larguraMm: 18, alturaMm: 70, profundidadeMm: 55 });
  });
});

describe('quadro potência: posição de potência e bornes', () => {
  const D24 = { L: 600, A: 500, P: 120, trilhos: 2, posicoesPorTrilho: 12 };

  it('encontra posição livre fora dos trilhos e valida caber/no sobrepor', () => {
    const livre = posicaoLivreParaPotencia(D24, 75, 130, []);
    expect(livre.ok).toBe(true);
    expect(livre.x).toBe(0);
    expect(livre.z).toBe(0);
    const pequeno = posicaoLivreParaPotencia({ L: 275, A: 210, P: 95, trilhos: 1, posicoesPorTrilho: 12 }, 75, 130, []);
    expect(pequeno.ok).toBe(false);
  });

  it('a caixa moldada não ocupa trilho DIN, não consome posição e expõe bornes grandes', () => {
    const ccb: ModuloQuadro = { id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 160, posicaoPotenciaMm: { x: 450, z: 20 } };
    const doze = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, tipo: '1P' as const, polos: 1, corrente: 16 }));
    expect(polosOcupados(ccb)).toBe(0);
    expect(modulosCabemNoQuadro([...doze, ccb], 12)).toBe(true);
    const disp = disporModulosQuadro([...doze, ccb], D24);
    const dcc = disp.find((x) => x.moduloId === 'cc')!;
    expect(dcc.trilho).toBe(0);
    expect(dcc.xInicioMm).toBe(450);
    expect(dcc.zCentroMm).toBe(100);
    expect(dcc.borneEntrada.diametroCaboMm).toBe(18);
    expect(dcc.borneSaida.diametroCaboMm).toBe(18);
    expect(dcc.borneSaida.nome).toContain('Borne de saída');
    const d4 = disporModulosQuadro([{ id: 'q', tipo: '4P', polos: 4, corrente: 63 }], { L: 275, A: 210, P: 95, trilhos: 1, posicoesPorTrilho: 12 })[0]!;
    expect(d4.borneEntrada.diametroCaboMm).toBe(8);
    expect(d4.borneEntrada.id).toBe('borne_entrada_q');
  });
});

describe('quadro potência: auto-montagem, validações, materiais e persistência', () => {
  it('acima de 125 A usa caixa moldada como geral, 4P no trifásico, e a regra é desativável', () => {
    const circuitos = {
      // Três circuitos trifásicos de 30 kVA em 380 V: 30000 / (√3 × 380) = 45,58 A por fase; três = 136,74 A > 125 A.
      c1: circ('c1', 'C1 Força A', 380, 30000, { tipo: 'tomadas_uso_especifico' }),
      c2: circ('c2', 'C2 Força B', 380, 30000, { tipo: 'tomadas_uso_especifico' }),
      c3: circ('c3', 'C3 Força C', 380, 30000, { tipo: 'tomadas_uso_especifico' }),
    };
    const p = projetoCom([], { modulosDIN: 24, L: 600, A: 500 }, circuitos);
    const r = gerarAutoMontagem(p, 'qd');
    expect(r.resumo.caixaMoldada).toBe(1);
    expect(r.resumo.geral).toBe(1);
    expect(r.modulos[0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 160, rotulo: 'Geral', posicaoPotenciaMm: { x: 0, z: 0 } });
    expect(r.modulos[0]!.capacidadeInterrupcaoKa).toBe(36);
    expect(validarMontagemQuadro(p, { ...(p.elements.qd as Component), modulos: r.modulos }).filter((x) => x.codigo.startsWith('quadro-potencia-'))).toEqual([]);

    const desligada = gerarAutoMontagem(p, 'qd', { usarCaixaMoldadaAcima125A: false });
    expect(desligada.resumo.caixaMoldada).toBe(0);
    expect(desligada.modulos[0]!.tipo).toBe('GERAL');

    const pParam = projetoCom([], { modulosDIN: 24, L: 600, A: 500, usarCaixaMoldadaGeral: false }, circuitos);
    expect(gerarAutoMontagem(pParam, 'qd').modulos[0]!.tipo).toBe('GERAL');
  });

  it('valida soma das correntes contra o geral, disjuntor acima da seção e posição de potência', () => {
    const circuitos = { c1: circ('c1', 'C1', 127, 1000) };
    const p = projetoCom([
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 40 },
      { id: 'a', tipo: '1P', polos: 1, corrente: 32, circuitoId: 'c1' },
      { id: 'b', tipo: '1P', polos: 1, corrente: 16 },
    ], { modulosDIN: 12 }, circuitos);
    p.dimensionamentoEletrico = { escolhas: { c1: { secaoMm2: 2.5 } } };
    const codes = validarMontagemQuadro(p, p.elements.qd as Component).map((x) => x.codigo);
    expect(codes).toEqual(expect.arrayContaining(['quadro-soma-correntes-geral', 'quadro-disjuntor-acima-secao']));

    const pPot = projetoCom([
      { id: 'cc1', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 100, posicaoPotenciaMm: { x: 900, z: 0 } },
      { id: 'cc2', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 100, posicaoPotenciaMm: { x: 100, z: 200 } },
    ], { modulosDIN: 24, L: 330, A: 360 });
    const probs = validarMontagemQuadro(pPot, pPot.elements.qd as Component);
    expect(probs.map((x) => x.codigo)).toEqual(expect.arrayContaining(['quadro-potencia-fora-espelho', 'quadro-potencia-sobrepoe-trilho']));
    const pSobre = projetoCom([
      { id: 'cc1', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 100, posicaoPotenciaMm: { x: 0, z: 0 } },
      { id: 'cc2', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 100, posicaoPotenciaMm: { x: 10, z: 10 } },
    ], { modulosDIN: 24, L: 330, A: 360 });
    expect(validarMontagemQuadro(pSobre, pSobre.elements.qd as Component).some((x) => x.codigo === 'quadro-potencia-sobrepoe-modulo')).toBe(true);
  });

  it('lista de materiais agrupa os tipos novos e a migração preserva os campos aditivos', () => {
    const modulos: ModuloQuadro[] = [
      { id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 160, capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media', posicaoPotenciaMm: { x: 10, z: 20 } },
      { id: 'cc2', tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 160, capacidadeInterrupcaoKa: 36 },
      { id: 'f', tipo: 'FUSIVEL', polos: 1, corrente: 32, fusivel: '10x38' },
      { id: 's', tipo: 'SINALIZADOR', polos: 1, corrente: 2, cor: 'amarelo' },
    ];
    expect(materiaisDoQuadro(modulos)).toEqual([
      { tipo: 'CAIXA_MOLDADA', corrente: 160, quantidade: 2 },
      { tipo: 'FUSIVEL', corrente: 32, quantidade: 1 },
      { tipo: 'SINALIZADOR', corrente: 2, quantidade: 1 },
    ]);
    const p = projetoCom(modulos, { modulosDIN: 12 });
    const lido = migrateProject(JSON.parse(JSON.stringify(p)));
    const lidos = (lido.elements.qd as Component).modulos!;
    expect(lidos[0]).toMatchObject({ id: 'cc', tipo: 'CAIXA_MOLDADA', capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media', posicaoPotenciaMm: { x: 10, z: 20 } });
    expect(lidos[2]).toMatchObject({ fusivel: '10x38' });
    expect(lidos[3]).toMatchObject({ cor: 'amarelo' });
    const store = new ProjectStore(p);
    store.exec({ type: 'updateModuloQuadro', quadroId: 'qd', moduloId: 'cc', patch: { posicaoPotenciaMm: { x: 200, z: 20 } } });
    expect((store.project.elements.qd as Component).modulos![0]!.posicaoPotenciaMm).toEqual({ x: 200, z: 20 });
    store.undo();
    expect((store.project.elements.qd as Component).modulos![0]!.posicaoPotenciaMm).toEqual({ x: 10, z: 20 });
  });
});
