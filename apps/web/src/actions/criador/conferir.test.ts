import { describe, expect, it } from 'vitest';
import { bancada } from './apoioTeste.ts';

interface Conferencia { aprovado: boolean; avisos: { tipo: string; partes: string[] }[] }

async function movel(largura: number, altura: number, profundidade: number) {
  const b = bancada();
  await b.chamar('criador.criar', { tipo: 'livre', nome: 'Teste', largura, altura, profundidade });
  const caixa = (id: string, tamanho: number[], posicao: number[]) => b.chamar('criador.corpo', { id, forma: { tipo: 'caixa', tamanho }, material: 'comp_carvalho', posicao });
  return { ...b, caixa, conferir: (p: Record<string, unknown> = {}) => b.chamar<Conferencia>('criador.conferir', p) };
}
const dos = (c: Conferencia, tipo: string) => c.avisos.filter((a) => a.tipo === tipo).map((a) => a.partes);

describe('criador.conferir', () => {
  it('aprova peças que só encostam e acusa a solta', async () => {
    const m = await movel(400, 100, 400);
    await m.caixa('base', [400, 400, 50], [0, 0, 0]);
    await m.caixa('tampo', [400, 400, 50], [0, 0, 50]);
    expect((await m.conferir()).avisos).toEqual([]);
    await m.caixa('tampo', [400, 400, 50], [0, 0, 80]);
    const c = await m.conferir();
    expect(dos(c, 'solta')).toHaveLength(1);
    expect(dos(c, 'medida')).toHaveLength(1);
  });

  it('acusa a aleta que atravessa a lâmina, mas não a que termina atrás dela', async () => {
    const m = await movel(400, 120, 100);
    await m.caixa('lamina', [400, 100, 6], [0, 0, 57]);
    await m.caixa('lateral', [6, 100, 120], [0, 0, 0]);
    await m.caixa('aleta', [4, 40, 80], [100, 30, 20]);
    expect(dos(await m.conferir(), 'atravessa')).toEqual([['aleta', 'lamina']]);
    expect(dos(await m.conferir({ intencionais: [['aleta', 'lamina']] }), 'atravessa')).toEqual([]);
    await m.caixa('aleta', [4, 40, 62], [100, 30, 0]);
    expect(dos(await m.conferir(), 'atravessa')).toEqual([]);
  });

  it('acusa o assento apoiado numa faixa do meio e aceita quatro fixações afastadas', async () => {
    const m = await movel(500, 440, 500);
    await m.caixa('base', [300, 300, 20], [100, 100, 0]);
    await m.caixa('prato', [250, 60, 400], [125, 220, 20]);
    await m.caixa('assento', [500, 500, 20], [0, 0, 420]);
    expect(dos(await m.conferir(), 'apoio')).toContainEqual(['assento']);
    await m.chamar('criador.remover', { ids: ['prato'] });
    await m.caixa('base', [360, 360, 20], [70, 70, 0]);
    for (const [i, x, y] of [[1, 90, 90], [2, 370, 90], [3, 90, 370], [4, 370, 370]] as const) await m.caixa(`pe_${i}`, [40, 40, 400], [x, y, 20]);
    expect(dos(await m.conferir(), 'apoio')).toEqual([]);
  });
});

describe('criador.conferir com casca curva', () => {
  // Caso reprovado na cadeira: assento curvo sobre uma placa grossa, tocando só no meio.
  const grade = [100, 200, 300, 400, 500].map((y) => [40, 260, 480].map((x) => [x, y, 420 + ((y - 300) / 200) ** 2 * 70]));

  it('acusa a casca apoiada numa placa e aceita quatro coxins achados pela superfície', async () => {
    const m = await movel(440, 450, 400);
    await m.chamar('criador.corpo', { id: 'concha', forma: { tipo: 'casca', grade, espessura: 12, subdivisao: 0 }, material: 'comp_sage' });
    await m.caixa('placa', [250, 230, 24], [135, 185, 385]);
    expect(dos(await m.conferir(), 'apoio')).toContainEqual(['concha']);
    await m.chamar('criador.remover', { ids: ['placa'] });
    for (const [i, x, y] of [[1, 150, 190], [2, 370, 190], [3, 150, 410], [4, 370, 410]] as const) {
      const r = await m.chamar<{ pontos: number[][] }>('criador.superficie', { ref: 'concha', lado: 'baixo', pontos: [[x, y]] });
      await m.caixa(`coxim_${i}`, [36, 36, 20], [x - 18, y - 18, r.pontos[0]![2]! - 19]);
    }
    expect(dos(await m.conferir(), 'apoio')).toEqual([]);
  });
});

describe('criador.superficie', () => {
  it('devolve a altura de baixo e de cima nos pontos pedidos, e null fora da peça', async () => {
    const m = await movel(400, 100, 400);
    await m.caixa('tampo', [400, 400, 30], [0, 0, 70]);
    const baixo = await m.chamar<{ pontos: (number[] | null)[] }>('criador.superficie', { ref: 'tampo', lado: 'baixo', pontos: [[50, 60], [900, 900]] });
    expect(baixo.pontos).toEqual([[50, 60, 70], null]);
    const frente = await m.chamar<{ pontos: (number[] | null)[] }>('criador.superficie', { ref: 'tampo', lado: 'frente', pontos: [[50, 80]] });
    expect(frente.pontos).toEqual([[50, 0, 80]]);
  });
});

describe('criador.conferir na caixaria padrão', () => {
  it('não acusa a chapa padrão como material inexistente, nem a frente de gaveta sobreposta como profundidade a mais', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'armario', nome: 'Gaveteiro', largura: 600, altura: 750, profundidade: 450 });
    await b.chamar('criador.preencher', { vaoId: 'raiz', tipo: 'gavetas', quantidade: 3 });
    const c = await b.chamar<Conferencia>('criador.conferir', {});
    expect(dos(c, 'material')).toEqual([]);
    expect(dos(c, 'medida')).toEqual([]);
  });

  it('detecta defeitos em um movel com cerca de 95 corpos em tempo baixo', async () => {
    const m = await movel(2000, 1000, 1000);
    await m.caixa('chassi', [2000, 1000, 20], [0, 0, 0]);
    for (let i = 0; i < 91; i++) {
      const col = i % 13;
      const row = Math.floor(i / 13);
      await m.caixa(`bloco_${i}`, [100, 80, 40], [col * 150 + 10, row * 130 + 10, 20]);
    }
    await m.caixa('peca_solta', [50, 50, 50], [1800, 800, 500]);
    await m.caixa('lamina_corte', [200, 200, 6], [100, 100, 200]);
    await m.caixa('pino_atravessa', [10, 10, 120], [195, 195, 140]);
    const t0 = performance.now();
    const c = await m.conferir();
    const ms = performance.now() - t0;
    expect(dos(c, 'solta').flat()).toContain('peca_solta');
    expect(dos(c, 'atravessa').some((p) => p.includes('pino_atravessa') && p.includes('lamina_corte'))).toBe(true);
    expect(ms).toBeLessThan(10_000);
  });
});
