/** Markup do painel do conta-gotas e do seletor único (convenção do repositório: `react-dom/server`, sem jsdom). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATERIALS } from '@hestia/model';
import { t } from '../../editor/i18n.ts';
import { ContaGotasPainel } from './ContaGotasPainel.tsx';
import { SeletorMateriais } from './SeletorMateriais.tsx';
import { DESTAQUE_PULSO_MS, opacidadeDoPulso } from './destaque3d.ts';

const resumo = { materialId: 'mat_tinta', faces: 12, elementos: 5, pavimentos: 2, elementIds: ['a'], levelIds: ['l'] };
const painel = (extra: Record<string, unknown> = {}): string =>
  renderToStaticMarkup(
    createElement(ContaGotasPainel, {
      resumo,
      nomeMaterial: 'Tinta branca',
      materiais: DEFAULT_MATERIALS.slice(0, 3),
      usados: new Set<string>(),
      selecionados: 0,
      onEditar: vi.fn(),
      onTornarUnico: vi.fn(),
      onSubstituir: vi.fn(),
      onSelecionarTodos: vi.fn(),
      onDesfazer: vi.fn(),
      ...extra,
    }),
  );

describe('ContaGotasPainel', () => {
  it('mostra a contagem "N faces em M elementos, K pavimentos" e as quatro ações mais o desfazer', () => {
    const html = painel();
    expect(html).toContain('12 faces em 5 elementos, 2 pavimentos');
    for (const acao of ['editar', 'unico', 'substituir', 'selecionar', 'desfazer']) expect(html).toContain(`data-acao="${acao}"`);
    expect(html).toContain(t('pt', 'matpro_tornar_unico'));
  });
  it('somente leitura desabilita tornar único e substituir', () => {
    const html = painel({ readOnly: true });
    expect(html).toMatch(/data-acao="unico"[^>]*disabled|disabled[^>]*data-acao="unico"/);
    expect(html).toMatch(/data-acao="substituir"[^>]*disabled|disabled[^>]*data-acao="substituir"/);
  });
  it('sem uso as contagens vão a zero sem quebrar', () => {
    expect(painel({ resumo: { ...resumo, faces: 0, elementos: 0, pavimentos: 0 } })).toContain('0 faces em 0 elementos, 0 pavimentos');
  });
});

describe('SeletorMateriais', () => {
  it('mostra os filtros com contagem (todos, em uso, não usados, favoritos) e um cartão por material', () => {
    const mats = DEFAULT_MATERIALS.slice(0, 4);
    const html = renderToStaticMarkup(createElement(SeletorMateriais, { materiais: mats, usados: new Set([mats[0]!.id]), onEscolher: vi.fn() }));
    expect(html).toContain('Todos (4)');
    expect(html).toContain('Em uso no projeto (1)');
    expect(html).toContain('Não usados (3)');
    expect(html).toContain('Favoritos (0)');
    expect((html.match(/class="sm-card"/g) ?? []).length).toBe(4);
  });
});

describe('destaque 3D', () => {
  it('pulso: começa e termina na tinta fixa, pulsa no meio e nunca passa de 60%', () => {
    expect(opacidadeDoPulso(0)).toBeCloseTo(0.2, 5);
    expect(opacidadeDoPulso(DESTAQUE_PULSO_MS)).toBeCloseTo(0.2, 5);
    expect(opacidadeDoPulso(250)).toBeGreaterThan(0.5);
    for (let ms = 0; ms < DESTAQUE_PULSO_MS; ms += 7) expect(opacidadeDoPulso(ms)).toBeLessThanOrEqual(0.6 + 1e-9);
  });
});

describe('i18n do conta-gotas', () => {
  it('as chaves existem nos 7 idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const k of ['matpro_uso_resumo', 'matpro_substituir', 'matpro_f_em_uso', 'matpro_fundo_noite'] as const) {
        expect(t(lang, k, { faces: 1, elementos: 1, pavimentos: 1, n: 1 }).length).toBeGreaterThan(2);
        expect(t(lang, k)).not.toBe(k);
      }
    }
  });
});
