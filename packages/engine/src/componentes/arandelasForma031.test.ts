import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  materialDoCatalogoUnico,
  type Component,
  type Familia,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { caixaDoComponente, resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';
import type { CorpoResolvido } from './corposTipos.ts';
import type { PecaResolvida } from './pecas.ts';

/*
 * Ficha elet-fix-arandela-forma: as duas arandelas de parede deixam de ser um bloco liso e passam a ter placa fina
 * contra a parede, braço curto, cúpula difusora em material de luz e acabamento claro (branco/cinza, nunca preto),
 * mantendo L/A/P, ids, hInst 1900, ligações e a luz da de "com luz". Números literais (metros/mm), sem GPU.
 */

const ARANDELAS = [
  { id: 'fam_luz_arandela', P: 0.08, A: 0.2, maxZ: 2.1 },
  { id: 'fam_luminaria_arandela', P: 0.1, A: 0.18, maxZ: 2.08 },
] as const;

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

function componente(f: Familia): Component {
  return {
    id: 'c1', kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? null, levelId: 'lv_0',
    order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c1',
  };
}

function caixaDaPeca(p: PecaResolvida, id: string): { min: [number, number, number]; max: [number, number, number] } {
  if (p.id !== id) throw new Error(`peça ${id} ausente`);
  return {
    min: [p.origem[0], p.origem[1], p.origem[2]],
    max: [p.origem[0] + p.extensao[0], p.origem[1] + p.extensao[1], p.origem[2] + p.extensao[2]],
  };
}

function caixaDoCorpo(c: CorpoResolvido, id: string): { min: [number, number, number]; max: [number, number, number] } {
  if (c.id !== id) throw new Error(`corpo ${id} ausente`);
  const m = malhaDosCorpos([c], { semCortes: true });
  const pos = m.solidas.positions;
  if (pos.length === 0) throw new Error(`corpo vazio: ${id}`);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, pos[i + k]!);
      max[k] = Math.max(max[k]!, pos[i + k]!);
    }
  }
  return { min, max };
}

function luminancia(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`cor inválida: ${hex}`);
  const canais = [1, 2, 3].map((k) => parseInt(m[k]!, 16) / 255);
  const [r, g, b] = canais as [number, number, number];
  const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

describe('arandelas de parede: forma real, cor clara e 3D/planta coerentes (CPU)', () => {
  for (const alvo of ARANDELAS) {
    it(`${alvo.id}: resolve sem erro, malha sólida leve e caixa L × A × P com hInst 1900`, () => {
      const f = familia(alvo.id);
      const r = resolverFamilia(f);
      expect(r.erros).toEqual([]);
      const c = componente(f);
      const p = createEmptyProject('arandela-forma');
      p.componentFamilies = { [f.id]: structuredClone(f) };
      p.elements.c1 = c;
      const m = malhaDosCorpos(r.corpos ?? [], { semCortes: true });
      expect(m.erros).toEqual([]);
      const malhas = r.pecas.length > 0 ? r.pecas.length : (r.corpos ?? []).length;
      expect(malhas).toBeGreaterThanOrEqual(3);
      const caixa = caixaDoComponente(p, c, resolverComponente(p, c))!;
      expect(caixa.min[0]).toBeCloseTo(0, 6);
      expect(caixa.max[0]).toBeCloseTo(0.12, 6);
      expect(caixa.min[1]).toBeCloseTo(-alvo.P, 6);
      expect(caixa.max[1]).toBeCloseTo(0, 6);
      expect(caixa.min[2]).toBeCloseTo(1.9, 6);
      expect(caixa.max[2]).toBeCloseTo(alvo.maxZ, 6);
      const t0 = performance.now();
      for (let i = 0; i < 30; i++) resolverFamilia(f);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(2000);
    });

    it(`${alvo.id}: placa fina contra a parede, braço curto, difusor claro e acabamento claro`, () => {
      const f = familia(alvo.id);
      const r = resolverFamilia(f);
      const materiais = new Set<string>();
      let placa: { min: [number, number, number]; max: [number, number, number] } | null = null;
      let braco: { min: [number, number, number]; max: [number, number, number] } | null = null;
      let difusor: { min: [number, number, number]; max: [number, number, number] } | null = null;
      let difusorMaterial: string | null = null;
      if (r.pecas.length > 0) {
        for (const q of r.pecas) {
          if (q.material) materiais.add(q.material);
        }
        placa = caixaDaPeca(r.pecas.find((q) => q.id === 'placa')!, 'placa');
        braco = caixaDaPeca(r.pecas.find((q) => q.id === 'braco')!, 'braco');
        const q = r.pecas.find((x) => x.id === 'difusor')!;
        difusor = caixaDaPeca(q, 'difusor');
        difusorMaterial = q.material;
      } else {
        const corpos = r.corpos ?? [];
        for (const q of corpos) {
          if (q.material) materiais.add(q.material);
        }
        placa = caixaDoCorpo(corpos.find((q) => q.id === 'placa')!, 'placa');
        braco = caixaDoCorpo(corpos.find((q) => q.id === 'braco')!, 'braco');
        const q = corpos.find((x) => x.id === 'difusor')!;
        difusor = caixaDoCorpo(q, 'difusor');
        difusorMaterial = q.material;
      }
      // Placa de fixação: fina (≤ 8 mm) e rente à face da parede (y = 0).
      expect(placa!.max[1]).toBeCloseTo(0, 6);
      expect(placa!.max[1] - placa!.min[1]).toBeLessThanOrEqual(0.008);
      expect(placa!.max[1] - placa!.min[1]).toBeGreaterThanOrEqual(0.004);
      // Braço curto liga a placa ao corpo sem atravessar a parede.
      expect(braco!.max[1]).toBeGreaterThanOrEqual(placa!.min[1] - 1e-6);
      expect(braco!.min[1]).toBeLessThanOrEqual(difusor!.max[1] + 1e-6);
      expect(braco!.min[1]).toBeGreaterThan(-alvo.P);
      // Difusor/cúpula ocupa a frente da peça (projeção total = P, 8 a 12 cm).
      expect(difusor!.min[1]).toBeLessThanOrEqual(-alvo.P + 0.01);
      expect(difusor!.min[1]).toBeGreaterThanOrEqual(-alvo.P - 1e-6);
      expect(difusor!.max[1] - difusor!.min[1]).toBeGreaterThanOrEqual(0.05);
      expect(difusorMaterial).toBe(alvo.id === 'fam_luminaria_arandela' ? 'comp_bojo_translucido' : 'comp_difusor_branco');
      const md = materialDoCatalogoUnico(difusorMaterial!);
      expect(md).toBeDefined();
      expect(luminancia(md!.color)).toBeGreaterThan(0.85);
      expect(md!.opacity).toBeCloseTo(alvo.id === 'fam_luminaria_arandela' ? 0.4 : 1, 6);
      // Acabamento em cor clara: nenhum material quase preto.
      expect(materiais.has('mat_metal')).toBe(false);
      for (const id of materiais) {
        const mat = materialDoCatalogoUnico(id);
        expect(mat, id).toBeDefined();
        expect(luminancia(mat!.color), id).toBeGreaterThan(0.6);
      }
    });

    it(`${alvo.id}: símbolo de planta coerente com a projeção de 8 a 12 cm`, () => {
      const f = familia(alvo.id);
      const r = resolverFamilia(f);
      const s = (r.simbolos ?? []).find((x) => x.vistas.includes('planta') && x.plano === 'xy');
      expect(s).toBeDefined();
      expect(s!.substituiGeometria).toBe(true);
      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;
      for (const pr of s!.primitivos) {
        const pts: Array<[number, number]> = pr.tipo === 'linha' ? [pr.de, pr.ate] : pr.tipo === 'polilinha' || pr.tipo === 'mascara' ? pr.pontos : pr.tipo === 'circulo' || pr.tipo === 'arco' ? [[pr.centro[0] - pr.raio, pr.centro[1] - pr.raio], [pr.centro[0] + pr.raio, pr.centro[1] + pr.raio]] : [pr.posicao];
        for (const [x, y] of pts) {
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
      expect(minY).toBeCloseTo(-alvo.P, 3);
      expect(maxY).toBeLessThanOrEqual(0.002);
      expect(Math.min(maxX, 0.12) - Math.max(minX, 0)).toBeGreaterThan(0.001);
    });
  }

  it('arandela com luz mantém a fonte, o sentido do feixe (cima/baixo) e as ligações', () => {
    const f = familia('fam_luz_arandela');
    expect(f.luz).toMatchObject({
      tipo: 'spot',
      cor: { modo: 'kelvin', kelvin: 2700 },
      fluxoLm: 400,
      conesGraus: { interno: 40, externo: 80 },
      posicaoLocalMm: { x: 60, y: -40, z: 2110 },
      direcaoLocal: { x: 0, y: 0, z: 1 },
    });
    const sentido = f.parametros.find((p) => p.id === 'sentido');
    expect(sentido?.padrao).toBe('cima');
    expect(sentido?.opcoes?.map((o) => o.valor)).toEqual(['cima', 'baixo']);
    const r = resolverFamilia(f);
    const ligacoes = r.ligacoes ?? [];
    const forca = ligacoes.find((l) => l.id === 'forca')!;
    const eletroduto = ligacoes.find((l) => l.id === 'eletroduto')!;
    expect(forca.posicao).toEqual([0.07, -0.04, 2.1]);
    expect(eletroduto.posicao).toEqual([0.06, -0.04, 2.1]);
  });

  it('arandela por lâmpada mantém as sete ligações (força, cinco eletrodutos e soquete)', () => {
    const f = familia('fam_luminaria_arandela');
    const r = resolverFamilia(f);
    expect(r.erros).toEqual([]);
    const ligacoes = r.ligacoes ?? [];
    expect(ligacoes.map((l) => l.id).sort()).toEqual(['eletroduto', 'eletroduto_base', 'eletroduto_dir', 'eletroduto_esq', 'eletroduto_topo', 'forca', 'soquete']);
    expect(ligacoes.find((l) => l.id === 'forca')!.posicao).toEqual([0.06, 0, 1.99]);
    // Ficha elet-soquete3: boca no mesmo plano/eixo do sub-corpo A60 da cúpula (L/2; −P/2; hInst + 8), direção -Z
    // invertida por `corpoParaDentro` no mundo para +Z (a lâmpada sobe dentro do corpo).
    expect(ligacoes.find((l) => l.id === 'soquete')!.posicao).toEqual([0.06, -0.05, 1.908]);
    expect(ligacoes.find((l) => l.id === 'soquete')!.direcao).toEqual([0, 0, -1]);
  });
});
