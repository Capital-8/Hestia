import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';
import { APELIDOS_MATERIAL_CORPO, resolverMaterialVisualCorpo } from '../materiaisInstalacoes.ts';
import { definicaoMaterialUnico } from '../../catalogoMateriaisUnico.ts';

/*
 * Entrada de energia e medição (ficha elet-medicao): medidas típicas contra valores literais (±5%), parâmetros editáveis,
 * ligações nos pontos reais, símbolo, IFC e cor pelo id do material da biblioteca única. Valores em mm, literais de teste.
 */

const NOMES_NOVAS = [
  'fam_caixa_medicao',
  'fam_disjuntor_entrada',
  'fam_caixa_inspecao_aterramento',
  'fam_haste_aterramento',
  'fam_eletroduto_entrada_pontalete',
  'fam_eletroduto_entrada_curva',
  'fam_eletroduto_entrada_ponteira',
  'fam_caixa_passagem_entrada',
] as const;

function ambiente(f: Familia, tipoId?: string, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = extra[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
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

function vetor(v: readonly string[], env: Env): number[] {
  return v.map((s) => num(s, env));
}

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function corpo(f: Familia, id: string): Corpo {
  const c = f.corpos?.find((x) => x.id === id);
  if (!c) throw new Error(`corpo ausente: ${f.id}.${id}`);
  return c;
}

function dentroDe5PorCento(modelo: number, referencia: number, rotulo: string): void {
  expect(Math.abs(modelo - referencia) / referencia, rotulo).toBeLessThanOrEqual(0.05);
}

function ligacaoEm(f: Familia, env: Env, id: string): { pos: number[]; dir: number[]; dominio: string; diametro: string | undefined } {
  const l = f.ligacoes?.find((x) => x.id === id);
  if (!l) throw new Error(`ligação ausente: ${f.id}.${id}`);
  return { pos: vetor(l.posicao, env), dir: vetor(l.direcao, env), dominio: l.dominio, diametro: l.diametro };
}

describe('entrada de energia e medição: medidas dentro de ±5% da referência escolhida', () => {
  const MEDIDAS: ReadonlyArray<readonly [string, string | undefined, { L: number; A: number; P: number }]> = [
    ['fam_caixa_medicao', 'mono', { L: 420, A: 260, P: 140 }],
    ['fam_caixa_medicao', 'bi', { L: 420, A: 260, P: 140 }],
    ['fam_caixa_medicao', 'tri', { L: 420, A: 260, P: 140 }],
    ['fam_disjuntor_entrada', 'mono', { L: 18, A: 83, P: 70 }],
    ['fam_disjuntor_entrada', 'bi', { L: 36, A: 83, P: 70 }],
    ['fam_disjuntor_entrada', 'tri', { L: 54, A: 83, P: 70 }],
    ['fam_caixa_inspecao_aterramento', 'padrao', { L: 300, A: 300, P: 120 }],
    ['fam_haste_aterramento', 'padrao', { L: 16, A: 2400, P: 16 }],
    ['fam_eletroduto_entrada_pontalete', 'padrao', { L: 40, A: 1500, P: 40 }],
    ['fam_eletroduto_entrada_curva', 'padrao', { L: 170, A: 170, P: 40 }],
    ['fam_eletroduto_entrada_ponteira', 'padrao', { L: 40, A: 120, P: 40 }],
    ['fam_caixa_passagem_entrada', 'cp100', { L: 100, A: 100, P: 60 }],
    ['fam_caixa_passagem_entrada', 'cp150', { L: 150, A: 150, P: 60 }],
    ['fam_caixa_passagem_entrada', 'cp200', { L: 200, A: 200, P: 60 }],
    ['fam_medidor', 'dn20', { L: 165, A: 230, P: 80 }],
    ['fam_quadro_geral', 'dn20', { L: 600, A: 800, P: 160 }],
  ];
  for (const [id, tipo, ref] of MEDIDAS) {
    it(`${id}${tipo ? `/${tipo}` : ''}: L ${ref.L} × A ${ref.A} × P ${ref.P}`, () => {
      const f = familia(id);
      const env = ambiente(f, tipo);
      dentroDe5PorCento(num('L', env), ref.L, 'L');
      dentroDe5PorCento(num('A', env), ref.A, 'A');
      dentroDe5PorCento(num('P', env), ref.P, 'P');
    });
  }

  it('caixa de medição: hInst é parâmetro de instância editável (1,10 m padrão) e montagem altera a face frontal', () => {
    const f = familia('fam_caixa_medicao');
    const h = f.parametros.find((p) => p.id === 'hInst')!;
    expect(h.escopo).toBe('instancia');
    expect(h.padrao).toBe(1100);
    const sob = ambiente(f, 'mono');
    expect(sob.montagem).toBe('sobrepor');
    expect(num('hInst', sob)).toBe(1100);
    expect(num('yFront', sob)).toBe(-140);
    const emb = ambiente(f, 'mono', { montagem: 'embutir' });
    expect(num('yFront', emb)).toBe(0);
    const alto = ambiente(f, 'mono', { hInst: 1600 });
    expect(num('hInst', alto)).toBe(1600);
    expect(num('z0', alto)).toBe(1602);
  });
});

describe('entrada de energia e medição: parâmetros editáveis, categoria, IFC, símbolo e tipos', () => {
  for (const id of NOMES_NOVAS) {
    it(`${id}: valida, disciplina elétrica, IFC, símbolo 2D e parâmetros L/A/P editáveis`, () => {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.disciplina).toBe('eletrico');
      expect(f.ifc?.classe).toBeDefined();
      expect(f.simbolos?.length).toBeGreaterThan(0);
      expect(f.simbolos![0]!.substituiGeometria).toBe(true);
      expect(f.simbolos![0]!.vistas).toEqual(['planta']);
      expect((f.ligacoes ?? []).length).toBeGreaterThanOrEqual(2);
      expect((f.ligacoes ?? []).some((l) => l.dominio === 'eletroduto')).toBe(true);
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      for (const t of f.tipos) {
        expect(t.valores['L'], `${id}/${t.id}`).toBeDefined();
        expect(t.valores['A'], `${id}/${t.id}`).toBeDefined();
        expect(t.valores['P'], `${id}/${t.id}`).toBeDefined();
      }
      for (const pid of ['L', 'A', 'P']) expect(f.parametros.find((p) => p.id === pid)?.escopo, `${id}.${pid}`).toBe('instancia');
      for (const p of f.corpos ?? []) {
        expect(p.material, `${id}.${p.id}`).toBeTruthy();
        expect(Object.keys(APELIDOS_MATERIAL_CORPO)).toContain(p.material);
      }
    });
  }

  it('novas peças de parede nascem em parede e as verticais em nível; QGBT e medidor mantêm ids de famílias e ligações', () => {
    for (const id of ['fam_caixa_medicao', 'fam_disjuntor_entrada', 'fam_caixa_inspecao_aterramento', 'fam_caixa_passagem_entrada', 'fam_medidor', 'fam_quadro_geral']) {
      expect(familia(id).hospedagem, id).toBe('parede');
      expect(familia(id).parametros.find((p) => p.id === 'hInst')?.escopo, `${id}.hInst`).toBe('instancia');
    }
    for (const id of ['fam_haste_aterramento', 'fam_eletroduto_entrada_pontalete', 'fam_eletroduto_entrada_curva', 'fam_eletroduto_entrada_ponteira']) {
      expect(familia(id).hospedagem, id).toBe('nivel');
    }
    const idsEsperados = ['forca', 'eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base'];
    expect((familia('fam_medidor').ligacoes ?? []).map((l) => l.id)).toEqual(idsEsperados);
    expect((familia('fam_quadro_geral').ligacoes ?? []).map((l) => l.id)).toEqual(idsEsperados);
    expect(familia('fam_caixa_medicao').tipos.map((t) => t.id)).toEqual(['mono', 'bi', 'tri']);
    expect(familia('fam_disjuntor_entrada').tipos.map((t) => t.id)).toEqual(['mono', 'bi', 'tri']);
    expect(familia('fam_caixa_passagem_entrada').tipos.map((t) => t.id)).toEqual(['cp100', 'cp150', 'cp200']);
    expect(familia('fam_quadro_geral').parametros.find((p) => p.id === 'qtdDisjuntores')?.escopo).toBe('instancia');
  });

  it('alturas padrão: caixa de medição 1.100, caixa de inspeção 0.300, caixa de passagem de entrada 2.000, medidor 1.400 e QGBT 1.200 mm', () => {
    expect(familia('fam_caixa_medicao').parametros.find((p) => p.id === 'hInst')?.padrao).toBe(1100);
    expect(familia('fam_caixa_inspecao_aterramento').parametros.find((p) => p.id === 'hInst')?.padrao).toBe(300);
    expect(familia('fam_caixa_passagem_entrada').parametros.find((p) => p.id === 'hInst')?.padrao).toBe(2000);
    expect(familia('fam_medidor').parametros.find((p) => p.id === 'hInst')?.padrao).toBe(1400);
    expect(familia('fam_quadro_geral').parametros.find((p) => p.id === 'hInst')?.padrao).toBe(1200);
  });
});

describe('entrada de energia e medição: ligações nos pontos reais (valores literais em mm)', () => {
  it('caixa de medição: entradas por cima, saídas por baixo e knockouts laterais nas faces reais', () => {
    const f = familia('fam_caixa_medicao');
    const env = ambiente(f, 'mono');
    expect(ligacaoEm(f, env, 'entrada_topo_1')).toMatchObject({ pos: [126, -70, 1362], dir: [0, 0, 1], dominio: 'eletroduto', diametro: 'dEntrada' });
    expect(ligacaoEm(f, env, 'entrada_topo_2').pos).toEqual([315, -70, 1362]);
    expect(ligacaoEm(f, env, 'saida_base_1')).toMatchObject({ pos: [126, -70, 1100], dir: [0, 0, -1] });
    expect(ligacaoEm(f, env, 'saida_base_2').pos).toEqual([315, -70, 1100]);
    const esq = ligacaoEm(f, env, 'nocaute_esq_1');
    expect(esq.pos[0]).toBe(0);
    expect(esq.pos[1]).toBeCloseTo(-70, 6);
    expect(esq.pos[2]).toBeCloseTo(1185.2, 6);
    expect(esq.dir).toEqual([-1, 0, 0]);
    expect(ligacaoEm(f, env, 'nocaute_dir_2').dir).toEqual([1, 0, 0]);
    const emb = ambiente(f, 'mono', { montagem: 'embutir' });
    expect(ligacaoEm(f, emb, 'entrada_topo_1').pos).toEqual([126, 70, 1362]);
    expect(num(corpo(f, 'caixaParede').quadro.origem[1]!, emb)).toBeCloseTo(3, 6);
    expect(num(corpo(f, 'caixaParede').quadro.origem[1]!, env)).toBeCloseTo(-137, 6);
  });

  it('caixa de passagem de entrada: topo, base, laterais e fundo', () => {
    const f = familia('fam_caixa_passagem_entrada');
    const env = ambiente(f, 'cp150');
    expect(ligacaoEm(f, env, 'entrada_topo_1')).toMatchObject({ pos: [45, -30, 2150], dir: [0, 0, 1] });
    expect(ligacaoEm(f, env, 'entrada_topo_2').pos).toEqual([105, -30, 2150]);
    expect(ligacaoEm(f, env, 'saida_base_1')).toMatchObject({ pos: [45, -30, 2000], dir: [0, 0, -1] });
    expect(ligacaoEm(f, env, 'entrada_esq')).toMatchObject({ pos: [0, -30, 2075], dir: [-1, 0, 0] });
    expect(ligacaoEm(f, env, 'entrada_dir')).toMatchObject({ pos: [150, -30, 2075], dir: [1, 0, 0] });
    expect(ligacaoEm(f, env, 'entrada_fundo')).toMatchObject({ pos: [75, 0, 2075], dir: [0, 1, 0] });
  });

  it('caixa de inspeção de aterramento: base para eletroduto e cabo de terra, laterais para eletroduto', () => {
    const f = familia('fam_caixa_inspecao_aterramento');
    const env = ambiente(f, 'padrao');
    expect(ligacaoEm(f, env, 'eletroduto_base')).toMatchObject({ pos: [150, 60, 300], dir: [0, 0, -1] });
    expect(ligacaoEm(f, env, 'cabo_terra')).toMatchObject({ pos: [105, 60, 300], dir: [0, 0, -1], dominio: 'eletrica_forca' });
    expect(ligacaoEm(f, env, 'eletroduto_esq')).toMatchObject({ pos: [0, 60, 450], dir: [-1, 0, 0] });
    expect(ligacaoEm(f, env, 'eletroduto_dir')).toMatchObject({ pos: [300, 60, 450], dir: [1, 0, 0] });
  });

  it('disjuntor de entrada: eletroduto no topo/base e cabos nos bornes frontais superior/inferior', () => {
    const f = familia('fam_disjuntor_entrada');
    const env = ambiente(f, 'bi');
    expect(ligacaoEm(f, env, 'eletroduto_topo')).toMatchObject({ pos: [18, -35, 1183], dir: [0, 0, 1] });
    expect(ligacaoEm(f, env, 'eletroduto_base')).toMatchObject({ pos: [18, -35, 1100], dir: [0, 0, -1] });
    const entrada = ligacaoEm(f, env, 'cabo_entrada');
    expect(entrada).toMatchObject({ dir: [0, 1, 0], dominio: 'eletrica_forca' });
    expect(entrada.pos[0]).toBe(18);
    expect(entrada.pos[1]).toBe(0);
    expect(entrada.pos[2]).toBeCloseTo(1173.04, 6);
    const saida = ligacaoEm(f, env, 'cabo_saida');
    expect(saida).toMatchObject({ dir: [0, 1, 0], dominio: 'eletrica_forca' });
    expect(saida.pos[0]).toBe(18);
    expect(saida.pos[1]).toBe(0);
    expect(saida.pos[2]).toBeCloseTo(1109.96, 6);
  });

  it('haste de aterramento: cabo e eletroduto separados no conector do topo; haste vertical de 2,4 m', () => {
    const f = familia('fam_haste_aterramento');
    const env = ambiente(f, 'padrao');
    const cabo = ligacaoEm(f, env, 'cabo');
    expect(cabo).toMatchObject({ dir: [0, 0, 1], dominio: 'eletrica_forca' });
    expect(cabo.pos[0]).toBeCloseTo(3.2, 6);
    expect(cabo.pos[1]).toBe(8);
    expect(cabo.pos[2]).toBe(2400);
    const eletroduto = ligacaoEm(f, env, 'eletroduto');
    expect(eletroduto).toMatchObject({ dir: [0, 0, 1], dominio: 'eletroduto' });
    expect(eletroduto.pos[0]).toBeCloseTo(12.8, 6);
    expect(eletroduto.pos[1]).toBe(8);
    expect(eletroduto.pos[2]).toBe(2400);
    const haste = corpo(f, 'haste');
    expect(haste.forma.tipo).toBe('extrusao');
    if (haste.forma.tipo === 'extrusao') expect(num(haste.forma.comprimento, env)).toBe(2340);
  });

  it('pontalete, curva e ponteira de entrada: pontas do eletroduto e saída do cabo nas faces reais', () => {
    const pon = familia('fam_eletroduto_entrada_pontalete');
    const ep = ambiente(pon, 'padrao');
    expect(ligacaoEm(pon, ep, 'base')).toMatchObject({ pos: [20, 20, 0], dir: [0, 0, -1] });
    expect(ligacaoEm(pon, ep, 'topo')).toMatchObject({ pos: [20, 20, 1500], dir: [0, 0, 1] });
    const cur = familia('fam_eletroduto_entrada_curva');
    const ec = ambiente(cur, 'padrao');
    expect(ligacaoEm(cur, ec, 'a')).toMatchObject({ pos: [0, 0, 0], dir: [0, 0, -1] });
    expect(ligacaoEm(cur, ec, 'b')).toMatchObject({ pos: [150, 0, 150], dir: [1, 0, 0] });
    const pt = familia('fam_eletroduto_entrada_ponteira');
    const ept = ambiente(pt, 'padrao');
    expect(ligacaoEm(pt, ept, 'base')).toMatchObject({ pos: [20, 20, 0], dir: [0, 0, -1] });
    const saida = ligacaoEm(pt, ept, 'cabo_saida');
    expect(saida.pos[0]).toBe(20);
    expect(saida.pos[1]).toBe(0);
    expect(saida.pos[2]).toBeCloseTo(57.6, 6);
    expect(saida.dir).toEqual([0, -1, 0]);
  });

  it('medidor eletrônico e QGBT: ligações antigas mantidas e posicionadas nas faces reais', () => {
    const med = familia('fam_medidor');
    const em = ambiente(med, 'dn20');
    expect(ligacaoEm(med, em, 'forca')).toMatchObject({ pos: [82.5, -20, 1400], dir: [0, 0, -1], dominio: 'eletrica_forca' });
    expect(ligacaoEm(med, em, 'eletroduto').pos).toEqual([49.5, -40, 1400]);
    expect(ligacaoEm(med, em, 'eletroduto_esq')).toMatchObject({ pos: [0, -40, 1515], dir: [-1, 0, 0] });
    expect(ligacaoEm(med, em, 'eletroduto_dir')).toMatchObject({ pos: [165, -40, 1515], dir: [1, 0, 0] });
    expect(ligacaoEm(med, em, 'eletroduto_topo')).toMatchObject({ pos: [82.5, -40, 1630], dir: [0, 0, 1] });
    const baseMed = ligacaoEm(med, em, 'eletroduto_base');
    expect(baseMed.pos[0]).toBeCloseTo(115.5, 6);
    expect(baseMed.pos[1]).toBe(-40);
    expect(baseMed.pos[2]).toBe(1400);
    expect(baseMed.dir).toEqual([0, 0, -1]);

    const qg = familia('fam_quadro_geral');
    const eq = ambiente(qg, 'dn20');
    expect(ligacaoEm(qg, eq, 'forca')).toMatchObject({ pos: [300, 0, 1600], dir: [0, 1, 0], dominio: 'eletrica_forca' });
    expect(ligacaoEm(qg, eq, 'eletroduto')).toMatchObject({ pos: [300, 0, 1200], dir: [0, 1, 0] });
    expect(ligacaoEm(qg, eq, 'eletroduto_esq')).toMatchObject({ pos: [0, -80, 1600], dir: [-1, 0, 0] });
    expect(ligacaoEm(qg, eq, 'eletroduto_dir')).toMatchObject({ pos: [600, -80, 1600], dir: [1, 0, 0] });
    expect(ligacaoEm(qg, eq, 'eletroduto_topo')).toMatchObject({ pos: [300, -80, 2000], dir: [0, 0, 1] });
    expect(ligacaoEm(qg, eq, 'eletroduto_base')).toMatchObject({ pos: [300, -80, 1200], dir: [0, 0, -1] });
  });
});

describe('entrada de energia e medição: cor e opacidade pelo id do material da biblioteca única', () => {
  const esperado: ReadonlyArray<readonly [string, string, string, number]> = [
    ['fam_caixa_medicao', 'caixaParede', 'comp_aco_galv', 1],
    ['fam_caixa_medicao', 'barramento', 'comp_cobre', 1],
    ['fam_caixa_medicao', 'fecho', 'comp_cromado', 1],
    ['fam_caixa_medicao', 'visor', 'comp_vidro_incolor', 0.3],
    ['fam_disjuntor_entrada', 'corpo', 'comp_branco_eletrico', 1],
    ['fam_disjuntor_entrada', 'alavanca', 'comp_preto_fosco', 1],
    ['fam_disjuntor_entrada', 'bornes', 'comp_latao', 1],
    ['fam_caixa_inspecao_aterramento', 'tampa', 'comp_pvc_cinza', 1],
    ['fam_caixa_inspecao_aterramento', 'barraCobre', 'comp_cobre', 1],
    ['fam_haste_aterramento', 'haste', 'comp_cobre', 1],
    ['fam_haste_aterramento', 'conector', 'comp_latao', 1],
    ['fam_eletroduto_entrada_pontalete', 'tubo', 'comp_pvc_cinza', 1],
    ['fam_eletroduto_entrada_pontalete', 'abracadeira', 'comp_aco_galv', 1],
    ['fam_eletroduto_entrada_curva', 'curva', 'comp_pvc_cinza', 1],
    ['fam_eletroduto_entrada_ponteira', 'tubo', 'comp_pvc_cinza', 1],
    ['fam_caixa_passagem_entrada', 'tampa', 'comp_pvc_cinza', 1],
    ['fam_caixa_passagem_entrada', 'parafusos', 'comp_cromado', 1],
    ['fam_medidor', 'corpo', 'comp_cinza_medidor', 1],
    ['fam_medidor', 'lcd', 'comp_lcd', 1],
    ['fam_medidor', 'baseBornes', 'comp_preto_fosco', 1],
    ['fam_medidor', 'bornes', 'comp_latao', 1],
    ['fam_medidor', 'selo', 'comp_cromado', 1],
    ['fam_quadro_geral', 'caixaParede', 'comp_cinza_quadro', 1],
    ['fam_quadro_geral', 'barramentoFase', 'comp_cobre', 1],
    ['fam_quadro_geral', 'barramentoNeutro', 'comp_latao', 1],
    ['fam_quadro_geral', 'disjuntorGeral', 'comp_cinza_quadro', 1],
    ['fam_quadro_geral', 'alavancaDisjuntor', 'comp_preto_fosco', 1],
  ];
  for (const [familiaId, corpoId, visual, opacidade] of esperado) {
    it(`${familiaId}.${corpoId}: material apelido resolve para ${visual} (opacidade ${opacidade})`, () => {
      const f = familia(familiaId);
      const c = corpo(f, corpoId);
      const resolvido = resolverMaterialVisualCorpo(c.material);
      expect(resolvido).toBe(visual);
      const definicao = definicaoMaterialUnico(resolvido)!;
      expect(definicao).toBeDefined();
      expect(definicao.opacidade).toBeCloseTo(opacidade, 6);
    });
  }

  it('novos materiais realistas na biblioteca única: cinza claro do medidor e LCD opaco', () => {
    expect(resolverMaterialVisualCorpo('mat_cinza_medidor')).toBe('comp_cinza_medidor');
    expect(definicaoMaterialUnico('comp_cinza_medidor')!.cor).toBe('#c9cdd0');
    expect(resolverMaterialVisualCorpo('mat_lcd')).toBe('comp_lcd');
    expect(definicaoMaterialUnico('comp_lcd')!.cor).toBe('#3f4a45');
    expect(definicaoMaterialUnico('comp_lcd')!.opacidade).toBe(1);
  });

  it('nada translúcido onde o real é opaco: só o visor das caixas é transparente', () => {
    for (const id of [...NOMES_NOVAS, 'fam_medidor', 'fam_quadro_geral']) {
      for (const c of familia(id).corpos ?? []) {
        if (c.id === 'visor') continue;
        const visual = resolverMaterialVisualCorpo(c.material);
        expect(definicaoMaterialUnico(visual)!.opacidade, `${id}.${c.id}`).toBe(1);
      }
    }
  });
});
