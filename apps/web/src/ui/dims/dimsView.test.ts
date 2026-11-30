import { describe, expect, it } from 'vitest';
import { defaultUnits, formatQuantity } from '@hestia/model';
import type { DimEnd, TempDim } from '@hestia/tools';
import { chaveValorEditando, cotasComTextoOculto, dimAcionavel, dimText, ehPermanenteAnexada, gripOf, nextRef, ocultaDesenhoPermanente, podeConverter, providerOf, refLabel, viewOfDim } from './dimsView.ts';

const end = (slot: string, current: DimEnd['current'], options: DimEnd['options'], x = 0): DimEnd => ({ at: { x, y: 0 }, slot, kind: 'wall', current, options });
const dim = (over: Partial<TempDim> = {}): TempDim => ({
  key: 'opening:d1:left',
  a: { x: 0, y: 0 },
  b: { x: 2, y: 0 },
  offset: 0.3,
  value: 2,
  ends: [end('wallLeft', 'finish', ['axis', 'finish', 'coreCenter', 'coreFace']), end('openLeft', 'frame', ['center', 'clear', 'frame', 'casing'], 2)],
  ...over,
});
const toScreen = (p: { x: number; y: number }) => ({ x: p.x * 100, y: -p.y * 100 });
const fmt = (q: Parameters<typeof formatQuantity>[1], si: number, o?: Parameters<typeof formatQuantity>[3]): string => formatQuantity(defaultUnits(), q, si, o);

describe('dimsView', () => {
  it('clicar 4 vezes volta à referência original', () => {
    const opts = ['axis', 'finish', 'coreCenter', 'coreFace'] as const;
    let r: (typeof opts)[number] = 'finish';
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      r = nextRef(opts, r) as typeof r;
      seen.push(r);
    }
    expect(seen).toEqual(['coreCenter', 'coreFace', 'axis', 'finish']);
  });

  it('referência fora das opções recomeça da primeira? (cai na segunda: índice -1 + 1 = 0)', () => {
    expect(nextRef(['axis', 'finish'], 'casing')).toBe('axis');
  });

  it('rótulos por extenso', () => {
    expect(refLabel('axis')).toBe('Eixo');
    expect(refLabel('finish')).toBe('Face acabada');
    expect(refLabel('coreCenter')).toBe('Eixo do núcleo');
    expect(refLabel('coreFace')).toBe('Face do núcleo');
    expect(refLabel('center')).toBe('Centro');
    expect(refLabel('clear')).toBe('Vão livre');
    expect(refLabel('frame')).toBe('Vão externo do batente');
    expect(refLabel('casing')).toBe('Com alizar');
  });

  it('chave de override = provedor:ponta', () => {
    const d = dim();
    expect(providerOf(d)).toBe('opening');
    const g = gripOf(d, d.ends[0], toScreen);
    expect(g.overrideKey).toBe('opening:wallLeft');
    expect(g.next).toBe('coreCenter');
    expect(g.title).toContain('Face acabada');
  });

  it('geometria de tela, edição e destaque de erro', () => {
    const v = viewOfDim(dim({ edit: () => ({ commands: [] }) }), toScreen, 0.01, 'opening:d1:left');
    expect(v.editable).toBe(true);
    expect(v.invalid).toBe(true);
    expect(v.line[0].x).toBeCloseTo(0, 6);
    expect(v.line[1].x).toBeCloseTo(200, 6);
    expect(v.extensions).toHaveLength(2);
    expect(v.ticks).toHaveLength(2);
    expect(v.grips).toHaveLength(2);
    expect(viewOfDim(dim(), toScreen, 0.01, null).editable).toBe(false);
    expect(viewOfDim(dim({ tone: 'invalid' }), toScreen, 0.01, null).invalid).toBe(true);
  });

  it('texto da cota: valor principal sem unidade e medida informativa com unidade', () => {
    expect(dimText(dim(), fmt)).toBe('2');
    const comAngulo = dim({ secondary: { quantity: 'angle', value: Math.PI / 6 } });
    expect(dimText(comAngulo, fmt)).toBe('2 · 30°');
    // Uma cota de ângulo (principal) leva o símbolo para não se confundir com comprimento.
    expect(dimText(dim({ quantity: 'angle', value: Math.PI / 2 }), fmt)).toBe('90°');
  });

  it('rascunho de ferramenta (sem `edit`) não é acionável; a cota editável é', () => {
    expect(dimAcionavel(dim())).toBe(false);
    expect(dimAcionavel(dim({ edit: () => ({ commands: [] }) }))).toBe(true);
  });

  it('ponta com uma só referência não ganha alça (C03: cobria as alças de vértice do contorno)', () => {
    const d = dim({ ends: [end('wallLeft', 'axis', ['axis']), end('openLeft', 'frame', ['center', 'clear', 'frame', 'casing'], 2)] });
    expect(viewOfDim(d, toScreen, 0.01, null).grips.map((g) => g.slot)).toEqual(['openLeft']);
    const only = dim({ ends: [end('a', 'axis', ['axis']), end('b', 'axis', ['axis'], 2)] });
    expect(viewOfDim(only, toScreen, 0.01, null).grips).toEqual([]);
  });

  it('o botão "I" só converte cota dinâmica de elemento; o rascunho da Cota e a cota permanente não o oferecem', () => {
    expect(podeConverter(dim())).toBe(true);
    // O "I" sob o cursor engolia o clique do 2º ponto e criava a cota sozinha, sem a posição final.
    expect(podeConverter(dim({ key: 'wall:draft:length', conversivel: false }))).toBe(false);
    expect(podeConverter(dim({ key: 'dimension:d1:a' }))).toBe(false);
  });

  it('cota permanente anexada oculta o desenho/texto duplicado até entrar em edição e preserva textAt', () => {
    const attached = dim({
      key: 'dimension:d1:attached:w1',
      textAt: { x: 1.5, y: 0.4 },
      ends: [end('a', 'axis', ['axis'], 0), end('b', 'axis', ['axis'], 2)],
    });
    expect(ehPermanenteAnexada(attached)).toBe(true);
    expect(ocultaDesenhoPermanente(attached, null)).toBe(true);
    expect(ocultaDesenhoPermanente(attached, 'dimension:d1:attached:w1')).toBe(false);
    const v = viewOfDim(attached, toScreen, 0.01, null);
    expect(v.textAt.x).toBeCloseTo(150, 6);
    expect(v.textAt.y).toBeCloseTo(-40, 6);
  });
});

describe('cotasComTextoOculto (texto da cota permanente some enquanto o campo de valor está aberto)', () => {
  it('sem campo aberto: nenhuma cota perde o texto', () => {
    expect(cotasComTextoOculto(null, null).size).toBe(0);
  });

  it('cota permanente anexada ao elemento selecionado em edição: o id dela (sem o sufixo de anexo)', () => {
    expect([...cotasComTextoOculto('dimension:dim_7:attached:wall_2', null)]).toEqual(['dim_7']);
  });

  it('cota permanente selecionada em edição: o id dela', () => {
    expect([...cotasComTextoOculto('dimension:dim_7:a', null)]).toEqual(['dim_7']);
  });

  it('cota dinâmica em edição não suprime nada (o texto dela é do overlay)', () => {
    expect(cotasComTextoOculto('wall:wall_2:b', null).size).toBe(0);
    expect(cotasComTextoOculto('opening:op_1', null).size).toBe(0);
  });

  it('editor de duplo clique (dimEditId) entra no conjunto, junto com o campo do overlay', () => {
    expect([...cotasComTextoOculto('dimension:dim_7:a', 'dim_9')].sort()).toEqual(['dim_7', 'dim_9']);
    expect([...cotasComTextoOculto(null, 'dim_9')]).toEqual(['dim_9']);
  });
});

describe('chaveValorEditando (edição de valor que ficou para trás não suprime o texto)', () => {
  it('sem edição: null', () => {
    expect(chaveValorEditando(null, ['dimension:d1:a'])).toBeNull();
  });

  it('edição de uma cota ainda mostrada: a chave dela', () => {
    expect(chaveValorEditando('dimension:d1:a', ['wall:w1:a', 'dimension:d1:a'])).toBe('dimension:d1:a');
  });

  it('cota que saiu da lista (seleção mudou): null, o texto volta', () => {
    expect(chaveValorEditando('dimension:d1:a', ['dimension:d2:a'])).toBeNull();
    expect(chaveValorEditando('dimension:d1:a', [])).toBeNull();
  });
});
