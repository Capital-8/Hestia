/**
 * W17a — cartão de dicas do modo Render.
 *
 * O ambiente do repositório é `node` (sem jsdom/testing-library instalados), então o contrato de
 * abrir/fechar é provado no redutor puro (`reduzirDicas`) e no markup SSR (`aria-expanded` e
 * conteúdo). As linhas de céu são provadas com uma tabela de teste: mudar `ATALHOS_CEU` muda a dica.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ATALHOS_CEU, type AtalhoCeu } from '../../../render/camera/atalhosCeu.ts';
import {
  DE_RENDER,
  EN_RENDER,
  ES_RENDER,
  FR_RENDER,
  IT_RENDER,
  PL_RENDER,
  PT_RENDER,
} from '../../../editor/i18n/areas/render.ts';
import { chavesDicas, gruposDicas, linhasCeu } from './dicasRender.ts';
import { DicasRender, reduzirDicas } from './DicasRender.tsx';

const TABELA: readonly AtalhoCeu[] = [
  { tipo: 'hora', botao: 2, shift: true, ctrl: false, alt: false, pxPorVolta: 1000, rotulo: 'rv_ceu_time', desfazer: 'render.undo.sunTime' },
  { tipo: 'data', botao: 2, shift: true, ctrl: true, alt: false, pxPorVolta: 1000, rotulo: 'rv_ceu_date', desfazer: 'render.undo.sunDate' },
  { tipo: 'norte', botao: 2, shift: true, ctrl: false, alt: true, pxPorVolta: 1000, rotulo: 'rv_ceu_north', desfazer: 'render.undo.sunNorth' },
];

/** Tabela trocada: prova que a dica lê a tabela em vez de repetir texto fixo. */
const TABELA_TESTE: readonly AtalhoCeu[] = [
  { tipo: 'hora', botao: 0, shift: false, ctrl: true, alt: false, pxPorVolta: 500, rotulo: 'rv_ceu_time', desfazer: 'render.undo.sunTime' },
  { tipo: 'norte', botao: 1, shift: false, ctrl: false, alt: true, pxPorVolta: 2000, rotulo: 'rv_ceu_north', desfazer: 'render.undo.sunNorth' },
];

describe('linhas de céu derivadas de ATALHOS_CEU', () => {
  it('tabela canônica: Shift+botão direito, Ctrl+Shift+botão direito e Alt+Shift+botão direito', () => {
    expect(linhasCeu(TABELA)).toEqual([
      { id: 'ceu-hora', teclas: ['Shift'], botoes: ['direito'], descricao: 'rv_dicas_ceu_hora' },
      { id: 'ceu-data', teclas: ['Ctrl', 'Shift'], botoes: ['direito'], descricao: 'rv_dicas_ceu_data' },
      { id: 'ceu-norte', teclas: ['Alt', 'Shift'], botoes: ['direito'], descricao: 'rv_dicas_ceu_norte' },
    ]);
  });

  it('mudar a tabela muda teclas e botão mostrados', () => {
    expect(linhasCeu(TABELA_TESTE)).toEqual([
      { id: 'ceu-hora', teclas: ['Ctrl'], botoes: ['esquerdo'], descricao: 'rv_dicas_ceu_hora' },
      { id: 'ceu-norte', teclas: ['Alt'], botoes: ['meio'], descricao: 'rv_dicas_ceu_norte' },
    ]);
    expect(linhasCeu(TABELA_TESTE)).not.toEqual(linhasCeu(ATALHOS_CEU));
  });

  it('o grupo de céu usa a tabela injetada e os quatro grupos aparecem na ordem de leitura', () => {
    const grupos = gruposDicas(TABELA_TESTE);
    expect(grupos.map((grupo) => grupo.id)).toEqual(['navegacao', 'ceu', 'captura', 'rapidas']);
    expect(grupos.find((grupo) => grupo.id === 'ceu')?.itens).toEqual(linhasCeu(TABELA_TESTE));
  });

  it('navegação lista só gestos reais de NAVEGACAO_ENSCAPE (amostra literal)', () => {
    const navegacao = gruposDicas(TABELA)[0];
    if (!navegacao) throw new Error('grupo de navegação ausente');
    expect(navegacao.itens.map((item) => item.id)).toEqual([
      'nav-olhar',
      'nav-orbitar',
      'nav-pan',
      'nav-roda',
      'nav-andar',
      'nav-caminhada',
      'nav-setas',
      'nav-q/e',
      'nav-velocidade',
      'nav-enquadrar',
      'nav-home',
      'nav-ponto',
      'nav-vista-salvar',
      'nav-vista-ir',
      'nav-escapar',
    ]);
    expect(navegacao.itens.find((item) => item.id === 'nav-velocidade')?.teclas).toEqual(['Shift', 'Ctrl']);
    expect(navegacao.itens.find((item) => item.id === 'nav-orbitar')?.botoes).toEqual(['direito']);
    expect(navegacao.itens.find((item) => item.id === 'nav-pan')?.botoes).toEqual(['meio']);
    expect(navegacao.itens.find((item) => item.id === 'nav-ponto')?.descricao).toBe('rv_dicas_nav_ponto');
    expect(navegacao.itens.find((item) => item.id === 'nav-vista-ir')?.teclas).toEqual(['1…9']);
    // W28-C2: a barra de espaço alterna voo e caminhada.
    expect(navegacao.itens.find((item) => item.id === 'nav-caminhada')?.teclas).toEqual(['Espaço']);
  });
});

describe('chaves i18n do cartão nos sete idiomas', () => {
  const CHAVES_GLOBAIS = ['rv_dicas_abrir', 'rv_dicas_fechar', 'rv_dicas_titulo', 'rv_dicas_rato_esquerdo', 'rv_dicas_rato_direito', 'rv_dicas_rato_meio'] as const;
  const DICIONARIOS = { pt: PT_RENDER, en: EN_RENDER, es: ES_RENDER, de: DE_RENDER, fr: FR_RENDER, it: IT_RENDER, pl: PL_RENDER } as const;

  it('toda chave de grupo/item/global existe e não está vazia em pt, en, es, de, fr, it e pl', () => {
    const chaves = [...chavesDicas(gruposDicas(TABELA)), ...CHAVES_GLOBAIS];
    expect(chaves.length).toBe(36);
    for (const [lang, dicionario] of Object.entries(DICIONARIOS)) {
      for (const chave of chaves) {
        const texto = (dicionario as Record<string, string>)[chave] ?? '';
        expect(typeof texto, `${lang}:${chave}`).toBe('string');
        expect(texto.length, `${lang}:${chave}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('abrir/fechar', () => {
  it('redutor alterna e fecha (Esc/clique fora usam `fechar`)', () => {
    expect(reduzirDicas(false, 'alternar')).toBe(true);
    expect(reduzirDicas(true, 'alternar')).toBe(false);
    expect(reduzirDicas(true, 'fechar')).toBe(false);
    expect(reduzirDicas(false, 'abrir')).toBe(true);
  });

  it('fechado: botão acessível com aria-expanded=false e sem cartão', () => {
    const markup = renderToStaticMarkup(createElement(DicasRender, { tabela: TABELA }));
    expect(markup).toContain('class="rv-dicas-btn"');
    expect(markup).toContain('aria-label="Abrir dicas do modo Render"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).not.toContain('role="dialog"');
  });

  it('aberto: aria-expanded=true, role=dialog e os quatro grupos com teclas em <kbd>', () => {
    const markup = renderToStaticMarkup(createElement(DicasRender, { tabela: TABELA, abertoInicial: true }));
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('Navegação');
    expect(markup).toContain('Céu e luz do dia');
    expect(markup).toContain('Captura e galeria');
    expect(markup).toContain('Dicas rápidas');
    expect(markup).toContain('<kbd class="rv-dicas-kbd">Shift</kbd>');
    expect(markup).toContain('<kbd class="rv-dicas-kbd rv-dicas-kbd-rato">botão direito</kbd>');
    expect(markup).not.toContain('style=');
  });

  it('cartão aberto acompanha uma tabela de céu trocada', () => {
    const markup = renderToStaticMarkup(createElement(DicasRender, { tabela: TABELA_TESTE, abertoInicial: true }));
    expect(markup).toContain('Hora do dia: arraste na horizontal');
    expect(markup).toContain('Azimute do norte: arraste na horizontal');
    expect(markup).not.toContain('Data: arraste na horizontal');
  });
});
