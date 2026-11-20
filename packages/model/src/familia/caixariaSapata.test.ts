import { describe, expect, it } from 'vitest';
import { alterarEstruturaCaixaria, criarFamiliaCaixaria, type Familia } from './index.ts';
import { removerPecaCaixaria } from './caixariaRemocao.ts';

/* Sapata de MDF em peça única (ficha M-C2b). Valores LITERAIS, conferidos à mão em família 800 x 720 x 560, esp 18. */

const comRodape = (rodape: Record<string, unknown>): Familia => {
  const f = criarFamiliaCaixaria();
  expect(alterarEstruturaCaixaria(f, { rodape: rodape as never })).toBeNull();
  return f;
};

describe('sapata de MDF em peça única (modelo)', () => {
  it('sapata com altura 100 e recuo padrão 50: uma peça cx_sapata, sem pés nem cx_rodape', () => {
    const f = comRodape({ tipo: 'sapata', altura: 100 });
    const sapatas = f.pecas.filter((p) => p.id === 'cx_sapata');
    expect(sapatas).toHaveLength(1);
    expect(sapatas[0]!.papel).toBe('rodape');
    expect(sapatas[0]!.material).toBe('corpo');
    expect(f.pecas.some((p) => p.id.startsWith('cx_pe_'))).toBe(false);
    expect(f.pecas.some((p) => p.id === 'cx_rodape')).toBe(false);
    expect(f.ferragens.some((g) => g.id.startsWith('cx_fer_'))).toBe(false);
  });

  it('sentido padrão é largura: eixo y, comprimento L, origem (0, recuo, 0)', () => {
    const p = comRodape({ tipo: 'sapata', altura: 100 }).pecas.find((q) => q.id === 'cx_sapata')!;
    expect(p.eixo).toBe('y');
    expect(p.origem).toEqual(['0', '50', '0']);
    expect(p.tamanho).toEqual(['L', '100']);
    expect(p.espessura).toBe('esp');
  });

  it('sentido profundidade: eixo x, comprimento P - recuo, origem ((L - esp) / 2, recuo, 0)', () => {
    const p = comRodape({ tipo: 'sapata', altura: 100, sapataSentido: 'profundidade' }).pecas.find((q) => q.id === 'cx_sapata')!;
    expect(p.eixo).toBe('x');
    expect(p.origem).toEqual(['(L - esp) / 2', '50', '0']);
    expect(p.tamanho).toEqual(['P - 50', '100']);
  });

  it('sapata com altura zero não gera peça', () => {
    const f = comRodape({ tipo: 'sapata', altura: 0 });
    expect(f.pecas.some((p) => p.id === 'cx_sapata')).toBe(false);
  });

  it('remover cx_sapata volta o rodapé para nenhum', () => {
    const f = comRodape({ tipo: 'sapata', altura: 100 });
    expect(removerPecaCaixaria(f, 'cx_sapata')).toBeNull();
    expect(f.caixaria!.rodape.tipo).toBe('nenhum');
    expect(f.pecas.some((p) => p.id === 'cx_sapata')).toBe(false);
  });
});

describe('validação da sapata', () => {
  it('sentido inválido: erro e a família não muda', () => {
    const f = comRodape({ tipo: 'sapata', altura: 100 });
    const antes = JSON.stringify(f.caixaria);
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, sapataSentido: 'x' as never } })).toBe('sentido da sapata inválido');
    expect(JSON.stringify(f.caixaria)).toBe(antes);
  });

  it('tipo de rodape desconhecido continua recusado', () => {
    const f = criarFamiliaCaixaria();
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'x' as never, altura: 10 } })).toBe('tipo de rodapé inválido: “x”');
  });
});
