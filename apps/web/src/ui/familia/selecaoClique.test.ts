import { describe, expect, it } from 'vitest';
import { decidirSelecao, proximoAlvoSelecao, subirNivelSelecao, type EntradaSelecao, type PecaSob } from './selecaoClique.ts';

// "Hits" simulados do 3D, com distâncias literais (m): o raio entra no espaço a 2,00 m e bate no fundo a 2,40 m.
const pais: Record<string, string | null> = { raiz: null, v1: 'raiz', v2: 'raiz', v3: 'v2' };
const entrada = (p: Partial<EntradaSelecao>): EntradaSelecao => ({
  alvo: 'peca',
  peca: null,
  espaco: null,
  fachada: null,
  alt: false,
  vaoSelecionado: null,
  paiDoEspaco: (id) => pais[id] ?? null,
  parteNoPonto: (x, z) => (x >= 0 && x <= 800 && z >= 0 && z <= 2100 ? (z < 1000 ? 'porta-1' : 'area-c0-r5') : null),
  ...p,
});

const fundo: PecaSob = { id: 'cx_fundo', papel: 'fundo', distanciaM: 2.4 };
const prateleira: PecaSob = { id: 'cx_prat_1', papel: 'prateleira', distanciaM: 2.05 };
const porta: PecaSob = { id: 'cx_frente_porta-1', papel: 'porta', grupo: 'porta-1', distanciaM: 1.98 };
const espaco = { vaoId: 'v3', distanciaM: 2.0 };

describe('Selecionar: alvo Peça', () => {
  it('clique no vazio de dentro (o fundo está atrás do espaço) seleciona o ESPAÇO, não o fundo', () => {
    expect(decidirSelecao(entrada({ peca: fundo, espaco }))).toEqual({ tipo: 'espaco', vaoId: 'v3' });
  });
  it('clique numa prateleira (hit a 2,05 m, depois da entrada do espaço a 2,00 m) seleciona a PEÇA', () => {
    expect(decidirSelecao(entrada({ peca: prateleira, espaco }))).toEqual({ tipo: 'peca', id: 'cx_prat_1', parteId: null });
  });
  it('clique na porta seleciona a peça e a PARTE da fachada dela', () => {
    expect(decidirSelecao(entrada({ peca: porta, espaco }))).toEqual({ tipo: 'peca', id: 'cx_frente_porta-1', parteId: 'porta-1' });
  });
  it('sem peça sob o clique: espaço; sem espaço mas dentro da frente: a parte aberta; fora de tudo: nada', () => {
    expect(decidirSelecao(entrada({ espaco }))).toEqual({ tipo: 'espaco', vaoId: 'v3' });
    expect(decidirSelecao(entrada({ fachada: { xMm: 400, zMm: 1500 } }))).toEqual({ tipo: 'parte', id: 'area-c0-r5' });
    expect(decidirSelecao(entrada({}))).toEqual({ tipo: 'nada' });
  });
});

describe('Selecionar: alvo Espaço e Alt', () => {
  it('Espaço ignora a porta e a prateleira: sempre o espaço sob o clique', () => {
    expect(decidirSelecao(entrada({ alvo: 'espaco', peca: porta, espaco }))).toEqual({ tipo: 'espaco', vaoId: 'v3' });
    expect(decidirSelecao(entrada({ alvo: 'espaco', peca: prateleira, espaco }))).toEqual({ tipo: 'espaco', vaoId: 'v3' });
  });
  it('Alt+clique no alvo Peça também seleciona o espaço', () => {
    expect(decidirSelecao(entrada({ alt: true, peca: porta, espaco }))).toEqual({ tipo: 'espaco', vaoId: 'v3' });
  });
  it('clicar de novo no espaço já selecionado sobe para o pai, até a raiz; na raiz fica nela', () => {
    expect(decidirSelecao(entrada({ alvo: 'espaco', espaco, vaoSelecionado: 'v3' }))).toEqual({ tipo: 'espaco', vaoId: 'v2' });
    expect(decidirSelecao(entrada({ alvo: 'espaco', espaco: { vaoId: 'v2', distanciaM: 2 }, vaoSelecionado: 'v2' }))).toEqual({ tipo: 'espaco', vaoId: 'raiz' });
    expect(decidirSelecao(entrada({ alvo: 'espaco', espaco: { vaoId: 'raiz', distanciaM: 2 }, vaoSelecionado: 'raiz' }))).toEqual({ tipo: 'espaco', vaoId: 'raiz' });
  });
  it('sem espaço sob o clique: nada (limpa a seleção)', () => {
    expect(decidirSelecao(entrada({ alvo: 'espaco', peca: porta }))).toEqual({ tipo: 'nada' });
  });
});

describe('Selecionar: alvo Fachada', () => {
  it('clique na frente seleciona a parte sob o ponto (mm), mesmo com peça na frente', () => {
    expect(decidirSelecao(entrada({ alvo: 'fachada', peca: porta, fachada: { xMm: 400, zMm: 500 } }))).toEqual({ tipo: 'parte', id: 'porta-1' });
    expect(decidirSelecao(entrada({ alvo: 'fachada', fachada: { xMm: 900, zMm: 500 } }))).toEqual({ tipo: 'nada' });
  });
});

describe('alternância e Esc', () => {
  it('Tab percorre Peça, Espaço, Fachada', () => {
    expect(proximoAlvoSelecao('peca')).toBe('espaco');
    expect(proximoAlvoSelecao('espaco')).toBe('fachada');
    expect(proximoAlvoSelecao('fachada')).toBe('peca');
  });
  it('Esc: parte some; peça vira o espaço do clique; espaço sobe ao pai; raiz limpa; nada selecionado devolve null', () => {
    const base = { sel: null, parteSel: null, vaoSel: null, vaoDoUltimoClique: null };
    expect(subirNivelSelecao({ ...base, parteSel: 'porta-1' }, (id) => pais[id] ?? null)).toEqual(base);
    expect(subirNivelSelecao({ ...base, sel: 'cx_prat_1', vaoDoUltimoClique: 'v3' }, (id) => pais[id] ?? null)).toEqual({ ...base, vaoSel: 'v3', vaoDoUltimoClique: 'v3' });
    expect(subirNivelSelecao({ ...base, vaoSel: 'v3' }, (id) => pais[id] ?? null)).toEqual({ ...base, vaoSel: 'v2' });
    expect(subirNivelSelecao({ ...base, vaoSel: 'raiz' }, (id) => pais[id] ?? null)).toEqual({ ...base, vaoSel: null });
    expect(subirNivelSelecao(base, (id) => pais[id] ?? null)).toBeNull();
  });
});
