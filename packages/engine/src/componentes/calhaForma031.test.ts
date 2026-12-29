import { familiaDaBiblioteca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Forma das eletrocalhas, dos leitos de cabos e do eletroduto corrugado (ficha tubos-031, aparência): U aberto em cima, escada,
 * anel visível. Confere, por família e por tipo, que a geometria resolve sem erro, que a caixa envolvente é a esperada na convenção
 * de eixos (reta: X = altura, Y = largura; curvas e tês no plano XZ com a abertura em +Y), que o aberto está livre (nada acima do
 * piso/travessa na faixa central) e que o número de triângulos cabe no orçamento (desenho sem lentidão).
 */

const RETAS = ['fam_eletrocalha_reta', 'fam_eletrocalha_perfurada_reta', 'fam_leito_cabos_reta'] as const;
const CURVAS90 = ['fam_eletrocalha_curva', 'fam_eletrocalha_perfurada_curva', 'fam_leito_cabos_curva'] as const;
const CURVAS45 = ['fam_eletrocalha_curva45', 'fam_eletrocalha_perfurada_curva45', 'fam_leito_cabos_curva45'] as const;
const TES = ['fam_eletrocalha_te', 'fam_eletrocalha_perfurada_te', 'fam_leito_cabos_te'] as const;

const f = (id: string) => {
  const fam = familiaDaBiblioteca(id);
  if (!fam) throw new Error(`família ${id} ausente`);
  return fam;
};

function resolver(id: string, tipoId: string, valores: Record<string, number> = {}) {
  const fam = f(id);
  const r = resolverFamilia(fam, { tipoId, valores });
  expect(r.erros, `${id}/${tipoId}`).toEqual([]);
  expect(r.corpos?.length ?? 0, `${id}/${tipoId} corpos`).toBeGreaterThan(0);
  const malha = malhaDosCorpos(r.corpos ?? []);
  expect(malha.erros, `${id}/${tipoId} malha`).toEqual([]);
  return { r, malha: malha.solidas, tris: malha.solidas.indices.length / 3 };
}

const mm = (m: number): number => m * 1000;
const tiposDe = (id: string): string[] => f(id).tipos.map((t) => t.id);
const perto = (a: number, b: number, tol = 0.02): boolean => Math.abs(a - b) <= tol;

describe('calhas e leitos: forma por família e por tipo', () => {
  it.each(RETAS)('%s reta: altura no X, largura no Y, comprimento no Z, aberto livre em −X', (id) => {
    for (const tipo of tiposDe(id)) {
      const { r, malha, tris } = resolver(id, tipo, { L: 1500 });
      const P = Number(r.env.P);
      const A = Number(r.env.A);
      const cx = r.caixaCorpos!;
      expect(perto(mm(cx.max[0] - cx.min[0]), A), `${id}/${tipo} X`).toBe(true);
      expect(perto(mm(cx.max[1] - cx.min[1]), P), `${id}/${tipo} Y`).toBe(true);
      expect(perto(mm(cx.max[2] - cx.min[2]), 1500), `${id}/${tipo} Z`).toBe(true);
      // Faixa central da largura: nada do lado aberto (X < 0): só piso ou travessas, no fundo (X > 0).
      for (let i = 0; i < malha.positions.length; i += 3) {
        if (Math.abs(mm(malha.positions[i + 1]!)) < P / 4) expect(mm(malha.positions[i]!), `${id}/${tipo} vértice no aberto`).toBeGreaterThan(-1e-6);
      }
      expect(tris, `${id}/${tipo} triângulos`).toBeLessThanOrEqual(id === 'fam_leito_cabos_reta' ? 400 : 700);
    }
  });

  it.each([...CURVAS90, ...CURVAS45])('%s curva: no plano XZ, de A em (0,0,0) saindo para −Z, aberto em +Y livre', (id) => {
    const graus = id.endsWith('45') ? 45 : 90;
    for (const tipo of tiposDe(id)) {
      const { r, malha, tris } = resolver(id, tipo);
      const P = Number(r.env.P);
      const A = Number(r.env.A);
      const Rc = Number(r.env.Rc);
      const cx = r.caixaCorpos!;
      expect(perto(mm(cx.max[1] - cx.min[1]), A), `${id}/${tipo} altura`).toBe(true);
      // O perfil em A (θ = 0) fica em z = 0 e x ∈ [−P/2, P/2]; o arco de 90° termina em x = Rc, z = Rc + P/2.
      expect(perto(mm(cx.min[2]), 0), `${id}/${tipo} z mínimo`).toBe(true);
      expect(perto(mm(cx.min[0]), -P / 2), `${id}/${tipo} x mínimo`).toBe(true);
      if (graus === 90) {
        expect(perto(mm(cx.max[0]), Rc), `${id}/${tipo} x máximo`).toBe(true);
        expect(perto(mm(cx.max[2]), Rc + P / 2), `${id}/${tipo} z máximo`).toBe(true);
      }
      for (let i = 0; i < malha.positions.length; i += 3) {
        const r2 = Math.hypot(mm(malha.positions[i]!) - Rc, mm(malha.positions[i + 2]!));
        if (Math.abs(r2 - Rc) < P / 4) expect(mm(malha.positions[i + 1]!), `${id}/${tipo} vértice no aberto`).toBeLessThanOrEqual(-A / 2 + A / 5 + 1e-6);
      }
      expect(tris, `${id}/${tipo} triângulos`).toBeLessThanOrEqual(900);
    }
  });

  it.each(TES)('%s tê: principal em Z, ramal em +X, boca do ramal aberta, aberto em +Y livre', (id) => {
    for (const tipo of tiposDe(id)) {
      const { r, malha, tris } = resolver(id, tipo);
      const P = Number(r.env.P);
      const A = Number(r.env.A);
      const Ce = Number(r.env.Ce);
      const cx = r.caixaCorpos!;
      expect(perto(mm(cx.min[0]), -P / 2), `${id}/${tipo} x mínimo`).toBe(true);
      expect(perto(mm(cx.max[0]), Ce), `${id}/${tipo} x máximo`).toBe(true);
      expect(perto(mm(cx.min[2]), -Ce), `${id}/${tipo} z mínimo`).toBe(true);
      expect(perto(mm(cx.max[2]), Ce), `${id}/${tipo} z máximo`).toBe(true);
      expect(perto(mm(cx.max[1] - cx.min[1]), A), `${id}/${tipo} altura`).toBe(true);
      for (let i = 0; i < malha.positions.length; i += 3) {
        if (Math.abs(mm(malha.positions[i]!)) < P / 4) expect(mm(malha.positions[i + 1]!), `${id}/${tipo} vértice no aberto`).toBeLessThanOrEqual(-A / 2 + A / 5 + 1e-6);
        // Boca do ramal aberta: nenhum vértice no eixo do ramal (z ≈ 0) com x entre a parede do principal e o fim, acima do piso.
        if (Math.abs(mm(malha.positions[i + 2]!)) < P / 4 && mm(malha.positions[i]!) > P / 2 + 1e-6) {
          expect(mm(malha.positions[i + 1]!), `${id}/${tipo} no eixo do ramal`).toBeLessThanOrEqual(-A / 2 + A / 5 + 1e-6);
        }
      }
      expect(tris, `${id}/${tipo} triângulos`).toBeLessThanOrEqual(900);
    }
  });

  it('cruzamento: quatro bocas, piso em cruz e aberto livre', () => {
    const id = 'fam_eletrocalha_perfurada_cruzamento';
    for (const tipo of tiposDe(id)) {
      const { r, malha } = resolver(id, tipo);
      const P = Number(r.env.P);
      const A = Number(r.env.A);
      const Ce = Number(r.env.Ce);
      const cx = r.caixaCorpos!;
      for (const e of [0, 2]) {
        expect(perto(mm(cx.min[e]!), -Ce), `${tipo} min ${e}`).toBe(true);
        expect(perto(mm(cx.max[e]!), Ce), `${tipo} max ${e}`).toBe(true);
      }
      for (let i = 0; i < malha.positions.length; i += 3) {
        if (Math.abs(mm(malha.positions[i]!)) < P / 4 && Math.abs(mm(malha.positions[i + 2]!)) < P / 4) {
          expect(mm(malha.positions[i + 1]!)).toBeLessThanOrEqual(-A / 2 + 2 + 1e-6);
        }
      }
    }
  });
});

describe('leito de cabos: escada regular', () => {
  it('trecho longo ganha travessas para o passo não passar de 400 mm; o mínimo é `nTrav`', () => {
    const curto = resolver('fam_leito_cabos_reta', 'c100x50', { L: 1200 });
    const longo = resolver('fam_leito_cabos_reta', 'c100x50', { L: 3000 });
    expect(Number(curto.r.env.nT)).toBe(5); // max(nTrav = 5, ceil(1200 / 400) = 3)
    expect(Number(longo.r.env.nT)).toBe(8); // ceil(3000 / 400)
    expect(Number(longo.r.env.passo)).toBeLessThanOrEqual(400);
  });

  it('as travessas ficam entre as laterais, com o mesmo passo através da emenda de duas peças', () => {
    const { r } = resolver('fam_leito_cabos_reta', 'c100x50', { L: 2000 });
    const trav = (r.corpos ?? []).filter((c) => c.id === 'travessa');
    expect(trav.length).toBe(Number(r.env.nT));
    const z = trav.map((c) => mm(c.origem[2]) + mm(Number(r.env.larguraTrav) / 1000) / 2).map((v) => v);
    const passo = Number(r.env.passo);
    z.forEach((v, k) => expect(perto(v, (k + 0.5) * passo, 1e-3)).toBe(true));
    // Meio passo de cada ponta: a distância entre a última travessa de uma peça e a primeira da seguinte é o próprio passo.
    expect(perto(z[0]! + (Number(r.env.L) - z[z.length - 1]!), passo, 1e-3)).toBe(true);
  });
});

describe('eletroduto corrugado: anéis visíveis sem estourar o orçamento de triângulos', () => {
  it.each(['fam_eletroduto_corrugado_amarelo', 'fam_eletroduto_corrugado_reforcado'])('%s: anéis a cada ~1,2·De (mín. 26 mm) e até 1.500 triângulos por metro', (id) => {
    for (const tipo of tiposDe(id)) {
      const um = resolver(id, tipo, { L: 1000 });
      const tres = resolver(id, tipo, { L: 3000 });
      const De = Number(um.r.env.De);
      const cx = um.r.caixaCorpos!;
      expect(perto(mm(cx.max[0] - cx.min[0]), De, 0.05), `${id}/${tipo} diâmetro externo = crista`).toBe(true);
      expect(perto(mm(cx.max[2] - cx.min[2]), 1000), `${id}/${tipo} comprimento`).toBe(true);
      // Módulos de 16 ondas repetidos (`nMod`), cada um com `lMod` de comprimento; cada onda tem ~max(1,2·De; 26) mm.
      const nMod = Number(um.r.env.nMod);
      expect((um.r.corpos ?? []).length).toBe(nMod);
      expect(nMod * Number(um.r.env.lMod)).toBeCloseTo(1000, 6);
      const passo = Number(um.r.env.lMod) / 16;
      expect(passo, `${id}/${tipo} passo`).toBeGreaterThanOrEqual(Math.max(De * 1.2, 26) * 0.7);
      expect(passo, `${id}/${tipo} passo`).toBeLessThanOrEqual(Math.max(De * 1.2, 26) * 1.5);
      expect(um.tris, `${id}/${tipo} 1 m`).toBeLessThanOrEqual(1600);
      expect(tres.tris, `${id}/${tipo} 3 m`).toBeLessThanOrEqual(4500);
    }
  });
});
