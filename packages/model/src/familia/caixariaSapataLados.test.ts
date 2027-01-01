import { describe, expect, it } from 'vitest';
import { alterarEstruturaCaixaria, criarFamiliaCaixaria, type Familia } from './index.ts';
import { removerPecaCaixaria } from './caixariaRemocao.ts';
import { HistoricoFamilia } from './historico.ts';

/* Sapata por lados (ficha M-C2b). Valores LITERAIS, conferidos à mão: família L 800, P 560, esp 18; rodape sapata, altura 100, recuo 50. */

const comLados = (lados: string[]): Familia => {
  const f = criarFamiliaCaixaria();
  expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, recuo: 50, sapataLados: lados as never } })).toBeNull();
  return f;
};

const idsSapata = (f: Familia): string[] => f.pecas.filter((p) => p.id.startsWith('cx_sapata')).map((p) => p.id);

describe('sapata por lados (modelo)', () => {
  it('lados frente e esquerda: exatamente cx_sapata_frente e cx_sapata_esq; nenhuma fundo, dir nem cx_sapata', () => {
    const f = comLados(['frente', 'esquerda']);
    expect(idsSapata(f)).toEqual(['cx_sapata_frente', 'cx_sapata_esq']);
    expect(f.pecas.some((p) => p.id === 'cx_sapata_fundo')).toBe(false);
    expect(f.pecas.some((p) => p.id === 'cx_sapata_dir')).toBe(false);
    expect(f.pecas.some((p) => p.id === 'cx_sapata')).toBe(false);
  });

  it('todos os quatro lados: quatro peças, papel rodape e material corpo', () => {
    const f = comLados(['frente', 'fundo', 'esquerda', 'direita']);
    const pecas = f.pecas.filter((p) => p.id.startsWith('cx_sapata'));
    expect(pecas.map((p) => p.id)).toEqual(['cx_sapata_frente', 'cx_sapata_fundo', 'cx_sapata_esq', 'cx_sapata_dir']);
    expect(pecas.every((p) => p.papel === 'rodape' && p.material === 'corpo' && p.espessura === 'esp')).toBe(true);
    // Frente e fundo vão de ponta a ponta e levam fita nas pontas; esquerda e direita ficam entre eles, sem fita.
    expect(pecas.map((p) => Object.keys(p.fita ?? {}).sort().join(''))).toEqual(['lo', 'lo', '', '']);
  });

  it('erro sem lados: [] recusado com a mensagem, e a família não muda', () => {
    const f = comLados(['frente']);
    const antes = JSON.stringify(f.caixaria);
    expect(alterarEstruturaCaixaria(f, { rodape: { sapataLados: [] } })).toBe('escolha pelo menos um lado da sapata');
    expect(JSON.stringify(f.caixaria)).toBe(antes);
  });

  it('erro de lado fora do conjunto: [topo] recusado, família não muda', () => {
    const f = comLados(['frente']);
    const antes = JSON.stringify(f.caixaria);
    expect(alterarEstruturaCaixaria(f, { rodape: { sapataLados: ['topo' as never] } })).toBe('lado da sapata inválido');
    expect(JSON.stringify(f.caixaria)).toBe(antes);
  });

  it('erro de lado repetido: [frente, frente] recusado, família não muda', () => {
    const f = comLados(['frente']);
    const antes = JSON.stringify(f.caixaria);
    expect(alterarEstruturaCaixaria(f, { rodape: { sapataLados: ['frente', 'frente'] } })).toBe('lado da sapata repetido');
    expect(JSON.stringify(f.caixaria)).toBe(antes);
  });

  it('sapata antiga (sem sapataLados, sentido largura): continua uma peça cx_sapata de comprimento L', () => {
    const f = criarFamiliaCaixaria();
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, recuo: 50, sapataSentido: 'largura' } })).toBeNull();
    const pecas = f.pecas.filter((p) => p.id.startsWith('cx_sapata'));
    expect(pecas.map((p) => p.id)).toEqual(['cx_sapata']);
    expect(pecas[0]!.eixo).toBe('y');
    expect(pecas[0]!.origem).toEqual(['0', '50', '0']);
    expect(pecas[0]!.tamanho).toEqual(['L', '100']);
  });

  it('remover uma peça por lados tira a sapata inteira e o rodapé volta a nenhum', () => {
    const f = comLados(['frente', 'fundo']);
    expect(removerPecaCaixaria(f, 'cx_sapata_frente')).toBeNull();
    expect(f.caixaria!.rodape.tipo).toBe('nenhum');
    expect(idsSapata(f)).toEqual([]);
  });

  it('uma alteração de lados é um só passo de desfazer', () => {
    const f = criarFamiliaCaixaria();
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, recuo: 50 } })).toBeNull();
    const h = new HistoricoFamilia(f);
    h.exec('Alterar sapata', (d) => {
      alterarEstruturaCaixaria(d as Familia, { rodape: { sapataLados: ['frente', 'esquerda'] } });
    });
    expect(h.rotuloDesfazer).toBe('Alterar sapata');
    expect(idsSapata(h.atual as Familia)).toEqual(['cx_sapata_frente', 'cx_sapata_esq']);
    expect(h.desfazer()).toBe(true);
    expect(h.podeDesfazer).toBe(false);
    expect(idsSapata(h.atual as Familia)).toEqual(['cx_sapata']);
  });
});
