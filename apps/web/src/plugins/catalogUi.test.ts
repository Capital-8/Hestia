import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { I18N } from '../editor/i18n.ts';
import type { CatalogClient, CatalogEntry } from './catalog.ts';
import { CatalogCard } from '../ui/dialogs/CatalogCard.tsx';
import { CatalogExtraPermissions } from '../ui/dialogs/CatalogPanel.tsx';
import type { SupplementRow } from './supRuntime.ts';

const BASE = 'https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/';
const ENTRY: CatalogEntry = {
  id: 'dev.exemplo.cat',
  name: 'Exemplo do catálogo',
  version: '2.0.0',
  author: 'Fulana',
  license: 'MIT',
  description: { pt: 'Descrição curta em português.', en: 'Short English description.' },
  image: `${BASE}imagens/dev.exemplo.cat.png`,
  package: { url: `${BASE}pacotes/dev.exemplo.cat/2.0.0.hestiapkg`, sha256: 'a'.repeat(64), size: 100 },
  permissions: ['model.read', 'model.write'],
  badge: 'reviewed',
};
const client = { loadImage: async () => ({ ok: false as const, code: 'network' as const }) } as unknown as CatalogClient;
const noop = (): void => undefined;

function row(over: Partial<SupplementRow> = {}): SupplementRow {
  return {
    id: ENTRY.id, name: ENTRY.name, version: '1.0.0', runtime: 'script', description: 'x', requested: [], grants: [],
    enabled: false, source: 'package', state: 'disabled', dataSchema: 1, installedAt: 1, ...over,
  };
}

describe('cartão do catálogo', () => {
  it('mostra imagem, dados, selo Revisado, permissões em linguagem simples e Instalar', () => {
    const html = renderToStaticMarkup(createElement(CatalogCard, {
      entry: ENTRY, client, onInstall: noop, onUpdate: noop, onRemove: noop,
    }));
    expect(html).toContain('Exemplo do catálogo');
    expect(html).toContain('Descrição curta em português.');
    expect(html).toContain('por Fulana');
    expect(html).toContain('2.0.0');
    expect(html).toContain('Licença: MIT');
    expect(html).toContain('Revisado');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Exemplo do catálogo"');
    expect(html).toContain('Ler o modelo do projeto');
    expect(html).toContain('Alterar o modelo do projeto');
    expect(html).toContain('>Instalar<');
    expect(html).not.toContain('>Atualizar<');
  });

  it('mostra Comunidade com aviso extra e botões Atualizar/Remover quando instalado', () => {
    const community = { ...ENTRY, badge: 'community' as const };
    const html = renderToStaticMarkup(createElement(CatalogCard, {
      entry: community, client, installed: row(), onInstall: noop, onUpdate: noop, onRemove: noop,
    }));
    expect(html).toContain('Comunidade');
    expect(html).toContain('Instalado: 1.0.0');
    expect(html).toContain('>Atualizar<');
    expect(html).toContain('>Remover<');
    expect(html).not.toContain('>Instalar<');
    expect(html).toContain('Selo Comunidade');
  });

  it('mostra aviso de bloqueio com Desativar e Remover sem apagar sozinho', () => {
    const html = renderToStaticMarkup(createElement(CatalogCard, {
      entry: ENTRY, client, installed: row({ enabled: true }), blockedReason: 'falha de segurança',
      onInstall: noop, onUpdate: noop, onRemove: noop, onDisable: noop,
    }));
    expect(html).toContain('Bloqueado no catálogo');
    expect(html).toContain('falha de segurança');
    expect(html).toContain('>Desativar<');
    expect(html).toContain('>Remover<');
  });

  it('nunca interpreta HTML vindo dos dados (texto escapado)', () => {
    const evil = { ...ENTRY, description: { pt: '<img src=x onerror=alert(1)>', en: 'x' } };
    const html = renderToStaticMarkup(createElement(CatalogCard, {
      entry: evil, client, onInstall: noop, onUpdate: noop, onRemove: noop,
    }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('textos do catálogo nos 7 idiomas', () => {
  const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
  const dic = (l: (typeof langs)[number]): Record<string, string> => I18N[l] as unknown as Record<string, string>;
  const chaves = Object.keys(I18N.pt).filter((k) => k.startsWith('supc_') || k === 'sup_warn_community' || k === 'sup_tab_installed' || k === 'sup_tab_catalog');
  it('todas as chaves novas existem, têm os mesmos marcadores e não deixam português nos outros idiomas', () => {
    expect(chaves.length).toBeGreaterThan(50);
    const ph = (s: string): string => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
    for (const l of langs) {
      for (const k of chaves) {
        expect(dic(l)[k]?.trim(), `${l}.${k}`).toBeTruthy();
        expect(ph(dic(l)[k]!), `${l}.${k}`).toBe(ph(dic('pt')[k]!));
        if (l !== 'pt') expect(/ção|ções|ões\b|\bnão\b|\bSelo\b/i.test(dic(l)[k]!), `${l}.${k}: ${dic(l)[k]}`).toBe(false);
      }
    }
  });
});

describe('revisão de permissões que o manifesto pede a mais que o catálogo', () => {
  it('mostra a lista REAL de permissões do manifesto com aviso e confirmação', () => {
    const html = renderToStaticMarkup(createElement(CatalogExtraPermissions, {
      name: 'Exemplo do catálogo',
      permissions: ['model.read', 'scene.read', 'io.export'],
      busy: false,
      onConfirm: noop,
      onCancel: noop,
    }));
    expect(html).toContain('pede mais permissões do que o catálogo informa');
    expect(html).toContain('Exemplo do catálogo');
    expect(html).toContain('Ler o modelo do projeto');
    expect(html).toContain('(scene.read)');
    expect(html).toContain('(io.export)');
    expect(html).not.toContain('(model.write)');
    expect(html).toContain('>Instalar mesmo assim<');
    expect(html).toContain('>Cancelar<');
  });
});
