import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { corDoMaterialInstalacao } from '../../familia/materiaisInstalacoes.ts';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, familiaDaBiblioteca } from './index.ts';
import { PECAS_ELETRICAS_MODULOS } from './pecasEletricasModulos.ts';

/*
 * Placas e módulos elétricos reais (ficha elet-placas-modulos; dimensões atualizadas pela ficha elet-fix-placa-aparencia).
 * Valores literais de referência (mm): placa 4×2 retrato = 76 × 114, placa 4×4 = 114 × 114, célula da grade 3 × 2 da
 * janela 4×4 = 26,6 × 39,9 (janela de 70% da largura). Cores literais do catálogo único: placa branca fosca #f2f0ea,
 * módulo vermelho #b32a22, LED laranja #ff8a00.
 */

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

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

function dentroDe5PorCento(modelo: number, referencia: number): void {
  expect(Math.abs(modelo - referencia) / referencia).toBeLessThanOrEqual(0.05);
}

const NOVAS = [
  'fam_tomada_tv',
  'fam_tomada_dados',
  'fam_tomada_telefone',
  'fam_tomada_cabo',
  'fam_tomada_cego',
  'fam_tomada_campainha',
  'fam_interruptor_dimmer',
  'fam_interruptor_bipolar',
  'fam_interruptor_pulsador',
  'fam_sensor_presenca_placa',
  'fam_placa_modular',
] as const;

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

function corpo(f: Familia, id: string) {
  const c = (f.corpos ?? []).find((x) => x.id === id);
  if (!c) throw new Error(`corpo ausente: ${f.id}.${id}`);
  return c;
}

describe('placas e módulos elétricos reais: cadastro e medidas', () => {
  it('as 11 famílias novas estão na ordem, na BIBLIOTECA_MEP e fora da base de móveis', () => {
    expect(PECAS_ELETRICAS_MODULOS.map((f) => f.id)).toEqual([...NOVAS]);
    const mep = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    const base = new Set(BIBLIOTECA_BASE.map((f) => f.id));
    for (const id of NOVAS) {
      expect(mep.has(id), id).toBe(true);
      expect(base.has(id), id).toBe(false);
    }
  });

  for (const f of PECAS_ELETRICAS_MODULOS) {
    it(`${f.id}: valida sem erro, é dispositivo elétrico de parede, tem 3D, IFC, símbolo e ligações de eletroduto`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.disciplina).toBe('eletrico');
      expect(f.categoria).toBe('dispositivo_eletrico');
      expect(f.hospedagem).toBe('parede');
      expect(f.ifc?.classe).toBeTruthy();
      expect((f.corpos ?? []).length).toBeGreaterThan(0);
      expect(f.simbolos?.length).toBeGreaterThan(0);
      expect(f.simbolos?.[0]?.substituiGeometria).toBe(true);
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      expect((f.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').length).toBeGreaterThanOrEqual(1);
      for (const t of f.tipos) {
        expect(t.valores['L'], `${f.id}/${t.id}`).toBeDefined();
        expect(t.valores['A'], `${f.id}/${t.id}`).toBeDefined();
        expect(t.valores['P'], `${f.id}/${t.id}`).toBeDefined();
      }
    });

    it(`${f.id}: espelho 4×2 de 76 × 114 mm típicos (±5%) e tipos de altura 0,30 / 1,10 / 2,00 m`, () => {
      const env = ambiente(f);
      // Ficha elet-fix-placa-aparencia: placa 4×2 retrato 76 × 114 mm (largura:altura ≈ 0,66).
      dentroDe5PorCento(numero('L', env), 76);
      dentroDe5PorCento(numero('A', env), 114);
      dentroDe5PorCento(numero('P', env), 50);
      if (f.id !== 'fam_placa_modular') {
        expect(f.tipos.map((t) => t.id)).toEqual(['baixa', 'media', 'alta']);
        expect(f.tipos.map((t) => t.valores['hInst'])).toEqual([300, 1100, 2000]);
      }
    });

    it(`${f.id}: ligações de força e eletroduto nas posições reais do espelho e apontando para fora`, () => {
      const env = ambiente(f);
      const L = numero('L', env);
      const A = numero('A', env);
      const P = numero('P', env);
      const h = numero('hInst', env);
      const min = [0, -10, h];
      const max = [L, P, h + A];
      for (const l of f.ligacoes ?? []) {
        const pos = l.posicao.map((s) => numero(s, env));
        const dir = l.direcao.map((s) => numero(s, env));
        expect(Math.hypot(...dir)).toBeCloseTo(1, 9);
        for (let k = 0; k < 3; k++) {
          expect(pos[k]!).toBeGreaterThanOrEqual(min[k]! - 1e-6);
          expect(pos[k]!).toBeLessThanOrEqual(max[k]! + 1e-6);
        }
      }
      const forca = (f.ligacoes ?? []).find((l) => l.id === 'forca')!;
      const posForca = forca.posicao.map((s) => numero(s, env));
      // Ficha elet-fix-placa-aparencia: centro da placa 76 × 114 (L / 2 = 38; hInst + A / 2 = h + 57).
      expect(posForca[0]).toBeCloseTo(38, 9);
      expect(posForca[1]).toBeCloseTo(50, 9);
      expect(posForca[2]).toBeCloseTo(h + 57, 9);
    });
  }

  it('placa cresce com os módulos: 1 módulo em 4×2 (76 × 114 mm) e 2 a 6 módulos em 4×4 (114 × 114 mm)', () => {
    const f = familia('fam_placa_modular');
    for (const n of [2, 3, 4, 5, 6]) {
      const env = ambiente(f, `m${n}`);
      // Ficha elet-fix-placa-aparencia: placa 4×4 = 114 × 114 mm.
      dentroDe5PorCento(numero('L', env), 114);
      dentroDe5PorCento(numero('A', env), 114);
      dentroDe5PorCento(numero('P', env), 50);
      expect(env['nModulos']).toBe(n);
    }
    const um = ambiente(f, 'm1');
    dentroDe5PorCento(numero('L', um), 76);
    dentroDe5PorCento(numero('A', um), 114);
  });

  it('módulos encaixados: parâmetro/lista modulos com até 6 escolhas e célula de 26,6 mm de largura na janela 4×4', () => {
    const f = familia('fam_placa_modular');
    const modulos = f.parametros.find((p) => p.id === 'modulos')!;
    expect(modulos.tipo).toBe('texto');
    expect(modulos.escopo).toBe('instancia');
    expect(modulos.padrao).toBe('tomada10');
    const n = f.parametros.find((p) => p.id === 'nModulos')!;
    expect(n.tipo).toBe('inteiro');
    expect(n.padrao).toBe(1);
    expect(n.max).toBe(6);
    expect(modulos).toBeTruthy();
    const env = ambiente(f, 'm3');
    const face = corpo(f, 'cfg_tomada10_face_clara');
    const forma = face.forma;
    expect(forma.tipo).toBe('extrusao');
    if (forma.tipo === 'extrusao') expect(forma.perfil.tipo).toBe('retangulo');
    if (forma.tipo === 'extrusao' && forma.perfil.tipo === 'retangulo') {
      // Ficha elet-fix-placa-aparencia: janela 4×4 de 70% × 70% (79,8 mm) dividida em 3 colunas → célula de 26,6 mm.
      dentroDe5PorCento(numero(forma.perfil.largura, env), 26.6);
    }
    const origem = face.quadro.origem;
    const e = { ...env, i: 1 };
    const x1 = numero(origem[0]!, e);
    const x2 = numero(origem[0]!, { ...env, i: 2 });
    expect(Math.abs(x2 - x1)).toBeCloseTo(26.6, 9);
    const e2 = tentar('modulo("tomada10,tecla,tv", 2)', {});
    expect(e2.ok && e2.valor).toBe('tecla');
    expect(tentar('modulo(modulos, 3)', { modulos: 'tomada10,tecla,tv' })).toEqual({ ok: true, valor: 'tv' });
  });

  it('cada módulo da lista tem corpos na placa configurável e os tipos de 4×2/4×4 têm exemplos válidos', () => {
    const f = familia('fam_placa_modular');
    const ids = new Set((f.corpos ?? []).map((c) => c.id));
    for (const chave of ['tomada10', 'tomada20', 'tomada_dupla', 'tecla', 'tecla2', 'tecla3', 'tomada_interruptor', 'bipolar', 'dimmer', 'sensor', 'campainha', 'tv', 'dados', 'telefone', 'cabo', 'cego', 'pulsador']) {
      expect([...ids].some((id) => id.startsWith(`cfg_${chave}_`)), chave).toBe(true);
    }
    for (const t of f.tipos) {
      expect(String(t.valores['modulos']).split(',').length).toBe(t.valores['nModulos']);
    }
  });
});

describe('cores e acabamento pelos ids de material do catálogo único', () => {
  it('placa branca fosca, módulo vermelho e LED laranja têm cores literais e ids nos corpos', () => {
    expect(corDoMaterialInstalacao('comp_placa_branca_fosca')).toBe('#f2f0ea');
    expect(corDoMaterialInstalacao('comp_modulo_vermelho')).toBe('#b32a22');
    expect(corDoMaterialInstalacao('comp_led_laranja')).toBe('#ff8a00');
    expect(corDoMaterialInstalacao('comp_placa_branca_fosca')).not.toBe(corDoMaterialInstalacao('comp_modulo_vermelho'));
    const placa = familia('fam_placa_modular');
    expect(corpo(placa, 'espelho').material).toBe('comp_placa_branca_fosca');
    const clara = corpo(placa, 'cfg_tomada10_face_clara');
    const vermelha = corpo(placa, 'cfg_tomada10_face_vermelha');
    expect(clara.material).toBe('comp_placa_branca_fosca');
    expect(vermelha.material).toBe('comp_modulo_vermelho');
    expect(clara.quando).toContain('tensao == 127');
    expect(vermelha.quando).toContain('tensao == 220');
    const led = corpo(placa, 'cfg_tomada10_led');
    expect(led.material).toBe('comp_led_laranja');
    expect(led.quando).toContain('led');
    expect(corpo(placa, 'caixaFundo4x2').material).toBe('mat_pvc_amarelo');
    expect(corpo(placa, 'caixaFundo4x4').material).toBe('mat_pvc_laranja');
  });

  it('pulsador com luz nasce com LED laranja ligado; os demais módulos trazem o LED opcional desligado', () => {
    for (const id of NOVAS) {
      const f = familia(id);
      const led = f.parametros.find((p) => p.id === 'led');
      expect(led, id).toBeTruthy();
      expect(led!.tipo).toBe('booleano');
      expect(led!.escopo).toBe('instancia');
      if (id === 'fam_interruptor_pulsador') expect(led!.padrao).toBe(true);
      else expect(led!.padrao).toBe(false);
    }
  });

  it('resiste a 127 V e 220 V: os módulos brancos e vermelhos usam o material da tensão do ambiente', () => {
    for (const id of ['fam_tomada_tv', 'fam_tomada_dados', 'fam_tomada_cabo', 'fam_tomada_cego', 'fam_interruptor_pulsador', 'fam_sensor_presenca_placa']) {
      const f = familia(id);
      const claro = (f.corpos ?? []).find((c) => c.material === 'comp_placa_branca_fosca' && c.quando === 'tensao == 127');
      const escuro = (f.corpos ?? []).find((c) => c.material === 'comp_modulo_vermelho' && c.quando === 'tensao == 220');
      expect(claro, id).toBeTruthy();
      expect(escuro, id).toBeTruthy();
    }
  });
});

describe('compatibilidade das famílias atuais (ids, tipos e ligações)', () => {
  it('tomada 2P+T, tomada dupla, uso específico, interruptores e pontos mantêm ids, tipos e ligações', () => {
    expect(familia('fam_tomada_2p_t').tipos.map((t) => t.id)).toEqual(['dn20', 'dn25']);
    expect(familia('fam_tomada_dupla').tipos.map((t) => t.id)).toEqual(['dn20', 'dn25']);
    expect(familia('fam_tomada_especifica').tipos.map((t) => t.id)).toEqual(['tue_127', 'tue_220', 'ar_condicionado', 'forno']);
    expect(familia('fam_interruptor_simples').tipos.map((t) => t.id)).toEqual(['simples', 'duplo', 'triplo']);
    expect(familia('fam_interruptor_paralelo').tipos.map((t) => t.id)).toEqual(['paralelo', 'intermediario']);
    expect(familia('fam_tomada_2p_t').tipos[0]!.valores['hInst']).toBe(300);
    expect(familia('fam_interruptor_simples').tipos[0]!.valores['hInst']).toBe(1100);
    for (const id of ['fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_tomada_dupla', 'fam_tomada_especifica', 'fam_interruptor_paralelo', 'fam_ponto_tv', 'fam_ponto_dados', 'fam_ponto_telefone', 'fam_sensor_presenca', 'fam_interruptor_tomada']) {
      const f = familia(id);
      const ids = (f.ligacoes ?? []).map((l) => l.id);
      for (const esperado of ['forca', 'eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base']) expect(ids, `${id}.${esperado}`).toContain(esperado);
    }
  });

  it('a tomada 2P+T usa a placa 4×2 retrato de 76 × 114 mm (medida típica, ±5%)', () => {
    const f = familia('fam_tomada_2p_t');
    const env = ambiente(f, 'dn20');
    // Ficha elet-fix-placa-aparencia: placa 4×2 retrato 76 × 114 mm.
    dentroDe5PorCento(numero('L', env), 76);
    dentroDe5PorCento(numero('A', env), 114);
    dentroDe5PorCento(numero('P', env), 50);
  });
});
