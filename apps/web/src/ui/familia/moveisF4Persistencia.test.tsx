import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FAMILIA_ARMARIO, FAMILIA_GERADOR_SOFA, criarFamiliaCaixaria, type Familia } from '@hestia/model';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { camadasDaFamilia } from './camadas.ts';
import { pontoDePartida } from './criadorMoveis.ts';
import { ConfirmacaoDescarte, FamiliaNovo } from './FamiliaNovo.tsx';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import { useAvisoPeca } from './familiaPecaAviso.ts';
import { adiarSeHouverEdicoes, aberturaNoEditor, executarEscolhaDescarte } from './familiaNovo.ts';
import { temEdicoesNaoSalvas, useFamilia } from './familiaStore.ts';
import { CHAVE_RECENTES, lerRecentes, registrarRecenteNoNavegador } from './criadorRecentes.ts';

/*
 * Persistência do criador (moveis-031): abertura com medidas por tipo, descarte com confirmação, recentes com o estado
 * editado, planos de referência desligados em móvel novo e opções das ferramentas zeradas ao trocar de móvel.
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

const estado = () => useFamilia.getState();

class Memoria {
  readonly itens = new Map<string, string>();
  getItem(chave: string): string | null { return this.itens.get(chave) ?? null; }
  setItem(chave: string, valor: string): void { this.itens.set(chave, valor); }
  removeItem(chave: string): void { this.itens.delete(chave); }
}

function abrirComoNoEditor(familia: Familia): void {
  const s = estado();
  s.novaFamilia(structuredClone(familia));
  const abertura = aberturaNoEditor(familia);
  const camadas = camadasDaFamilia(familia.categoria, familia.criadorTipo);
  s.set({ dialogo: null, vista: '3d', modo3d: 'selecionar', vaosMarcados: [], vaoSel: abertura.vaoSel, camadaAtiva: camadas[0]!, alvoSelecao: 'peca' });
  s.selecionarPeca(abertura.peca);
}

describe('abertura com medidas por tipo', () => {
  it('marcenaria e "Em branco" abrem sem espaço selecionado, com Largura, Altura e Profundidade visíveis', () => {
    for (const tipo of ['armario', 'guarda_roupa', 'cozinha', 'estante', 'painel', 'branco'] as const) {
      const familia = pontoDePartida(tipo, { nome: `Teste ${tipo}` });
      expect(aberturaNoEditor(familia), tipo).toEqual({ caixaria: true, vaoSel: null, peca: null });
      abrirComoNoEditor(familia);
      const html = renderToStaticMarkup(createElement(PainelContexto));
      expect(html, tipo).toContain('Medidas finais');
      expect(html, tipo).toContain('Largura (mm)');
      expect(html, tipo).toContain('Altura (mm)');
      expect(html, tipo).toContain('Profundidade (mm)');
      expect(html, tipo).not.toContain('Espaço selecionado');
    }
  });
});

describe('descarte com confirmação', () => {
  it('detecta edições não salvas e volta a limpo ao desfazer', () => {
    const s = estado();
    s.novaFamilia(structuredClone(FAMILIA_ARMARIO));
    expect(temEdicoesNaoSalvas()).toBe(false);
    s.executar('Largura', (f) => { f.nome = 'Armário 900'; return null; });
    expect(temEdicoesNaoSalvas()).toBe(true);
    s.desfazer();
    expect(temEdicoesNaoSalvas()).toBe(false);
  });

  it('sem edições abre na hora; com edições adia até a escolha Salvar / Descartar / Cancelar', () => {
    let chamou = 0;
    const abrir = (): void => { chamou += 1; };
    expect(adiarSeHouverEdicoes(false, abrir)).toBeNull();
    expect(chamou).toBe(1);
    const adiada = adiarSeHouverEdicoes(true, abrir);
    expect(chamou).toBe(1);
    expect(adiada).not.toBeNull();
    adiada!();
    expect(chamou).toBe(2);

    const ordem: string[] = [];
    executarEscolhaDescarte('cancelar', () => ordem.push('salvar'), () => ordem.push('descartar'), () => ordem.push('cancelar'));
    expect(ordem).toEqual(['cancelar']);
    ordem.length = 0;
    executarEscolhaDescarte('descartar', () => ordem.push('salvar'), () => ordem.push('descartar'), () => ordem.push('cancelar'));
    expect(ordem).toEqual(['descartar']);
    ordem.length = 0;
    executarEscolhaDescarte('salvar', () => ordem.push('salvar'), () => ordem.push('descartar'), () => ordem.push('cancelar'));
    expect(ordem).toEqual(['salvar', 'descartar']);
  });

  it('a confirmação usa só o kit e mostra os três botões', () => {
    const html = renderToStaticMarkup(createElement(ConfirmacaoDescarte, {
      titulo: 'Edições não salvas',
      pergunta: 'O móvel “Armário” tem edições não salvas. Salvar antes de abrir outro?',
      rotuloSalvar: 'Salvar',
      rotuloDescartar: 'Descartar',
      rotuloCancelar: 'Cancelar',
      aoSalvar: () => undefined,
      aoDescartar: () => undefined,
      aoCancelar: () => undefined,
    }));
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('Salvar');
    expect(html).toContain('Descartar');
    expect(html).toContain('Cancelar');
    expect(html).not.toContain('<select');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('type="number"');
  });
});

describe('recentes com edição', () => {
  it('grava o estado editado ao sair, ao abrir a galeria e ao trocar de móvel', () => {
    const storage = new Memoria();
    vi.stubGlobal('window', { localStorage: storage });
    const s = estado();
    const base = criarFamiliaCaixaria({ id: 'fam_recente_teste', L: 800, A: 720, P: 560, nome: 'Módulo' });
    abrirComoNoEditor(base);
    registrarRecenteNoNavegador(base, 'armario');

    const editarLargura = (mm: number): void => {
      s.executar('Medidas finais', (f) => {
        const p = f.parametros.find((x) => x.id === 'L');
        if (p !== undefined) p.padrao = mm;
        return null;
      });
    };
    editarLargura(900);
    s.ocultar();
    const depoisDeSair = lerRecentes(storage);
    expect(depoisDeSair[0]!.familia.parametros.find((p) => p.id === 'L')?.padrao).toBe(900);
    expect(structuredClone(depoisDeSair[0]!.familia).parametros.find((p) => p.id === 'L')?.padrao).toBe(900);

    abrirComoNoEditor(base);
    editarLargura(1000);
    s.set({ dialogo: 'novo' });
    expect(lerRecentes(storage)[0]!.familia.parametros.find((p) => p.id === 'L')?.padrao).toBe(1000);

    const outra = structuredClone(FAMILIA_ARMARIO);
    outra.id = 'fam_outra_teste';
    outra.nome = 'Outra';
    s.novaFamilia(outra);
    const recentes = lerRecentes(storage);
    expect(recentes[0]!.familia.id).toBe('fam_recente_teste');
    expect(recentes[0]!.familia.parametros.find((p) => p.id === 'L')?.padrao).toBe(1000);
    expect(storage.getItem(CHAVE_RECENTES)).not.toBeNull();
  });

  it('editar e selecionar em móvel grande não grava recentes nem pesa; a gravação só ocorre ao sair ou trocar', () => {
    const storage = new Memoria();
    let escritas = 0;
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (chave: string) => storage.getItem(chave),
        setItem: (chave: string, valor: string) => { escritas += 1; storage.setItem(chave, valor); },
      },
    });
    const s = estado();
    const grande = structuredClone(FAMILIA_ARMARIO);
    const base = grande.pecas;
    grande.pecas = Array.from({ length: 300 }, (_, i) => ({ ...structuredClone(base[i % base.length]!), id: `peca_${i}` }));
    abrirComoNoEditor(grande);
    escritas = 0;
    const inicio = performance.now();
    s.executar('Renomear', (f) => { f.nome = 'Móvel grande editado'; return null; });
    s.selecionarPeca('peca_150');
    s.selecionarPeca(null);
    expect(escritas).toBe(0);
    expect(performance.now() - inicio).toBeLessThan(1000);
    s.ocultar();
    expect(escritas).toBeGreaterThan(0);
  });

  it('a tela do criador continua renderizando com a mesma moldura', () => {
    const html = renderToStaticMarkup(createElement(FamiliaNovo));
    expect(html.match(/kit-janela/g)?.length).toBe(1);
    expect(html).toContain('Novo componente');
  });
});

describe('planos de referência', () => {
  it('começam desligados no móvel novo e podem ser ligados em "Planos de referência e cadeado"', () => {
    const s = estado();
    abrirComoNoEditor(structuredClone(FAMILIA_ARMARIO));
    expect(s.mostrarPlanos).toBe(false);
    s.set({ mostrarPlanos: true });
    expect(estado().mostrarPlanos).toBe(true);
    abrirComoNoEditor(structuredClone(FAMILIA_GERADOR_SOFA));
    expect(estado().mostrarPlanos).toBe(false);
  });
});

describe('opções das ferramentas ao trocar de móvel', () => {
  it('limpa as opções da ferramenta e a mensagem vermelha de erro', () => {
    const s = estado();
    abrirComoNoEditor(structuredClone(FAMILIA_ARMARIO));
    s.set({
      partesDivisao: 4,
      gavetasDesenho: 5,
      estiloPorta: 'correr',
      nPortas: 6,
      folhasPorta: 4,
      correrPorta: true,
      recuoFrentePadrao: 25,
      eixoCorte: 'x',
      recuoGavetaInterna: 50,
      frenteInternaBaixa: true,
      qtdGavetas: 3,
      folhasDesenho: 3,
      ladoDesenho: 'direita',
      sobreposicaoDesenho: 'embutida',
      folgaDesenho: 4,
      alvoPorta: 'inteiro',
      montagemFrente: 'embutida',
    });
    useAvisoPeca.getState().recusar('é a estrutura do módulo; mude em Estrutura');

    const outra = structuredClone(FAMILIA_ARMARIO);
    outra.id = 'fam_limpa_opcoes';
    s.novaFamilia(outra);
    const d = estado();
    expect([
      d.partesDivisao, d.gavetasDesenho, d.estiloPorta, d.nPortas, d.folhasPorta, d.correrPorta,
      d.recuoFrentePadrao, d.eixoCorte, d.recuoGavetaInterna, d.frenteInternaBaixa, d.qtdGavetas,
      d.folhasDesenho, d.ladoDesenho, d.sobreposicaoDesenho, d.folgaDesenho, d.alvoPorta, d.montagemFrente,
    ]).toEqual([1, 3, 'giro_2', 3, 1, false, 0, 'z', 20, false, 1, 1, 'esquerda', null, null, 'vao', 'sobreposta']);
    expect(useAvisoPeca.getState().erro).toBeNull();
  });
});
