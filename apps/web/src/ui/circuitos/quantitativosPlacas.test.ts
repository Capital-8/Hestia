import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { quantitativosIncendio, quantitativosIncendioTexto } from './quantitativosIncendio.ts';

function cena(): Project {
  const p = createEmptyProject('placas');
  const f = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  p.componentFamilies = { [f.id]: f };
  const c = (id: string, order: number, values: Component['values'] = {}): Component => ({
    id, kind: 'component', familyId: f.id, typeId: 'p300', levelId: p.levels[0]!.id,
    order, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, values: { conteudo: 'saida_direita', ...values },
  });
  p.elements.p1 = c('p1', 1);
  p.elements.p2 = c('p2', 2);
  p.elements.p3 = c('p3', 3, { tecnologia: 'iluminada' });
  return p;
}

describe('quantitativo de incêndio: placas por combinação', () => {
  it('agrupa por conteúdo + tecnologia + face + seta + tamanho, numerado como a legenda', () => {
    const linhas = quantitativosIncendio(cena());
    expect(linhas).toHaveLength(2);
    expect(linhas.map((l) => [l.numero, l.quantidade])).toEqual([[1, 2], [2, 1]]);
    expect(linhas[0]!.rotulo).toBe('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    expect(linhas[1]!.rotulo).toBe('SAÍDA → · Iluminada · Simples · 300 × 150 mm');
    expect(linhas[0]!.chave).toBe('saida_direita|fotoluminescente|simples|direita|300x150');
  });

  it('o texto mostra a quantidade, o número da legenda e a combinação; o total soma as placas', () => {
    const texto = quantitativosIncendioTexto(quantitativosIncendio(cena()));
    expect(texto.split('\n')).toEqual([
      '2 × 1. SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm',
      '1 × 2. SAÍDA → · Iluminada · Simples · 300 × 150 mm',
      'Total de peças: 3',
    ]);
  });
});
