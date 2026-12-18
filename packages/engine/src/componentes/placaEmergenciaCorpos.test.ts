import { beforeEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  facePlacaCacheStats,
  facePlacaPartes,
  familiaDaBiblioteca,
  limparCacheFacePlaca,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';
import { corposDaPlaca, limparCacheCorposPlaca, placaCorposCacheStats } from './placaCorpos.ts';

const FAMILIAS = ['fam_inc_voce_aqui', 'fam_inc_ponto_encontro'] as const;
type FamiliaEmergencia = (typeof FAMILIAS)[number];

const familia = (id: FamiliaEmergencia): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

function proyectoCom(id: FamiliaEmergencia, n = 1): { p: Project; comps: Component[] } {
  const p = createEmptyProject('pt');
  const f = familia(id);
  p.componentFamilies = { [f.id]: f };
  const comps: Component[] = [];
  for (let i = 0; i < n; i++) {
    const c: Component = {
      id: `c${i}`, kind: 'component', familyId: id, typeId: 'padrao',
      levelId: p.levels[0]!.id, order: i, x: (i % 10) * 2 + 1, y: Math.floor(i / 10) * 2 + 1, z: 0,
      rotation: (i % 4) * 0.3, mirrored: i % 2 === 1, mark: `c${i}`,
    };
    p.elements[c.id] = c;
    comps.push(c);
  }
  return { p, comps };
}

function verticesDosCorpos(res: ReturnType<typeof resolverFamilia>): { posicoes: number[]; materiais: Set<string> } {
  const posicoes: number[] = [];
  const materiais = new Set<string>();
  for (const c of res.corpos ?? []) {
    if (c.material !== null) materiais.add(c.material);
    if (c.forma.tipo !== 'malha') continue;
    posicoes.push(...c.forma.posicoes);
  }
  return { posicoes, materiais };
}

describe('face 3D dos marcadores do plano de emergência', () => {
  beforeEach(() => {
    limparCacheFacePlaca();
    limparCacheCorposPlaca();
  });

  it('você está aqui: quadro claro, moldura verde, planta/marcador e título no 3D, sem madeira', () => {
    const f = familia('fam_inc_voce_aqui');
    const res = resolverFamilia(f, { lang: 'pt' });
    expect(res.erros).toEqual([]);
    const { posicoes, materiais } = verticesDosCorpos(res);
    expect(materiais.has('comp_placa_branco')).toBe(true);
    expect(materiais.has('comp_placa_verde')).toBe(true);
    expect(materiais.has('comp_placa_preto')).toBe(true);
    expect(materiais.has('comp_placa_vermelho')).toBe(true);
    expect(materiais.has('comp_corpo')).toBe(false);
    for (const m of materiais) expect(m.startsWith('comp_placa_')).toBe(true);
    // Peças da família também usam material da biblioteca (sem mat_* que caia em acabamento de madeira).
    expect(res.pecas.every((p) => p.material === null || p.material.startsWith('comp_'))).toBe(true);
    expect(res.pecas.some((p) => p.material === 'comp_corpo')).toBe(false);
    // Face na frente do painel (y ≈ -4,2 a -4,6 mm) e na altura de instalação (1,30 a 1,75 m).
    const ys = posicoes.filter((_, i) => i % 3 === 1);
    const zs = posicoes.filter((_, i) => i % 3 === 2);
    expect(Math.min(...ys)).toBeLessThan(-0.004);
    expect(Math.max(...ys)).toBeLessThan(0);
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(1.3 - 1e-6);
    expect(Math.max(...zs)).toBeLessThanOrEqual(1.75 + 1e-6);
  });

  it('cor desenhada sobre outra sobe um degrau: o título claro fica à frente da faixa verde (sem faces no mesmo plano)', () => {
    const res = resolverFamilia(familia('fam_inc_voce_aqui'), { lang: 'pt' });
    const frente = (material: string): number => Math.min(
      ...(res.corpos ?? [])
        .filter((c) => c.material === material && c.forma.tipo === 'malha')
        .flatMap((c) => (c.forma.tipo === 'malha' ? c.forma.posicoes.filter((_, i) => i % 3 === 1) : [])),
    );
    // Base do painel em y = −4 mm; forma no primeiro degrau para em −4,6 mm, a que está sobre outra cor em −5,1 mm.
    expect(frente('comp_placa_branco')).toBeLessThan(-0.005);
  });

  it('ponto de encontro: placa verde com pictograma e texto no alto do poste, sem madeira', () => {
    const f = familia('fam_inc_ponto_encontro');
    const res = resolverFamilia(f, { lang: 'pt' });
    expect(res.erros).toEqual([]);
    const { posicoes, materiais } = verticesDosCorpos(res);
    expect(materiais.has('comp_placa_verde')).toBe(true);
    expect(materiais.has('comp_placa_claro_foto')).toBe(true);
    expect(materiais.has('comp_corpo')).toBe(false);
    for (const m of materiais) expect(m.startsWith('comp_placa_')).toBe(true);
    expect(res.pecas.every((p) => p.material === null || p.material.startsWith('comp_'))).toBe(true);
    expect(res.pecas.some((p) => p.material === 'comp_corpo')).toBe(false);
    const ys = posicoes.filter((_, i) => i % 3 === 1);
    const zs = posicoes.filter((_, i) => i % 3 === 2);
    // Face à frente do poste (yPlaca = L/2 − 30 − P = 250 mm menos o relevo) e no alto (base em H − A = 1,55 m).
    expect(Math.max(...ys)).toBeLessThan(0.25);
    expect(Math.min(...ys)).toBeGreaterThan(0.247);
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(1.55 - 1e-6);
    expect(Math.max(...zs)).toBeLessThanOrEqual(2.4 + 1e-6);
  });

  it('a face tem texto: o título desenhado muda com o idioma nos dois marcadores', () => {
    for (const id of FAMILIAS) {
      const f = familia(id);
      const conteudo = id === 'fam_inc_voce_aqui' ? 'voce_aqui' : 'ponto_encontro';
      const pt = resolverFamilia(f, { lang: 'pt' });
      const en = resolverFamilia(f, { lang: 'en' });
      expect(facePlacaPartes({ conteudo, modo: 'figura_texto', lang: 'pt', largura: 600, altura: 450, tecnologia: 'fotoluminescente' }).texto.length).toBeGreaterThan(0);
      const vp = verticesDosCorpos(pt).posicoes.length;
      const ve = verticesDosCorpos(en).posicoes.length;
      expect(vp).toBeGreaterThan(0);
      expect(vp).not.toBe(ve);
    }
  });

  it('200 instâncias não refazem a face nem a geometria; só as posições/giros mudam', () => {
    for (const id of FAMILIAS) {
      limparCacheFacePlaca();
      limparCacheCorposPlaca();
      const { p, comps } = proyectoCom(id, 200);
      const resolucoes = comps.map((c) => resolverComponente(p, c));
      expect(new Set(resolucoes).size).toBe(1);
      expect(resolucoes[0]!.corpos!.length).toBeGreaterThan(0);
      expect(facePlacaCacheStats().calculos).toBe(1);
      expect(placaCorposCacheStats().calculos).toBe(1);
      // A mesma resolução (e os mesmos arrays de malha) vale para as 200 instâncias.
      for (const r of resolucoes) expect(r).toBe(resolucoes[0]);
    }

    // Chamadas diretas repetidas também reaproveitam a geometria em cache.
    limparCacheCorposPlaca();
    const f = familia('fam_inc_voce_aqui');
    const a = corposDaPlaca(f, { L: 600, A: 450, P: 20, hInst: 1300 }, { lang: 'pt' });
    for (let i = 0; i < 199; i++) expect(corposDaPlaca(f, { L: 600, A: 450, P: 20, hInst: 1300 }, { lang: 'pt' })).toBe(a);
    expect(placaCorposCacheStats().calculos).toBe(1);
    expect(placaCorposCacheStats().hits).toBe(199);
  });
});
