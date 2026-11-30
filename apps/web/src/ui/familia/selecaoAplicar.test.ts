import { describe, expect, it } from 'vitest';
import { aplicarDecisaoSelecao, type PatchSelecao } from './selecaoAplicar.ts';

function acoes() {
  const log: string[] = [];
  let patch: PatchSelecao | null = null;
  return {
    log,
    patch: () => patch,
    a: {
      selecionarPeca: (id: string | null) => log.push(`peca:${id}`),
      selecionarAninhado: (id: string | null, somar?: boolean) => log.push(`aninhado:${id}:${somar ?? false}`),
      set: (p: PatchSelecao) => { patch = p; },
    },
  };
}

describe('aplicar a decisão do Selecionar (igual no 3D e na frontal)', () => {
  it('peça própria: seleciona a peça e, na porta, a parte da frente', () => {
    const x = acoes();
    aplicarDecisaoSelecao(x.a, { tipo: 'peca', id: 'cx_frente_1', parteId: 'porta1' }, { id: 'cx_frente_1' }, false, 'v2');
    expect(x.log).toEqual(['peca:cx_frente_1']);
    expect(x.patch()).toEqual({ vaoSel: null, parteSel: 'porta1', vaoDoUltimoClique: 'v2' });
  });
  it('peça de módulo aninhado seleciona o módulo (com Shift soma)', () => {
    const x = acoes();
    aplicarDecisaoSelecao(x.a, { tipo: 'peca', id: 'a1/p', parteId: null }, { id: 'a1/p', deAninhado: 'a1' }, true, null);
    expect(x.log).toEqual(['aninhado:a1:true']);
  });
  it('espaço, parte e nada: limpam o resto da seleção', () => {
    const e = acoes();
    aplicarDecisaoSelecao(e.a, { tipo: 'espaco', vaoId: 'v3' }, undefined, false, 'v3');
    expect(e.log).toEqual(['peca:null', 'aninhado:null:false']);
    expect(e.patch()).toEqual({ vaoSel: 'v3', parteSel: null, vaoDoUltimoClique: 'v3' });
    const p = acoes();
    aplicarDecisaoSelecao(p.a, { tipo: 'parte', id: 'area-c0-r0' }, undefined, false, 'v3');
    expect(p.patch()).toEqual({ vaoSel: null, parteSel: 'area-c0-r0', vaoDoUltimoClique: null });
    const n = acoes();
    aplicarDecisaoSelecao(n.a, { tipo: 'nada' }, undefined, false, null);
    expect(n.patch()).toEqual({ vaoSel: null, parteSel: null, vaoDoUltimoClique: null });
  });
  it('decisão de peça sem a peça (sonda velha) vira "nada"', () => {
    const x = acoes();
    aplicarDecisaoSelecao(x.a, { tipo: 'peca', id: 'x', parteId: null }, undefined, false, null);
    expect(x.patch()).toEqual({ vaoSel: null, parteSel: null, vaoDoUltimoClique: null });
  });
});
