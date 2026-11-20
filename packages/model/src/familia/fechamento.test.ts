import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, definirMedidaFinal, desfecharFamilia, fecharFamilia, painelDeFechamento, painelDeFechamentoComo, tentar, type LadoFechamento } from './index.ts';

const lados = (...xs: string[]): LadoFechamento[] => xs as LadoFechamento[];
const fechs = (f: { pecas: { id: string }[] }): string[] => f.pecas.map((p) => p.id).filter((id) => id.startsWith('fech_'));

/** Medidas de referência do E2: L 800, A 720, P 560, esp 18. */
const ENV = { L: 800, A: 720, P: 560, esp: 18 };

/** Avalia uma fórmula do fechamento com o avaliador de expressões da família. */
const avalia = (src: string, env: Record<string, number> = ENV): number => {
  const r = tentar(src, env);
  if (!r.ok) throw r.erro;
  return r.valor as number;
};

/** Origem e tamanho avaliados (mm) para um ambiente de medidas. */
const avaliada = (g: { origem: string[]; tamanho: string[] }, env: Record<string, number> = ENV) => ({
  origem: g.origem.map((x) => avalia(x, env)),
  tamanho: g.tamanho.map((x) => avalia(x, env)),
});

describe('painelDeFechamento (E1/E2)', () => {
  it('topo: origem z = A − esp, tamanho [L, P], eixo z', () => {
    const g = painelDeFechamento('topo');
    expect(g.eixo).toBe('z');
    expect(avaliada(g)).toEqual({ origem: [0, 0, 702], tamanho: [800, 560] });
  });

  it('direita: origem x = L − esp, tamanho [P, A], eixo x', () => {
    const g = painelDeFechamento('direita');
    expect(g.eixo).toBe('x');
    expect(avaliada(g)).toEqual({ origem: [782, 0, 0], tamanho: [560, 720] });
  });

  it('esquerda e rodapé: face externa em 0', () => {
    expect(avaliada(painelDeFechamento('esquerda'))).toEqual({ origem: [0, 0, 0], tamanho: [560, 720] });
    expect(painelDeFechamento('esquerda').eixo).toBe('x');
    expect(avaliada(painelDeFechamento('rodape'))).toEqual({ origem: [0, 0, 0], tamanho: [800, 560] });
    expect(painelDeFechamento('rodape').eixo).toBe('z');
  });

  it('painelDeFechamentoComo devolve a peça completa do painel, em fórmulas', () => {
    const p = painelDeFechamentoComo('fech_topo', 'topo');
    expect(p).toEqual({
      id: 'fech_topo', nome: 'Fechamento topo', papel: 'painel', eixo: 'z',
      origem: ['0', '0', 'A - esp'], tamanho: ['L', 'P'], espessura: 'esp', material: 'corpo',
    });
  });
});

describe('fecharFamilia / desfecharFamilia (E1/E2)', () => {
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

  it('com medida final L=1200 sem reaplicar o comando, a direita avalia 1182 e a peça guarda a fórmula', () => {
    const f = criarFamiliaCaixaria();
    const caixariaAntes = JSON.stringify(f.caixaria);
    expect(fecharFamilia(f, lados('direita'))).toBeNull();
    expect(JSON.stringify(f.caixaria)).toBe(caixariaAntes);
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    const direita = f.pecas.find((p) => p.id === 'fech_direita');
    expect(direita?.origem[0]).toBe('L - esp');
    expect(avalia(direita!.origem[0], { ...ENV, L: 1200 })).toBe(1182);
  });
});
