import { describe, expect, it } from 'vitest';
import type { PenKey } from '@hestia/model';
import { casarDxf } from './casar.ts';
import type { LinhaDxf } from './lerArquivos.ts';

/** A largura da sonda é o nome: 1 = contorno, 2 = camada. */
const chave = (w: number): PenKey | null => (w === 1 ? 'wall.cut' : w === 2 ? 'wall.view' : null);
const traco = (mm: number, largura: number, x = 0): LinhaDxf => ({ mm, largura, daCamada: false, pontos: [{ x, y: 0 }, { x: x + 100, y: 0 }] });

describe('casar traços com as linhas da tabela', () => {
  it('arestas coincidentes (camada sobre contorno) não se trocam, em qualquer ordem de leitura de outros traços', () => {
    const r = casarDxf([traco(0, 2), traco(0, 1), traco(0, 1, 500)], [traco(0.5, 0, 500), traco(0.18, 0), traco(0.5, 0)], chave);
    expect(r.semNome).toBe(0);
    expect(r.medidas).toEqual(expect.arrayContaining([{ key: 'wall.view', mm: 0.18 }, { key: 'wall.cut', mm: 0.5 }]));
    expect(r.medidas).toHaveLength(3);
  });

  it('aceita o arredondamento das coordenadas do arquivo', () => {
    const r = casarDxf([traco(0, 1, 10.0049999)], [traco(0.5, 0, 10.0050001)], chave);
    expect(r.medidas).toEqual([{ key: 'wall.cut', mm: 0.5 }]);
  });

  it('sem saber qual dos traços coincidentes sobrou, não chuta: conta como sem nome', () => {
    const r = casarDxf([traco(0, 2), traco(0, 1)], [traco(0.5, 0)], chave);
    expect(r).toEqual({ medidas: [], semNome: 1 });
  });

  it('um traço de 0,50 por cima de parte da linha do terreno não vai para o terreno', () => {
    // 2 = terreno (linha comprida), 1 = contorno cortado que passa por cima de um trecho dela.
    const sonda = [traco(0, 2), { ...traco(0, 1), pontos: [{ x: 20, y: 0 }, { x: 60, y: 0 }] }];
    const r = casarDxf(sonda, [traco(0.25, 0), { ...traco(0.5, 0), pontos: [{ x: 20, y: 0 }, { x: 60, y: 0 }] }], chave);
    expect(r.medidas).toEqual([{ key: 'wall.view', mm: 0.25 }, { key: 'wall.cut', mm: 0.5 }]);
  });

  it('pena de fato errada no arquivo continua atribuída à sua linha, para ser acusada', () => {
    const r = casarDxf([traco(0, 2)], [traco(0.5, 0)], chave);
    expect(r).toEqual({ medidas: [{ key: 'wall.view', mm: 0.5 }], semNome: 0 });
  });
});
