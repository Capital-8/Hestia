import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, definirMedidaFinal, desfecharFamilia, fecharFamilia, painelDeFechamento, painelDeFechamentoComo, type LadoFechamento } from './index.ts';

const lados = (...xs: string[]): LadoFechamento[] => xs as LadoFechamento[];
const fechs = (f: { pecas: { id: string }[] }): string[] => f.pecas.map((p) => p.id).filter((id) => id.startsWith('fech_'));

describe('painelDeFechamento (E1)', () => {
  it('topo: origem z = A − esp, tamanho [L, P], eixo z', () => {
    expect(painelDeFechamento('topo', 800, 720, 560, 18)).toEqual({ origem: ['0', '0', '702'], tamanho: ['800', '560'], eixo: 'z' });
  });

  it('direita: origem x = L − esp, tamanho [P, A], eixo x', () => {
    expect(painelDeFechamento('direita', 800, 720, 560, 18)).toEqual({ origem: ['782', '0', '0'], tamanho: ['560', '720'], eixo: 'x' });
  });

  it('esquerda e rodapé: face externa em 0', () => {
    expect(painelDeFechamento('esquerda', 800, 720, 560, 18)).toEqual({ origem: ['0', '0', '0'], tamanho: ['560', '720'], eixo: 'x' });
    expect(painelDeFechamento('rodape', 800, 720, 560, 18)).toEqual({ origem: ['0', '0', '0'], tamanho: ['800', '560'], eixo: 'z' });
  });

  it('painelDeFechamentoComo devolve a peça completa do painel', () => {
    const p = painelDeFechamentoComo('fech_topo', 'topo', { L: 800, A: 720, P: 560, esp: 18 });
    expect(p).toEqual({
      id: 'fech_topo', nome: 'Fechamento topo', papel: 'painel', eixo: 'z',
      origem: ['0', '0', '702'], tamanho: ['800', '560'], espessura: 'esp', material: 'corpo',
    });
  });
});

describe('fecharFamilia / desfecharFamilia (E1)', () => {
  it('acrescenta fech_topo e fech_esquerda sem mexer nas demais peças', () => {
    const f = criarFamiliaCaixaria();
    const antes = JSON.stringify(f.pecas);
    expect(fecharFamilia(f, lados('topo', 'esquerda'))).toBeNull();
    expect(fechs(f)).toEqual(['fech_topo', 'fech_esquerda']);
    expect(JSON.stringify(f.pecas.filter((p) => !p.id.startsWith('fech_')))).toBe(antes);
  });

  it('repetir não duplica', () => {
    const f = criarFamiliaCaixaria();
    expect(fecharFamilia(f, lados('topo', 'esquerda'))).toBeNull();
    expect(fecharFamilia(f, lados('topo'))).toBeNull();
    expect(fechs(f).filter((id) => id === 'fech_topo')).toHaveLength(1);
    expect(fechs(f)).toEqual(['fech_esquerda', 'fech_topo']);
  });

  it('recusa lados vazios, inválidos e repetidos', () => {
    const f = criarFamiliaCaixaria();
    const antes = JSON.stringify(f);
    expect(fecharFamilia(f, [])).toBe('escolha pelo menos um lado');
    expect(fecharFamilia(f, lados('frente'))).toBe('lado de fechamento inválido');
    expect(fecharFamilia(f, lados('topo', 'topo'))).toBe('lado de fechamento repetido');
    expect(JSON.stringify(f)).toBe(antes);
  });

  it('desfecharFamilia remove só o lado indicado', () => {
    const f = criarFamiliaCaixaria();
    fecharFamilia(f, lados('topo', 'esquerda'));
    expect(desfecharFamilia(f, lados('topo'))).toBeNull();
    expect(fechs(f)).toEqual(['fech_esquerda']);
  });

  it('com medida final L=1200, a direita usa 1182 e o comando não muda a caixaria', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    const caixariaAntes = JSON.stringify(f.caixaria);
    expect(fecharFamilia(f, lados('direita'))).toBeNull();
    const direita = f.pecas.find((p) => p.id === 'fech_direita');
    expect(direita?.origem).toEqual(['1182', '0', '0']);
    expect(JSON.stringify(f.caixaria)).toBe(caixariaAntes);
  });
});
