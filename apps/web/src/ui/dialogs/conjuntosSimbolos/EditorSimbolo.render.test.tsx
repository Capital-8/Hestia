import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { conjuntoPadraoDoPrograma, criarConjuntoSimbolos, type ConjuntoSimbolos, type DesenhoSimbolo } from '@hestia/model';
import { t, useI18n } from '../../../editor/i18n.ts';
import { EditorSimbolo } from './EditorSimbolo.tsx';

/*
 * Render do editor completo (SSR) em português: ferramentas, captura, tela, âncoras, prévia nas três escalas e dois
 * fundos, variantes/regras, arquivo e biblioteca; tudo pelo kit (sem input number/checkbox/select cru nem estilo solto).
 */

function desenho(): DesenhoSimbolo {
  return {
    id: 'desenho_fam_tomada', nome: 'Tomada', vistas: ['planta'], plano: 'xy', ancora: 'centro',
    primitivos: [
      { tipo: 'linha', de: [-2, 0], ate: [2, 0], traco: 0.35, cor: 'vermelho-preventivo' },
      { tipo: 'retangulo', de: [-2, -1], ate: [2, 1] },
      { tipo: 'texto', posicao: [0, 0], texto: 'T', altura: 1.8 },
    ],
    ancoras: { insercao: [0, 0], ligacao: { ponto: [2, 0], direcaoGraus: 90 }, etiqueta: [0, 1] },
  };
}

function html(lang: 'pt' | 'en' = 'pt'): string {
  useI18n.setState({ lang });
  const conjunto: ConjuntoSimbolos = {
    ...criarConjuntoSimbolos('c1', 'Escritório', 'papel'),
    desenhos: { fam_tomada_2p_t: desenho() },
    regrasVariantes: [{ id: 'r1', familiaId: 'fam_tomada_2p_t', variante: 'baixa', situacao: 'parede', alturaMaxMm: 800 }],
  };
  return renderToStaticMarkup(createElement(EditorSimbolo, {
    desenho: desenho(),
    familiaId: 'fam_tomada_2p_t',
    conjunto,
    chaveAtual: 'fam_tomada_2p_t',
    familias: [{ id: 'fam_tomada_2p_t', nome: 'Tomada 2P' }],
    tipos: ['padrao'],
    aoMudarDesenho: () => undefined,
    aoMudarConjunto: () => undefined,
    aoSelecionarChave: () => undefined,
  }));
}

describe('editor completo de símbolos: render', () => {
  it('mostra ferramentas, captura, desfazer/refazer, tela e âncoras', () => {
    const out = html();
    for (const texto of ['Editor de símbolos 2D', 'Ferramentas', 'Linha', 'Polilinha', 'Retângulo', 'Círculo', 'Arco', 'Elipse', 'Polígono preenchido', 'Texto', 'Hachura', 'Grade 0,25 mm', 'Ortogonal', 'No ponto', 'Desfazer', 'Refazer', 'Pontos de ancoragem', 'Ponto de inserção', 'Ligação de eletroduto/cabo', 'Chamada de etiqueta']) {
      expect(out).toContain(texto);
    }
    expect(out).toContain('class="ed-tela"');
    expect(out).toContain('data-ancora="insercao"');
    expect(out).toContain('data-ancora="ligacao"');
    expect(out).toContain('data-ancora="etiqueta"');
  });

  it('mostra a prévia nas três escalas e nos dois fundos, as variantes/regras, arquivo e biblioteca', () => {
    const out = html();
    expect(out.match(/data-escala=/g)).toHaveLength(6);
    expect(out.match(/data-tema=/g)).toHaveLength(6);
    for (const s of ['1:50', '1:100', '1:200']) expect(out).toContain(s);
    expect(out).toContain('Fundo claro');
    expect(out).toContain('Fundo escuro');
    expect(out).toContain('Variantes e regras');
    expect(out).toContain('Adicionar regra');
    expect(out).toContain('Exportar símbolo (JSON)');
    expect(out).toContain('Importar símbolo (SVG)');
    expect(out).toContain('Biblioteca do usuário');
    expect(out).toContain('Duplicar símbolo padrão');
    expect(out).toContain('Restaurar padrão');
  });

  it('traduz os textos nos sete idiomas e usa o kit (sem number/checkbox/select cru)', () => {
    expect(t('en', 'es_titulo')).toBe('2D symbol editor');
    expect(t('en', 'es_ferr_poligono')).toBe('Filled polygon');
    expect(t('en', 'es_previa_claro')).toBe('Light background');
    expect(t('es', 'es_titulo')).toBe('Editor de símbolos 2D');
    expect(t('de', 'es_titulo')).toBe('2D-Symboleditor');
    expect(t('fr', 'es_titulo')).toBe('Éditeur de symboles 2D');
    expect(t('it', 'es_titulo')).toBe('Editor di simboli 2D');
    expect(t('pl', 'es_titulo')).toBe('Edytor symboli 2D');
    const out = html();
    expect(out).not.toContain('type="number"');
    const selects = [...out.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
    expect(selects.length).toBeGreaterThan(0);
    expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
    expect(out).toContain('<label class="check">');
    expect(out).not.toMatch(/\bstyle="/);
    expect(out).not.toMatch(/#[0-9a-fA-F]{3,6}/);
  });

  it('o conjunto padrão do programa também renderiza o editor (somente leitura)', () => {
    useI18n.setState({ lang: 'pt' });
    const padrao = conjuntoPadraoDoPrograma();
    const d = padrao.desenhos.fam_caixa_4x2!;
    const out = renderToStaticMarkup(createElement(EditorSimbolo, {
      desenho: d, familiaId: 'fam_caixa_4x2', desabilitado: true, aoMudarDesenho: () => undefined,
    }));
    expect(out).toContain('Editor de símbolos 2D');
    expect(out).toContain('1:200');
  });
});
