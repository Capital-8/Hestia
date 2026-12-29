import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Luminárias e lâmpadas reais no motor: todas as famílias novas e alteradas resolvem sem erro, geram malha sólida
 * estanque e respeitam a origem e a face de fixação atuais (teto: caixa em z = hInst..hInst+A, x = 0..L, y = 0..P;
 * parede: y = −P..0). Também confere que o catálogo `lampada` troca os sub-corpos e que o driver externo é opcional.
 */

const IDS = [
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_plafon_quadrado',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_painel_led_retangular',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_spot_sobrepor',
  'fam_luminaria_spot_trilho',
  'fam_luminaria_pendente',
  'fam_luminaria_arandela',
  'fam_luminaria_linear',
  'fam_luminaria_ponto_luz_teto',
] as const;

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const volume = (positions: number[], indices: number[]): number => {
  let v = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
};

describe('luminárias e lâmpadas reais: malha e encaixe de teto/parede', () => {
  for (const id of IDS) {
    it(`${id}: resolve, malha estanque e caixa dentro da origem e da face de fixação atuais`, () => {
      const f = familia(id);
      for (const tipo of f.tipos) {
        const r = resolverFamilia(f, { tipoId: tipo.id });
        expect(r.erros, `${id}/${tipo.id}`).toEqual([]);
        const corpos = r.corpos ?? [];
        expect(corpos.length).toBeGreaterThan(0);
        const m = malhaDosCorpos(corpos, { semCortes: true });
        expect(m.erros, `${id}/${tipo.id}`).toEqual([]);
        expect(m.solidas.indices.length).toBeGreaterThan(0);
        expect(Math.abs(volume(m.solidas.positions, m.solidas.indices)), `${id}/${tipo.id}`).toBeGreaterThan(1e-9);
        const caixa = r.caixaCorpos;
        expect(caixa, `${id}/${tipo.id}`).not.toBeNull();
        const L = Number(r.env['L']) / 1000;
        const P = Number(r.env['P']) / 1000;
        const A = Number(r.env['A']) / 1000;
        const h = Number(r.env['hInst']) / 1000;
        const HC = id === 'fam_luminaria_pendente' ? Number(r.env['HC']) / 1000 : 0;
        const tol = 6e-3;
        expect(caixa!.min[2], `${id}: min z`).toBeGreaterThanOrEqual(h - tol);
        expect(caixa!.max[2], `${id}: max z`).toBeLessThanOrEqual(h + A + HC + tol);
        // origem e face de fixação atuais: o corpo encosta nas cotas da família (teto em hInst e hInst+A; parede em y=0..P)
        expect(caixa!.min[2], `${id}: base da face de fixação`).toBeCloseTo(h, 2);
        expect(caixa!.max[2], `${id}: topo`).toBeCloseTo(h + A + HC, 2);
        if (id === 'fam_luminaria_spot_embutido') {
          const aba = Number(r.env['aba']) / 1000;
          expect(caixa!.min[0], `${id}: aba esquerda`).toBeCloseTo(L / 2 - aba / 2, 2);
          expect(caixa!.max[0], `${id}: aba direita`).toBeCloseTo(L / 2 + aba / 2, 2);
          expect(caixa!.min[1], `${id}: aba frente`).toBeCloseTo(P / 2 - aba / 2, 2);
          expect(caixa!.max[1], `${id}: aba fundo`).toBeCloseTo(P / 2 + aba / 2, 2);
        } else if (id === 'fam_luminaria_spot_trilho') {
          const trilho = Number(r.env['comprimentoTrilho']) / 1000;
          expect(caixa!.min[0], `${id}: trilho esquerda`).toBeCloseTo(L / 2 - trilho / 2, 2);
          expect(caixa!.max[0], `${id}: trilho direita`).toBeCloseTo(L / 2 + trilho / 2, 2);
          expect(caixa!.min[1], `${id}: y=0`).toBeCloseTo(0, 2);
          expect(caixa!.max[1], `${id}: y=P`).toBeCloseTo(P, 2);
        } else if (id !== 'fam_luminaria_arandela') {
          expect(caixa!.min[0], `${id}: min x`).toBeGreaterThanOrEqual(-tol);
          expect(caixa!.max[0], `${id}: max x`).toBeLessThanOrEqual(L + tol);
          expect(caixa!.min[1], `${id}: min y`).toBeGreaterThanOrEqual(-tol);
          expect(caixa!.max[1], `${id}: max y`).toBeLessThanOrEqual(P + tol);
          expect(caixa!.min[0], `${id}: x=0`).toBeCloseTo(0, 2);
          expect(caixa!.max[0], `${id}: x=L`).toBeCloseTo(L, 2);
          expect(caixa!.min[1], `${id}: y=0`).toBeCloseTo(0, 2);
          expect(caixa!.max[1], `${id}: y=P`).toBeCloseTo(P, 2);
        } else {
          expect(caixa!.max[1], `${id}: parede y=0`).toBeCloseTo(0, 2);
          expect(caixa!.min[1], `${id}: frente y=−P`).toBeCloseTo(-P, 2);
        }
      }
    });
  }

  it('catálogo de lâmpadas: o parâmetro `lampada` troca os sub-corpos no tipo da luminária', () => {
    const plafon = familia('fam_luminaria_plafon_redondo');
    const padrao = resolverFamilia(plafon, {});
    expect(padrao.erros).toEqual([]);
    expect((padrao.corpos ?? []).map((c) => c.id)).toContain('plafon_a60Bulbo');
    expect((padrao.corpos ?? []).map((c) => c.id)).not.toContain('plafon_gu10Refletor');

    const gu10 = resolverFamilia(plafon, { valores: { lampada: 'gu10' } });
    expect(gu10.erros).toEqual([]);
    expect((gu10.corpos ?? []).map((c) => c.id)).toContain('plafon_gu10Refletor');
    expect((gu10.corpos ?? []).map((c) => c.id)).not.toContain('plafon_a60Bulbo');

    const linear = familia('fam_luminaria_linear');
    const t8 = resolverFamilia(linear, {});
    expect(t8.erros).toEqual([]);
    expect((t8.corpos ?? []).map((c) => c.id)).toContain('linear_t8Tubo');
    const a60 = resolverFamilia(linear, { valores: { lampada: 'a60' } });
    expect((a60.corpos ?? []).map((c) => c.id)).toContain('linear_a60Bulbo');
    expect((a60.corpos ?? []).map((c) => c.id)).not.toContain('linear_t8Tubo');
  });

  it('driver externo opcional: corpos e ligações do driver só existem com driverExterno verdadeiro', () => {
    for (const id of ['fam_luminaria_painel_led_quadrado', 'fam_luminaria_painel_led_retangular', 'fam_luminaria_painel_led_redondo']) {
      const f = familia(id);
      const sem = resolverFamilia(f, {});
      expect(sem.erros).toEqual([]);
      expect((sem.corpos ?? []).some((c) => c.id === 'driver')).toBe(false);
      expect((sem.ligacoes ?? []).some((l) => l.id === 'eletroduto_driver')).toBe(false);
      const com = resolverFamilia(f, { valores: { driverExterno: true } });
      expect(com.erros).toEqual([]);
      expect((com.corpos ?? []).map((c) => c.id)).toEqual(expect.arrayContaining(['driver', 'caboDriver', 'conectorDriver']));
      expect((com.ligacoes ?? []).some((l) => l.id === 'eletroduto_driver')).toBe(true);
      expect((com.ligacoes ?? []).some((l) => l.id === 'forca_driver')).toBe(true);
      const malha = malhaDosCorpos(com.corpos ?? [], { semCortes: true });
      expect(Math.abs(volume(malha.solidas.positions, malha.solidas.indices))).toBeGreaterThan(1e-9);
    }
  });
});
