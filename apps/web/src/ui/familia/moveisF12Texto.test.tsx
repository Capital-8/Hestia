import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  criarFamiliaCaixaria,
  desenharGavetasNaFachada,
  desenharPortaNaFachada,
  dividirVaoEmIguais,
  sincronizarCaixaria,
  type Familia,
} from '@hestia/model';
import { useI18n } from '../../editor/i18n.ts';
import { PT_FAMILIAS_FACIL } from '../../editor/i18n/areas/familias-facil-pt.ts';
import { nomeDaParteFachada, ParteSelecionada } from './FamiliaFachada.tsx';
import { FamiliaCaixariaPecaCtrl } from './FamiliaCaixariaPecaCtrl.tsx';
import { FamilyEditor } from './FamilyEditor.tsx';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import { PainelEspaco } from './FamiliaPainelEspaco.tsx';
import { NavegadorFamilia, PropriedadesFamilia } from './FamiliaPaineis.tsx';
import { excluirPecaDoEditor } from './familiaExclusao.ts';
import { useAvisoPeca } from './familiaPecaAviso.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import { chaveDaDicaFrontal, ferramentaDoModo } from './frontalGesto.ts';

/*
 * Ficha F12 (texto e acabamento visual): nomes humanos no lugar de ids, "Frente de gaveta", dimensões do espaço
 * selecionado, mínimo do retângulo, mensagem vermelha limpa ao trocar de móvel e "Posição" no lugar de "Proporção (%)".
 */

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});

afterAll(() => {
  reactReal.useSyncExternalStore = original;
});

afterEach(() => {
  vi.unstubAllGlobals();
  useAvisoPeca.getState().limpar();
});

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});

const estado = () => useFamilia.getState();

function abrir(familia: Familia): void {
  estado().novaFamilia(structuredClone(familia));
  estado().set({
    dialogo: null,
    vista: '3d',
    modo3d: 'selecionar',
    vaosMarcados: [],
    camadaAtiva: 'caixa',
    alvoSelecao: 'peca',
    sel: null,
    vaoSel: null,
    parteSel: null,
    aninhadosSel: [],
    nivel: 'basico',
  });
}

describe('F12 / D13 — lateral da estrutura e mensagem vermelha', () => {
  it('apagar lateral informa a verdade e trocar de móvel limpa o aviso', () => {
    const f = criarFamiliaCaixaria({ id: 'fam_f12_d13' });
    abrir(f);
    const motivo = excluirPecaDoEditor('cx_latE');
    expect(motivo).toBe('é a estrutura do módulo: não dá para apagar; altere as medidas do móvel');
    expect(motivo).not.toContain('mude em Estrutura');
    expect(useAvisoPeca.getState().erro).toBe(motivo);

    const outro = criarFamiliaCaixaria({ id: 'fam_f12_d13_outro', nome: 'Outro móvel' });
    estado().novaFamilia(outro);
    expect(useAvisoPeca.getState().erro).toBeNull();
    estado().set({ dialogo: null, camadaAtiva: 'caixa', nivel: 'basico' });
    expect(renderToStaticMarkup(createElement(PropriedadesFamilia))).not.toContain('não dá para apagar');
  });
});

describe('F12 / D14 — dimensões do espaço selecionado', () => {
  it('mostra L × A × P do espaço escolhido (espaço de cima do armário dividido em 3)', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 3)).toBeNull();
    const vaoId = f.caixaria!.raiz.filhos![0]!.id;
    abrir(f);
    estado().set({ camadaAtiva: 'interior', vaoSel: vaoId, sel: null, parteSel: null });
    const html = renderToStaticMarkup(createElement(PainelEspaco, { vaoId, secoes: ['espaco_cabecalho'] }));
    expect(html).toContain('Espaço selecionado: Espaço 1');
    expect(html).toContain('Medidas do espaço (L × A × P): 764 × 216 × 539 mm');
  });
});

describe('F12 / D15 — frente de gaveta com nome próprio', () => {
  it('a aba Fachada rotula a frente como "Frente de gaveta", não como "Porta"', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const medidas = { L: 800, A: 720, P: 560, esp: 18 };
    const r = desenharGavetasNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 720 }, { quantidade: 1 }, medidas);
    expect(r.erro).toBeNull();
    expect(r.id).toBe('gaveta-1');
    abrir(f);
    const html = renderToStaticMarkup(createElement(ParteSelecionada, { cx: f.caixaria!, medidas, id: r.id! }));
    expect(html).toContain('Frente de gaveta:');
    expect(html).not.toContain('Porta:');
  });
});

describe('F12 / D16 — ferramentas de Interior na vista Frontal', () => {
  it('Prateleira e Divisória agem no Frontal como no 3D (sem cair no aviso de ferramenta só do 3D)', () => {
    expect(ferramentaDoModo('prateleira')).toBe('prateleira');
    expect(ferramentaDoModo('divisoria')).toBe('divisoria');
    expect(chaveDaDicaFrontal('prateleira', 'interior')).toBe('famv_dica_prateleira');
    expect(chaveDaDicaFrontal('divisoria', 'interior')).toBe('famv_dica_divisoria');
    expect(chaveDaDicaFrontal(ferramentaDoModo('prateleira'), 'interior')).not.toBe('famv_dica_so_3d');
  });
});

describe('F12 / D19 — nomes humanos e rótulo Posição', () => {
  it('troca ids de fachada por nomes humanos e usa "Posição" no lugar de "Proporção (%)"', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const medidas = { L: 800, A: 720, P: 560, esp: 18 };
    const r = desenharGavetasNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 720 }, { quantidade: 1 }, medidas);
    expect(r.erro).toBeNull();
    expect(r.id).toBe('gaveta-1');
    sincronizarCaixaria(f);
    expect(nomeDaParteFachada(f.caixaria, 'gaveta-2', (k, a) => {
      const textos: Record<string, string> = {
        famf_parte_gaveta_n: `Frente de gaveta ${a?.n}`,
        famf_parte_porta_n: `Porta ${a?.n}`,
        famf_parte_area_aberta: 'Parte aberta',
        famf_parte_frente: 'Parte da frente',
      };
      return textos[k] ?? k;
    })).toBe('Frente de gaveta 2');
    abrir(f);
    estado().set({ camadaAtiva: 'fachada', parteSel: r.id!, sel: null, vaoSel: null });
    const html = renderToStaticMarkup(createElement(PainelContexto));
    expect(html).toContain('Frente de gaveta 1');
    expect(html).not.toContain('gaveta-1');
    expect(html).not.toContain('>gaveta-1<');
    const arvore = renderToStaticMarkup(createElement(NavegadorFamilia));
    expect(arvore).toContain('Frente de gaveta 1');
    expect(arvore).not.toContain('>gaveta-1<');
    expect(html).not.toContain('Proporção (%)');
    expect(PT_FAMILIAS_FACIL.famf_proporcao).toBe('Posição');
  });

  it('mostra o nome do móvel no rodapé e o espaço por nome (nunca "Módulo 800" nem o id raiz)', () => {
    const f = criarFamiliaCaixaria({ nome: 'Guarda-roupa', L: 2700, A: 2100, P: 600 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 3)).toBeNull();
    abrir(f);
    estado().set({ aberta: true, escolhendoTipo: false, dialogo: null, vista: '3d', nivel: 'basico' });
    const tela = renderToStaticMarkup(createElement(FamilyEditor));
    expect(tela).toContain('Tipo: Guarda-roupa');
    expect(tela).not.toContain('Módulo 800');
    const prat = f.pecas.find((p) => p.id.startsWith('cx_prat_'));
    expect(prat).toBeDefined();
    const html = renderToStaticMarkup(createElement(FamiliaCaixariaPecaCtrl, { familia: f, peca: prat! }));
    expect(html).toContain('Prateleira');
    expect(html).toContain('Móvel inteiro');
    expect(html).not.toContain('(raiz)');
    expect(html).not.toContain('Ver vão pai (raiz)');
  });
});

describe('F12 — fluidez do painel em cenário grande', () => {
  it('selecionar espaço e redesenhar o painel não recalcula o móvel e fica dentro do teto de tempo', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const base = f.pecas;
    f.pecas = Array.from({ length: 300 }, (_, i) => ({ ...structuredClone(base[i % base.length]!), id: `peca_${i}` }));
    abrir(f);
    const antes = resolucaoCorrente();
    const inicio = performance.now();
    estado().set({ camadaAtiva: 'interior', vaoSel: 'raiz', sel: null, parteSel: null });
    const html = renderToStaticMarkup(createElement(PainelEspaco, { vaoId: 'raiz', secoes: ['espaco_cabecalho'] }));
    const fim = performance.now();
    expect(html).toContain('Medidas do espaço');
    expect(resolucaoCorrente()).toBe(antes);
    expect(fim - inicio).toBeLessThan(2000);
  });
});

describe('F12 / D25 — mensagem de tamanho mínimo da frente', () => {
  it('retângulo menor que 40 mm explica o mínimo para porta e gaveta', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const medidas = { L: 800, A: 720, P: 560, esp: 18 };
    expect(desenharGavetasNaFachada(f.caixaria!, { x0: 0, x1: 20, z0: 0, z1: 300 }, {}, medidas).erro)
      .toBe('o retângulo é pequeno demais: mínimo de 40 × 40 mm');
    expect(desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 20, z0: 0, z1: 720 }, {}, medidas).erro)
      .toBe('o retângulo é pequeno demais: mínimo de 40 × 40 mm');
  });
});
