import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18N } from '../../editor/i18n.ts';
import { Dialog } from '../dialogs/Dialog.tsx';
import { Abas, abaPorTecla, type Aba } from './Abas.tsx';
import { Alternar, Lista } from './campos.tsx';
import { Aviso, Vazio } from './Avisos.tsx';
import { Botao } from './Botao.tsx';
import { ajustar, DIMENSOES, limitesDe, manterDentro, mover, redimensionar, tamanhoDe, TAMANHO_LEGADO, type Limites } from './geometria.ts';
import { Janela } from './Janela.tsx';
import { LinhaCampo } from './LinhaCampo.tsx';
import { carregarJanela, chaveJanela, esquecerJanela, guardarJanela, lerRetangulo } from './persistencia.ts';
import { Rodape } from './Rodape.tsx';
import { Secao } from './Secao.tsx';
import { decidirTecla, type ContextoTecla, type TeclaJanela } from './teclado.ts';
import { proximoHabilitado, Segmentado } from './Segmentado.tsx';

const AREA = { w: 1000, h: 700 };
const LIM: Limites = { minW: 300, minH: 200, maxW: 800, maxH: 600 };
const R = { x: 100, y: 100, w: 400, h: 300 };
const noop = (): void => {};
/** createElement sem o atrito dos `children` obrigatórios nas props dos componentes do kit. */
const h = (c: unknown, props: Record<string, unknown> | null, ...filhos: ReactNode[]): ReactElement => createElement(c as ComponentType<Record<string, unknown>>, props, ...filhos);

describe('geometria: arrastar', () => {
  it('desloca livremente dentro da área', () => {
    expect(mover(R, 50, -20, AREA)).toEqual({ x: 150, y: 80, w: 400, h: 300 });
  });
  it('nunca sai da área (todos os lados)', () => {
    expect(mover(R, -999, -999, AREA)).toMatchObject({ x: 0, y: 0 });
    expect(mover(R, 9999, 9999, AREA)).toMatchObject({ x: 600, y: 400 });
  });
  it('janela maior que a área é encolhida para caber', () => {
    expect(manterDentro({ x: -50, y: 10, w: 1500, h: 900 }, AREA)).toEqual({ x: 0, y: 0, w: 1000, h: 700 });
  });
});

describe('geometria: redimensionar', () => {
  it('borda direita/inferior cresce e respeita o máximo', () => {
    expect(redimensionar(R, 'se', 100, 100, LIM, AREA)).toEqual({ x: 100, y: 100, w: 500, h: 400 });
    expect(redimensionar(R, 'se', 900, 900, LIM, AREA)).toEqual({ x: 100, y: 100, w: 800, h: 600 });
  });
  it('não passa da borda da área', () => {
    const r = { x: 600, y: 400, w: 300, h: 250 };
    expect(redimensionar(r, 'se', 500, 500, LIM, AREA)).toEqual({ x: 600, y: 400, w: 400, h: 300 });
  });
  it('respeita o mínimo', () => {
    expect(redimensionar(R, 'se', -999, -999, LIM, AREA)).toMatchObject({ w: 300, h: 200 });
  });
  it('borda esquerda/superior mantém a oposta fixa', () => {
    const r = redimensionar(R, 'nw', 50, 40, LIM, AREA);
    expect(r).toEqual({ x: 150, y: 140, w: 350, h: 260 });
    expect(r.x + r.w).toBe(R.x + R.w);
    expect(r.y + r.h).toBe(R.y + R.h);
  });
  it('borda esquerda não passa de x = 0', () => {
    const r = redimensionar(R, 'w', -500, 0, LIM, AREA);
    expect(r.x).toBe(0);
    expect(r.x + r.w).toBe(500);
  });
  it('borda esquerda respeita o mínimo sem empurrar a direita', () => {
    const r = redimensionar(R, 'w', 999, 0, LIM, AREA);
    expect(r).toMatchObject({ w: 300, x: 200 });
  });
  it('borda só mexe no seu eixo', () => {
    expect(redimensionar(R, 'e', 30, 99, LIM, AREA)).toEqual({ x: 100, y: 100, w: 430, h: 300 });
    expect(redimensionar(R, 'n', 99, -30, LIM, AREA)).toEqual({ x: 100, y: 70, w: 400, h: 330 });
  });
});

describe('geometria: limites e ajuste', () => {
  it('limites do tamanho cabem na área pequena', () => {
    const l = limitesDe('G', { w: 400, h: 300 });
    expect(l.minW).toBe(400);
    expect(l.maxW).toBe(400);
    expect(l.minH).toBe(240);
  });
  it('min/max pedidos prevalecem e max nunca fica abaixo do min', () => {
    expect(limitesDe('M', AREA, { w: 500 }, { w: 450 })).toMatchObject({ minW: 500, maxW: 500 });
  });
  it('ajusta um retângulo salvo a uma tela menor', () => {
    const l = limitesDe('M', { w: 800, h: 500 });
    expect(ajustar({ x: 900, y: 600, w: 2000, h: 1000 }, l, { w: 800, h: 500 })).toEqual({ x: 0, y: 0, w: 800, h: 500 });
  });
});

describe('tamanhos', () => {
  it('mapa dos nomes antigos', () => {
    expect(TAMANHO_LEGADO).toMatchObject({ '': 'G', narrow: 'P', mid: 'M', ins: 'M', fam: 'G', wide: 'G', xl: 'XG' });
    expect(tamanhoDe('narrow')).toBe('P');
    expect(tamanhoDe(undefined)).toBe('G');
    expect(tamanhoDe('inexistente')).toBe('G');
  });
  it('larguras crescem P < M < G < XG e wide não força altura de tela cheia', () => {
    const w = (['P', 'M', 'G', 'XG'] as const).map((t) => DIMENSOES[t].w);
    expect([...w].sort((a, b) => a - b)).toEqual(w);
    expect(DIMENSOES.G.h).toBeLessThan(800);
  });
});

describe('persistência (guardada)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const memoria = (): Map<string, string> => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    return m;
  };
  it('guarda e lê por id, arredondando', () => {
    const m = memoria();
    guardarJanela('tipo-parede', { x: 10.4, y: 20.6, w: 500.2, h: 300 });
    expect(m.get(chaveJanela('tipo-parede'))).toBe('{"x":10,"y":21,"w":500,"h":300}');
    expect(carregarJanela('tipo-parede')).toEqual({ x: 10, y: 21, w: 500, h: 300 });
    esquecerJanela('tipo-parede');
    expect(carregarJanela('tipo-parede')).toBeNull();
  });
  it('lixo vira null', () => {
    for (const t of [null, '', 'x', '[]', '{"x":1}', '{"x":"a","y":1,"w":1,"h":1}', '{"x":1,"y":1,"w":0,"h":5}', 'null']) expect(lerRetangulo(t)).toBeNull();
  });
  it('sem localStorage (ou que lança) não quebra', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
      removeItem: () => {
        throw new Error('bloqueado');
      },
    });
    expect(carregarJanela('a')).toBeNull();
    expect(() => guardarJanela('a', { x: 0, y: 0, w: 10, h: 10 })).not.toThrow();
    expect(() => esquecerJanela('a')).not.toThrow();
  });
});

describe('Rodape: ordem padrão', () => {
  const acoes = (html: string): string[] => [...html.matchAll(/data-acao="([a-z]+)"/g)].map((m) => m[1]!);
  it('esquerda Excluir, Duplicar, Novo; direita Cancelar, Aplicar, principal por último', () => {
    const html = renderToStaticMarkup(h(Rodape, { onNovo: noop, onOk: noop, onCancelar: noop, onExcluir: noop, onAplicar: noop, onDuplicar: noop }));
    expect(acoes(html)).toEqual(['excluir', 'duplicar', 'novo', 'cancelar', 'aplicar', 'ok']);
    expect(html.indexOf('kit-rodape-esq')).toBeLessThan(html.indexOf('kit-rodape-dir'));
    expect(html.indexOf('data-acao="duplicar"')).toBeLessThan(html.indexOf('kit-rodape-dir'));
    expect(html.indexOf('data-acao="cancelar"')).toBeGreaterThan(html.indexOf('kit-rodape-dir'));
  });
  it('extras da direita vêm antes de Cancelar; a ação principal continua a última', () => {
    const html = renderToStaticMarkup(h(Rodape, { onOk: noop, onCancelar: noop, extras: createElement('button', { 'data-acao': 'extra' }) }));
    expect(acoes(html)).toEqual(['extra', 'cancelar', 'ok']);
  });
  it('rótulo da ação principal e estilos', () => {
    const html = renderToStaticMarkup(h(Rodape, { onOk: noop, rotuloOk: 'Criar', onExcluir: noop }));
    expect(html).toContain('>Criar<');
    expect(html).toMatch(/data-acao="ok"[^>]*class="btn primary"/);
    expect(html).toMatch(/data-acao="excluir"[^>]*class="btn danger"/);
  });
  it('janela informativa: só Fechar, como principal', () => {
    const html = renderToStaticMarkup(h(Rodape, { onFechar: noop }));
    expect(acoes(html)).toEqual(['fechar']);
    expect(html).toContain('btn primary');
  });
  it('rótulos vêm da tradução única (kit_*)', () => {
    const html = renderToStaticMarkup(h(Rodape, { onCancelar: noop, onOk: noop }));
    expect(html).toContain(`>${I18N.pt.kit_cancelar}<`);
    expect(html).toContain(`>${I18N.pt.kit_ok}<`);
  });
});

describe('Abas: teclado', () => {
  const abas: Aba[] = [{ id: 'a', rotulo: 'A' }, { id: 'b', rotulo: 'B', desabilitada: true }, { id: 'c', rotulo: 'C' }, { id: 'd', rotulo: 'D' }];
  it('setas pulam abas desabilitadas e dão a volta', () => {
    expect(abaPorTecla(abas, 'a', 'ArrowRight')).toBe(2);
    expect(abaPorTecla(abas, 'd', 'ArrowRight')).toBe(0);
    expect(abaPorTecla(abas, 'a', 'ArrowLeft')).toBe(3);
    expect(abaPorTecla(abas, 'c', 'ArrowLeft')).toBe(0);
  });
  it('Home e End', () => {
    expect(abaPorTecla(abas, 'c', 'Home')).toBe(0);
    expect(abaPorTecla(abas, 'a', 'End')).toBe(3);
  });
  it('outras teclas não navegam', () => {
    expect(abaPorTecla(abas, 'a', 'Enter')).toBeNull();
  });
  it('marcação: tablist, tab com aria-selected e só a ativa no Tab', () => {
    const html = renderToStaticMarkup(h(Abas, { abas, ativa: 'c', onChange: noop }, 'conteúdo'));
    expect(html).toContain('role="tablist"');
    expect((html.match(/role="tab"/g) ?? []).length).toBe(4);
    expect(html).toMatch(/aria-selected="true"[^>]*tabindex="0"/);
    expect((html.match(/tabindex="-1"/g) ?? []).length).toBe(3);
    expect(html).toContain('role="tabpanel"');
  });
  it('Segmentado: mesmo avanço entre habilitadas', () => {
    expect(proximoHabilitado([false, true, false], 0, 1)).toBe(2);
    expect(proximoHabilitado([true, true], 0, 1)).toBe(-1);
  });
});

describe('componentes: marcação', () => {
  it('Janela: tamanho, papel, alças, rodapé fixo e botão fechar traduzido', () => {
    const html = renderToStaticMarkup(h(Janela, { titulo: 'Teste', tamanho: 'M', onFechar: noop, rodape: h(Rodape, { onOk: noop }) }, 'corpo'));
    expect(html).toContain('t-M');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect((html.match(/kit-jgrip/g) ?? []).length).toBe(8);
    expect(html).toContain('kit-jfoot');
    expect(html).toContain(`aria-label="${I18N.pt.kit_fechar}"`);
  });
  it('Janela sem rodapé não desenha rodapé; sem redimensionar não desenha alças', () => {
    const html = renderToStaticMarkup(h(Janela, { titulo: 'T', onFechar: noop, redimensionavel: false }, 'x'));
    expect(html).not.toContain('kit-jfoot');
    expect(html).not.toContain('kit-jgrip');
  });
  it('Dialog antigo continua com a mesma API e vira tamanho do kit', () => {
    const casos: Array<[string, string]> = [['narrow', 't-P'], ['mid', 't-M'], ['ins', 't-M'], ['wide', 't-G'], ['fam', 't-G'], ['', 't-G'], ['xl', 't-XG']];
    for (const [size, cls] of casos) {
      const html = renderToStaticMarkup(h(Dialog, { title: 'D', onClose: noop, size: size as never, footer: 'f' }, 'c'));
      expect(html, size).toContain(cls);
      expect(html).toContain('dfoot');
    }
    expect(renderToStaticMarkup(h(Dialog, { title: 'D', onClose: noop, size: 'xl' }, 'c'))).toContain(' xl');
  });
  it('LinhaCampo liga rótulo ao controle, mostra unidade, dica e erro (alert)', () => {
    const html = renderToStaticMarkup(h(LinhaCampo, { rotulo: 'Altura', unidade: 'm', erro: 'Inválido', id: 'h' }, createElement('input', { id: 'h' })));
    expect(html).toContain('for="h"');
    expect(html).toContain('class="unit">m<');
    expect(html).toContain('role="alert"');
    const fn = renderToStaticMarkup(h(LinhaCampo, { rotulo: 'X', dica: 'faixa' }, ((id: string, d: string | undefined) => createElement('input', { id, 'aria-describedby': d })) as unknown as ReactNode));
    expect(fn).toMatch(/for="([^"]+)"/);
    expect(fn).toContain('aria-describedby=');
    expect(fn).toContain('faixa');
  });
  it('Botao: variantes, type=button e ligado', () => {
    expect(renderToStaticMarkup(h(Botao, { variante: 'primary' }, 'x'))).toContain('class="btn primary"');
    expect(renderToStaticMarkup(h(Botao, { variante: 'danger' }, 'x'))).toContain('btn danger');
    expect(renderToStaticMarkup(h(Botao, { variante: 'small' }, 'x'))).toContain('btn small');
    expect(renderToStaticMarkup(h(Botao, { variante: 'icon', icone: 'close', 'aria-label': 'x' }))).toContain('class="ibtn"');
    expect(renderToStaticMarkup(h(Botao, {}, 'x'))).toContain('type="button"');
    expect(renderToStaticMarkup(h(Botao, { ligado: true }, 'x'))).toContain('aria-pressed="true"');
  });
  it('Lista usa uma classe só; Alternar é um checkbox com rótulo', () => {
    const l = renderToStaticMarkup(h(Lista, { value: 'a', opcoes: [{ valor: 'a', rotulo: 'A' }], onChange: noop }));
    expect(l).toContain('class="select kit-lista"');
    expect(renderToStaticMarkup(h(Alternar, { checked: true, onChange: noop }, 'Ativo'))).toContain('type="checkbox"');
  });
  it('Segmentado: radiogroup com um só item no Tab', () => {
    const html = renderToStaticMarkup(h(Segmentado, { value: 'b', ariaLabel: 'modo', onChange: noop, opcoes: [{ valor: 'a', rotulo: 'A' }, { valor: 'b', rotulo: 'B' }] }));
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/aria-checked="true"/);
    expect((html.match(/tabindex="0"/g) ?? []).length).toBe(1);
  });
  it('Secao: recolhível mostra aria-expanded; fechada não renderiza o corpo', () => {
    const aberta = renderToStaticMarkup(h(Secao, { titulo: 'S', recolhivel: true }, 'dentro'));
    expect(aberta).toContain('aria-expanded="true"');
    expect(aberta).toContain('dentro');
    const fechada = renderToStaticMarkup(h(Secao, { titulo: 'S', recolhivel: true, aberta: false }, 'dentro'));
    expect(fechada).toContain('aria-expanded="false"');
    expect(fechada).not.toContain('dentro');
    expect(renderToStaticMarkup(h(Secao, { titulo: 'S' }, 'x'))).toContain('<h3');
  });
  it('Aviso: erro é alert, os outros status; Vazio mostra a mensagem', () => {
    expect(renderToStaticMarkup(h(Aviso, { nivel: 'erro' }, 'e'))).toContain('role="alert"');
    expect(renderToStaticMarkup(h(Aviso, {}, 'i'))).toContain('role="status"');
    expect(renderToStaticMarkup(h(Vazio, {}, 'Nada'))).toContain('Nada');
  });
});

describe('i18n: botões comuns do kit (chave única, 7 idiomas)', () => {
  const chaves = ['kit_cancelar', 'kit_fechar', 'kit_aplicar', 'kit_ok', 'kit_excluir', 'kit_duplicar', 'kit_novo', 'kit_exportar_csv'] as const;
  it('todas existem e não estão vazias em todos os idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const k of chaves) {
        const v = (I18N[lang] as Record<string, string | undefined>)[k];
        expect(v, `${lang}.${k}`).toBeTruthy();
      }
    }
  });
  it('traduções-chave', () => {
    expect(I18N.pt.kit_cancelar).toBe('Cancelar');
    expect(I18N.en.kit_cancelar).toBe('Cancel');
    expect(I18N.de.kit_cancelar).toBe('Abbrechen');
    expect(I18N.pl.kit_exportar_csv).toBe('Eksportuj CSV');
  });
});

describe('Janela: teclado (Esc, Ctrl+Enter, trap de foco)', () => {
  const tecla = (key: string, extra: Partial<TeclaJanela> = {}): TeclaJanela => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });
  const ctx = (extra: Partial<ContextoTecla> = {}): ContextoTecla => ({ emSelect: false, gerenciar: true, temSubmit: true, nItens: 3, focoDentro: true, focoNoPrimeiro: false, focoNoUltimo: false, ...extra });
  it('Esc fecha, mesmo sem trap de foco, mas não com uma lista (select) aberta', () => {
    expect(decidirTecla(tecla('Escape'), ctx())).toBe('fechar');
    expect(decidirTecla(tecla('Escape'), ctx({ gerenciar: false }))).toBe('fechar');
    expect(decidirTecla(tecla('Escape'), ctx({ emSelect: true }))).toBeNull();
  });
  it('Ctrl+Enter e Cmd+Enter enviam só com onSubmit e trap ligado; Enter puro passa', () => {
    expect(decidirTecla(tecla('Enter', { ctrlKey: true }), ctx())).toBe('submeter');
    expect(decidirTecla(tecla('Enter', { metaKey: true }), ctx())).toBe('submeter');
    expect(decidirTecla(tecla('Enter'), ctx())).toBeNull();
    expect(decidirTecla(tecla('Enter', { ctrlKey: true }), ctx({ temSubmit: false }))).toBeNull();
    expect(decidirTecla(tecla('Enter', { ctrlKey: true }), ctx({ gerenciar: false }))).toBeNull();
    expect(decidirTecla(tecla('Enter', { ctrlKey: true }), ctx({ emSelect: true }))).toBeNull();
  });
  it('Tab no último volta ao primeiro; Shift+Tab no primeiro vai ao último; no meio passa', () => {
    expect(decidirTecla(tecla('Tab'), ctx({ focoNoUltimo: true }))).toBe('focar-primeiro');
    expect(decidirTecla(tecla('Tab', { shiftKey: true }), ctx({ focoNoPrimeiro: true }))).toBe('focar-ultimo');
    expect(decidirTecla(tecla('Tab'), ctx())).toBeNull();
    expect(decidirTecla(tecla('Tab', { shiftKey: true }), ctx({ focoNoUltimo: true }))).toBeNull();
  });
  it('foco fora da janela é puxado para dentro; sem focáveis ou sem trap, o Tab passa', () => {
    expect(decidirTecla(tecla('Tab'), ctx({ focoDentro: false }))).toBe('focar-primeiro');
    expect(decidirTecla(tecla('Tab', { shiftKey: true }), ctx({ focoDentro: false }))).toBe('focar-ultimo');
    expect(decidirTecla(tecla('Tab'), ctx({ nItens: 0, focoDentro: false }))).toBeNull();
    expect(decidirTecla(tecla('Tab'), ctx({ gerenciar: false, focoNoUltimo: true }))).toBeNull();
  });
});

describe('Janela: posição e tamanho lembrados por id, e limites', () => {
  afterEach(() => vi.unstubAllGlobals());
  const memoria = (): void => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
  };
  it('cada id guarda o seu retângulo e esquecer um não apaga o outro', () => {
    memoria();
    guardarJanela('tipo-parede', { x: 10, y: 20, w: 500, h: 300 });
    guardarJanela('materiais', { x: 50, y: 60, w: 900, h: 600 });
    expect(carregarJanela('tipo-parede')).toEqual({ x: 10, y: 20, w: 500, h: 300 });
    expect(carregarJanela('materiais')).toEqual({ x: 50, y: 60, w: 900, h: 600 });
    expect(carregarJanela('outra')).toBeNull();
    esquecerJanela('tipo-parede');
    expect(carregarJanela('tipo-parede')).toBeNull();
    expect(carregarJanela('materiais')).not.toBeNull();
  });
  it('o retângulo lembrado volta clampado quando a tela encolheu', () => {
    memoria();
    guardarJanela('grande', { x: 400, y: 300, w: 1200, h: 800 });
    const area = { w: 1000, h: 600 };
    const r = ajustar(carregarJanela('grande')!, limitesDe('XG', area), area);
    expect(r.x + r.w).toBeLessThanOrEqual(area.w);
    expect(r.y + r.h).toBeLessThanOrEqual(area.h);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
  });
  it('arrastar e redimensionar nunca deixam o título fora da tela (arraste extremo nos quatro cantos)', () => {
    for (const [dx, dy] of [[-5000, -5000], [5000, -5000], [-5000, 5000], [5000, 5000]] as const) {
      const r = mover(R, dx, dy, AREA);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(AREA.w);
      expect(r.y + r.h).toBeLessThanOrEqual(AREA.h);
    }
  });
  it('redimensionar por qualquer borda respeita mínimo e máximo', () => {
    for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const) {
      for (const [dx, dy] of [[-5000, -5000], [5000, 5000]] as const) {
        const r = redimensionar(R, d, dx, dy, LIM, AREA);
        expect(r.w, `${d} ${dx}`).toBeGreaterThanOrEqual(LIM.minW);
        expect(r.w).toBeLessThanOrEqual(LIM.maxW);
        expect(r.h).toBeGreaterThanOrEqual(LIM.minH);
        expect(r.h).toBeLessThanOrEqual(LIM.maxH);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(AREA.w);
        expect(r.y + r.h).toBeLessThanOrEqual(AREA.h);
      }
    }
  });
});
