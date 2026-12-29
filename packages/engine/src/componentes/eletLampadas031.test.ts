import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, ILUMINACAO, familiaDaBiblioteca, type Familia } from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';
import type { CorpoResolvido, LigacaoResolvida } from './corposTipos.ts';

/*
 * Ficha elet-lampadas (0.3.1): encaixe geométrico de cada luminária do catálogo com a sua lâmpada e o seu soquete.
 * Confere por malha resolvida (metros):
 * - o bulbo A60 no spot e no plafon fica na boca do soquete, no mesmo eixo e orientação, com soquete visível;
 * - a arandela tem cúpula oval curva (transição) e soquete envolvendo a base da lâmpada;
 * - a lâmpada tubular T8 encaixa nos bocais da fita linear, da calha e das 4 fileiras do forro modular;
 * - todas as luminárias do catálogo resolvem sem erro e as 11 com soquete têm boca e suporte físicos coerentes.
 * Números literais em metros, sem cálculo pelas fórmulas testadas.
 */

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

type Res = ReturnType<typeof resolverFamilia>;
interface Caixa { min: [number, number, number]; max: [number, number, number] }

function caixaDoCorpo(c: CorpoResolvido): Caixa {
  const m = malhaDosCorpos([c], { semCortes: true });
  const pos = m.solidas.positions;
  if (pos.length === 0) throw new Error(`corpo vazio: ${c.id}`);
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

function caixas(r: Res, id: string): Caixa[] {
  const lista = (r.corpos ?? []).filter((c) => c.id === id);
  if (lista.length === 0) throw new Error(`corpo ausente: ${id}`);
  return lista.map(caixaDoCorpo);
}

function caixa(r: Res, id: string): Caixa {
  return caixas(r, id)[0]!;
}

function centro(c: Caixa): [number, number, number] {
  return [(c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2, (c.min[2] + c.max[2]) / 2];
}

function soquetes(r: Res): LigacaoResolvida[] {
  return (r.ligacoes ?? []).filter((l) => l.sistema === 'Soquete' || l.id.startsWith('soquete'));
}

function soquete(r: Res): LigacaoResolvida {
  const s = (r.ligacoes ?? []).find((l) => l.id === 'soquete');
  if (!s) throw new Error('sem ligação soquete');
  return s;
}

function contem(interior: Caixa, exterior: Caixa, tol = 1e-6): void {
  for (let k = 0; k < 3; k++) {
    expect(interior.min[k], `min[${k}]`).toBeGreaterThanOrEqual(exterior.min[k]! - tol);
    expect(interior.max[k], `max[${k}]`).toBeLessThanOrEqual(exterior.max[k]! + tol);
  }
}

describe('elet-lampadas: todas as luminárias do catálogo resolvem e as de soquete estão cobertas', () => {
  const catalogo = [...new Map([...BIBLIOTECA_MEP, ...ILUMINACAO].filter((f) => f.categoria === 'luminaria').map((f) => [f.id, f] as const)).values()];

  it('cada luminária do catálogo resolve o tipo padrão sem erro e tem geometria', () => {
    expect(catalogo.length).toBeGreaterThanOrEqual(25);
    for (const f of catalogo) {
      const r = resolverFamilia(f);
      expect(r.erros, f.id).toEqual([]);
      const total = (r.corpos ?? []).length + r.pecas.length;
      expect(total, `${f.id}: geometria`).toBeGreaterThan(0);
    }
  });

  it('as 11 luminárias do catálogo com soquete são exatamente estas (nada fica fora do teste geométrico)', () => {
    const comSoquete = catalogo
      .filter((f) => f.id !== 'fam_lampada')
      .filter((f) => (f.ligacoes ?? []).some((l) => l.sistema === 'Soquete' || l.id.startsWith('soquete')))
      .map((f) => f.id)
      .sort();
    expect(comSoquete).toEqual([
      'fam_luminaria_arandela',
      'fam_luminaria_calha_t8',
      'fam_luminaria_forro_modular',
      'fam_luminaria_linear',
      'fam_luminaria_pendente',
      'fam_luminaria_plafon_quadrado',
      'fam_luminaria_plafon_redondo',
      'fam_luminaria_spot_embutido',
      'fam_luminaria_spot_sobrepor',
      'fam_luminaria_spot_trilho',
      'fam_luz_plafon',
    ]);
  });
});

describe('elet-lampadas: A60 no soquete do plafon e do spot (mesmo eixo e orientação)', () => {
  for (const [id, prefixo] of [
    ['fam_luminaria_plafon_redondo', 'plafon'],
    ['fam_luminaria_plafon_quadrado', 'plafonQ'],
  ] as const) {
    it(`${id}: soquete visível envolve a base E27 e a A60 sai do mesmo plano em +X`, () => {
      const r = resolverFamilia(familia(id), { tipoId: 'dn20' });
      expect(r.erros).toEqual([]);
      const s = soquete(r);
      expect(s.posicao).toEqual([0.096, 0.15, 2.55]);
      expect(s.direcao).toEqual([-1, 0, 0]);
      expect(s.propriedades['corpoParaDentro']).toBe(1);
      const sb = caixa(r, 'soquete');
      expect(sb.min[0]).toBeCloseTo(0.096, 6);
      expect(sb.max[0]).toBeCloseTo(0.128, 6);
      expect(centro(sb)[1]).toBeCloseTo(0.15, 6);
      expect(centro(sb)[2]).toBeCloseTo(2.55, 6);
      const base = caixa(r, `${prefixo}_a60Base`);
      expect(base.min[0]).toBeCloseTo(0.096, 6);
      expect(base.max[0]).toBeCloseTo(0.124, 6);
      expect(centro(base)[1]).toBeCloseTo(0.15, 6);
      expect(centro(base)[2]).toBeCloseTo(2.55, 6);
      contem(base, sb);
      const bulbo = caixa(r, `${prefixo}_a60Bulbo`);
      expect(bulbo.max[0]).toBeCloseTo(0.204, 6);
    });
  }

  for (const [id, prefixo, propX, propY] of [
    ['fam_luminaria_spot_embutido', 'spot', 0.045, 0.045],
    ['fam_luminaria_spot_sobrepor', 'spotS', 0.045, 0.045],
  ] as const) {
    it(`${id}: GU10 padrão no soquete e A60 alternativa no mesmo eixo vertical, apontando para baixo`, () => {
      const f = familia(id);
      const r = resolverFamilia(f, { tipoId: 'dn20' });
      expect(r.erros).toEqual([]);
      const s = soquete(r);
      expect(s.posicao[0]).toBeCloseTo(propX, 6);
      expect(s.posicao[1]).toBeCloseTo(propY, 6);
      expect(s.posicao[2]).toBeCloseTo(2.561, 6);
      expect(s.direcao).toEqual([0, 0, 1]);
      expect(s.propriedades['corpoParaDentro']).toBe(1);
      const sb = caixa(r, 'soquete');
      expect(sb.max[2]).toBeCloseTo(2.56, 6);
      const gu10 = caixa(r, `${prefixo}_gu10Refletor`);
      expect(centro(gu10)[0]).toBeCloseTo(propX, 6);
      expect(centro(gu10)[1]).toBeCloseTo(propY, 6);
      expect(gu10.min[2]).toBeCloseTo(2.505, 6);
      expect(gu10.max[2]).toBeCloseTo(2.55, 6);
      const baseGu = caixa(r, `${prefixo}_gu10Base`);
      expect(centro(baseGu)[0]).toBeCloseTo(propX, 6);
      expect(centro(baseGu)[1]).toBeCloseTo(propY, 6);
      expect(baseGu.min[2]).toBeCloseTo(2.55, 6);
      expect(baseGu.max[2]).toBeCloseTo(2.554, 6);
      for (const pino of [`${prefixo}_gu10Pino1`, `${prefixo}_gu10Pino2`]) {
        const p = caixa(r, pino);
        expect(p.min[2]).toBeCloseTo(2.554, 6);
        expect(p.max[2]).toBeCloseTo(2.562, 6);
        expect(centro(p)[1]).toBeCloseTo(propY, 6);
      }

      const a60 = resolverFamilia(f, { tipoId: 'dn20', valores: { lampada: 'a60' } });
      expect(a60.erros).toEqual([]);
      const base = caixa(a60, `${prefixo}_a60Base`);
      expect(centro(base)[0]).toBeCloseTo(propX, 6);
      expect(centro(base)[1]).toBeCloseTo(propY, 6);
      expect(base.min[2]).toBeCloseTo(2.533, 6);
      expect(base.max[2]).toBeCloseTo(2.561, 6);
      const bulbo = caixa(a60, `${prefixo}_a60Bulbo`);
      expect(centro(bulbo)[0]).toBeCloseTo(propX, 6);
      expect(centro(bulbo)[1]).toBeCloseTo(propY, 6);
      expect(bulbo.min[2]).toBeCloseTo(2.453, 6);
      expect(bulbo.max[2]).toBeCloseTo(2.533, 6);
    });
  }

  it('spot de trilho: as três cabeças mantêm a A60 alternativa no eixo vertical do próprio soquete', () => {
    const f = familia('fam_luminaria_spot_trilho');
    const a60 = resolverFamilia(f, { tipoId: 'dn20', valores: { lampada: 'a60' } });
    expect(a60.erros).toEqual([]);
    const cabecas: Array<[string, number]> = [['spotT', 0.03], ['spotT2', -0.22], ['spotT3', 0.28]];
    for (const [prefixo, x] of cabecas) {
      const base = caixa(a60, `${prefixo}_a60Base`);
      expect(centro(base)[0]).toBeCloseTo(x, 6);
      expect(centro(base)[1]).toBeCloseTo(0.03, 6);
      expect(base.min[2]).toBeCloseTo(2.561, 6);
      expect(base.max[2]).toBeCloseTo(2.589, 6);
    }
    const s = soquete(a60);
    expect(s.posicao).toEqual([0.03, 0.03, 2.589]);
    expect(s.direcao).toEqual([0, 0, 1]);
    const sb = caixa(a60, 'soquete');
    expect(sb.min[2]).toBeCloseTo(2.562, 6);
    expect(sb.max[2]).toBeCloseTo(2.588, 6);
    expect(centro(sb)[0]).toBeCloseTo(0.03, 6);
    expect(centro(sb)[1]).toBeCloseTo(0.03, 6);
    for (const id of ['soquete2', 'soquete3']) {
      const outro = caixa(a60, id);
      expect(outro.min[2]).toBeCloseTo(2.562, 6);
      expect(outro.max[2]).toBeCloseTo(2.588, 6);
    }
  });
});

describe('elet-lampadas: arandela com forma de arandela (cúpula curva e soquete visível)', () => {
  it('arandela por lâmpada: difusor em transição oval (atrás L × A, frente 0,62 L × 0,78 A), soquete envolvendo a A60', () => {
    const f = familia('fam_luminaria_arandela');
    const r = resolverFamilia(f, { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    const dif = (r.corpos ?? []).find((c) => c.id === 'difusor')!;
    const forma = dif.forma;
    expect(forma.tipo).toBe('transicao');
    if (forma.tipo !== 'transicao') throw new Error('difusor deve ser transição');
    const span = (plano: number[], eixo: 0 | 1): [number, number] => {
      const vals = plano.filter((_, i) => i % 2 === eixo);
      return [Math.min(...vals), Math.max(...vals)];
    };
    const [ax0, ax1] = span(forma.perfilA.externo, 0);
    const [ay0, ay1] = span(forma.perfilA.externo, 1);
    const [bx0, bx1] = span(forma.perfilB.externo, 0);
    const [by0, by1] = span(forma.perfilB.externo, 1);
    expect(ax1 - ax0).toBeCloseTo(0.12, 4);
    expect(ay1 - ay0).toBeCloseTo(0.18, 4);
    expect(bx1 - bx0).toBeCloseTo(0.0744, 4);
    expect(by1 - by0).toBeCloseTo(0.1404, 4);
    expect(forma.comprimento).toBeCloseTo(0.082, 6);
    const db = caixaDoCorpo(dif);
    expect(db.min[0]).toBeCloseTo(0, 4);
    expect(db.max[0]).toBeCloseTo(0.12, 4);
    expect(db.min[1]).toBeCloseTo(-0.1, 6);
    expect(db.max[1]).toBeCloseTo(-0.018, 6);
    expect(db.min[2]).toBeCloseTo(1.9, 4);
    expect(db.max[2]).toBeCloseTo(2.08, 4);
    expect(dif.material).toBe('comp_bojo_translucido');

    const s = soquete(r);
    expect(s.posicao).toEqual([0.06, -0.05, 1.908]);
    expect(s.propriedades['corpoParaDentro']).toBe(1);
    const sb = caixa(r, 'soquete');
    expect(sb.min[2]).toBeCloseTo(1.908, 6);
    expect(sb.max[2]).toBeCloseTo(1.938, 6);
    expect(centro(sb)[0]).toBeCloseTo(0.06, 6);
    expect(centro(sb)[1]).toBeCloseTo(-0.05, 6);
    const base = caixa(r, 'arandela_a60Base');
    expect(centro(base)[0]).toBeCloseTo(0.06, 6);
    expect(centro(base)[1]).toBeCloseTo(-0.05, 6);
    expect(base.min[2]).toBeCloseTo(1.908, 6);
    expect(base.max[2]).toBeCloseTo(1.936, 6);
    contem(base, sb);
  });

  it('arandela com luz: cúpula oval (contorno elíptico de 28 lados), 52 mm de profundidade e tampas pequenas', () => {
    const f = familia('fam_luz_arandela');
    const dif = f.pecas.find((p) => p.id === 'difusor')!;
    expect(dif.contorno?.tipo).toBe('poligono');
    if (dif.contorno?.tipo === 'poligono') expect(dif.contorno.pontos).toHaveLength(28);
    expect(dif.origem).toEqual(['0', '0 - P', 'hInst']);
    expect(dif.tamanho).toEqual(['L', 'A']);
    expect(dif.espessura).toBe('max(52, min(P - 18, P * 0.65))');
    expect(dif.material).toBe('comp_difusor_branco');
    const tampas = f.pecas.filter((p) => p.id === 'tampaBase' || p.id === 'tampaTopo');
    expect(tampas).toHaveLength(2);
    for (const t of tampas) {
      expect(t.tamanho[0]).toBe('L * 0.36');
      expect(t.tamanho[1]).toBe('min(28, P * 0.35)');
    }
    const r = resolverFamilia(f);
    expect(r.erros).toEqual([]);
    const pecas = r.pecas;
    const db = pecas.find((p) => p.id === 'difusor')!;
    expect(db.origem[1]).toBeCloseTo(-0.08, 6);
    expect(db.origem[1] + db.extensao[1]).toBeCloseTo(-0.028, 6);
  });
});

describe('elet-lampadas: lâmpada tubular nos soquetes da fita linear, da calha e do forro modular', () => {
  it('fita linear: dois soquetes G13 nas pontas, no eixo dos bocais e do tubo T8 (A × 0,43), sem coincidir com o eletroduto', () => {
    const r = resolverFamilia(familia('fam_luminaria_linear'), { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    const ss = soquetes(r);
    expect(ss.map((s) => s.id)).toEqual(['soquete', 'soquete_dir']);
    expect(ss[0]!.posicao[0]).toBeCloseTo(0, 6);
    expect(ss[0]!.posicao[1]).toBeCloseTo(0.03, 6);
    expect(ss[0]!.posicao[2]).toBeCloseTo(2.5172, 6);
    expect(ss[0]!.direcao).toEqual([-1, 0, 0]);
    expect(ss[1]!.posicao[0]).toBeCloseTo(1.2, 6);
    expect(ss[1]!.posicao[1]).toBeCloseTo(0.03, 6);
    expect(ss[1]!.posicao[2]).toBeCloseTo(2.5172, 6);
    expect(ss[1]!.direcao).toEqual([1, 0, 0]);
    for (const s of ss) expect(s.diametro).toBeCloseTo(0.03, 6);
    const tubo = caixa(r, 'linear_t8Tubo');
    expect(tubo.min[0]).toBeCloseTo(0.018, 6);
    expect(tubo.max[0]).toBeCloseTo(1.182, 6);
    expect(centro(tubo)[1]).toBeCloseTo(0.03, 6);
    expect(centro(tubo)[2]).toBeCloseTo(2.5172, 6);
    const esq = caixa(r, 'linear_t8BocalEsq');
    const dir = caixa(r, 'linear_t8BocalDir');
    expect(esq.min[0]).toBeCloseTo(0, 6);
    expect(esq.max[0]).toBeCloseTo(0.018, 6);
    expect(dir.min[0]).toBeCloseTo(1.182, 6);
    expect(dir.max[0]).toBeCloseTo(1.2, 6);
    for (const b of [esq, dir]) {
      expect(centro(b)[1]).toBeCloseTo(0.03, 6);
      expect(centro(b)[2]).toBeCloseTo(2.5172, 6);
    }
    const eletrodutos = (r.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto');
    for (const s of ss) {
      for (const e of eletrodutos) {
        const d = Math.hypot(s.posicao[0] - e.posicao[0], s.posicao[1] - e.posicao[1], s.posicao[2] - e.posicao[2]);
        expect(d, `${s.id} × ${e.id}`).toBeGreaterThan(0.0005);
      }
    }
  });

  it('calha T8: cada soquete coincide com a linha do tubo e encosta no bocal da sua ponta (1 e 2 lâmpadas)', () => {
    for (const [tipo, nLamp] of [['t8_1x600', 1], ['t8_1x1200', 1], ['t8_2x600', 2], ['t8_2x1200', 2]] as const) {
      const f = familia('fam_luminaria_calha_t8');
      const envTipo = f.tipos.find((t) => t.id === tipo)!;
      const L = Number(envTipo.valores['L']); const A = Number(envTipo.valores['A']); const P = Number(envTipo.valores['P']);
      const r = resolverFamilia(f, { tipoId: tipo });
      expect(r.erros, tipo).toEqual([]);
      const ss = soquetes(r);
      expect(ss, tipo).toHaveLength(nLamp * 2);
      const tubos = caixas(r, 'tubos');
      expect(tubos, tipo).toHaveLength(nLamp);
      for (const s of ss) {
        const y = s.posicao[1];
        const z = s.posicao[2];
        expect(z).toBeCloseTo((A * 0.43) / 1000, 6);
        const tubo = tubos.find((b) => Math.abs(centro(b)[1] - y) < 1e-9);
        expect(tubo, `${tipo} ${s.id}: tubo na fileira`).toBeDefined();
        expect(centro(tubo!)[2]).toBeCloseTo(z, 6);
        const lado = s.posicao[0] < 0.001 ? 'bocaisEsq' : 'bocaisDir';
        const bocais = caixas(r, lado);
        const bocal = bocais.find((b) => Math.abs(centro(b)[1] - y) < 1e-9);
        expect(bocal, `${tipo} ${s.id}: bocal`).toBeDefined();
        expect(centro(bocal!)[2]).toBeCloseTo(z, 6);
        const xBoca = s.posicao[0] < 0.001 ? bocal!.min[0] : L / 1000 - bocal!.max[0];
        expect(xBoca).toBeLessThanOrEqual(0.0021);
        expect(Math.abs(centro(bocal!)[0] * 1000 - (s.posicao[0] < 0.001 ? 10 : L - 10))).toBeLessThan(1e-6);
        expect(P).toBeGreaterThan(0);
      }
    }
  });

  it('forro modular: 4 fileiras de tubos/bocais em y = 75/225/375/525 e 8 soquetes G13 no mesmo eixo', () => {
    const r = resolverFamilia(familia('fam_luminaria_forro_modular'), { tipoId: 'mod600' });
    expect(r.erros).toEqual([]);
    const ss = soquetes(r);
    expect(ss.map((s) => s.id)).toEqual([
      'soquete', 'soquete_dir', 'soquete2', 'soquete2_dir', 'soquete3', 'soquete3_dir', 'soquete4', 'soquete4_dir',
    ]);
    const linhas = [0.075, 0.225, 0.375, 0.525];
    const tubos = caixas(r, 'tubos');
    const esq = caixas(r, 'bocaisEsq');
    const dir = caixas(r, 'bocaisDir');
    expect(tubos).toHaveLength(4); expect(esq).toHaveLength(4); expect(dir).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      expect(centro(tubos[i]!)[1]).toBeCloseTo(linhas[i]!, 6);
      expect(centro(tubos[i]!)[2]).toBeCloseTo(0.0605, 6);
      expect(tubos[i]!.min[0]).toBeCloseTo(0.02, 6);
      expect(tubos[i]!.max[0]).toBeCloseTo(0.58, 6);
      for (const grupo of [esq, dir]) {
        expect(centro(grupo[i]!)[1]).toBeCloseTo(linhas[i]!, 6);
        expect(centro(grupo[i]!)[2]).toBeCloseTo(0.0605, 6);
      }
      expect(esq[i]!.min[0]).toBeCloseTo(0, 6);
      expect(esq[i]!.max[0]).toBeCloseTo(0.016, 6);
      expect(dir[i]!.min[0]).toBeCloseTo(0.582, 6);
      expect(dir[i]!.max[0]).toBeCloseTo(0.598, 6);
      const sEsq = ss[i * 2]!;
      const sDir = ss[i * 2 + 1]!;
      expect(sEsq.posicao[0]).toBeCloseTo(0, 6);
      expect(sDir.posicao[0]).toBeCloseTo(0.6, 6);
      for (const s of [sEsq, sDir]) {
        expect(s.posicao[1]).toBeCloseTo(linhas[i]!, 6);
        expect(s.posicao[2]).toBeCloseTo(0.0605, 6);
        expect(s.diametro).toBeCloseTo(0.03, 6);
      }
      expect(sEsq.direcao).toEqual([-1, 0, 0]);
      expect(sDir.direcao).toEqual([1, 0, 0]);
    }
    // O módulo inteiro fica contido no envelope 600 × 600 × 110 (topo rente ao forro, sem sair da peça).
    expect(r.caixaCorpos!.max[2]).toBeCloseTo(0.11, 6);
    expect(r.caixaCorpos!.min[0]).toBeCloseTo(0, 6);
    expect(r.caixaCorpos!.max[0]).toBeCloseTo(0.6, 6);
  });

  it('plafon antigo: soquete horizontal dentro do bojo (sem alterar origem nem face)', () => {
    const r = resolverFamilia(familia('fam_luz_plafon'));
    expect(r.erros).toEqual([]);
    const s = soquete(r);
    expect(s.posicao).toEqual([0.146, 0.2, 0.04]);
    expect(s.direcao).toEqual([-1, 0, 0]);
    expect(s.propriedades['corpoParaDentro']).toBe(1);
  });
});
