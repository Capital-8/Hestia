import { describe, expect, it } from 'vitest';
import { proporFluxo } from './fluxoPropor.ts';
import { renderFluxogramaSvg } from './fluxoSvg.ts';

const estrutura = (svg: string): string[] => {
  const out: string[] = [];
  for (const m of svg.matchAll(/<(?:g|path|rect|text|circle)\b[^>]*>/g)) {
    const tag = m[0]
      .replace(/\sd="[^"]*"/g, '')
      .replace(/\s(?:x|y|cx|cy|width|height|r)="[^"]*"/g, '');
    out.push(tag);
  }
  return out;
};

describe('desenho do fluxograma (SVG puro)', () => {
  it('desenha nós por setor, terminais, setas de acesso e entrada em casa térrea', () => {
    const proposta = proporFluxo({ quartos: 2, banheiros: 1, lavanderia: true, lavabo: true }, 'pt');
    const svg = renderFluxogramaSvg(proposta);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('data-fluxograma="casa"');
    expect(svg).toContain('data-conflitos="0"');
    expect(svg).not.toContain('<image');
    expect(svg).not.toContain('base64');
    expect(svg).toContain('>Fluxograma proposto<');
    expect(svg).toContain('<g class="fluxo-entrada" data-entrada="sala">');
    expect(svg).toContain('>Entrada<');

    const nos = [...svg.matchAll(/<g class="([^"]*fluxo-no[^"]*)" data-no="([^"]+)" data-setor="([^"]+)"/g)].map((m) => ({
      classes: m[1]!.split(/\s+/),
      id: m[2]!,
      setor: m[3]!,
    }));
    expect(nos.map((n) => n.id)).toEqual(proposta.grafo.ambientes.map((a) => a.id));
    expect(nos.find((n) => n.id === 'sala')?.setor).toBe('social');
    expect(nos.find((n) => n.id === 'quarto_1')?.setor).toBe('intimo');
    expect(nos.find((n) => n.id === 'servico')?.setor).toBe('servico');
    expect(nos.find((n) => n.id === 'lavabo')?.classes).toContain('fluxo-terminal');
    expect(nos.find((n) => n.id === 'circulacao')?.classes).not.toContain('fluxo-terminal');

    const arestas = [...svg.matchAll(/<path class="([^"]*fluxo-aresta[^"]*)" data-aresta="([^"]+)" data-nivel="([^"]+)"[^>]*marker-end="([^"]+)"/g)].map((m) => ({
      classe: m[1],
      aresta: m[2],
      nivel: m[3],
      marcador: m[4],
    }));
    expect(arestas.length).toBeGreaterThan(0);
    expect(arestas.some((a) => a.aresta === 'sala-circulacao' && a.marcador === 'url(#fluxo-seta)')).toBe(true);
    expect(arestas.every((a) => a.marcador === 'url(#fluxo-seta)')).toBe(true);

    // Estrutura estável (sem pixels): mesma proposta e mesmos rótulos geram a mesma árvore de elementos.
    expect(estrutura(svg)).toEqual(estrutura(renderFluxogramaSvg(proposta)));
    expect(svg).toBe(renderFluxogramaSvg(proposta));
  });

  it('separa os pavimentos do sobrado e mostra a escada', () => {
    const proposta = proporFluxo({ quartosSuperior: 4, suites: 4, banheirosSuperior: 4 }, 'pt');
    const svg = renderFluxogramaSvg(proposta);
    expect(svg).toContain('data-fluxograma="sobrado"');
    expect(svg).toContain('>Térreo<');
    expect(svg).toContain('>Pavimento superior<');
    expect(svg).toContain('data-aresta="circulacao_ter-circulacao_sup"');
    expect(svg).toContain('data-no="sup_q1"');
    expect(svg).toContain('data-no="sup_banho_4"');
  });

  it('destaca conflito em vermelho no nó e na aresta', () => {
    const proposta = proporFluxo(
      {
        ambientes: [
          { id: 'h', nome: 'Circulação', uso: 'circulacao', pavimentoId: 'terreo' },
          { id: 'c', nome: 'Closet', uso: 'closet', pavimentoId: 'terreo' },
          { id: 'q', nome: 'Quarto', uso: 'quarto', pavimentoId: 'terreo' },
        ],
        ligacoes: [
          { a: 'h', b: 'c' },
          { a: 'c', b: 'q' },
        ],
      },
      'pt',
    );
    const svg = renderFluxogramaSvg(proposta);
    expect(svg).toContain('data-conflitos="1"');
    expect(svg).toContain('>Conflito: 1<');
    expect(svg).toContain('fluxo-aresta-conflito');
    expect(svg).toContain('marker-end="url(#fluxo-seta-conflito)"');
    expect(svg).toContain('data-no="q" data-setor="intimo" data-uso="quarto" data-conflito="true"');
    expect(svg).not.toContain('data-no="h" data-setor="social" data-uso="circulacao" data-conflito="true"');
    expect(svg).toContain('.fluxo-no.fluxo-conflito rect{fill:var(--sheet,#ffffff);stroke:var(--danger,#d13438)');
  });
});
