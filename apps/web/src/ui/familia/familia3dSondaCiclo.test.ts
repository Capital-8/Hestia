import { resolverFamilia } from '@hestia/engine';
import { FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { tratarSonda3D } from './familia3dSonda.ts';
import { useFamilia } from './familiaStore.ts';

const clone = (): Familia => structuredClone(FAMILIA_ARMARIO);
const estado = () => useFamilia.getState();
const semTexto = (): string => '';

beforeEach(() => {
  estado().novaFamilia(clone());
  estado().ocultar();
  estado().set({ modo3d: 'selecionar', alvoSelecao: 'peca' });
});

describe('clique em ciclo no 3D', () => {
  it('guarda todas as peças sobrepostas e o Tab pega a escondida atrás', () => {
    const f = clone();
    const res = resolverFamilia(f);
    const indice = (id: string): number => res.pecas.findIndex((p) => p.id === id);
    tratarSonda3D(
      {
        indicePeca: indice('latE'),
        distanciaPeca: 0.1,
        indicesPeca: [indice('latE'), indice('latD'), indice('base')],
        espaco: null,
        fachada: null,
        somar: false,
        alt: false,
        clientX: 0,
        clientY: 0,
      },
      res.pecas,
      res.env,
      (id) => estado().selecionarPeca(id),
      semTexto,
    );
    expect(estado().sel).toBe('latE');
    expect(estado().candidatosClique).toEqual(['latE', 'latD', 'base']);
    estado().ciclarPecaSobClique();
    expect(estado().sel).toBe('latD');
  });

  it('com Shift, o clique soma a peça e mantém a pilha do Tab', () => {
    const res = resolverFamilia(clone());
    const indice = (id: string): number => res.pecas.findIndex((p) => p.id === id);
    estado().selecionarPeca('base');
    tratarSonda3D(
      {
        indicePeca: indice('latE'),
        distanciaPeca: 0.1,
        indicesPeca: [indice('latE'), indice('base')],
        espaco: null,
        fachada: null,
        somar: true,
        alt: false,
        clientX: 0,
        clientY: 0,
      },
      res.pecas,
      res.env,
      (id, somar = false) => estado().selecionarPeca(id, somar),
      semTexto,
    );
    expect(estado().pecasSel).toEqual(['base', 'latE']);
    expect(estado().candidatosClique).toEqual(['latE', 'base']);
  });
});
