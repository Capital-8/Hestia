import { describe, expect, it } from 'vitest';
import { notaDe } from './analisar.ts';
import { amb, escadaReta, janelaExt, movel, planta } from './fabrica.ts';
import { PERFIL_PADRAO } from './perfis.ts';
import { RECUO } from './regras/lote.ts';
import { ARMARIO_ACESSO, CAMA_CABECEIRA, CAMA_CRIADOS, CAMA_PASSAGEM } from './regras/moveisQuarto.ts';
import { ESCADA_NA_JANELA, ESCADA_TOMA_A_SALA, QUARTO_RECORTADO, VARANDA_SEM_PORTA } from './regras/reprovacoes.ts';
import { areaEstreita, dentroComFolga, LARGURA_APROVEITAVEL, TETO_REPROVADO } from './notaArquitetonica.ts';
import type { PlantaAnalisavel, ProblemaCritico, Regra } from './tipos.ts';

const problema = (tetoNota?: number): ProblemaCritico => ({
  regraId: 'x', familia: 'dimensoes', nivel: 'importante', ambienteIds: [], elementoIds: [], pavimentoId: 'lv_0', pavimentoNome: 'Térreo',
  mensagem: '', sugestao: '', ...(tetoNota === undefined ? {} : { tetoNota }),
});

describe('defeitos que reprovam a planta', () => {
  it('mede o braço estreito de um ambiente em L e ignora o L com os dois braços largos', () => {
    const comBraco = [{ x0: 0, y0: 0, x1: 3, y1: 3 }, { x0: 1.2, y0: 3, x1: 3, y1: 4 }, { x0: 3, y0: 0, x1: 5, y1: 0.6 }];
    expect(areaEstreita(comBraco, LARGURA_APROVEITAVEL)).toBeCloseTo(1.2, 2);
    const largo = [{ x0: 0, y0: 0, x1: 4, y1: 2 }, { x0: 0, y0: 2, x1: 1.5, y1: 4 }];
    expect(areaEstreita(largo, LARGURA_APROVEITAVEL)).toBe(0);
  });

  it('distingue o pilar no meio do pilar no canto ou na emenda da parede', () => {
    const rets = [{ x0: 0, y0: 0, x1: 4, y1: 2 }, { x0: 0, y0: 2, x1: 4, y1: 4 }];
    expect(dentroComFolga(rets, 2, 2, 0.45)).toBe(true);
    expect(dentroComFolga(rets, 0.1, 2, 0.45)).toBe(false);
    expect(dentroComFolga(rets, 4, 4, 0.45)).toBe(false);
  });

  it('a nota não passa do teto, mesmo diluída num projeto grande, e cai com cada defeito a mais', () => {
    expect(notaDe([problema()], 20)).toBeGreaterThan(9);
    expect(notaDe([problema(TETO_REPROVADO)], 20)).toBe(TETO_REPROVADO);
    expect(notaDe([problema(TETO_REPROVADO), problema(TETO_REPROVADO)], 20)).toBeLessThan(TETO_REPROVADO);
  });
});

const roda = (r: Regra, p: PlantaAnalisavel): ProblemaCritico[] => (r.aplica({ planta: p, perfil: PERFIL_PADRAO }) ? r.verifica({ planta: p, perfil: PERFIL_PADRAO }) : []);

describe('móveis do quarto', () => {
  const cama = (x: number, yCabeceira = 3.5) => movel('cama', 'cama', [x, yCabeceira - 1.98, x + 1.38, yCabeceira], 'q');
  const criados = (x: number) => [movel('c1', 'criado_mudo', [x - 0.45, 3.1, x, 3.5], 'q'), movel('c2', 'criado_mudo', [x + 1.38, 3.1, x + 1.83, 3.5], 'q')];
  const armario = { ...movel('ar', 'guarda_roupa', [0, 0, 1.8, 0.6], 'q', { altura: 2.4 }), frente: { x: 0, y: 1 } };
  const quarto = (...moveis: ReturnType<typeof movel>[]) => planta([{ ambientes: [amb('q', 'quarto', [0, 0, 3.6, 3.5])], moveis }]);

  it('quarto com cabeceira na parede, dois criados, passagem e armário livre não tem achado', () => {
    const bom = quarto(cama(1.1), ...criados(1.1), armario);
    for (const r of [CAMA_CABECEIRA, CAMA_CRIADOS, CAMA_PASSAGEM, ARMARIO_ACESSO]) expect(roda(r, bom)).toEqual([]);
  });

  it('acusa cama solta, sem criado, sem passagem e armário bloqueado, todos com teto de reprovação', () => {
    const solta = roda(CAMA_CABECEIRA, quarto(cama(1.1, 3.0)));
    const semCriado = roda(CAMA_CRIADOS, quarto(cama(1.1), criados(1.1)[0]!));
    const apertada = roda(CAMA_PASSAGEM, quarto(cama(0.3)));
    const bloqueado = roda(ARMARIO_ACESSO, quarto(cama(1.1, 2.9), armario));
    for (const achados of [solta, semCriado, apertada, bloqueado]) {
      expect(achados).toHaveLength(1);
      expect(achados[0]!.tetoNota).toBe(TETO_REPROVADO);
    }
  });
});

describe('forma do quarto, escada, varanda e recuos', () => {
  it('quarto em L reprova; retangular passa', () => {
    const emL = amb('q', 'quarto', [0, 0, 4, 4]);
    emL.poligono = [[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 0, y: 4 }]];
    expect(roda(QUARTO_RECORTADO, planta([{ ambientes: [emL] }]))).toHaveLength(1);
    expect(roda(QUARTO_RECORTADO, planta([{ ambientes: [amb('q', 'quarto', [0, 0, 4, 3])] }]))).toEqual([]);
  });

  it('escada na frente de janela e escada tomando a sala', () => {
    const escada = escadaReta('e', 'p0', 'p1', { x: 0.5, y0: 0.1, yFim: 3.5 });
    const sala = (largura: number) => planta([{ ambientes: [amb('s', 'sala', [0, 0, largura, 4])], escadas: [escada], aberturas: [janelaExt('j', 's', { x: 0.7, y: 0 }, { x: 0, y: -1 })] }]);
    expect(roda(ESCADA_NA_JANELA, sala(5))).toHaveLength(1);
    expect(roda(ESCADA_TOMA_A_SALA, sala(3))).toHaveLength(1);
    expect(roda(ESCADA_TOMA_A_SALA, sala(5))).toEqual([]);
  });

  it('varanda sem acesso por dentro é acusada', () => {
    const casa = planta([{ ambientes: [amb('q', 'quarto', [0, 0, 3, 3]), amb('v', 'varanda', [3, 0, 5, 3])] }]);
    expect(roda(VARANDA_SEM_PORTA, casa)).toHaveLength(1);
  });

  it('construção dentro do recuo do lote', () => {
    const contorno = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }];
    const lados = [{ papel: 'frente', recuo: 5 }, { papel: 'lateral', recuo: 1.5 }, { papel: 'fundo', recuo: 2 }, { papel: 'lateral', recuo: 1.5 }];
    const casa = (y0: number): PlantaAnalisavel => ({ ...planta([{ ambientes: [amb('q', 'quarto', [1.5, y0, 8.5, 12])] }]), lotes: [{ id: 'l', contorno, lados }] });
    expect(roda(RECUO, casa(5))).toEqual([]);
    expect(roda(RECUO, casa(3))).toHaveLength(1);
  });
});
