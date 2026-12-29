import { describe, expect, it } from 'vitest';
import { materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { validarFonteDeLuz } from '../../fonteDeLuz.ts';
import { BIBLIOTECA_MEP, familiaDaBiblioteca } from './index.ts';
import { LUMINARIAS_EXTRAS_031, MATERIAIS_LUMINARIAS_EXTRAS_031 } from './luminariasExtras031.ts';

/*
 * Luminárias extras (ficha elet-luz-extras): cadastro, medidas contra a tabela
 * docs/familias-parametricas/luminarias-extras031.md (±5 %), cor pelo id do material no catálogo único,
 * ligações dentro do corpo e montagem de teto/parede/piso. Os números de referência são literais escritos à mão.
 */

const IDS = [
  'fam_luminaria_calha_t8',
  'fam_luminaria_forro_modular',
  'fam_luminaria_refletor_led_externo',
  'fam_luminaria_fita_led_perfil',
  'fam_luminaria_pendente_cupula',
  'fam_luminaria_poste_jardim',
  'fam_luminaria_balizador_piso',
  'fam_luminaria_plafon_embutir',
  'fam_luminaria_arandela_externa',
  'fam_luminaria_emergencia_embutir',
  'fam_luminaria_ventilador_teto',
  'fam_luminaria_trilho_eletrificado',
] as const;

const familias = (): readonly Familia[] => LUMINARIAS_EXTRAS_031;

function ambiente(f: Familia, tipoId: string, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === tipoId);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = extra[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

const perto = (modelo: number, referencia: number, rotulo: string): void => {
  expect(Math.abs(modelo - referencia) / referencia, `${rotulo}: modelo ${modelo} × referência ${referencia}`).toBeLessThanOrEqual(0.05);
};

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

describe('luminárias extras: cadastro e validação', () => {
  it('são 12 famílias na ordem da ficha, todas na biblioteca MEP e sem id repetido', () => {
    expect(familias().map((f) => f.id)).toEqual([...IDS]);
    const todos = BIBLIOTECA_MEP.map((f) => f.id);
    expect(new Set(todos).size).toBe(todos.length);
    for (const id of IDS) expect(todos, id).toContain(id);
  });

  for (const f of familias()) {
    it(`${f.id}: valida sem erro, é luminária elétrica e resolve o tipo padrão`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('luminaria');
      expect(f.disciplina).toBe('eletrico');
      expect(f.ifc?.classe).toBe('IFCLIGHTFIXTURE');
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      for (const t of f.tipos) {
        expect(t.valores['L'], `${f.id}/${t.id}.L`).toBeTypeOf('number');
        expect(t.valores['A'], `${f.id}/${t.id}.A`).toBeTypeOf('number');
        expect(t.valores['P'], `${f.id}/${t.id}.P`).toBeTypeOf('number');
      }
      expect((f.simbolos ?? []).some((s) => s.vistas.includes('planta') && s.substituiGeometria === true)).toBe(true);
      expect(validarFonteDeLuz(f.luz)).toEqual([]);
    });
  }

  it('montagens: teto com montagemTeto, parede com hInst 2,00 m e piso/poste sem montagemTeto', () => {
    const modos: ReadonlyArray<readonly [string, string | null, number | undefined]> = [
      ['fam_luminaria_calha_t8', 'sobreposta', undefined],
      ['fam_luminaria_forro_modular', 'sobreposta', undefined],
      ['fam_luminaria_refletor_led_externo', null, undefined],
      ['fam_luminaria_fita_led_perfil', 'sobreposta', undefined],
      ['fam_luminaria_pendente_cupula', 'pendurada', undefined],
      ['fam_luminaria_poste_jardim', null, undefined],
      ['fam_luminaria_balizador_piso', null, undefined],
      ['fam_luminaria_plafon_embutir', 'embutida', 0],
      ['fam_luminaria_arandela_externa', null, undefined],
      ['fam_luminaria_emergencia_embutir', 'embutida', 8],
      ['fam_luminaria_ventilador_teto', 'pendurada', undefined],
      ['fam_luminaria_trilho_eletrificado', 'sobreposta', undefined],
    ];
    for (const [id, modo, espessura] of modos) {
      const f = familia(id);
      expect(f.montagemTeto?.modo ?? null, id).toBe(modo);
      if (modo === 'embutida') expect(f.montagemTeto?.espessuraMm, id).toBe(espessura);
    }
    for (const id of ['fam_luminaria_refletor_led_externo', 'fam_luminaria_arandela_externa']) {
      const f = familia(id);
      expect(f.hospedagem, id).toBe('parede');
      expect(ambiente(f, f.tipoPadrao ?? f.tipos[0]!.id).hInst).toBe(2000);
    }
    for (const id of ['fam_luminaria_poste_jardim', 'fam_luminaria_balizador_piso']) {
      const f = familia(id);
      expect(f.hospedagem, id).toBe('nivel');
      expect(f.montagemTeto, id).toBeUndefined();
    }
  });
});

describe('luminárias extras: medidas contra a referência (±5 %)', () => {
  const MEDIDAS: ReadonlyArray<{ id: string; tipo: string; valores: ReadonlyArray<readonly [string, number]> }> = [
    { id: 'fam_luminaria_calha_t8', tipo: 't8_1x600', valores: [['L', 600], ['A', 70], ['P', 120], ['nLampadas', 1]] },
    { id: 'fam_luminaria_calha_t8', tipo: 't8_1x1200', valores: [['L', 1200], ['A', 70], ['P', 120], ['nLampadas', 1]] },
    { id: 'fam_luminaria_calha_t8', tipo: 't8_2x600', valores: [['L', 600], ['A', 70], ['P', 160], ['nLampadas', 2]] },
    { id: 'fam_luminaria_calha_t8', tipo: 't8_2x1200', valores: [['L', 1200], ['A', 70], ['P', 160], ['nLampadas', 2]] },
    { id: 'fam_luminaria_forro_modular', tipo: 'mod600', valores: [['L', 600], ['A', 110], ['P', 600], ['E', 4]] },
    { id: 'fam_luminaria_refletor_led_externo', tipo: 'ref10', valores: [['L', 160], ['A', 200], ['P', 120], ['hInst', 2000], ['potencia', 10]] },
    { id: 'fam_luminaria_refletor_led_externo', tipo: 'ref100', valores: [['L', 280], ['A', 260], ['P', 150], ['hInst', 2000], ['potencia', 100]] },
    { id: 'fam_luminaria_refletor_led_externo', tipo: 'ref200', valores: [['L', 360], ['A', 300], ['P', 190], ['hInst', 2000], ['potencia', 200]] },
    { id: 'fam_luminaria_fita_led_perfil', tipo: 'sobreposto', valores: [['L', 1000], ['A', 18], ['P', 30], ['E', 4]] },
    { id: 'fam_luminaria_fita_led_perfil', tipo: 'embutido', valores: [['L', 1000], ['A', 18], ['P', 30], ['E', 4]] },
    { id: 'fam_luminaria_pendente_cupula', tipo: 'redondo', valores: [['L', 320], ['A', 700], ['P', 320], ['H', 180], ['E', 4]] },
    { id: 'fam_luminaria_pendente_cupula', tipo: 'domo', valores: [['L', 300], ['A', 700], ['P', 300], ['H', 220], ['E', 4]] },
    { id: 'fam_luminaria_poste_jardim', tipo: 'poste1000', valores: [['L', 200], ['A', 1000], ['P', 200]] },
    { id: 'fam_luminaria_poste_jardim', tipo: 'poste2000', valores: [['L', 220], ['A', 2000], ['P', 220]] },
    { id: 'fam_luminaria_poste_jardim', tipo: 'poste3000', valores: [['L', 240], ['A', 3000], ['P', 240]] },
    { id: 'fam_luminaria_poste_jardim', tipo: 'balizador', valores: [['L', 160], ['A', 600], ['P', 160]] },
    { id: 'fam_luminaria_poste_jardim', tipo: 'espeto', valores: [['L', 120], ['A', 450], ['P', 120]] },
    { id: 'fam_luminaria_balizador_piso', tipo: 'redondo', valores: [['L', 160], ['A', 180], ['P', 160], ['E', 16]] },
    { id: 'fam_luminaria_balizador_piso', tipo: 'quadrado', valores: [['L', 160], ['A', 180], ['P', 160], ['E', 16]] },
    { id: 'fam_luminaria_plafon_embutir', tipo: 'redondo300', valores: [['L', 300], ['A', 60], ['P', 300], ['E', 6]] },
    { id: 'fam_luminaria_plafon_embutir', tipo: 'quadrado300', valores: [['L', 300], ['A', 60], ['P', 300], ['E', 6]] },
    { id: 'fam_luminaria_arandela_externa', tipo: 'padrao', valores: [['L', 260], ['A', 200], ['P', 110], ['hInst', 2000], ['E', 5]] },
    { id: 'fam_luminaria_emergencia_embutir', tipo: 'padrao', valores: [['L', 300], ['A', 80], ['P', 160], ['E', 6]] },
    { id: 'fam_luminaria_ventilador_teto', tipo: 'pas3', valores: [['L', 1200], ['A', 420], ['P', 1200], ['E', 4], ['nPas', 3]] },
    { id: 'fam_luminaria_ventilador_teto', tipo: 'pas4', valores: [['L', 1200], ['A', 420], ['P', 1200], ['E', 4], ['nPas', 4]] },
    { id: 'fam_luminaria_trilho_eletrificado', tipo: 'trilho1000', valores: [['L', 1000], ['A', 20], ['P', 36]] },
  ];

  for (const item of MEDIDAS) {
    it(`${item.id}/${item.tipo}: medidas do modelo batem com a referência escolhida`, () => {
      const f = familia(item.id);
      const env = ambiente(f, item.tipo);
      for (const [param, ref] of item.valores) perto(numero(param, env), ref, `${item.id}.${param}`);
    });
  }

  it('tipos cobrem as variantes pedidas: T8 1/2 e 600/1200, refletor 10–200 W, postes 1–3 m, pás 3/4 e embutido/sobreposto', () => {
    const t8 = familia('fam_luminaria_calha_t8');
    expect(t8.tipos.map((t) => t.id)).toEqual(['t8_1x600', 't8_1x1200', 't8_2x600', 't8_2x1200']);
    const refletor = familia('fam_luminaria_refletor_led_externo');
    expect(refletor.tipos.map((t) => t.valores['potencia'])).toEqual([10, 30, 50, 100, 150, 200]);
    const poste = familia('fam_luminaria_poste_jardim');
    expect(poste.tipos.map((t) => t.id)).toEqual(['poste1000', 'poste2000', 'poste3000', 'balizador', 'espeto']);
    const fita = familia('fam_luminaria_fita_led_perfil');
    expect(fita.tipos.map((t) => t.id)).toEqual(['sobreposto', 'embutido']);
    const ventilador = familia('fam_luminaria_ventilador_teto');
    expect(ventilador.tipos.map((t) => t.valores['nPas'])).toEqual([3, 4]);
    const plafon = familia('fam_luminaria_plafon_embutir');
    expect(plafon.tipos.map((t) => t.id)).toEqual(['redondo300', 'quadrado300']);
  });
});

describe('luminárias extras: cor pelo id do material no catálogo único', () => {
  const CORES: ReadonlyArray<readonly [string, string]> = [
    ['comp_difusor_branco_aceso', '#f7f5ef'],
    ['mat_difusor_branco_aceso', '#f7f5ef'],
    ['comp_difusor_prismatico', '#f4f6f5'],
    ['mat_difusor_prismatico', '#f4f6f5'],
    ['mat_eletro', '#f3f2ed'],
    ['mat_aluminio', '#b9bec4'],
    ['mat_metal', '#8a9098'],
    ['mat_preto', '#2b2e33'],
    ['mat_cinza_quadro', '#c6cbd0'],
    ['mat_cobre', '#b47a4c'],
    ['comp_tecido_algodao', '#e8e2d6'],
  ];

  it('cada id de material tem a cor literal no catálogo único e é opaco', () => {
    for (const [id, cor] of CORES) {
      const m = materialDoCatalogoUnico(id);
      expect(m, id).toBeDefined();
      expect(m!.color, id).toBe(cor);
      expect(m!.opacity, id).toBe(1);
    }
  });

  it('todas as peças usam material do catálogo único, opaco e sem vidro translúcido', () => {
    for (const f of familias()) {
      for (const c of f.corpos ?? []) {
        const m = materialDoCatalogoUnico(c.material ?? '');
        expect(m, `${f.id}/${c.id}: ${c.material}`).toBeDefined();
        expect(m!.opacity, `${f.id}/${c.id}`).toBe(1);
        expect(c.material, `${f.id}/${c.id}`).not.toMatch(/^mat_vidro/);
      }
    }
  });

  it('as famílias com difusor usam o difusor branco aceso ou prismático; a calha usa tubo de difusor branco', () => {
    for (const f of familias()) {
      const materiais = (f.corpos ?? []).map((c) => c.material ?? '');
      if (f.id === 'fam_luminaria_trilho_eletrificado') {
        expect(materiais).toContain(MATERIAIS_LUMINARIAS_EXTRAS_031.cobre);
        expect(materiais).toContain(MATERIAIS_LUMINARIAS_EXTRAS_031.corpoBranco);
      } else if (f.id === 'fam_luminaria_forro_modular') {
        expect(materiais).toContain(MATERIAIS_LUMINARIAS_EXTRAS_031.difusorPrismatico);
        expect(materiais).toContain(MATERIAIS_LUMINARIAS_EXTRAS_031.difusorBrancoAceso);
      } else {
        expect(materiais, f.id).toContain(MATERIAIS_LUMINARIAS_EXTRAS_031.difusorBrancoAceso);
      }
    }
  });
});

describe('luminárias extras: ligações nas posições reais', () => {
  const LIGACOES: Readonly<Record<string, readonly string[]>> = {
    fam_luminaria_calha_t8: ['forca', 'eletroduto', 'eletroduto_dir', 'soquete', 'soquete_dir', 'soquete2', 'soquete2_dir'],
    fam_luminaria_forro_modular: ['forca', 'eletroduto', 'soquete', 'soquete_dir', 'soquete2', 'soquete2_dir', 'soquete3', 'soquete3_dir', 'soquete4', 'soquete4_dir'],
    fam_luminaria_refletor_led_externo: ['forca', 'eletroduto'],
    fam_luminaria_fita_led_perfil: ['forca', 'eletroduto'],
    fam_luminaria_pendente_cupula: ['forca', 'eletroduto'],
    fam_luminaria_poste_jardim: ['forca', 'eletroduto'],
    fam_luminaria_balizador_piso: ['forca', 'eletroduto'],
    fam_luminaria_plafon_embutir: ['forca', 'eletroduto'],
    fam_luminaria_arandela_externa: ['forca', 'eletroduto'],
    fam_luminaria_emergencia_embutir: ['forca', 'eletroduto'],
    fam_luminaria_ventilador_teto: ['forca', 'eletroduto'],
    fam_luminaria_trilho_eletrificado: ['forca', 'eletroduto_dir', 'eletroduto'],
  };

  for (const f of familias()) {
    it(`${f.id}: ids, força com potência/tensão, eletroduto com diâmetro, posição dentro do corpo e direção unitária`, () => {
      expect((f.ligacoes ?? []).map((l) => l.id), f.id).toEqual(LIGACOES[f.id]);
      const forca = (f.ligacoes ?? []).find((l) => l.id === 'forca');
      expect(forca?.dominio).toBe('eletrica_forca');
      expect(Object.keys(forca?.propriedades ?? {}).sort()).toEqual(['potencia', 'tensao']);
      for (const t of f.tipos) {
        const env = ambiente(f, t.id);
        const L = numero('L', env);
        const P = numero('P', env);
        const A = numero('A', env);
        const hInst = typeof env['hInst'] === 'number' ? env['hInst'] : 0;
        for (const l of f.ligacoes ?? []) {
          const pos = l.posicao.map((s) => numero(s, env));
          const dir = l.direcao.map((s) => numero(s, env));
          const tol = 0.01;
          expect(pos[0], `${f.id}/${t.id}/${l.id}.x`).toBeGreaterThanOrEqual(-tol);
          expect(pos[0], `${f.id}/${t.id}/${l.id}.x`).toBeLessThanOrEqual(L + tol);
          expect(pos[1], `${f.id}/${t.id}/${l.id}.y`).toBeGreaterThanOrEqual(-tol);
          expect(pos[1], `${f.id}/${t.id}/${l.id}.y`).toBeLessThanOrEqual(P + tol);
          expect(pos[2], `${f.id}/${t.id}/${l.id}.z`).toBeGreaterThanOrEqual(hInst - tol);
          expect(pos[2], `${f.id}/${t.id}/${l.id}.z`).toBeLessThanOrEqual(hInst + A + tol);
          expect(Math.hypot(dir[0]!, dir[1]!, dir[2]!), `${f.id}/${t.id}/${l.id}.direcao`).toBeCloseTo(1, 9);
          if (l.dominio === 'eletroduto') expect(l.diametro, `${f.id}/${l.id}`).toBeTruthy();
        }
      }
    });
  }

  it('posições literais das entradas principais: calha no topo/extremidades, refletor e arandela na parede, piso na base', () => {
    const pos = (id: string, tipo: string, lig: string): number[] => {
      const f = familia(id);
      const l = (f.ligacoes ?? []).find((x) => x.id === lig);
      if (!l) throw new Error(`${id}.${lig}`);
      const env = ambiente(f, tipo);
      return l.posicao.map((s) => numero(s, env));
    };
    expect(pos('fam_luminaria_calha_t8', 't8_1x1200', 'forca')).toEqual([600, 60, 70]);
    expect(pos('fam_luminaria_calha_t8', 't8_1x1200', 'eletroduto')).toEqual([0, 60, 35]);
    expect(pos('fam_luminaria_calha_t8', 't8_1x1200', 'eletroduto_dir')).toEqual([1200, 60, 35]);
    expect(pos('fam_luminaria_refletor_led_externo', 'ref100', 'forca')).toEqual([140, 0, 2130]);
    expect(pos('fam_luminaria_arandela_externa', 'padrao', 'forca')).toEqual([130, 0, 2100]);
    expect(pos('fam_luminaria_poste_jardim', 'poste2000', 'forca')).toEqual([77, 110, 0]);
    expect(pos('fam_luminaria_balizador_piso', 'redondo', 'eletroduto')).toEqual([104, 80, 0]);
    expect(pos('fam_luminaria_trilho_eletrificado', 'trilho1000', 'forca')).toEqual([0, 18, 10]);
    expect(pos('fam_luminaria_trilho_eletrificado', 'trilho1000', 'eletroduto')).toEqual([500, 18, 20]);
  });
});
