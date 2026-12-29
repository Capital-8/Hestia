import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolverFamilia } from '@hestia/engine';
import {
  MODELOS_PARTIDA,
  cortesDaFachada,
  criarFamiliaCaixaria,
  type Familia,
} from '@hestia/model';
import { useI18n } from '../../editor/i18n.ts';
import { FamiliaCaixariaPecaCtrl, alturaDaGavetaDaFrente, definirAlturaDaGaveta, frenteDeGavetaDaPeca } from './FamiliaCaixariaPecaCtrl.tsx';
import { ControleCorteFrontal, FamiliaFrontal, aplicarFerramentaConteudoFrontal, modoConteudoFrontal } from './FamiliaFrontal.tsx';
import { contextoDaFachada } from './fachadaGestoNucleo.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/*
 * Ficha F13 (D15, D16): gaveteiro com a altura de cada gaveta editável e arrasto do corte no Frontal, e as ferramentas de
 * conteúdo do Interior agindo na vista frontal com as mesmas receitas do 3D (um passo de desfazer cada).
 */

const contagem = vi.hoisted(() => ({ resolucoes: 0 }));

vi.mock('@hestia/engine', async (importOriginal) => {
  const real = await importOriginal<typeof import('@hestia/engine')>();
  return {
    ...real,
    resolverFamilia: (...args: Parameters<typeof real.resolverFamilia>) => {
      contagem.resolucoes += 1;
      return real.resolverFamilia(...args);
    },
  };
});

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

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const estado = () => useFamilia.getState();

function gaveteiro(): Familia {
  return MODELOS_PARTIDA.find((m) => m.id === 'fam_partida_gaveteiro')!.construir();
}

function abrir(familia: Familia, extra: Partial<ReturnType<typeof estado>> = {}): void {
  const s = estado();
  s.novaFamilia(structuredClone(familia));
  s.set({
    dialogo: null,
    vista: 'frente',
    modo3d: 'selecionar',
    vaosMarcados: [],
    camadaAtiva: 'fachada',
    alvoSelecao: 'fachada',
    sel: null,
    vaoSel: null,
    parteSel: null,
    aninhadosSel: [],
    nivel: 'basico',
    ...extra,
  });
}

const tradutor = ((k: string) => k) as Parameters<ControleCorteFrontal['mover']>[2];

const frente = (f: Familia, id: string) => {
  const achada = f.caixaria!.frentes!.frentes.find((x) => x.id === id);
  if (achada === undefined) throw new Error(`frente ${id} não existe`);
  return achada;
};

describe('F13 / D15 — altura de cada gaveta editável no gaveteiro', () => {
  it('o campo Altura aparece para a frente e para a caixa da gaveta e grava a altura num passo de desfazer', () => {
    const f = gaveteiro();
    const medidas = { L: 800, A: 850, esp: 18 };
    abrir(f);
    const piece = f.pecas.find((p) => p.id === 'cx_frente_gaveta_2_1')!;
    expect(frenteDeGavetaDaPeca(f.caixaria, piece)?.id).toBe('gaveta-2');
    const caixa = f.pecas.find((p) => p.id.startsWith('cx_gav_gaveta_2_1_'))!;
    expect(caixa).toBeDefined();
    expect(frenteDeGavetaDaPeca(f.caixaria, caixa)?.id).toBe('gaveta-2');

    const html = renderToStaticMarkup(createElement(FamiliaCaixariaPecaCtrl, { familia: estado().familia(), peca: piece }));
    expect(html).toContain('cx-gaveta-altura-gaveta-2');
    expect(html).toContain('Altura (mm)');

    const antes = alturaDaGavetaDaFrente(f.caixaria!, frente(f, 'gaveta-2'), medidas)!;
    const vizinhaAntes = alturaDaGavetaDaFrente(f.caixaria!, frente(f, 'gaveta-3'), medidas)!;
    const alvo = Math.round((antes + 40) * 10) / 10;
    const erro = executarPeca('Alterar altura da gaveta', (r) => definirAlturaDaGaveta(r, 'gaveta-2', alvo, medidas));
    expect(erro).toBeNull();
    const depois = estado().familia();
    expect(alturaDaGavetaDaFrente(depois.caixaria!, frente(depois, 'gaveta-2'), medidas)).toBeCloseTo(alvo, 1);
    // A vizinha de cima absorve a diferença; o total empilhado continua o mesmo.
    expect(alturaDaGavetaDaFrente(depois.caixaria!, frente(depois, 'gaveta-3'), medidas)).toBeCloseTo(vizinhaAntes - 40, 1);
    // A caixa da gaveta acompanha a frente (fórmula compilada).
    const resolvida = resolverFamilia(depois, {});
    const frentePeca = resolvida.pecas.find((p) => p.id === 'cx_frente_gaveta_2_1')!;
    const caixaPeca = resolvida.pecas.find((p) => p.id === 'cx_gav_gaveta_2_1_latE')!;
    expect(frentePeca.extensao[2]! * 1000).toBeCloseTo(alvo, 1);
    expect(caixaPeca.extensao[2]! * 1000).toBeCloseTo(alvo - 40, 0);

    estado().desfazer();
    const voltou = estado().familia();
    expect(alturaDaGavetaDaFrente(voltou.caixaria!, frente(voltou, 'gaveta-2'), medidas)).toBeCloseTo(antes, 1);
  });

  it('recusa altura abaixo do mínimo de 80 mm sem mudar a família', () => {
    const f = gaveteiro();
    abrir(f);
    const erro = executarPeca('Alterar altura da gaveta', (r) => definirAlturaDaGaveta(r, 'gaveta-2', 40, { L: 800, A: 850, esp: 18 }));
    expect(erro).toContain('pelo menos 80 mm');
    expect(estado().historico.rotuloDesfazer).toBeFalsy();
  });
});

describe('F13 / D15 — arrasto do corte entre gavetas no Frontal', () => {
  it('arrastar a linha com o mesmo gesto do 3D muda as alturas vizinhas, a caixa e desfaz num passo', () => {
    const f = gaveteiro();
    const ctx = contextoDaFachada(f, {})!;
    const corte = cortesDaFachada(f.caixaria!, ctx.medidas).find((c) => c.eixo === 'z')!;
    const medidas = ctx.medidas;
    const antesBaixo = alturaDaGavetaDaFrente(f.caixaria!, frente(f, 'gaveta-1'), medidas)!;
    abrir(f);

    const ctl = new ControleCorteFrontal();
    expect(ctl.descer(f, {}, { xMm: 400, zMm: corte.posMm + 2 }, 100, 100, 8)).not.toBeNull();
    const movimento = ctl.mover({ xMm: 400, zMm: corte.posMm + 53 }, { altKey: false, shiftKey: false }, tradutor);
    const novaPos = movimento.guia!.posMm;
    expect(novaPos).not.toBe(corte.posMm);
    expect(movimento.guia!.existente).toBe(true);
    const r = ctl.soltar({ xMm: 400, zMm: corte.posMm + 53 }, 100, 160, { altKey: false, shiftKey: false }, tradutor);
    expect(r.clique).toBe(false);
    expect(r.efeito?.tipo).toBe('receita');
    if (r.efeito === null || r.efeito.tipo !== 'receita') throw new Error('esperava receita de mover corte');
    expect(executarPeca(r.efeito.rotulo, r.efeito.receita)).toBeNull();
    const depois = estado().familia();
    expect(alturaDaGavetaDaFrente(depois.caixaria!, frente(depois, 'gaveta-1'), medidas)).toBeCloseTo(antesBaixo + (novaPos - corte.posMm), 1);
    // O arrasto do Frontal usa a mesma receita do 3D: um clique sem arrastar não move nem grava.
    estado().desfazer();
    expect(alturaDaGavetaDaFrente(estado().familia().caixaria!, frente(estado().familia(), 'gaveta-1'), medidas)).toBeCloseTo(antesBaixo, 1);
    const ctl2 = new ControleCorteFrontal();
    ctl2.descer(estado().familia(), {}, { xMm: 400, zMm: corte.posMm }, 10, 10, 8);
    const clique = ctl2.soltar({ xMm: 400, zMm: corte.posMm }, 12, 11, {}, tradutor);
    expect(clique.clique).toBe(true);
    expect(clique.efeito).toBeNull();
  });
});

describe('F13 / D16 — ferramentas de conteúdo do Interior na vista frontal', () => {
  const modos = ['gavetas', 'gaveta_interna', 'cabideiro', 'ripado', 'sapateira'] as const;
  it('reconhece os cinco modos e aplica cada um no espaço, um passo de desfazer', () => {
    for (const modo of modos) {
      expect(modoConteudoFrontal(modo)).toBe(modo);
      const f = criarFamiliaCaixaria({ id: `fam_f13_${modo}`, L: 800, A: 720, P: 560 });
      abrir(f, { modo3d: modo, camadaAtiva: 'interior', alvoSelecao: 'espaco' });
      estado().set({ qtdGavetas: 2, montagemFrente: 'sobreposta' });
      const erro = aplicarFerramentaConteudoFrontal(modo, 'raiz', {});
      expect(erro, modo).toBeNull();
      const p = estado().familia().caixaria!.raiz.preenchimento;
      expect(p?.tipo, modo).toBe(modo === 'gaveta_interna' ? 'gavetas' : modo);
      if (modo === 'gaveta_interna') expect(p).toMatchObject({ quantidade: 2, montagem: 'embutida', interna: { recuo: 20 } });
      if (modo === 'sapateira') expect(p).toMatchObject({ quantidade: 3 });
      estado().desfazer();
      expect(estado().familia().caixaria!.raiz.preenchimento, modo).toBeUndefined();
    }
  });

  it('a dica da frontal não cai no aviso de ferramenta só do 3D', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    abrir(f, { modo3d: 'gavetas', camadaAtiva: 'interior' });
    const r = resolverFamilia(f, {});
    const html = renderToStaticMarkup(createElement(FamiliaFrontal, { familia: f, env: r.env, pecas: r.pecas, portas: true }));
    expect(html).not.toContain('Esta ferramenta age no 3D');
  });
});

describe('F13 — fluidez em móvel grande', () => {
  it('prévia do arrasto e seleção não recalculam o móvel; a gravação faz um único passo', () => {
    const f = gaveteiro();
    const base = f.pecas;
    f.pecas = [
      ...base,
      ...Array.from({ length: 300 }, (_, i) => ({ ...structuredClone(base[i % base.length]!), id: `extra_${i}` })),
    ];
    const ctx = contextoDaFachada(f, {})!;
    const corte = cortesDaFachada(f.caixaria!, ctx.medidas).find((c) => c.eixo === 'z')!;
    abrir(f);
    const resolucaoAntes = resolucaoCorrente();
    contagem.resolucoes = 0;

    // Selecionar a frente da gaveta e desenhar o painel não recalcula o móvel.
    const t0 = performance.now();
    estado().selecionarPeca('cx_frente_gaveta_2_1');
    const html = renderToStaticMarkup(createElement(FamiliaCaixariaPecaCtrl, { familia: estado().familia(), peca: base.find((p) => p.id === 'cx_frente_gaveta_2_1')! }));
    expect(html).toContain('cx-gaveta-altura-gaveta-2');
    expect(contagem.resolucoes).toBe(0);
    expect(resolucaoCorrente()).toBe(resolucaoAntes);

    // Mover o ponteiro durante o arrasto do corte: só prévia visual, nenhuma resolução nem histórico.
    const ctl = new ControleCorteFrontal();
    ctl.descer(f, {}, { xMm: 400, zMm: corte.posMm }, 100, 100, 8);
    for (let i = 0; i < 200; i += 1) {
      ctl.mover({ xMm: 400, zMm: corte.posMm + (i % 40) }, { altKey: false, shiftKey: false }, tradutor);
    }
    expect(contagem.resolucoes).toBe(0);
    expect(resolucaoCorrente()).toBe(resolucaoAntes);
    expect(estado().historico.rotuloDesfazer).toBeFalsy();
    const dt = performance.now() - t0;
    expect(dt).toBeLessThan(2000);

    // Soltar um arrasto completo recalcula uma única vez (um passo de desfazer).
    const r = ctl.soltar({ xMm: 400, zMm: corte.posMm + 30 }, 100, 140, { altKey: false, shiftKey: false }, tradutor);
    if (r.efeito === null || r.efeito.tipo !== 'receita') throw new Error('esperava mover corte');
    contagem.resolucoes = 0;
    expect(executarPeca(r.efeito.rotulo, r.efeito.receita)).toBeNull();
    resolucaoCorrente();
    expect(contagem.resolucoes).toBeLessThanOrEqual(1);
    estado().desfazer();
  });
});
