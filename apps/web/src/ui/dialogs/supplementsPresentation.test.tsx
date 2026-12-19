import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { I18N, useI18n } from '../../editor/i18n.ts';
import type { CatalogClient, CatalogEntry } from '../../plugins/catalog.ts';
import type { SupplementRuntime, SupplementRow } from '../../plugins/supRuntime.ts';
import { CatalogDetail, CatalogRow } from './CatalogCard.tsx';
import { SupplementCard, SupplementDetail } from './SupplementCard.tsx';
import { SupplementReview, grantAllPermissions, groupCapabilitiesByRisk, togglePermission } from './SupplementReview.tsx';

const client = { loadImage: async () => ({ ok: false as const, code: 'network' as const }) } as unknown as CatalogClient;
const rt = { log: { entries: () => [] } } as unknown as SupplementRuntime;
const noop = (): void => undefined;

const ENTRY: CatalogEntry = {
  id: 'dev.exemplo.cat',
  name: 'Exemplo do catálogo',
  version: '2.0.0',
  author: 'Fulana',
  license: 'MIT',
  description: { pt: 'Descrição curta em português.', en: 'Short English description.' },
  image: 'https://raw.githubusercontent.com/example/repo/main/imagens/dev.exemplo.cat.png',
  package: { url: 'https://raw.githubusercontent.com/example/repo/main/pacotes/dev.exemplo.cat/2.0.0.hestiapkg', sha256: 'a'.repeat(64), size: 100 },
  permissions: ['model.read', 'model.write', 'io.file'],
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

afterEach(() => useI18n.setState({ lang: 'pt' }));

const NEW_KEYS = [
  'sup_filter_updates', 'sup_filter_reviewed', 'sup_help', 'sup_details_open', 'sup_details_title', 'sup_details_back',
  'sup_detail_version', 'sup_badge_unsigned_short', 'sup_badge_folder_short', 'sup_risk_low', 'sup_risk_medium',
  'sup_risk_high', 'sup_risk_high_warn', 'sup_review_grant_all', 'sup_review_choose_each', 'sup_review_details',
  'sup_review_details_hide',
] as const;

describe('lista densa: linha de suplemento instalado', () => {
  it('mostra ícone, nome, versão, autor, selo, descrição, estado e ação; o aviso longo fica só no detalhe', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementCard, {
      r: row({ state: 'active', enabled: true }), rt, onSelect: noop, onReview: noop, onContent: noop, onUpdate: noop,
    }));
    expect(html).toContain('class="sup-row');
    expect(html).toContain('Exemplo do catálogo');
    expect(html).toContain('1.0.0');
    expect(html).toContain('por Fulana');
    expect(html).toContain('Sem assinatura');
    expect(html).toContain('Descrição completa do suplemento.');
    expect(html).toContain('Ativo');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('>Desativar<');
    expect(html).not.toContain('Pacote sem assinatura: instale só de quem você confia.');
  });

  it('linha do catálogo mostra imagem 48 px, nome/versão, autor, selo Revisado com escudo, descrição e Instalar', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(CatalogRow, {
      entry: ENTRY, client, onSelect: noop, onInstall: noop, onUpdate: noop,
    }));
    expect(html).toContain('class="sup-row');
    expect(html).toContain('Exemplo do catálogo');
    expect(html).toContain('2.0.0');
    expect(html).toContain('por Fulana');
    expect(html).toContain('Revisado');
    expect(html).toContain('sup-badge reviewed');
    expect(html).toContain('Descrição curta em português.');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Exemplo do catálogo"');
    expect(html).toContain('>Instalar<');
  });
});

describe('painel de detalhes', () => {
  it('catálogo: imagem grande, descrição completa, licença, versão, autor, permissões, selo e ações', () => {
    useI18n.setState({ lang: 'pt' });
    const community = { ...ENTRY, badge: 'community' as const };
    const html = renderToStaticMarkup(createElement(CatalogDetail, {
      entry: community, client, installed: row({ enabled: true }), blockedReason: 'falha de segurança', onBack: noop,
      onInstall: noop, onUpdate: noop, onRemove: noop, onDisable: noop,
    }));
    expect(html).toContain('Descrição curta em português.');
    expect(html).toContain('Licença: MIT');
    expect(html).toContain('Versão 2.0.0');
    expect(html).toContain('por Fulana');
    expect(html).toContain('Ler o modelo do projeto');
    expect(html).toContain('Alterar o modelo do projeto');
    expect(html).toContain('Ler e gravar arquivos que você escolher');
    expect(html).toContain('Comunidade');
    expect(html).toContain('Selo Comunidade');
    expect(html).toContain('Instalado: 1.0.0');
    expect(html).toContain('>Atualizar<');
    expect(html).toContain('>Remover<');
    expect(html).toContain('>Desativar<');
    expect(html).toContain('Bloqueado no catálogo');
    expect(html).toContain('aria-label="Voltar"');
  });

  it('instalado: descrição completa, aviso em linha, permissões em linguagem humana e ações existentes', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(SupplementDetail, {
      r: row({ state: 'active', enabled: true }), rt, onReview: noop, onContent: noop, onUpdate: noop, onBack: noop,
    }));
    expect(html).toContain('Descrição completa do suplemento.');
    expect(html).toContain('Pacote sem assinatura: instale só de quem você confia.');
    expect(html).toContain('Ler o modelo do projeto');
    expect(html).toContain('Atualizar…');
    expect(html).toContain('Desinstalar');
    expect(html).toContain('Permissões');
    expect(html).toContain('Registro');
    expect(html).toContain('Dados');
    expect(html).toContain('>Desativar<');
  });
});

describe('revisão de permissões por nível de risco', () => {
  it('agrupa por risco baixo, médio e alto, com frase humana, aviso de risco alto e botões principais', () => {
    useI18n.setState({ lang: 'pt' });
    const r = row({ requested: ['model.read', 'ui.commands', 'ui.ribbon', 'model.write', 'io.file'], state: 'needs-grant' });
    const html = renderToStaticMarkup(createElement(SupplementReview, {
      row: r, warnings: ['unsigned'], busy: false, error: null, onGrant: noop, onLater: noop,
    }));
    expect(html).toContain('data-risk="low"');
    expect(html).toContain('data-risk="medium"');
    expect(html).toContain('data-risk="high"');
    expect(html).toContain('Risco baixo');
    expect(html).toContain('Risco médio');
    expect(html).toContain('Risco alto');
    expect(html).toContain('Ler o modelo do projeto');
    expect(html).toContain('Registrar comandos na busca de comandos');
    expect(html).toContain('Alterar o modelo do projeto');
    expect(html).toContain('Ler e gravar arquivos que você escolher');
    expect(html).toContain('Esta permissão dá acesso amplo');
    expect(html).toContain('Pacote sem assinatura: instale só de quem você confia.');
    expect(html).toContain('Permitir tudo e ativar');
    expect(html).toContain('Escolher uma a uma');
    expect(html).toContain('Decidir depois');
    expect(html).not.toContain('ui.ribbon');
    expect(html).not.toContain('model.read');
    expect(html).not.toContain('type="checkbox"');
    expect(groupCapabilitiesByRisk(r.requested).map((g) => g.risk)).toEqual(['low', 'medium', 'high']);
  });

  it('Permitir tudo concede todas as permissões pedidas (mesmo conjunto de marcar todas e confirmar)', () => {
    const r = row({ requested: ['model.read', 'ui.ribbon', 'ui.commands', 'model.write', 'io.file'] });
    const todas = grantAllPermissions(r.requested);
    expect(todas).toEqual(r.requested);
    const marcadas = new Set(r.requested);
    expect([...todas].sort()).toEqual([...marcadas].sort());
    expect(todas).toHaveLength(5);
  });

  it('Escolher uma a uma mantém a regra de dependências atual', () => {
    const requested = ['ui.ribbon', 'ui.commands', 'model.write', 'model.read'];
    let sel = new Set<string>();
    sel = togglePermission(sel, 'ui.ribbon', requested);
    expect([...sel].sort()).toEqual(['ui.commands', 'ui.ribbon']);
    sel = togglePermission(sel, 'ui.commands', requested);
    expect(sel.has('ui.commands')).toBe(false);
    expect(sel.has('ui.ribbon')).toBe(false);
    sel = togglePermission(sel, 'model.write', requested);
    expect(sel.has('model.read')).toBe(true);
  });
});

describe('textos novos nos 7 idiomas', () => {
  const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
  const dic = (l: (typeof langs)[number]): Record<string, string> => I18N[l] as unknown as Record<string, string>;
  const ph = (s: string): string => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');

  it('todas as chaves existem, têm os mesmos marcadores e nenhum idioma repete marcas do português', () => {
    for (const l of langs) {
      for (const k of NEW_KEYS) {
        expect(dic(l)[k]?.trim(), `${l}.${k}`).toBeTruthy();
        expect(ph(dic(l)[k]!), `${l}.${k}`).toBe(ph(dic('pt')[k]!));
        if (l !== 'pt') expect(/ção|ções|ões\b|\bnão\b|\bSelo\b/i.test(dic(l)[k]!), `${l}.${k}: ${dic(l)[k]}`).toBe(false);
      }
    }
  });

  it('componentes não exibem chave crua em nenhum dos 7 idiomas', () => {
    for (const l of langs) {
      useI18n.setState({ lang: l });
      const r = row({ requested: ['model.read', 'model.write', 'io.file'], state: 'needs-grant' });
      const html = [
        renderToStaticMarkup(createElement(SupplementCard, { r, rt, onSelect: noop, onReview: noop, onContent: noop, onUpdate: noop })),
        renderToStaticMarkup(createElement(SupplementReview, { row: r, warnings: ['unsigned'], busy: false, error: null, onGrant: noop, onLater: noop })),
        renderToStaticMarkup(createElement(CatalogDetail, { entry: ENTRY, client, onInstall: noop, onUpdate: noop, onRemove: noop })),
      ].join('\n');
      expect(html, l).not.toMatch(/\b(?:sup|supj|supc|supio|supui)_[a-z0-9_]+\b/);
    }
  });
});
