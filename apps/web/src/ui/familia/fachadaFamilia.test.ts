import {
  criarFamiliaCaixaria,
  desenharPortaNaFachada,
  dividirVaoEmIguais,
  sincronizarCaixaria,
  type Familia,
} from '@hestia/model';
import type { CliqueVao3D } from '@hestia/render';
import { beforeEach, describe, expect, it } from 'vitest';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import { temFrentesNaFamilia, tratarCliquePortaGavetas } from './frente3dTipo.ts';

const estado = () => useFamilia.getState();

function duasColunas(): Familia {
  const f = criarFamiliaCaixaria();
  expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
  return f;
}

const clique = (vaoId: string): CliqueVao3D => ({
  vaoId, posicaoNormalizada: 0.5, medidaInicioMm: 0, medidaFimMm: 0, eixo: 'z', clientX: 0, clientY: 0, ladoHorizontal: 'esquerda',
});

beforeEach(() => {
  estado().novaFamilia(duasColunas());
  estado().set({ modo3d: 'fachada_porta', qtdGavetas: 2, folhasDesenho: 1 });
});

describe('fachada no editor: um passo de desfazer e gaveta por espaço intacta', () => {
  it('desenhar a porta grava num único passo de desfazer, sem ativar o modo "frentes" dos botões Porta e Gavetas', () => {
    const erro = executarPeca('Desenhar porta', (f) => {
      const r = desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 720 }, { folhas: 2 }, { L: 800, A: 720, esp: 18 });
      if (r.erro === null) sincronizarCaixaria(f);
      return r.erro;
    });
    expect(erro).toBeNull();
    expect(estado().familia().caixaria!.frentes!.origem).toBe('fachada');
    expect(temFrentesNaFamilia(estado().familia())).toBe(false);
    expect(estado().familia().pecas.filter((p) => p.id.startsWith('cx_frente_'))).toHaveLength(2);
    estado().desfazer();
    expect(estado().familia().caixaria!.frentes).toBeUndefined();
    expect(estado().familia().pecas.filter((p) => p.id.startsWith('cx_frente_'))).toHaveLength(0);
  });

  it('com a fachada desenhada, a ferramenta Gavetas continua gerando a gaveta completa (caixa e corrediça) no espaço', () => {
    executarPeca('Desenhar porta', (f) => {
      const r = desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 391, z0: 0, z1: 720 }, {}, { L: 800, A: 720, esp: 18 });
      if (r.erro === null) sincronizarCaixaria(f);
      return r.erro;
    });
    const direita = estado().familia().caixaria!.raiz.filhos![1]!.id;
    tratarCliquePortaGavetas(clique(direita), {}, 'gavetas');
    const f = estado().familia();
    expect(f.caixaria!.raiz.filhos![1]!.preenchimento).toMatchObject({ tipo: 'gavetas', quantidade: 2 });
    expect(f.pecas.some((p) => p.papel === 'frente_gaveta')).toBe(true);
    expect(f.pecas.some((p) => p.id.startsWith('cx_gav_tras_'))).toBe(true);
    expect(f.ferragens.some((fer) => /corrediça/i.test(fer.nome))).toBe(true);
  });
});
