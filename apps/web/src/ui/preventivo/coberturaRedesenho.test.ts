import { beforeEach, describe, expect, it } from 'vitest';
import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaHidranteTeste } from '@hestia/engine';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { mostrarCobertura } from './preventivoAcoes.ts';
import { usePreventivoUi } from './preventivoStore.ts';

/*
 * Mostrar cobertura / Mostrar alcance: ao clicar, as prévias já ficam prontas e o quadro é pedido na mesma chamada;
 * ao desligar, somem e o quadro também é pedido. Nada depende de mexer o mouse.
 */

function cena() {
  const s = casaDeTresComodos({ familias: [familiaHidranteTeste('fam_inc_hidrante_abrigo', 1300)] });
  return comComponentes(s, [
    componenteDeTeste('e1', 'fam_inc_extintor_pqs', 2.5, 3.5),
    componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 7.5, 2),
  ]);
}

function conferirAlternancia(c: 'extintores' | 'hidrantes'): void {
  let pedidos = 0;
  const off = useUi.subscribe((s, p) => { if (s.previewTick !== p.previewTick) pedidos++; });
  try {
    const antes = useUi.getState().previewTick;
    mostrarCobertura(c);
    const ligado = usePreventivoUi.getState();
    expect(ligado.cobertura).toBe(c);
    expect(ligado.previas.length).toBeGreaterThan(0);
    expect(ligado.previasNivel).toBe('lv_0');
    expect(ligado.previasChave).not.toBe('');
    expect(useUi.getState().previewTick).toBeGreaterThan(antes);
    expect(pedidos).toBeGreaterThan(0);

    const tickLigado = useUi.getState().previewTick;
    const pedidosLigado = pedidos;
    mostrarCobertura(c);
    const desligado = usePreventivoUi.getState();
    expect(desligado.cobertura).toBeNull();
    expect(desligado.previas).toEqual([]);
    expect(desligado.previasNivel).toBeNull();
    expect(desligado.previasCalculo).toBeNull();
    expect(useUi.getState().previewTick).toBeGreaterThan(tickLigado);
    expect(pedidos).toBeGreaterThan(pedidosLigado);
  } finally {
    off();
  }
}

describe('Mostrar cobertura e Mostrar alcance redesenham na hora', () => {
  beforeEach(() => {
    editor.load(cena(), 'preventivo.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: null, previewTick: 0 });
    usePreventivoUi.setState({ cobertura: null, previas: [], previasNivel: null, previasChave: '', previasCalculo: null, passoAumentado: false });
  });

  it('Mostrar cobertura calcula e pede quadro ao ligar, limpa e pede quadro ao desligar', () => {
    conferirAlternancia('extintores');
  });

  it('Mostrar alcance calcula e pede quadro ao ligar, limpa e pede quadro ao desligar', () => {
    conferirAlternancia('hidrantes');
  });
});
