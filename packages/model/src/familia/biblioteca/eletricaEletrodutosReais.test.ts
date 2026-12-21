import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP, familiaDaBiblioteca } from './index.ts';
import { CALHAS_REAIS } from './eletricaCalhasReais.ts';
import { ELETRODUTOS_CONEXOES_REAIS } from './eletricaEletrodutosReais.ts';
import { resolverMaterialVisualCorpo } from '../materiaisInstalacoes.ts';
import { materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';

/*
 * Semelhança, medidas, cor e ligações dos eletrodutos, conexões e eletrocalhas reais (ficha elet-duto-real).
 * Valores literais de referência em mm: DN 20/25/32 (diâmetro externo 20/25/32); luva de pressão corrugada ~40 mm;
 * eletrocalhas 50×50, 100×50, 150×50 e 200×100 mm (largura P × altura A). Tudo típico de mercado, conferir.
 */

const NOVAS = [...ELETRODUTOS_CONEXOES_REAIS, ...CALHAS_REAIS];
const IDS = NOVAS.map((f) => f.id);

function ambiente(f: Familia, tipoId?: string): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let r = 0; r <= f.parametros.length; r++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const x = tentar(p.formula, env);
      if (x.ok) env[p.id] = x.valor;
    }
  }
  return env;
}

function num(expr: string, env: Env): number {
  const r = tentar(expr, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${expr}`);
  return r.valor;
}

const familia = (id: string): Familia => {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

function dentroDe5PorCento(modelo: number, referencia: number): void {
  expect(Math.abs(modelo - referencia) / referencia).toBeLessThanOrEqual(0.05);
}

describe('eletrodutos, conexões e calhas reais: cadastro e contrato', () => {
  it('todas as famílias novas estão na biblioteca MEP, validadoras, com símbolo 2D, IFC, parâmetros e ao menos duas ligações', () => {
    expect(new Set(IDS).size).toBe(IDS.length);
    for (const id of IDS) {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro'), id).toEqual([]);
      expect(f.disciplina, id).toBe('eletrico');
      expect(f.ifc?.classe, id).toBeDefined();
      expect((f.simbolos ?? []).length, id).toBeGreaterThanOrEqual(1);
      expect((f.parametros ?? []).length, id).toBeGreaterThanOrEqual(3);
      expect((f.ligacoes ?? []).length, id).toBeGreaterThanOrEqual(2);
      expect((f.tipos ?? []).length, id).toBeGreaterThanOrEqual(1);
      expect(f.tipos.some((t) => t.id === f.tipoPadrao), id).toBe(true);
    }
  });

  it('os corpos das famílias novas usam só materiais da biblioteca única, opacos e reconhecidos', () => {
    for (const f of NOVAS) {
      for (const corpo of f.corpos ?? []) {
        expect(corpo.material, `${f.id}.${corpo.id}`).toBeTruthy();
        const visual = resolverMaterialVisualCorpo(corpo.material);
        expect(visual, `${f.id}.${corpo.id}`).not.toBe('comp_cinza_neutro');
        const mat = materialDoCatalogoUnico(visual);
        expect(mat, `${f.id}.${corpo.id}: ${visual}`).toBeDefined();
        expect(mat!.opacity, `${f.id}.${corpo.id}`).toBe(1);
      }
    }
  });
});

describe('medidas reais dentro de ±5% das referências', () => {
  it('eletrodutos rígidos DN 20/25/32: De e A/P acompanham o DN', () => {
    for (const id of ['fam_eletroduto_rigido_pvc_cinza', 'fam_eletroduto_rigido_pvc_preto', 'fam_eletroduto_rigido_aco']) {
      const f = familia(id);
      for (const [tipo, dn] of [['dn20', 20], ['dn25', 25], ['dn32', 32]] as const) {
        const env = ambiente(f, tipo);
        dentroDe5PorCento(num('De', env), dn);
        dentroDe5PorCento(num('A', env), dn);
        dentroDe5PorCento(num('P', env), dn);
      }
    }
  });

  it('corrugados amarelo e laranja DN 20/25/32: diâmetro externo nominal e parede do catálogo de referência', () => {
    const espA: Record<string, number> = { dn20: 2.5, dn25: 2.8, dn32: 3.2 };
    const espL: Record<string, number> = { dn20: 2.7, dn25: 3.2, dn32: 3.3 };
    for (const [id, esp] of [['fam_eletroduto_corrugado_amarelo_real', espA], ['fam_eletroduto_corrugado_laranja_real', espL]] as const) {
      const f = familia(id);
      for (const [tipo, dn] of [['dn20', 20], ['dn25', 25], ['dn32', 32]] as const) {
        const env = ambiente(f, tipo);
        dentroDe5PorCento(num('De', env), dn);
        expect(num('e', env)).toBeCloseTo(esp[tipo]!, 6);
        expect(num('Di', env)).toBeLessThan(num('De', env));
      }
    }
  });

  it('luva de pressão corrugada: comprimento típico ~40 mm nas três bitolas', () => {
    const f = familia('fam_eletroduto_corrugado_luva');
    for (const tipo of ['dn20', 'dn25', 'dn32']) {
      const env = ambiente(f, tipo);
      dentroDe5PorCento(num('L', env), 40);
    }
  });

  it('redução rígida DN 25×20, 32×20 e 32×25; diâmetro maior e menor conferem', () => {
    const f = familia('fam_eletroduto_reducao_real');
    for (const [tipo, maior, menor] of [['r25_20', 25, 20], ['r32_20', 32, 20], ['r32_25', 32, 25]] as const) {
      const env = ambiente(f, tipo);
      dentroDe5PorCento(num('De', env), maior);
      dentroDe5PorCento(num('De2', env), menor);
      expect(num('Lr', env)).toBeGreaterThan(0);
    }
  });

  it('eletrocalhas: dimensões padrão 50×50, 100×50, 150×50 e 200×100 mm em todos os tipos', () => {
    const esperado: Record<string, readonly [number, number]> = { c50x50: [50, 50], c100x50: [100, 50], c150x50: [150, 50], c200x100: [200, 100] };
    for (const id of ['fam_eletrocalha_perfurada_reta', 'fam_eletrocalha_tampa', 'fam_leito_cabos_reta']) {
      const f = familia(id);
      for (const [tipo, [largura, altura]] of Object.entries(esperado)) {
        const env = ambiente(f, tipo);
        expect(num('P', env), `${id}.${tipo}.P`).toBe(largura);
        expect(num('A', env), `${id}.${tipo}.A`).toBe(altura);
        dentroDe5PorCento(num('P', env), largura);
        dentroDe5PorCento(num('A', env), altura);
      }
    }
  });
});

describe('geometria real: ondulação, pontas, luvas, perfurações e ligações', () => {
  it('corrugado tem módulo ondulado real (cristas no De, vales mais fundos) repetido ao longo de L', () => {
    for (const id of ['fam_eletroduto_corrugado_amarelo_real', 'fam_eletroduto_corrugado_laranja_real']) {
      const f = familia(id);
      const forma = f.corpos?.[0]?.forma;
      expect(forma?.tipo).toBe('revolucao');
      if (forma?.tipo !== 'revolucao' || forma.perfil.tipo !== 'poligono') throw new Error('perfil corrugado deve ser polígono');
      // Módulo de 16 ondas (33 pontos na parede externa + 2 da parede interna), repetido ao longo de L.
      expect(forma.perfil.pontos.length).toBe(35);
      const env = ambiente(f, 'dn20');
      const externa = forma.perfil.pontos.slice(0, 33).map(([u]) => num(u, env));
      const crista = num('De', env) / 2;
      const amp = num('amp', env);
      expect(externa.filter((r) => Math.abs(r - crista) < 1e-9).length).toBe(17);
      expect(externa.filter((r) => Math.abs(r - (crista - amp)) < 1e-9).length).toBe(16);
      expect(f.corpos?.[0]?.repetir).toBe('nMod');
      expect(f.parametros.some((p) => p.id === 'nMod' && String(p.formula).includes('L'))).toBe(true);
      expect(num('nMod', env)).toBeGreaterThanOrEqual(2);
      expect(f.ligacoes?.every((l) => l.flexivel === true && l.encaixe?.tipo === 'ponta')).toBe(true);
    }
  });

  it('rígido tem seção anelar e luvas visíveis nas duas pontas; as ligações ficam nas pontas reais', () => {
    for (const id of ['fam_eletroduto_rigido_pvc_cinza', 'fam_eletroduto_rigido_pvc_preto', 'fam_eletroduto_rigido_aco']) {
      const f = familia(id);
      const ids = (f.corpos ?? []).map((c) => c.id);
      expect(ids).toEqual(expect.arrayContaining(['tubo', 'luvaA', 'luvaB']));
      expect(f.corpos?.[0]?.forma).toMatchObject({ tipo: 'extrusao' });
      const env = ambiente(f, 'dn20');
      const a = f.ligacoes?.find((l) => l.id === 'a');
      const b = f.ligacoes?.find((l) => l.id === 'b');
      expect(a?.posicao.map((s) => num(s, env))).toEqual([0, 0, 0]);
      expect(b?.posicao.map((s) => num(s, env))).toEqual([0, 0, num('L', env)]);
    }
  });

  it('eletrocalha tem perfurações reais (abas repetidas e fundo em faixas) e o leito de cabos tem travessas repetidas', () => {
    const reta = familia('fam_eletrocalha_perfurada_reta');
    expect(reta.corpos?.some((c) => c.repetir === 'nPerf')).toBe(true);
    expect(reta.corpos?.filter((c) => c.id.startsWith('fundo')).length).toBe(3);
    const leito = familia('fam_leito_cabos_reta');
    expect(leito.corpos?.some((c) => c.repetir === 'nT')).toBe(true);
    expect(leito.corpos?.filter((c) => c.id.startsWith('trilho')).length).toBe(2);
  });

  it('eletrocalhas usam ligação retangular de eletrocalha nas pontas, com largura P e altura A', () => {
    for (const f of CALHAS_REAIS) {
      const env = ambiente(f, f.tipoPadrao);
      for (const l of f.ligacoes ?? []) {
        expect(l.dominio, f.id).toBe('eletrocalha');
        expect(l.secao, f.id).toBe('retangular');
        expect(num(l.largura ?? '0', env), `${f.id}.${l.id}`).toBe(num('P', env));
        expect(num(l.altura ?? '0', env), `${f.id}.${l.id}`).toBe(num('A', env));
        expect(Math.hypot(...l.direcao.map((s) => num(s, env)))).toBeCloseTo(1, 9);
      }
    }
  });

  it('peças de parede e teto novas nascem com hospedagem e altura padrão corretas', () => {
    const clamp = familia('fam_eletroduto_abracadeira_d');
    expect(clamp.hospedagem).toBe('parede');
    expect(num('hInst', ambiente(clamp, 'dn20'))).toBe(2000);
    const suporte = familia('fam_eletrocalha_suporte');
    expect(suporte.hospedagem).toBe('parede');
    expect(num('hInst', ambiente(suporte, 'c100x50'))).toBe(2000);
    const tirante = familia('fam_eletrocalha_tirante');
    expect(tirante.montagemTeto).toEqual({ modo: 'sobreposta' });
    expect(tirante.hospedagem).not.toBe('parede');
  });
});

describe('cor pelo id do material da biblioteca única', () => {
  it('cinza, preto, aço galvanizado, amarelo e laranja resolvem para as cores reais opacas do catálogo', () => {
    const esperado: ReadonlyArray<readonly [string, string, string]> = [
      ['fam_eletroduto_rigido_pvc_cinza', 'comp_pvc_cinza', '#8d9399'],
      ['fam_eletroduto_rigido_pvc_preto', 'comp_pvc_preto', '#24272b'],
      ['fam_eletroduto_rigido_aco', 'comp_aco_galv', '#aeb5bc'],
      ['fam_eletroduto_corrugado_amarelo_real', 'comp_pvc_amarelo', '#e8c21c'],
      ['fam_eletroduto_corrugado_laranja_real', 'comp_pvc_laranja', '#e07a1f'],
      ['fam_eletrocalha_perfurada_reta', 'comp_aco_galv', '#aeb5bc'],
    ];
    for (const [id, materialId, cor] of esperado) {
      const f = familia(id);
      for (const c of f.corpos ?? []) {
        const visual = resolverMaterialVisualCorpo(c.material);
        expect(visual, `${id}.${c.id}`).toBe(materialId);
        const mat = materialDoCatalogoUnico(visual)!;
        expect(mat.color, `${id}.${c.id}`).toBe(cor);
        expect(mat.opacity, `${id}.${c.id}`).toBe(1);
      }
    }
  });
});
