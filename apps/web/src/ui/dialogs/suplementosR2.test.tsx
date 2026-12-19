import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { I18N, useI18n } from '../../editor/i18n.ts';
import type { SupplementRuntime, SupplementRow } from '../../plugins/supRuntime.ts';
import { SupplementDetail } from './SupplementCard.tsx';
import { ReviewActions } from './SupplementReview.tsx';

const css = readFileSync(new URL('./Supplements.css', import.meta.url), 'utf8');
const rt = { log: { entries: () => [] } } as unknown as SupplementRuntime;
const noop = (): void => undefined;

function regra(seletor: string): string {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

function row(over: Partial<SupplementRow> = {}): SupplementRow {
  return {
    id: 'dev.exemplo.cat', name: 'Exemplo do catálogo', version: '1.0.0', runtime: 'script',
    description: 'Descrição completa do suplemento.', requested: ['model.read', 'model.write'],
    grants: ['model.read'], enabled: false, source: 'package', state: 'disabled', author: 'Fulana',
    dataSchema: 1, installedAt: 1, ...over,
  };
}

afterEach(() => useI18n.setState({ lang: 'pt' }));

describe('D29: botão Atualizar alinhado aos demais da barra', () => {
  it('o botão da barra fica em linha (ícone ao lado do texto, mesma altura)', () => {
    const r = regra('.sup-toolbar .btn');
    expect(r).toContain('display: inline-flex');
    expect(r).toContain('align-items: center');
    expect(r).toContain('gap: 4px');
  });
});

describe('D30: escolha individual com primário Conceder e ativar e marca de não concedida', () => {
  it('em Escolher uma a uma o primário é Conceder e ativar, sem Permitir tudo e ativar competindo', () => {
    useI18n.setState({ lang: 'pt' });
    const individual = renderToStaticMarkup(createElement(ReviewActions, {
      individual: true, busy: false, canChoose: true,
      onGrantAll: noop, onGrantSelected: noop, onToggleIndividual: noop, onLater: noop,
    }));
    expect(individual).toMatch(/class="btn primary"[^>]*>Conceder e ativar</);
    expect(individual).not.toContain('Permitir tudo e ativar');
    expect(individual).toContain('Escolher uma a uma');
    expect(individual).toContain('Decidir depois');

    const geral = renderToStaticMarkup(createElement(ReviewActions, {
      individual: false, busy: false, canChoose: true,
      onGrantAll: noop, onGrantSelected: noop, onToggleIndividual: noop, onLater: noop,
    }));
    expect(geral).toMatch(/class="btn primary"[^>]*>Permitir tudo e ativar</);
    expect(geral).not.toContain('>Conceder e ativar<');
  });

  it('o detalhe do instalado marca concedida e não concedida', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementDetail, {
      r: row({ state: 'needs-grant' }), rt, onReview: noop, onContent: noop, onUpdate: noop,
    }));
    expect(html).toContain('já concedida');
    expect(html).toContain('não concedida');
    expect(html).toContain('sup-perm-not-granted');
  });

  it('a marca não concedida existe nos 7 idiomas junto da concedida', () => {
    const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const esperado = { pt: 'não concedida', en: 'not granted', es: 'no concedido', de: 'nicht erteilt', fr: 'non accordée', it: 'non concessa', pl: 'nie nadane' };
    for (const lang of langs) {
      const dic = I18N[lang] as unknown as Record<string, string>;
      expect(dic.sup_review_not_granted, lang).toBe(esperado[lang]);
      expect(dic.sup_review_granted?.trim(), lang).toBeTruthy();
    }
  });
});

describe('D31: um verbo só para remover o suplemento', () => {
  it('o botão do instalado usa o mesmo verbo do catálogo nos 7 idiomas', () => {
    const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    for (const lang of langs) {
      const dic = I18N[lang] as unknown as Record<string, string>;
      expect(dic.sup_btn_uninstall, lang).toBe(dic.supc_btn_remove);
    }
    expect(I18N.pt.sup_btn_uninstall).toBe('Remover');
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementDetail, {
      r: row({ state: 'active', enabled: true }), rt, onReview: noop, onContent: noop, onUpdate: noop,
    }));
    expect(html).toContain('>Remover<');
    expect(html).not.toContain('>Desinstalar<');
  });
});

describe('melhoria 1: cartão de revisão proporcional à janela e painel de confirmação no fluxo', () => {
  it('a revisão ocupa a largura da janela em vez de ficar num cartão pequeno centrado', () => {
    const r = regra('.sup-review');
    expect(r).toContain('width: 100%');
    expect(r).not.toContain('680px');
    expect(regra('.sup-review-stage')).toContain('align-items: stretch');
  });

  it('o painel de confirmação do envio não é absoluto sobre a lista e fica na coluna do catálogo', () => {
    expect(css).not.toMatch(/\.sup-toolbar\s+\.sup-submit-panel\s*\{[^}]*position:\s*absolute/);
    const r = regra('.sup-catalog > .sup-submit-panel');
    expect(r).toContain('width: 100%');
    expect(r).not.toContain('position: absolute');
  });
});
