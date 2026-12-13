import { criarFamiliaCaixaria, dividirVaoEmIguais, FAMILIA_ARMARIO, type Peca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { montarArvorePecas, type NoPecasArvore } from './arvorePecas.ts';

function idsDaArvore(no: NoPecasArvore): string[] {
  return [...no.pecas.map((p) => p.id), ...no.filhos.flatMap(idsDaArvore)];
}

describe('árvore de peças hierárquica', () => {
  it('separa as peças pelos vãos da caixaria e mantém todas as peças na árvore', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const arvore = montarArvorePecas(f);
    expect(arvore.id).toBe(f.id);
    expect(arvore.tipo).toBe('movel');
    expect(arvore.filhos.map((n) => n.id)).toEqual(['v1', 'v2']);
    expect(arvore.filhos.every((n) => n.tipo === 'vao' && n.nivel === 1)).toBe(true);
    const ids = idsDaArvore(arvore).sort();
    expect(ids).toEqual(f.pecas.map((p) => p.id).sort());
    for (const no of arvore.filhos) {
      expect(no.pecas.every((p) => p.grupo === no.id)).toBe(true);
    }
  });

  it('põe grupos que não são vãos (ferragens, pés, área da frente) como nós próprios', () => {
    const f = criarFamiliaCaixaria();
    const base = f.pecas[0]!;
    const extra: Peca = { ...structuredClone(base), id: 'extra_ferragem', nome: 'Extra', grupo: 'ferragens' };
    f.pecas.push(extra);
    const arvore = montarArvorePecas(f);
    const grupo = arvore.filhos.find((n) => n.id === 'ferragens');
    expect(grupo?.tipo).toBe('grupo');
    expect(grupo?.pecas.map((p) => p.id)).toEqual(['extra_ferragem']);
  });

  it('família sem caixaria agrupa pelas peças que têm grupo', () => {
    const arvore = montarArvorePecas(FAMILIA_ARMARIO);
    expect(arvore.filhos.map((n) => n.id).sort()).toEqual(['fundo', 'portas', 'prateleiras', 'tampo']);
    expect(idsDaArvore(arvore).sort()).toEqual(FAMILIA_ARMARIO.pecas.map((p) => p.id).sort());
  });
});
