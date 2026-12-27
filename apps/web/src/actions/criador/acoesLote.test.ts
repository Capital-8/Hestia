import { describe, expect, it } from 'vitest';
import { bancada } from './apoioTeste.ts';

const caixa = (i: number) => ({ id: `c${i}`, material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [100, 80, 20] }, posicao: [0, 0, i * 30] });

async function livre() {
  const b = bancada();
  await b.chamar('criador.criar', { tipo: 'livre', nome: 'Peça', largura: 600, altura: 600, profundidade: 600 });
  return b;
}

describe('criador.lote', () => {
  it('cria, troca, remove e pinta numa chamada', async () => {
    const b = await livre();
    const r = await b.chamar('criador.lote', { corpos: [caixa(0), caixa(1), { id: 'almofada', tamanho: [400, 400, 100], posicao: [0, 0, 200] }] });
    expect(r).toMatchObject({ criados: 3, corpos: 3 });
    const r2 = await b.chamar('criador.lote', {
      remover: ['c0'],
      corpos: [{ ...caixa(1), forma: { tipo: 'cilindro', diametro: 40, altura: 100 } }],
      materiais: [{ corpo: 'almofada', material: 'comp_tecido_linho' }],
    });
    expect(r2).toMatchObject({ criados: 0, trocados: 1, removidos: 1, pintados: 1, corpos: 2 });
    expect(b.familia().corpos!.find((c) => c.id === 'almofada')!.material).toBe('comp_tecido_linho');
  });

  it('é atômico e diz quais corpos falharam', async () => {
    const b = await livre();
    await b.chamar('criador.lote', { corpos: [caixa(0)] });
    const antes = JSON.stringify(b.familia());
    await expect(
      b.chamar('criador.lote', {
        remover: ['c0'],
        corpos: [caixa(1), { id: 'ruim', forma: { tipo: 'caixa', tamanho: [0, 10, 10] }, posicao: [0, 0, 0] }, { ...caixa(2), material: 'nao_ha' }, caixa(1), { id: 'x', formato: 1 }],
      }),
    ).rejects.toThrow(/4 erro\(s\).*corpos\[1\] "ruim".*corpos\[2\] "c2".*material inexistente.*corpos\[3\] "c1": id repetido.*corpos\[4\] "x".*formato/);
    expect(JSON.stringify(b.familia())).toBe(antes);
  });

  it('um encaixe pode citar item anterior do mesmo lote', async () => {
    const b = await livre();
    await b.chamar('criador.lote', { corpos: [caixa(0), { id: 'em_cima', forma: { tipo: 'cilindro', diametro: 40, altura: 50 }, encaixe: { ref: 'c0', x: 'centro', y: 'centro', z: 'depois' } }] });
    expect(b.familia().corpos).toHaveLength(2);
  });
});
