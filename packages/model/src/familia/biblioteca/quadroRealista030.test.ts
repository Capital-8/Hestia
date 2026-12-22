import { describe, expect, it } from 'vitest';
import {
  DIMENSOES_TIPICAS_QUADRO,
  FAMILIA_QUADRO_ELETRICO,
  MODULOS_DIN,
  ProjectStore,
  TIPOS_MODULO_QUADRO,
  createEmptyProject,
  dimensoesModuloQuadro,
  dimensoesTipicasQuadro,
  disporModulosQuadro,
  familiaDaBiblioteca,
  parametrosDeMontagemDoQuadro,
  posicoesPorTrilhoDe,
  problemasDosModulosQuadro,
  trilhosPorModulosDin,
  validarFamilia,
  validateProject,
  type Component,
  type ModuloQuadro,
  type Project,
} from '../../index.ts';

/*
 * Quadro de distribuição real por dentro (0.3.1, ficha elet-quadro): parâmetros de montagem e módulos DIN, tabela de
 * medidas de referência (valores literais), disposição e bornes nomeados, validação e comandos de módulos com desfazer.
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';

/** Valores de referência escolhidos (mm), literais de teste, iguais à tabela do documento da família. */
const REFERENCIA: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [4, 202, 286, 108, 1, 4],
  [8, 274, 286, 108, 1, 8],
  [12, 346, 286, 108, 1, 12],
  [18, 454, 286, 108, 1, 18],
  [24, 346, 436, 108, 2, 12],
  [36, 454, 436, 108, 2, 18],
  [54, 454, 626, 108, 3, 18],
  [72, 454, 776, 108, 4, 18],
  [96, 562, 776, 108, 4, 24],
];

const comp = (id: string, extra: Partial<Component> = {}): Omit<Component, 'order'> => ({
  id, kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

function projetoCom(extra: Partial<Component> = {}, modulos?: ModuloQuadro[]): Project {
  const p = createEmptyProject('quadro');
  const familia = structuredClone(familiaDaBiblioteca(QUADRO)!);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = { ...comp('qd', extra), order: 1, ...(modulos ? { modulos } : {}) };
  return p;
}

describe('quadro: parâmetros de montagem e módulos DIN', () => {
  it('guarda os tipos atuais (dn20/dn25/dn32), as 12 ligações e os padrões atuais de L/A/P/posicoes', () => {
    const f = FAMILIA_QUADRO_ELETRICO;
    expect(f.tipos.map((t) => t.id)).toEqual(['dn20', 'dn25', 'dn32']);
    expect(f.ligacoes).toHaveLength(12);
    expect(f.parametros.find((p) => p.id === 'L')!.padrao).toBe(346);
    expect(f.parametros.find((p) => p.id === 'A')!.padrao).toBe(286);
    expect(f.parametros.find((p) => p.id === 'P')!.padrao).toBe(108);
    expect(f.parametros.find((p) => p.id === 'posicoes')!.padrao).toBe(12);
  });

  it('expõe montagem (embutir|sobrepor), nº de módulos DIN (4..96) e mostrarInterior (padrão desligado)', () => {
    const f = familiaDaBiblioteca(QUADRO)!;
    const montagem = f.parametros.find((p) => p.id === 'montagem')!;
    expect(montagem.tipo).toBe('enum');
    expect(montagem.padrao).toBe('embutir');
    expect(montagem.opcoes!.map((o) => o.valor)).toEqual(['embutir', 'sobrepor']);
    const din = f.parametros.find((p) => p.id === 'modulosDIN')!;
    expect(din.tipo).toBe('enum');
    expect(din.padrao).toBe(12);
    expect(din.opcoes!.map((o) => o.valor)).toEqual([4, 8, 12, 18, 24, 36, 54, 72, 96]);
    const interior = f.parametros.find((p) => p.id === 'mostrarInterior')!;
    expect(interior.tipo).toBe('booleano');
    expect(interior.padrao).toBe(false);
  });

  it('a tabela típica define L, A, P, trilhos e posições para os nove números de módulos DIN', () => {
    for (const [n, L, A, P, trilhos, porTrilho] of REFERENCIA) {
      const tip = dimensoesTipicasQuadro(n, 'embutir');
      expect(tip.L, `${n} L`).toBe(L);
      expect(tip.A, `${n} A`).toBe(A);
      expect(tip.P, `${n} P`).toBe(P);
      expect(tip.trilhos, `${n} trilhos`).toBe(trilhos);
      expect(tip.posicoesPorTrilho, `${n} posições`).toBe(porTrilho);
      expect(tip.posicoes, `${n} total`).toBe(n);
      expect(trilhosPorModulosDin(n)).toBe(trilhos);
      expect(posicoesPorTrilhoDe(n)).toBe(porTrilho);
      expect(DIMENSOES_TIPICAS_QUADRO[n as (typeof MODULOS_DIN)[number]].trilhos).toBe(trilhos);
      expect(dimensoesTipicasQuadro(n, 'sobrepor').P).toBe(100);
    }
  });

  it('cada módulo tem 18 mm por polo, 83/90/100 mm de altura e 70 mm de profundidade', () => {
    expect(dimensoesModuloQuadro('1P', 1)).toEqual({ larguraMm: 18, alturaMm: 83, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('2P', 2)).toEqual({ larguraMm: 36, alturaMm: 83, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('3P', 3)).toEqual({ larguraMm: 54, alturaMm: 83, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('DR2P', 2)).toEqual({ larguraMm: 36, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('DR4P', 4)).toEqual({ larguraMm: 72, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('DPS', 2)).toEqual({ larguraMm: 36, alturaMm: 90, profundidadeMm: 70 });
    expect(dimensoesModuloQuadro('GERAL', 3)).toEqual({ larguraMm: 54, alturaMm: 100, profundidadeMm: 70 });
    expect(TIPOS_MODULO_QUADRO).toEqual(['1P', '2P', '3P', 'DR2P', 'DR4P', 'DPS', 'GERAL']);
  });

  it('a família resolve sem erro e valida fórmula/parâmetros', () => {
    expect(validarFamilia(FAMILIA_QUADRO_ELETRICO).filter((p) => p.nivel === 'erro')).toEqual([]);
  });
});

describe('quadro: disposição dos módulos, trilho, índice e borne de saída nomeado', () => {
  const modulos: ModuloQuadro[] = [
    { id: 'geral', tipo: 'GERAL', polos: 3, corrente: 63 },
    { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1' },
    { id: 'p1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'c2' },
  ];

  it('posiciona cada módulo por trilho e índice e nomeia borne de entrada e saída', () => {
    const disp = disporModulosQuadro(modulos, { L: 341, A: 505, P: 95, trilhos: 2, posicoesPorTrilho: 18 });
    expect(disp.map((d) => d.moduloId)).toEqual(['geral', 'dr', 'p1']);
    expect(disp.map((d) => d.trilho)).toEqual([1, 1, 1]);
    expect(disp.map((d) => d.indice)).toEqual([0, 1, 2]);
    expect(disp.map((d) => d.slot)).toEqual([0, 3, 5]);
    const xBase = (341 - 18 * 18) / 2;
    expect(disp[0]!.xInicioMm).toBeCloseTo(xBase, 6);
    expect(disp[1]!.xInicioMm).toBeCloseTo(xBase + 3 * 18, 6);
    expect(disp[2]!.xInicioMm).toBeCloseTo(xBase + 5 * 18, 6);
    expect(disp[0]!.zCentroMm).toBeCloseTo(505 - 70, 6);
    expect(disp[0]!.borneSaida).toMatchObject({
      id: 'borne_saida_geral',
      nome: 'Borne de saída (base) do módulo geral',
      direcao: [0, 0, -1],
    });
    expect(disp[0]!.borneSaida.posicao[0]).toBeCloseTo(disp[0]!.xCentroMm, 6);
    expect(disp[0]!.borneSaida.posicao[1]).toBeCloseTo(95 / 2, 6);
    expect(disp[0]!.borneSaida.posicao[2]).toBeCloseTo(505 - 70 - 50, 6);
    expect(disp[0]!.borneEntrada.id).toBe('borne_entrada_geral');
    expect(disp[0]!.borneEntrada.direcao).toEqual([0, 0, 1]);
  });

  it('quebra para o segundo trilho quando o módulo não cabe na posição restante', () => {
    const lista: ModuloQuadro[] = [
      { id: 'a', tipo: 'DR4P', polos: 4, corrente: 32 },
      { id: 'b', tipo: 'DR4P', polos: 4, corrente: 32 },
      { id: 'c', tipo: '2P', polos: 2, corrente: 20 },
    ];
    const disp = disporModulosQuadro(lista, { L: 341, A: 505, P: 95, trilhos: 2, posicoesPorTrilho: 8 });
    expect(disp.map((d) => [d.moduloId, d.trilho, d.indice, d.slot])).toEqual([
      ['a', 1, 0, 0],
      ['b', 1, 1, 4],
      ['c', 2, 0, 0],
    ]);
    expect(disp[2]!.zCentroMm).toBeCloseTo(505 - 190, 6);
  });
});

describe('quadro: validação dos módulos em validateProject', () => {
  it('aceita uma lista válida que cabe nas posições DIN', () => {
    const p = projetoCom({}, [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
      { id: 'd', tipo: 'DR4P', polos: 4, corrente: 40 },
      { id: 'dp', tipo: 'DPS', polos: 2, corrente: 20 },
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
    ]);
    expect(validateProject(p).filter((i) => i.code.startsWith('quadro-'))).toEqual([]);
  });

  it('acusa tipo inválido, polos incompatíveis, corrente inválida, id repetido e excesso de módulos', () => {
    const p = projetoCom({ values: { modulosDIN: 4, montagem: 'embutir' } }, [
      { id: 'a', tipo: '1P', polos: 1, corrente: 16 },
      { id: 'a', tipo: '2P', polos: 3, corrente: 0 },
    ]);
    const codes = validateProject(p).filter((i) => i.code.startsWith('quadro-')).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['quadro-modulo-id-duplicado', 'quadro-modulo-polos', 'quadro-modulo-corrente']));

    const excede = projetoCom({ values: { modulosDIN: 4, montagem: 'embutir' } }, [
      { id: 'a', tipo: '3P', polos: 3, corrente: 32 },
      { id: 'b', tipo: '2P', polos: 2, corrente: 16 },
    ]);
    expect(validateProject(excede).some((i) => i.code === 'quadro-modulos-excedem')).toBe(true);
    expect(problemasDosModulosQuadro([{ id: 'x', tipo: 'XX', polos: 1, corrente: 1 }])[0]!.codigo).toBe('quadro-modulo-tipo');
  });

  it('avisa quando o circuito atribuído ao módulo não existe', () => {
    const p = projetoCom({}, [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'nao_existe' }]);
    const issue = validateProject(p).find((i) => i.code === 'quadro-modulo-circuito');
    expect(issue?.severity).toBe('warning');
  });
});

describe('quadro: comandos de módulo com histórico e desfazer/refazer', () => {
  it('adicionar, mover e remover módulo entram no desfazer/refazer e preservam os demais dados do quadro', () => {
    const store = new ProjectStore(projetoCom({ values: { modulosDIN: 8, montagem: 'embutir', mostrarInterior: true } }));
    const q = (): Component => store.project.elements.qd as Component;
    expect(q().values?.mostrarInterior).toBe(true);

    store.transaction('add', () => store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16 } }));
    store.transaction('add', () => store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm2', tipo: '2P', polos: 2, corrente: 20 } }));
    expect(q().modulos?.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(q().values?.mostrarInterior).toBe(true);

    store.transaction('move', () => store.exec({ type: 'moveModuloQuadro', quadroId: 'qd', moduloId: 'm2', indice: 0 }));
    expect(q().modulos?.map((m) => m.id)).toEqual(['m2', 'm1']);
    store.undo();
    expect(q().modulos?.map((m) => m.id)).toEqual(['m1', 'm2']);
    store.redo();
    expect(q().modulos?.map((m) => m.id)).toEqual(['m2', 'm1']);

    store.transaction('remove', () => store.exec({ type: 'removeModuloQuadro', quadroId: 'qd', moduloId: 'm2' }));
    expect(q().modulos?.map((m) => m.id)).toEqual(['m1']);
    store.undo();
    expect(q().modulos?.map((m) => m.id)).toEqual(['m2', 'm1']);
  });

  it('recusa módulo duplicado, quantidade que não cabe e quadro que não é de distribuição', () => {
    const store = new ProjectStore(projetoCom({ values: { modulosDIN: 4, montagem: 'embutir' } }));
    store.transaction('add', () => store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16 } }));
    expect(() => store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16 } })).toThrow(/id/);
    expect(() => store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm2', tipo: 'DR4P', polos: 4, corrente: 32 } })).toThrow(/cabem/);
    expect(() => store.exec({ type: 'moveModuloQuadro', quadroId: 'qd', moduloId: 'nao_existe', indice: 0 })).toThrow(/inexistente/);
  });

  it('parametrosDeMontagemDoQuadro lê o valor da instância e o padrão do tipo', () => {
    const p = projetoCom({ values: { modulosDIN: 36, montagem: 'sobrepor' } });
    expect(parametrosDeMontagemDoQuadro(p, p.elements.qd as Component)).toEqual({ modulosDIN: 36, montagem: 'sobrepor' });
    const padrao = projetoCom();
    expect(parametrosDeMontagemDoQuadro(padrao, padrao.elements.qd as Component)).toEqual({ modulosDIN: 12, montagem: 'embutir' });
  });
});
