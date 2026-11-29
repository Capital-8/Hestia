import type { PecaResolvida } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import {
  alvoMaisProximo,
  alvosDeSnap,
  arredondarNaGrade,
  calcularArrasto,
  calcularMover,
  eixoDaEspessura,
  facesDaPeca,
  interpretarMedidaDigitada,
  pecaPodeSerArrastada,
  rotuloDaCota,
  type AlvoSnap,
} from './pecaArrasto.ts';

/** Peça de teste em metros: eixo z (chapa horizontal), 0,764 × 0,54 × 0,018 com origem em (0,018, 0, 0,3). */
const prateleira = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'cx_prat_d1', nome: 'Prateleira', indice: 1, papel: 'prateleira', eixo: 'z', vazio: false,
  origem: [0.018, 0, 0.3], tamanho: [0.764, 0.54], espessura: 0.018, extensao: [0.764, 0.54, 0.018],
  contorno: null, material: null, fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null,
  ...extra,
});

const lateral = (id: string, x: number): PecaResolvida => prateleira({
  id, nome: id, papel: 'lateral', eixo: 'x', origem: [x, 0, 0], tamanho: [0.56, 0.72], espessura: 0.018, extensao: [0.018, 0.56, 0.72],
});

describe('faces da peça', () => {
  it('seis faces com posição em mm e centro em m', () => {
    const f = facesDaPeca(prateleira());
    expect(f).toHaveLength(6);
    const xMax = f.find((x) => x.eixo === 0 && x.face === 'max')!;
    expect(xMax.posMm).toBe(782);
    expect(xMax.centroM[0]).toBeCloseTo(0.782, 9);
    expect(xMax.centroM[2]).toBeCloseTo(0.309, 9);
    expect(f.find((x) => x.eixo === 2 && x.face === 'min')!.posMm).toBe(300);
  });

  it('eixo da espessura segue o eixo da chapa', () => {
    expect(eixoDaEspessura({ eixo: 'x' })).toBe(0);
    expect(eixoDaEspessura({ eixo: 'z' })).toBe(2);
  });
});

describe('grade de 10 mm', () => {
  it('arredonda ao múltiplo mais próximo e nunca devolve -0', () => {
    expect(arredondarNaGrade(764)).toBe(760);
    expect(arredondarNaGrade(765)).toBe(770);
    expect(arredondarNaGrade(-3)).toBe(0);
    expect(Object.is(arredondarNaGrade(-3), 0)).toBe(true);
    expect(arredondarNaGrade(764, 1)).toBe(764);
  });

  it('o arraste sem alvo leva a MEDIDA TOTAL a múltiplo de 10 (face oposta fixa)', () => {
    const r = calcularArrasto({ eixo: 0, face: 'max', extensaoMm: 764, faceMm: 782, brutoMm: 36.4, alvos: [] });
    expect(r.totalMm).toBe(800);
    expect(r.variacaoMm).toBe(36);
    expect(r.deltaMm).toBe(36);
    expect(r.alvo).toBeNull();
  });

  it('face min: arrastar para -X cresce a peça; deltaMm segue o sentido +eixo', () => {
    const r = calcularArrasto({ eixo: 0, face: 'min', extensaoMm: 764, faceMm: 18, brutoMm: -36, alvos: [] });
    expect(r.totalMm).toBe(800);
    expect(r.variacaoMm).toBe(36);
    expect(r.deltaMm).toBe(-36);
  });

  it('Shift (grade de 1 mm) mantém o milímetro', () => {
    const r = calcularArrasto({ eixo: 0, face: 'max', extensaoMm: 764, faceMm: 782, brutoMm: 37, alvos: [], grade: 1 });
    expect(r.totalMm).toBe(801);
  });

  it('não deixa a medida abaixo de 1 mm', () => {
    const r = calcularArrasto({ eixo: 0, face: 'max', extensaoMm: 764, faceMm: 782, brutoMm: -900, alvos: [] });
    expect(r.totalMm).toBe(1);
    expect(r.variacaoMm).toBe(-763);
  });
});

describe('snap em faces e arestas', () => {
  const pecas = [lateral('lat_esq', 0), lateral('lat_dir', 0.782), prateleira({ id: 'cx_prat_outra', origem: [0.018, 0, 0.5] })];

  it('alvos: faces e meio das outras peças; ignora a própria peça e as vazias', () => {
    const alvos = alvosDeSnap([...pecas, prateleira({ id: 'cx_prat_d1' }), prateleira({ id: 'v', vazio: true })], [], 0, 'cx_prat_d1');
    const posicoes = alvos.filter((a) => a.tipo === 'face').map((a) => a.posMm);
    expect(posicoes).toContain(0);
    expect(posicoes).toContain(18);
    expect(posicoes).toContain(782);
    expect(posicoes).toContain(800);
    expect(alvos.some((a) => a.nome === 'v')).toBe(false);
    expect(alvos.filter((a) => a.tipo === 'meio').map((a) => a.posMm)).toContain(9);
  });

  it('inclui bordas e meio dos espaços da caixaria', () => {
    const alvos = alvosDeSnap([], [{ id: 'v1', min: [0.018, 0, 0.018], max: [0.782, 0.56, 0.5], folha: true, temDivisao: false, temPreenchimento: false }], 0, 'x');
    expect(alvos.map((a) => [a.tipo, a.posMm])).toEqual([['espaco_borda', 18], ['espaco_borda', 782], ['espaco_meio', 400]]);
  });

  it('a face mais próxima dentro do limiar vence a grade', () => {
    const alvos = alvosDeSnap(pecas, [], 0, 'cx_prat_d1');
    // Face direita da prateleira andou 3 mm além do meio da lateral direita (782): gruda em 782.
    const r = calcularArrasto({ eixo: 0, face: 'max', extensaoMm: 700, faceMm: 718, brutoMm: 60, alvos });
    expect(r.alvo?.tipo).toBe('face');
    expect(r.alvo?.posMm).toBe(782);
    expect(r.totalMm).toBe(764);
    expect(r.deltaMm).toBe(64);
  });

  it('fora do limiar usa a grade; Alt (snapAtivo falso) desliga o encaixe', () => {
    const alvos = alvosDeSnap(pecas, [], 0, 'cx_prat_d1');
    const longe = calcularArrasto({ eixo: 0, face: 'max', extensaoMm: 700, faceMm: 718, brutoMm: 30, alvos });
    expect(longe.alvo).toBeNull();
    expect(longe.totalMm).toBe(730);
    const semSnap = calcularArrasto({ eixo: 0, face: 'max', extensaoMm: 700, faceMm: 718, brutoMm: 63, alvos, snapAtivo: false });
    expect(semSnap.alvo).toBeNull();
    expect(semSnap.totalMm).toBe(760);
  });

  it('alvoMaisProximo: escolhe o mais perto; empate vai para face antes do meio', () => {
    const caixaM = { min: [0, 0, 0] as [number, number, number], max: [1, 1, 1] as [number, number, number] };
    const alvos: AlvoSnap[] = [
      { eixo: 0, posMm: 100, tipo: 'meio', nome: 'a', caixaM },
      { eixo: 0, posMm: 100, tipo: 'face', nome: 'b', caixaM },
      { eixo: 0, posMm: 108, tipo: 'face', nome: 'c', caixaM },
    ];
    expect(alvoMaisProximo(99, alvos)?.nome).toBe('b');
    expect(alvoMaisProximo(107, alvos)?.nome).toBe('c');
    expect(alvoMaisProximo(200, alvos)).toBeNull();
    expect(alvoMaisProximo(112, alvos, 3)).toBeNull();
  });
});

describe('medida digitada e cota ao vivo', () => {
  it('número puro é a medida TOTAL; com sinal é variação', () => {
    expect(interpretarMedidaDigitada('600', 764)).toBe(600);
    expect(interpretarMedidaDigitada('+50', 764)).toBe(814);
    expect(interpretarMedidaDigitada('-20', 764)).toBe(744);
    expect(interpretarMedidaDigitada('37,5', 764)).toBe(37.5);
    expect(interpretarMedidaDigitada('600 mm', 764)).toBe(600);
  });

  it('recusa texto inválido, zero e variação que zera a peça', () => {
    expect(interpretarMedidaDigitada('', 764)).toBeNull();
    expect(interpretarMedidaDigitada('abc', 764)).toBeNull();
    expect(interpretarMedidaDigitada('0', 764)).toBeNull();
    expect(interpretarMedidaDigitada('-764', 764)).toBeNull();
  });

  it('rótulo curto: +37 mm, total 600 mm', () => {
    expect(rotuloDaCota(37, 600)).toBe('+37 mm, total 600 mm');
    expect(rotuloDaCota(-20, 580)).toBe('-20 mm, total 580 mm');
    expect(rotuloDaCota(0, 600)).toBe('0 mm, total 600 mm');
  });
});

describe('quem pode ser arrastado', () => {
  const todas = [prateleira(), prateleira({ id: 'cx_pe_cantos', indice: 1 }), prateleira({ id: 'cx_pe_cantos', indice: 2 }), prateleira({ id: 'outra' }), prateleira({ id: 'cx_vazio', vazio: true })];

  it('só peça cx_* com uma instância, não vazia e vinculada', () => {
    expect(pecaPodeSerArrastada('cx_prat_d1', todas, undefined)).toBe(true);
    expect(pecaPodeSerArrastada('cx_pe_cantos', todas, undefined)).toBe(false);
    expect(pecaPodeSerArrastada('outra', todas, undefined)).toBe(false);
    expect(pecaPodeSerArrastada('cx_vazio', todas, undefined)).toBe(false);
    expect(pecaPodeSerArrastada('cx_prat_d1', todas, ['cx_prat_d1'])).toBe(false);
  });
});

describe('mover prateleira ou divisória (cota do espaço)', () => {
  const sem = (v: number): number => v;
  const caixaM = { min: [0, 0, 0] as [number, number, number], max: [1, 1, 1] as [number, number, number] };

  it('sem alvo, o espaço antes da chapa arredonda a 10 mm', () => {
    const r = calcularMover({ inicioMm: 18, espacoMm: 333, espessuraMm: 18, brutoMm: 37, alvos: [], limitar: sem });
    expect(r.espacoMm).toBe(370);
    expect(r.deltaMm).toBe(37);
    expect(r.alvo).toBeNull();
  });

  it('a face de baixo gruda numa face próxima (ex.: topo de uma gaveta)', () => {
    const alvos: AlvoSnap[] = [{ eixo: 2, posMm: 400, tipo: 'face', nome: 'Gaveta', caixaM }];
    const r = calcularMover({ inicioMm: 18, espacoMm: 333, espessuraMm: 18, brutoMm: 45, alvos, limitar: sem });
    expect(r.alvo?.posMm).toBe(400);
    expect(r.faceDoAlvo).toBe('min');
    expect(r.espacoMm).toBe(382);
  });

  it('a face de cima gruda quando está mais perto', () => {
    const alvos: AlvoSnap[] = [{ eixo: 2, posMm: 400, tipo: 'face', nome: 'Gaveta', caixaM }];
    const r = calcularMover({ inicioMm: 18, espacoMm: 333, espessuraMm: 18, brutoMm: 30, alvos, limitar: sem });
    // Cima fica em 18 + 363 + 18 = 399, a 1 mm do alvo; a de baixo (381) fica a 19 mm: vence a de cima.
    expect(r.faceDoAlvo).toBe('max');
    expect(r.espacoMm).toBe(364);
  });

  it('é preso à faixa dos vizinhos (e o encaixe cai)', () => {
    const alvos: AlvoSnap[] = [{ eixo: 2, posMm: 600, tipo: 'face', caixaM }];
    const r = calcularMover({ inicioMm: 0, espacoMm: 300, espessuraMm: 18, brutoMm: 295, alvos, limitar: (v) => Math.min(v, 500) });
    expect(r.espacoMm).toBe(500);
    expect(r.alvo).toBeNull();
  });

  it('Alt desliga o encaixe mas a grade continua', () => {
    const alvos: AlvoSnap[] = [{ eixo: 2, posMm: 400, tipo: 'face', caixaM }];
    const r = calcularMover({ inicioMm: 18, espacoMm: 333, espessuraMm: 18, brutoMm: 45, alvos, limitar: sem, snapAtivo: false });
    expect(r.alvo).toBeNull();
    expect(r.espacoMm).toBe(380);
  });
});
