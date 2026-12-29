import { describe, expect, it } from 'vitest';
import {
  CORES_PLACA,
  createEmptyProject,
  familiaDaBiblioteca,
  materialDoCatalogoUnico,
  resolverMaterialVisualCorpo,
  type Familia,
  type Project,
  type Valor,
} from '@hestia/model';
import { resolverFamilia } from './resolver.ts';
import { resolverComponente } from './instancia.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import { corposDaPlaca } from './placaCorpos.ts';

const placa = (id = 'fam_inc_placa_saida'): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

const resolver = (f: Familia, valores: Record<string, Valor> = {}, extra: { lang?: 'pt' | 'en'; tetoMm?: number } = {}) =>
  resolverFamilia(f, { valores, ...extra });

function normais(res: ReturnType<typeof resolver>): number[][] {
  const m = malhaDosCorpos(res.corpos ?? []).solidas;
  const out: number[][] = [];
  for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
    const i = m.indices[t * 3]!;
    out.push([m.normals[i * 3]!, m.normals[i * 3 + 1]!, m.normals[i * 3 + 2]!]);
  }
  return out;
}

function posicoes(res: ReturnType<typeof resolver>): number[] {
  return malhaDosCorpos(res.corpos ?? []).solidas.positions;
}

describe('corpos gerados das placas (facePlaca)', () => {
  it('fotoluminescente: chapa de 3 mm, face colorida (verde e claro) e geometria sólida legível', () => {
    const f = placa();
    const res = resolver(f);
    expect(res.erros).toEqual([]);
    expect(res.env.Eface).toBe(3);
    const peca = res.pecas.find((p) => p.id === 'placa')!;
    expect(peca.extensao[1]).toBeCloseTo(0.003, 6);
    const materiais = new Set((res.corpos ?? []).map((c) => c.material));
    expect(materiais.has('comp_placa_verde')).toBe(true);
    expect(materiais.has('comp_placa_claro_foto')).toBe(true);
    expect(materialDoCatalogoUnico('comp_placa_verde')?.color).toBe(CORES_PLACA.verde);
    expect(materialDoCatalogoUnico('comp_placa_claro_foto')?.color).toBe(CORES_PLACA.claroFotoluminescente);
    expect(resolverMaterialVisualCorpo('comp_placa_verde')).toBe('comp_placa_verde');
    const m = malhaDosCorpos(res.corpos ?? []).solidas;
    expect(m.indices.length).toBeGreaterThan(30);
    const ys = posicoes(res).filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeLessThan(-0.0005);
    expect(Math.max(...ys)).toBeLessThan(0);
  });

  it('iluminada: caixa de 60 mm e, no modo texto de saída, letras vermelhas sobre fundo branco', () => {
    const f = placa();
    const res = resolver(f, { tecnologia: 'iluminada', modo: 'texto' });
    expect(res.erros).toEqual([]);
    expect(res.env.Eface).toBe(60);
    const peca = res.pecas.find((p) => p.id === 'placa')!;
    expect(peca.extensao[1]).toBeCloseTo(0.06, 6);
    const materiais = new Set((res.corpos ?? []).map((c) => c.material));
    expect(materiais.has('comp_placa_branco')).toBe(true);
    expect(materiais.has('comp_placa_vermelho')).toBe(true);
    expect(materialDoCatalogoUnico('comp_placa_branco')?.color).toBe(CORES_PLACA.branco);
    expect(materialDoCatalogoUnico('comp_placa_vermelho')?.color).toBe(CORES_PLACA.vermelho);
  });

  it('face dupla: frente e verso legíveis, com o verso espelhado em X (não fica texto invertido)', () => {
    const f = placa();
    // Geometria só da figura (modo fixado): o padrão da placa de saída agora é figura e texto.
    const resFrente = resolver(f, { conteudo: 'extintor', face: 'simples', modo: 'figura' });
    const resDupla = resolver(f, { conteudo: 'extintor', face: 'dupla', modo: 'figura' });
    expect(resDupla.erros).toEqual([]);
    const ns = normais(resDupla);
    expect(ns.some((n) => (n[1] ?? 0) < -0.9)).toBe(true);
    expect(ns.some((n) => (n[1] ?? 0) > 0.9)).toBe(true);
    const pos = posicoes(resDupla);
    const ys = pos.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeLessThan(0);
    expect(Math.max(...ys)).toBeGreaterThan(0.003 + 0.0002);
    expect(posicoes(resDupla).length).toBeGreaterThan(posicoes(resFrente).length);
    // As posições X das faces planas do verso são o espelho (L - x) das da frente.
    const xsPlano = (res: ReturnType<typeof resolver>, sinal: 1 | -1): number[] => {
      const m = malhaDosCorpos(res.corpos ?? []).solidas;
      const xs: number[] = [];
      for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
        const i = m.indices[t * 3]!;
        if (Math.abs(m.normals[i * 3 + 1]!) < 0.9) continue;
        if (Math.sign(m.normals[i * 3 + 1]!) !== sinal) continue;
        for (let k = 0; k < 3; k++) {
          const v = m.indices[t * 3 + k]!;
          xs.push(Math.round(m.positions[v * 3]! * 1e4) / 1e4);
        }
      }
      return xs;
    };
    const frente = xsPlano(resDupla, -1);
    const L = Number(resDupla.env.L) / 1000;
    const verso = xsPlano(resDupla, 1).map((x) => Math.round((L - x) * 1e4) / 1e4);
    expect(verso.sort((a, b) => a - b)).toEqual(frente.sort((a, b) => a - b));
  });

  it('bandeira: placa perpendicular à parede (fina em X, larga em Y) e face nos planos ±X', () => {
    const f = placa();
    const res = resolver(f, { montagem: 'bandeira' });
    expect(res.erros).toEqual([]);
    const pos = posicoes(res);
    const xs = pos.filter((_, i) => i % 3 === 0);
    const ys = pos.filter((_, i) => i % 3 === 1);
    const zs = pos.filter((_, i) => i % 3 === 2);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.01);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.28);
    expect(Math.min(...ys)).toBeLessThan(-0.25);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(0.15, 2);
    const ns = normais(res);
    expect(ns.some((n) => (n[0] ?? 0) < -0.9)).toBe(true);
    expect(ns.filter((n) => Math.abs(n[0] ?? 0) > 0.9).length).toBeGreaterThan(20);
    expect(res.pecas.some((p) => p.id === 'placa_bandeira')).toBe(true);
    expect(res.pecas.some((p) => p.id === 'placa')).toBe(false);
  });

  it('suspensa: duas hastes verticais do topo da placa até o teto', () => {
    const f = placa();
    const res = resolver(f, { montagem: 'suspensa' }, { tetoMm: 2800 });
    expect(res.erros).toEqual([]);
    const pos = posicoes(res);
    const zs = pos.filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs)).toBeCloseTo(2.8, 3);
    expect((res.corpos ?? []).some((c) => c.material === 'comp_aco_galv')).toBe(true);
    const xsHaste: number[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      if ((pos[i + 2] ?? 0) > 2.46) xsHaste.push(pos[i] ?? 0);
    }
    expect(xsHaste.length).toBeGreaterThan(0);
    const esquerda = xsHaste.filter((x) => x < 0.15);
    const direita = xsHaste.filter((x) => x > 0.15);
    expect(esquerda.length).toBeGreaterThan(0);
    expect(direita.length).toBeGreaterThan(0);
    expect(Math.min(...xsHaste)).toBeCloseTo(0.06, 2);
    expect(Math.max(...xsHaste)).toBeCloseTo(0.24, 2);
  });

  it('o texto e o conteúdo mudam a geometria gerada; o idioma padrão é o do projeto', () => {
    const f = placa();
    const a = resolver(f, { modo: 'figura_texto', texto: 'SAIDA' });
    const b = resolver(f, { modo: 'figura_texto', texto: 'EXIT' });
    const pa = posicoes(a);
    const pb = posicoes(b);
    expect(pa.length).toBeGreaterThan(0);
    expect(pb.length).toBeGreaterThan(0);
    expect(pa.length).not.toBe(pb.length);
    const pt = resolver(f, { modo: 'figura_texto', texto: '' }, { lang: 'pt' });
    const en = resolver(f, { modo: 'figura_texto', texto: '' }, { lang: 'en' });
    const pPt = posicoes(pt);
    const pEn = posicoes(en);
    expect(pPt.length).not.toBe(pEn.length);
    expect(resolver(f, { texto: '' }, { lang: 'pt' }).erros).toEqual([]);
  });

  it('projeto com idioma inglês usa EXIT por padrão; projeto antigo sem idioma cai em português', () => {
    const f = placa();
    const base = createEmptyProject('en');
    base.componentFamilies = { [f.id]: f };
    const componente = { id: 'p1', kind: 'component' as const, familyId: f.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { modo: 'figura_texto' } };
    const pEn: Project = { ...base, elements: { p1: componente } };
    const pPt: Project = { ...base, lang: 'pt', elements: { p1: componente } };
    const semLang: Project = { ...base, elements: { p1: componente } };
    delete (semLang as { lang?: unknown }).lang;
    const en = resolverComponente(pEn, componente);
    const pt = resolverComponente(pPt, componente);
    const antigo = resolverComponente(semLang, componente);
    expect(en.env.conteudo).toBe('saida_sem_seta');
    expect(en.corpos!.length).toBeGreaterThan(0);
    const enPos = malhaDosCorpos(en.corpos ?? []).solidas.positions;
    const ptPos = malhaDosCorpos(pt.corpos ?? []).solidas.positions;
    expect(enPos.length).not.toBe(ptPos.length);
    expect(antigo.corpos!.length).toBeGreaterThan(0);
  });

  it('projetos antigos com P = 15 abrem sem erro (a geometria segue a tecnologia)', () => {
    const f = placa();
    const res = resolver(f, { P: 15, texto: 'SAIDA' });
    expect(res.erros).toEqual([]);
    const peca = res.pecas.find((p) => p.id === 'placa')!;
    expect(peca.extensao[1]).toBeCloseTo(0.003, 6);
  });

  it('famílias que não são placas não geram corpo de placa', () => {
    const outra = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs') as Familia);
    expect(corposDaPlaca(outra, {})).toEqual([]);
  });
});
