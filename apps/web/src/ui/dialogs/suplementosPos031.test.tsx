import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ALL_CAPABILITIES_V2 } from '@hestia/plugin-api';
import { afterEach, describe, expect, it } from 'vitest';
import { I18N, useI18n } from '../../editor/i18n.ts';
import type { CatalogClient, CatalogEntry } from '../../plugins/catalog.ts';
import type { SupplementRuntime, SupplementRow } from '../../plugins/supRuntime.ts';
import { Icon, hasIcon } from '../Icon.tsx';
import { CatalogDetail, CatalogRow } from './CatalogCard.tsx';
import { SupplementCard } from './SupplementCard.tsx';
import { RISK_ICON, SupplementReview, capIcon } from './SupplementReview.tsx';
import { SupplementsDialog } from './SupplementsDialog.tsx';
import { subtituloDaAba } from './supplementsDialogState.ts';

const css = readFileSync(new URL('./Supplements.css', import.meta.url), 'utf8');
const noop = (): void => undefined;

const client = { loadImage: async () => ({ ok: false as const, code: 'network' as const }) } as unknown as CatalogClient;
const rt = { log: { entries: () => [] } } as unknown as SupplementRuntime;

const ENTRY: CatalogEntry = {
  id: 'dev.exemplo.cat',
  name: 'Exemplo do catálogo',
  version: '2.0.0',
  author: 'Fulana',
  license: 'MIT',
  description: { pt: 'Descrição curta em português.', en: 'Short English description.' },
  image: 'https://raw.githubusercontent.com/example/repo/main/imagens/dev.exemplo.cat.png',
  package: { url: 'https://raw.githubusercontent.com/example/repo/main/pacotes/dev.exemplo.cat/2.0.0.hestiapkg', sha256: 'a'.repeat(64), size: 100 },
  permissions: ['model.read', 'model.write', 'io.file', 'jobs.run', 'view.overlay'],
  badge: 'reviewed',
};

function row(over: Partial<SupplementRow> = {}): SupplementRow {
  return {
    id: 'dev.exemplo.cat',
    name: 'Exemplo do catálogo',
    version: '1.0.0',
    runtime: 'script',
    description: 'Descrição completa do suplemento.',
    requested: ['model.read', 'model.write', 'plugindata.rw'],
    grants: [],
    enabled: false,
    source: 'package',
    state: 'disabled',
    author: 'Fulana',
    dataSchema: 1,
    installedAt: 1,
    ...over,
  };
}

function regra(seletor: string): string {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

afterEach(() => useI18n.setState({ lang: 'pt' }));

describe('D12: todas as permissões têm ícone válido do kit', () => {
  it('percorre todas as capacidades conhecidas e exige desenho registrado e sem HTML no atributo d', () => {
    for (const cap of ALL_CAPABILITIES_V2) {
      const nome = capIcon(cap);
      expect(hasIcon(nome), `${cap} -> ${nome}`).toBe(true);
      expect(nome, cap).not.toBe('lock');
      const html = renderToStaticMarkup(createElement(Icon, { name: nome }));
      expect(html, cap).not.toContain('d=""');
      expect(html, cap).not.toContain('d="<');
      expect(html, cap).toContain('viewBox="');
    }
  });

  it('a permissão de tarefas em segundo plano tem um ícone de traço, não o HTML antigo', () => {
    expect(capIcon('jobs.run')).toBe('play');
    const html = renderToStaticMarkup(createElement(Icon, { name: capIcon('jobs.run') }));
    expect(html).toContain('<path d="M7 5');
    expect(html).not.toContain('class="ic-ac"');
  });
});

describe('melhoria 8: ícones de permissão sem repetição entre ler o modelo e sobrepor a vista', () => {
  it('model.read e view.overlay usam desenhos diferentes e existentes', () => {
    expect(capIcon('model.read')).toBe('layers');
    expect(capIcon('view.overlay')).not.toBe(capIcon('model.read'));
    expect(hasIcon(capIcon('view.overlay'))).toBe(true);
  });
});

describe('melhoria 6: risco baixo com escudo verde', () => {
  it('usa o escudo do kit e a cor de confirmação do tema', () => {
    expect(RISK_ICON.low).toBe('shieldCheck');
    expect(regra(".sup-risk-group[data-risk='low'] .sup-risk-head")).toContain('color: var(--ok)');
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementReview, {
      row: row({ requested: ['model.read'], state: 'needs-grant' }), warnings: [], busy: false, error: null, onGrant: noop, onLater: noop,
    }));
    expect(html).toContain('data-risk="low"');
    expect(html).toContain('Risco baixo');
    expect(html).not.toContain('ic-ac');
  });
});

describe('melhoria 7: avisos em laranja com contraste legível', () => {
  it('usa a cor de aviso do kit e tamanho maior que o antigo', () => {
    const r = regra('.sup-warn-line');
    expect(r).toContain('color: var(--warn)');
    const tamanho = Number(r.match(/font-size:\s*([\d.]+)px/)?.[1]);
    expect(tamanho).toBeGreaterThanOrEqual(12.5);
    expect(r).toMatch(/font-weight:\s*(?:500|600)/);
  });
});

describe('melhoria 2: imagem do detalhe menor', () => {
  it('a imagem do catálogo e a arte do instalado ficam perto de um quinto do painel', () => {
    const img = regra('.sup-catalog-img.lg');
    const arte = regra('.sup-detail-art');
    expect(Number(img.match(/height:\s*([\d.]+)px/)?.[1])).toBeLessThanOrEqual(120);
    expect(Number(arte.match(/height:\s*([\d.]+)px/)?.[1])).toBeLessThanOrEqual(100);
  });
});

describe('melhoria 3: subtítulo do cabeçalho conforme a aba', () => {
  it('mostra Suplementos instalados na aba Instalados e Catálogo de suplementos na aba Catálogo', () => {
    expect(subtituloDaAba('installed', (k) => I18N.pt[k])).toBe('Suplementos instalados');
    expect(subtituloDaAba('catalog', (k) => I18N.pt[k])).toBe('Catálogo de suplementos');
    expect(subtituloDaAba('catalog', (k) => I18N.en[k])).toBe('Add-in catalog');
    expect(subtituloDaAba('catalog', (k) => I18N.es[k])).toBe('Catálogo de complementos');
    const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    for (const lang of langs) {
      expect(I18N[lang].sup_sub_catalog.trim(), lang).toBeTruthy();
      expect(I18N[lang].sup_sub.trim(), lang).toBeTruthy();
    }
  });
});

describe('melhoria 4: barra única na aba Instalados', () => {
  it('busca, filtros, ferramentas externas e instalação ficam na mesma barra sem quebra de linha', () => {
    expect(regra('.sup-toolbar')).toContain('flex-wrap: nowrap');
    expect(regra('.sup-install-row')).toContain('flex-wrap: nowrap');
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementsDialog));
    expect((html.match(/class="sup-toolbar"/g) ?? []).length).toBe(1);
    const barra = html.slice(html.indexOf('class="sup-toolbar"'), html.indexOf('class="sup-status-msg"'));
    expect(barra).toContain('Ferramentas externas');
    expect(barra).toContain('Instalar suplemento');
    expect(barra).toContain('Buscar suplementos');
  });
});

describe('melhoria 5: selo Bloqueado na linha da lista', () => {
  it('linha do catálogo bloqueada mostra selo Bloqueado', () => {
    useI18n.setState({ lang: 'pt' });
    const bloqueada = renderToStaticMarkup(createElement(CatalogRow, {
      entry: ENTRY, client, bloqueado: true, onSelect: noop, onInstall: noop, onUpdate: noop,
    }));
    expect(bloqueada).toContain('sup-badge blocked');
    expect(bloqueada).toContain('Bloqueado');
    const livre = renderToStaticMarkup(createElement(CatalogRow, {
      entry: ENTRY, client, bloqueado: false, onSelect: noop, onInstall: noop, onUpdate: noop,
    }));
    expect(livre).not.toContain('sup-badge blocked');
  });

  it('linha de instalado bloqueado também mostra o selo', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementCard, {
      r: row({ state: 'active', enabled: true }), rt, blockedReason: 'falha de segurança', onSelect: noop, onReview: noop, onContent: noop, onUpdate: noop,
    }));
    expect(html).toContain('sup-badge blocked');
    expect(html).toContain('Bloqueado');
  });
});

describe('D14 + melhoria 1: rodapé fixo com a ação principal no detalhe', () => {
  it('ações ficam em rodapé sticky com fundo, borda e depois das permissões', () => {
    const r = regra('.sup-detail-actions');
    expect(r).toContain('position: sticky');
    expect(r).toContain('bottom: 0');
    expect(r).toContain('background: var(--panel)');
    expect(r).toContain('border-top');
    expect(regra('.sup-detail')).toContain('padding-bottom: 0');
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(CatalogDetail, {
      entry: ENTRY, client, onInstall: noop, onUpdate: noop, onRemove: noop,
    }));
    expect(html.indexOf('sup-detail-actions')).toBeGreaterThan(html.indexOf('sup-detail-perms'));
    expect(html).toContain('Instalar');
  });
});

describe('textos novos nos 7 idiomas e sem chave crua em PT/EN/ES', () => {
  it('selo Bloqueado existe nos 7 idiomas', () => {
    const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    for (const lang of langs) {
      expect(I18N[lang].sup_badge_blocked.trim(), lang).toBeTruthy();
    }
    expect(I18N.pt.sup_badge_blocked).toBe('Bloqueado');
    expect(I18N.en.sup_badge_blocked).toBe('Blocked');
    expect(I18N.es.sup_badge_blocked).toBe('Bloqueado');
  });

  it('PT, EN e ES renderizam os componentes novos sem chave crua', () => {
    for (const lang of ['pt', 'en', 'es'] as const) {
      useI18n.setState({ lang });
      const html = [
        renderToStaticMarkup(createElement(CatalogRow, { entry: ENTRY, client, bloqueado: true, onSelect: noop, onInstall: noop, onUpdate: noop })),
        renderToStaticMarkup(createElement(SupplementCard, { r: row({ blockedReason: 'x' }), rt, onSelect: noop, onReview: noop, onContent: noop, onUpdate: noop })),
        renderToStaticMarkup(createElement(CatalogDetail, { entry: ENTRY, client, onInstall: noop, onUpdate: noop, onRemove: noop })),
        renderToStaticMarkup(createElement(SupplementReview, { row: row({ requested: ['jobs.run', 'view.overlay'], state: 'needs-grant' }), warnings: ['unsigned'], busy: false, error: null, onGrant: noop, onLater: noop })),
      ].join('\n');
      expect(html, lang).not.toMatch(/\bsup[a-z]*_[a-z_]+\b/);
    }
  });
});
