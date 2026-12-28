import { describe, expect, it } from 'vitest';
import { bancada } from './apoioTeste.ts';
import { GUIA_MOVEL } from './guia.ts';
import { EXEMPLOS_FORMA } from './guiaExemplos.ts';

async function livre() {
  const b = bancada();
  await b.chamar('criador.criar', { tipo: 'livre', nome: 'Amostra', largura: 600, altura: 600, profundidade: 600 });
  return b;
}
const por = (b: Awaited<ReturnType<typeof livre>>, id: string, chamada: object) => b.chamar('criador.corpo', { id, material: 'comp_carvalho', ...chamada });

describe('guia do móvel', () => {
  it('com modelo informado, manda buscar o fabricante antes de criar e não inventar medida sem busca', () => {
    const regra = GUIA_MOVEL.indexOf('REFERÊNCIA PRIMEIRO');
    expect(regra).toBeGreaterThan(-1);
    expect(regra).toBeLessThan(GUIA_MOVEL.indexOf('Ordem: criador.criar'));
    expect(GUIA_MOVEL).toContain('do próprio FABRICANTE');
    expect(GUIA_MOVEL).toMatch(/SEM BUSCA[^\n]*peça ao usuário foto ou ficha/);
    expect(GUIA_MOVEL).toMatch(/Nunca apresente medida de memória/);
  });

  it('manda a IA comparar e refinar sozinha, com critério de parada', () => {
    const ciclo = GUIA_MOVEL.slice(GUIA_MOVEL.indexOf('REFINO POR CONTA PRÓPRIA'), GUIA_MOVEL.indexOf('CRIAR: criador.criar'));
    expect(ciclo).toMatch(/fotografe[\s\S]*compare[\s\S]*corrija[\s\S]*nota de 0 a 10/);
    expect(ciclo).toContain('primeira rodada que não melhorar');
    expect(ciclo).toContain('até 2 rodadas');
    expect(ciclo).toContain('até 3');
  });

  it('ensina a proporção pelas fotos: mesma versão, mapa, conferência, ajuste e quando parar', () => {
    const trecho = GUIA_MOVEL.slice(GUIA_MOVEL.indexOf('PROPORÇÃO PELAS FOTOS'), GUIA_MOVEL.indexOf('LOTE: com mais de 3'));
    expect(trecho).toMatch(/MESMA versão[\s\S]*criador\.mapear[\s\S]*criador\.partes[\s\S]*criador\.ajustarpartes[\s\S]*PARE/);
    expect(trecho).toContain('divergem');
  });

  it.each(EXEMPLOS_FORMA.map((e) => [e.nome, e] as const))('exemplo executa: %s', async (_nome, exemplo) => {
    const b = await livre();
    await por(b, 'amostra', exemplo.chamada);
    const lido = await b.chamar<{ erros: string[]; triangulos: number; partes: { id: string; tamanho: number[] }[] }>('criador.ler', {});
    expect(lido.erros).toEqual([]);
    expect(lido.partes.map((p) => p.id)).toEqual(['amostra']);
    expect(lido.triangulos).toBeGreaterThan(0);
    expect(GUIA_MOVEL).toContain(JSON.stringify(exemplo.chamada));
  });

  it('contorno com furos e grelha têm mesmo aberturas, e o vidro do guia existe', async () => {
    const b = await livre();
    const furado = EXEMPLOS_FORMA.find((e) => e.nome === 'contorno com furos')!;
    await por(b, 'placa', furado.chamada);
    const com = await b.chamar<{ triangulos: number }>('criador.ler', {});
    const { furos: _f, ...forma } = furado.chamada.forma as Record<string, unknown>;
    await por(b, 'placa', { ...furado.chamada, forma });
    expect((await b.chamar<{ triangulos: number }>('criador.ler', {})).triangulos).toBeLessThan(com.triangulos);
    await b.chamar('criador.material', { corpo: 'placa', material: 'comp_vidro_incolor' });
  });

  const redonda = { tipo: 'circulo', diametro: 40 };
  it.each([
    ['cilindro', { tipo: 'cilindro', diametro: 40, altura: 300 }],
    ['torneado', { tipo: 'torneado', pontos: [[20, 0], [20, 300]] }],
    ['secoes', { tipo: 'secoes', secoes: [{ perfil: redonda, posicao: 0 }, { perfil: redonda, posicao: 300 }] }],
    ['contorno', { tipo: 'contorno', pontos: [[0, 0], [40, 0], [40, 40], [0, 40]], comprimento: 300 }],
  ])('"eixo" deita o comprimento no eixo pedido: %s', async (_nome, forma) => {
    for (const [d, eixo] of (['x', 'y', 'z'] as const).entries()) {
      const b = await livre();
      const feito = await por(b, 'x', { forma: { ...forma, eixo }, posicao: [10, 20, 30] });
      const esperado = [40, 40, 40].map((v, i) => (i === d ? 300 : v));
      expect(feito).toMatchObject({ caixa: { canto: [10, 20, 30], tamanho: esperado } });
    }
  });

  it.each([
    ['secoes sem perfil', { tipo: 'secoes', secoes: [{ posicao: 0 }, { posicao: 1 }] }, /perfil/],
    ['secoes fora de ordem', { tipo: 'secoes', secoes: [{ perfil: { tipo: 'circulo', diametro: 80 }, posicao: 100 }, { perfil: { tipo: 'circulo', diametro: 80 }, posicao: 0 }] }, /depois da anterior/],
    ['grelha incompleta', { tipo: 'grelha', padrao: 'furos' }, /contorno, espessura/],
    ['grelha sem passo suficiente', { tipo: 'grelha', contorno: { tipo: 'circulo', diametro: 200 }, espessura: 5, margem: 10, padrao: 'furos', passo: 10, abertura: 20 }, /passo/],
    ['furo fora do contorno', { tipo: 'contorno', pontos: [[0, 0], [100, 0], [100, 100], [0, 100]], comprimento: 10, furos: [{ tipo: 'circulo', centro: [300, 0], diametro: 40 }] }, /sai do contorno/],
    ['raioCanto junto de furos', { tipo: 'contorno', pontos: [[0, 0], [100, 0], [100, 100]], comprimento: 10, raioCanto: 5, furos: [] }, /raioCanto/],
    ['forma inventada', { tipo: 'esfera' }, /secoes, grelha/],
  ])('erro diz o que corrigir: %s', async (_nome, forma, mensagem) => {
    const b = await livre();
    await expect(por(b, 'x', { forma, posicao: [0, 0, 0] })).rejects.toThrow(mensagem);
  });
});
