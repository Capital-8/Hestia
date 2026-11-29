import { describe, expect, it } from 'vitest';
import {
  compilarCaixaria,
  criarFamiliaCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  normalizarPreenchimentosDivididos,
  preencherVao,
  sincronizarCaixaria,
} from './index.ts';
import { tentar } from './expressao.ts';
import type { Familia, Peca } from './tipos.ts';

/* Família padrão: esp=18, L=800, A=720, P=560, base_topo, fundo encaixado. */
const ENV = { L: 800, A: 720, P: 560, esp: 18, i: 1, n: 3 };

function num(expr: string): number {
  const r = tentar(expr, ENV);
  if (!r.ok) throw new Error(`fórmula inválida: ${expr}`);
  return Number(r.valor);
}

/** Intervalo [x0, x1] em mm que a peça ocupa no eixo X (eixo 'x' = chapa em pé: ocupa só a espessura). */
function intervaloX(p: Peca): [number, number] {
  const x0 = num(p.origem[0]);
  return p.eixo === 'x' ? [x0, x0 + num(p.espessura)] : [x0, x0 + num(p.tamanho[0])];
}

/** Conta frentes de gaveta contando o `repetir` (gavetas uniformes são uma peça com repetir = quantidade). */
function frentes(f: Familia): number {
  return f.pecas.filter((p) => p.papel === 'frente_gaveta').reduce((n, p) => n + (p.repetir === undefined ? 1 : num(p.repetir)), 0);
}

function famGavetasDivididas(): Familia {
  const f = criarFamiliaCaixaria();
  expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' })).toBeNull();
  expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
  return f;
}

describe('dividir vão com preenchimento (A3)', () => {
  it('(a) gavetas vão para cada filho e o pai fica sem preenchimento', () => {
    const f = famGavetasDivididas();
    const raiz = f.caixaria!.raiz;
    expect(raiz.preenchimento).toBeUndefined();
    expect(raiz.filhos).toHaveLength(2);
    for (const filho of raiz.filhos!) {
      expect(filho.preenchimento).toEqual({ tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' });
    }
  });

  it('(b) divisória em x = 391 a 409 mm', () => {
    // luz útil 800 - 2*18 = 764; metade 764 - 18 = 746 -> 373 de cada lado; 18 + 373 = 391; +18 = 409
    const f = famGavetasDivididas();
    const div = f.pecas.filter((p) => p.id.startsWith('cx_div_'));
    expect(div).toHaveLength(1);
    expect(intervaloX(div[0]!)).toEqual([391, 409]);
  });

  it('(c) nenhuma gaveta atravessa a divisória, com folga de 3 mm', () => {
    const f = famGavetasDivididas();
    const [vE, vD] = f.caixaria!.raiz.filhos!;
    const pecasDe = (id: string) => f.pecas.filter((p) => p.id.startsWith('cx_gav_') && p.grupo === id);
    expect(pecasDe(vE!.id).length).toBeGreaterThan(0);
    // frente esquerda sobreposta: x1 = 391 + (18/2 - 3/2) = 398,5; direita: x0 = 409 - 7,5 = 401,5
    for (const p of pecasDe(vE!.id)) expect(intervaloX(p)[1]).toBeLessThanOrEqual(398.5);
    for (const p of pecasDe(vD!.id)) expect(intervaloX(p)[0]).toBeGreaterThanOrEqual(401.5);
  });

  it('(d) 6 frentes; valores literais de cada peça de gaveta do lado esquerdo e direito', () => {
    const f = famGavetasDivididas();
    expect(frentes(f)).toBe(6);
    const [vE, vD] = f.caixaria!.raiz.filhos!;
    const x = (g: string, parte: string) => intervaloX(f.pecas.find((p) => p.id === `cx_gav_${parte}_${g}`)!);
    // Esquerdo (luz 18..391 = 373): laterais 18+13=31..49 e 391-13-18=360..378; traseira/fundo 49..360 (373 - 2*(18+13) = 311)
    expect(x(vE!.id, 'latE')).toEqual([31, 49]);
    expect(x(vE!.id, 'latD')).toEqual([360, 378]);
    expect(x(vE!.id, 'tras')).toEqual([49, 360]);
    expect(x(vE!.id, 'fundo')).toEqual([49, 360]);
    // Frente esquerda: 18 - (18 - 3) = 3 até 398,5 -> 395,5 de largura (maior que os 391 do aceite do documento)
    expect(x(vE!.id, 'frente')).toEqual([3, 398.5]);
    // Direito (luz 409..782): laterais 422..440 e 751..769; traseira 440..751; frente 401,5..(782 + 15 = 797)
    expect(x(vD!.id, 'latE')).toEqual([422, 440]);
    expect(x(vD!.id, 'latD')).toEqual([751, 769]);
    expect(x(vD!.id, 'tras')).toEqual([440, 751]);
    expect(x(vD!.id, 'frente')).toEqual([401.5, 797]);
    // nenhuma peça interna (não frente) passa de 311 mm de largura de painel
    for (const p of f.pecas.filter((q) => q.id.startsWith('cx_gav_') && (q.id.includes('tras') || q.id.includes('fundo')))) {
      expect(num(p.tamanho[0])).toBe(311);
    }
  });

  it('(e) sincronizar duas vezes não muda as peças', () => {
    const f = famGavetasDivididas();
    const antes = JSON.stringify(f.pecas);
    sincronizarCaixaria(f);
    sincronizarCaixaria(f);
    expect(JSON.stringify(f.pecas)).toBe(antes);
  });

  it('(f) família salva antiga (gavetas no pai dividido) é normalizada ao sincronizar', () => {
    const f = criarFamiliaCaixaria();
    f.caixaria!.raiz = {
      id: 'raiz',
      divisao: { eixo: 'x', itens: [{ id: 'd1', modo: 'proporcional', valor: 0.5 }] },
      filhos: [{ id: 'v1' }, { id: 'v2' }],
      preenchimento: { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' },
    };
    sincronizarCaixaria(f);
    expect(f.caixaria!.raiz.preenchimento).toBeUndefined();
    expect(f.caixaria!.raiz.filhos!.map((v) => v.preenchimento?.tipo)).toEqual(['gavetas', 'gavetas']);
    expect(frentes(f)).toBe(6);
    expect(normalizarPreenchimentosDivididos(f.caixaria!)).toBe(false);
  });

  it('(g) porta no pai permanece depois de dividir', () => {
    const f = criarFamiliaCaixaria();
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
    expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
    expect(f.caixaria!.raiz.preenchimento?.tipo).toBe('porta');
    expect(f.pecas.some((p) => p.id.startsWith('cx_porta'))).toBe(true);
  });

  it('(h) item acrescentado copia as gavetas do irmão anterior', () => {
    const f = famGavetasDivididas();
    expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.75)).toBeNull();
    const filhos = f.caixaria!.raiz.filhos!;
    expect(filhos).toHaveLength(3);
    expect(filhos.map((v) => v.preenchimento?.tipo)).toEqual(['gavetas', 'gavetas', 'gavetas']);
    expect(frentes(f)).toBe(9);
  });

  it('rede de segurança: gaveta em vão dividido (sem sincronizar) não compila', () => {
    const f = criarFamiliaCaixaria();
    f.caixaria!.raiz = {
      id: 'raiz',
      divisao: { eixo: 'x', itens: [{ id: 'd1', modo: 'proporcional', valor: 0.5 }] },
      filhos: [{ id: 'v1' }, { id: 'v2' }],
      preenchimento: { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' },
    };
    expect(compilarCaixaria(f).pecas.some((p) => p.id.startsWith('cx_gav_'))).toBe(false);
  });
});
