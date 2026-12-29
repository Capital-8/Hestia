import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults.ts';
import { materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';
import { tentar, type Env } from '../expressao.ts';
import { resolverMaterialVisualCorpo } from '../materiaisInstalacoes.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-luz-visual (0.3.1): aparência e forma de luminárias, lâmpadas e caixas. Cada caso confere o defeito
 * apontado na conferência visual (E12, E16, E17, E18, E19, E20 e proporção) com medidas e materiais literais da
 * biblioteca única, sem depender do código testado para os valores de referência.
 * Junção elet-hosp (hInst): a cota em z dos parafusos da caixa de passagem inclui a altura de instalação padrão
 * (2,00 m); só essa cota esperada mudou.
 */

function ambiente(f: Familia, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === (f.tipoPadrao ?? f.tipos[0]!.id));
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

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const corpo = (f: Familia, id: string): Corpo => {
  const c = f.corpos?.find((x) => x.id === id);
  if (!c) throw new Error(`${f.id}: corpo ausente ${id}`);
  return c;
};

const projeto = createEmptyProject('elet-luz-visual');
const visualDe = (material: string | undefined) => materialDoCatalogoUnico(resolverMaterialVisualCorpo(material, projeto.materials))!;

function perto(modelo: number, referencia: number, rotulo: string): void {
  expect(Math.abs(modelo - referencia) / referencia, `${rotulo}: modelo ${modelo} × referência ${referencia}`).toBeLessThanOrEqual(0.05);
}

function materialOpaco(material: string | undefined, idEsperado: string, rotulo: string): void {
  const id = resolverMaterialVisualCorpo(material, projeto.materials);
  expect(id, `${rotulo}: material na biblioteca única`).toBe(idEsperado);
  const vis = materialDoCatalogoUnico(id)!;
  expect(vis.opacity, `${rotulo}: opacidade`).toBe(1);
  expect(vis.aparencia?.tipo, `${rotulo}: não é vidro translúcido`).not.toBe('vidro');
}

function materialOpacoClaro(material: string | undefined, idEsperado: string, rotulo: string): void {
  materialOpaco(material, idEsperado, rotulo);
  const vis = materialDoCatalogoUnico(resolverMaterialVisualCorpo(material, projeto.materials))!;
  const [, r, g, b] = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(vis.color)!.map((v, i) => (i === 0 ? 0 : parseInt(v, 16)));
  expect((r! + g! + b!) / 3, `${rotulo}: clara`).toBeGreaterThan(175);
}

function perfilDiametro(p: Perfil, env: Env): number {
  if (p.tipo === 'circulo') return numero(p.diametro, env);
  if (p.tipo === 'anel') return numero(p.diametroExterno, env);
  if (p.tipo === 'retangulo') return numero(p.largura, env);
  throw new Error(`perfil sem diâmetro: ${p.tipo}`);
}

describe('materiais da biblioteca única (elet-luz-visual)', () => {
  it('PVC branco fosco, amarelo/laranja opacos, difusor branco aceso e leitoso existem no catálogo único', () => {
    for (const id of ['comp_pvc_branco_fosco', 'comp_pvc_amarelo_opaco', 'comp_pvc_laranja_opaco', 'comp_difusor_branco', 'comp_leitoso_branco']) {
      const m = materialDoCatalogoUnico(id);
      expect(m, id).toBeDefined();
      expect(m!.opacity, `${id}: opaco`).toBe(1);
    }
    const difusor = materialDoCatalogoUnico('comp_difusor_branco')!;
    expect(difusor.aparencia?.emissivo?.forca, 'difusor emissivo').toBeGreaterThan(0);
    materialOpacoClaro('comp_pvc_branco_fosco', 'comp_pvc_branco_fosco', 'PVC branco fosco');
    materialOpacoClaro('comp_difusor_branco', 'comp_difusor_branco', 'difusor');
  });

  it('as famílias não caem no mat_vidro/mat_aluminio antigos do projeto (que têm opacidade 0,35)', () => {
    const caixas = ['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem'] as const;
    for (const id of caixas) {
      const f = familia(id);
      for (const c of f.corpos ?? []) {
        const visual = resolverMaterialVisualCorpo(c.material, projeto.materials);
        expect(visual, `${id}.${c.id}`).not.toBe('mat_vidro');
        expect(materialDoCatalogoUnico(visual)?.opacity, `${id}.${c.id}`).toBe(1);
      }
    }
    const plafon = familia('fam_luminaria_plafon_redondo');
    // Ficha elet-soquete3: o corpo do plafon é o bojo translúcido (opacidade < 1) para a lâmpada aparecer dentro.
    expect(corpo(plafon, 'corpo').material).toBe('comp_bojo_translucido');
    const bojo = materialDoCatalogoUnico('comp_bojo_translucido')!;
    expect(bojo.opacity).toBeCloseTo(0.4, 6);
    expect(bojo.color).toBe('#f7f7f2');
    materialOpacoClaro(corpo(plafon, 'base').material, 'comp_pvc_branco_fosco', 'plafon.base (sem topo preto)');
    expect(corpo(plafon, 'difusor').material).toBe('comp_difusor_branco');
    expect(visualDe(corpo(plafon, 'difusor').material).aparencia?.emissivo?.forca).toBeGreaterThan(0);
    for (const id of ['fam_luminaria_painel_led_quadrado', 'fam_luminaria_painel_led_retangular', 'fam_luminaria_painel_led_redondo', 'fam_luminaria_spot_embutido', 'fam_luminaria_spot_sobrepor', 'fam_luminaria_spot_trilho']) {
      const f = familia(id);
      expect(corpo(f, 'difusor').material, `${id}.difusor`).toBe('comp_difusor_branco');
      expect(corpo(f, 'corpo').material, `${id}.corpo`).toBe('comp_pvc_branco_fosco');
    }
  });
});

describe('E12 — caixas 4×2/4×4 e caixa de passagem', () => {
  for (const [id, material] of [['fam_caixa_4x2', 'comp_pvc_amarelo_opaco'], ['fam_caixa_4x4', 'comp_pvc_laranja_opaco']] as const) {
    it(`${id}: rebordo frontal reforçado, duas orelhas internas e knockouts em relevo (3 no lado maior, 2 no menor)`, () => {
      const f = familia(id);
      const env = ambiente(f);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      const rebordo = corpo(f, 'rebordo');
      expect(rebordo.forma.tipo).toBe('extrusao');
      if (rebordo.forma.tipo === 'extrusao' && rebordo.forma.perfil.tipo === 'retanguloOco') {
        expect(numero(rebordo.forma.perfil.largura, env)).toBeCloseTo(numero('L', env) - 2 * numero('e', env), 6);
        expect(numero(rebordo.forma.perfil.altura, env)).toBeCloseTo(numero('A', env) - 2 * numero('e', env), 6);
        expect(numero(rebordo.forma.perfil.espessura, env)).toBeGreaterThan(0);
      } else throw new Error('rebordo deve ser retângulo oco');
      expect(rebordo.quadro.origem[1]).toBe('0');
      for (const ear of ['orelhaInternaEsq', 'orelhaInternaDir']) {
        const c = corpo(f, ear);
        expect(c.forma.tipo).toBe('extrusao');
        if (c.forma.tipo === 'extrusao' && c.forma.perfil.tipo === 'anel') {
          expect(numero(c.forma.perfil.diametroInterno, env)).toBeCloseTo(4.5, 6);
        } else throw new Error(`${ear} deve ser anel com furo`);
        expect(c.material).toBe(material);
      }
      materialOpaco(corpo(f, 'parede').material, material, `${id}.parede`);
      const discos = (f.corpos ?? []).filter((c) => c.id.startsWith('nocaute_') && !c.id.endsWith('_aro'));
      for (const d of discos) {
        const aro = corpo(f, `${d.id}_aro`);
        expect(aro.forma.tipo, `${d.id}_aro`).toBe('extrusao');
        if (aro.forma.tipo === 'extrusao' && aro.forma.perfil.tipo === 'anel' && d.forma.tipo === 'extrusao' && d.forma.perfil.tipo === 'circulo') {
          expect(numero(aro.forma.perfil.diametroExterno, env), `${d.id}_aro externo`).toBeGreaterThan(numero(d.forma.perfil.diametro, env));
          expect(numero(aro.forma.comprimento, env), `${d.id}_aro em relevo`).toBeGreaterThan(numero(d.forma.comprimento, env));
        }
      }
      const ids = new Set(discos.map((c) => c.id));
      // Topo e base da 4×2 (50 × 50 mm) só comportam o knockout central.
      const laterais = id === 'fam_caixa_4x2' ? [] : ['nocaute_c12', 'nocaute_c1', 'nocaute_d12', 'nocaute_d1'];
      for (const esperado of ['nocaute_c', ...laterais, 'nocaute_d', 'nocaute_e', 'nocaute_e12', 'nocaute_e1', 'nocaute_a', 'nocaute_a2', 'nocaute_b', 'nocaute_b2']) {
        expect(ids.has(esperado), esperado).toBe(true);
      }
    });
  }

  it('caixa de passagem: PVC branco, cantos arredondados, tampa com 2 parafusos de 1/4 de volta e entradas em relevo', () => {
    const f = familia('fam_caixa_passagem');
    const env = ambiente(f);
    materialOpacoClaro(corpo(f, 'tampa').material, 'comp_pvc_branco_fosco', 'passagem.tampa');
    const tampa = corpo(f, 'tampa');
    expect(tampa.forma.tipo).toBe('extrusao');
    if (tampa.forma.tipo === 'extrusao' && tampa.forma.perfil.tipo === 'retangulo') {
      expect(numero(tampa.forma.perfil.raioCanto ?? '0', env)).toBeGreaterThan(0);
    }
    const parede = corpo(f, 'parede');
    if (parede.forma.tipo === 'extrusao' && parede.forma.perfil.tipo === 'retanguloOco') {
      expect(numero(parede.forma.perfil.raioCanto ?? '0', env)).toBeGreaterThan(0);
    }
    const parafusos = (f.corpos ?? []).filter((c) => c.nome.includes('Parafuso'));
    expect(parafusos.map((c) => c.id).sort()).toEqual(['p1', 'p2']);
    for (const p of parafusos) {
      const origem = p.quadro.origem.map((s) => numero(s, env));
      expect(origem[2], `${p.id} a meia altura sobre hInst`).toBeCloseTo(numero('hInst + A / 2', env), 6);
    }
    for (const b of ['esq', 'dir', 'topo', 'base', 'fundo']) {
      const disco = corpo(f, `bucha_${b}`);
      const aro = corpo(f, `bucha_${b}_aro`);
      expect(disco.forma.tipo).toBe('extrusao');
      expect(aro.forma.tipo).toBe('extrusao');
      if (aro.forma.tipo === 'extrusao' && aro.forma.perfil.tipo === 'anel' && disco.forma.tipo === 'extrusao') {
        expect(numero(aro.forma.comprimento, env)).toBeGreaterThan(numero(disco.forma.comprimento, env));
      }
    }
  });
});

describe('E16 — plafon, painéis LED e materiais', () => {
  it('plafon redondo: bojo branco translúcido, base branca opaca, difusor branco aceso, sem topo preto', () => {
    const f = familia('fam_luminaria_plafon_redondo');
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(corpo(f, 'corpo').material).toBe('comp_bojo_translucido');
    expect(visualDe(corpo(f, 'corpo').material).opacity).toBeLessThan(1);
    materialOpacoClaro(corpo(f, 'base').material, 'comp_pvc_branco_fosco', 'plafon.base');
    expect(visualDe(corpo(f, 'difusor').material).aparencia?.emissivo?.forca).toBeGreaterThan(0);
  });

  it('painel LED quadrado: molas nas 4 bordas, aro fino ligado ao recorte e difusor do recorte', () => {
    const f = familia('fam_luminaria_painel_led_quadrado');
    const env = ambiente(f);
    for (const id of ['molaEsq', 'molaDir', 'molaFrente', 'molaTras']) expect(corpo(f, id).id, id).toBe(id);
    const aro = corpo(f, 'aro');
    if (aro.forma.tipo === 'extrusao' && aro.forma.perfil.tipo === 'retanguloOco') {
      expect(numero(aro.forma.perfil.espessura, env)).toBeCloseTo(10, 6);
    }
    const difusor = corpo(f, 'difusor');
    if (difusor.forma.tipo === 'extrusao' && difusor.forma.perfil.tipo === 'retangulo') {
      perto(numero(difusor.forma.perfil.largura, env), 578, 'painel.difusor.largura');
    }
    expect(corpo(f, 'aro').material).toBe('comp_aluminio');
  });
});

describe('E17 — spot de embutir e spot de trilho', () => {
  it('spot de embutir: aba larga Ø 120, lente e refletor, corpo atrás da aba', () => {
    const f = familia('fam_luminaria_spot_embutido');
    const env = ambiente(f);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    const aba = corpo(f, 'aba');
    if (aba.forma.tipo === 'extrusao') perto(perfilDiametro(aba.forma.perfil, env), 120, 'spot.aba');
    else throw new Error('aba deve ser extrusão');
    expect(aba.quadro.origem[2]).toBe('hInst');
    expect(corpo(f, 'corpo').quadro.origem[2]).toBe('hInst + E');
    materialOpacoClaro(aba.material, 'comp_pvc_branco_fosco', 'spot.aba');
    expect(corpo(f, 'refletor').material).toBe('comp_aluminio');
    expect(corpo(f, 'aro').material).toBe('comp_aluminio');
    expect(corpo(f, 'difusor').material).toBe('comp_difusor_branco');
    expect(f.parametros.some((p) => p.id === 'recorte')).toBe(true);
  });

  it('spot de trilho: trilho de 1 m editável, cabeça articulada com adaptador e 3 cabeças por parâmetro', () => {
    const f = familia('fam_luminaria_spot_trilho');
    const env = ambiente(f);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(numero('comprimentoTrilho', env)).toBeCloseTo(1000, 9);
    expect(numero('cabecas', env)).toBe(3);
    const trilho = corpo(f, 'trilho');
    if (trilho.forma.tipo !== 'extrusao') throw new Error('trilho deve ser extrusão');
    expect(numero(trilho.forma.comprimento, env)).toBeCloseTo(1000, 9);
    materialOpacoClaro(trilho.material, 'comp_pvc_branco_fosco', 'trilho');
    for (const id of ['base', 'articulacao', 'corpo', 'corpo2', 'corpo3', 'aro', 'refletor', 'soquete']) expect(corpo(f, id).id, id).toBe(id);
    expect(corpo(f, 'corpo2').quando).toBe('cabecas >= 2');
    expect(corpo(f, 'corpo3').quando).toBe('cabecas >= 3');
    expect(tentar(corpo(f, 'corpo2').quando!, { ...env, cabecas: 1 }).ok && (tentar(corpo(f, 'corpo2').quando!, { ...env, cabecas: 1 }) as { valor: unknown }).valor).toBe(false);
    expect(corpo(f, 'aro').material).toBe('comp_aluminio');
    expect(corpo(f, 'refletor').material).toBe('comp_aluminio');
  });
});

describe('E18 — ponto de luz octogonal', () => {
  it('aba, duas orelhas de fixação com furo e knockouts em relevo nas entradas', () => {
    const f = familia('fam_luminaria_ponto_luz_teto');
    const env = ambiente(f);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(corpo(f, 'aba').forma.tipo).toBe('extrusao');
    materialOpaco(corpo(f, 'parede').material, 'comp_pvc_amarelo_opaco', 'ponto_luz.parede');
    for (const o of ['orelhaEsq', 'orelhaDir']) {
      const c = corpo(f, o);
      if (c.forma.tipo === 'extrusao' && c.forma.perfil.tipo === 'anel') {
        expect(numero(c.forma.perfil.diametroInterno, env)).toBeCloseTo(4.5, 6);
      } else throw new Error(`${o} deve ter furo`);
    }
    for (const lado of ['esq', 'dir', 'frente', 'fundo', 'topo', 'base']) {
      const disco = corpo(f, `eletroduto_${lado}_nocaute`);
      const aro = corpo(f, `eletroduto_${lado}_nocaute_aro`);
      expect(disco.forma.tipo).toBe('extrusao');
      expect(aro.forma.tipo).toBe('extrusao');
      if (aro.forma.tipo === 'extrusao' && aro.forma.perfil.tipo === 'anel' && disco.forma.tipo === 'extrusao') {
        expect(numero(aro.forma.comprimento, env)).toBeGreaterThan(numero(disco.forma.comprimento, env));
      }
    }
  });
});

describe('E19 — lâmpada GU10/MR16', () => {
  it('refletor facetado prateado, lente e base com 2 pinos na face de encaixe (eixo do soquete)', () => {
    const f = familia('fam_luminaria_spot_embutido');
    const env = ambiente(f);
    const refletor = corpo(f, 'spot_gu10Refletor');
    expect(refletor.material).toBe('comp_aluminio');
    if (refletor.forma.tipo !== 'transicao') throw new Error('refletor GU10 deve ser transição');
    expect(Number((refletor.forma.perfilB as { segmentos?: string }).segmentos)).toBeLessThanOrEqual(12);
    const lente = corpo(f, 'spot_gu10Lente');
    expect(lente.material).toBe('comp_difusor_branco');
    const base = corpo(f, 'spot_gu10Base');
    expect(base.material).toBe('comp_pvc_branco_fosco');
    const [reflX, reflY, reflZ] = refletor.quadro.origem.map((s) => numero(s, env));
    const [, , baseZ] = base.quadro.origem.map((s) => numero(s, env));
    expect(baseZ!, 'base atrás da face de encaixe').toBeCloseTo(reflZ! + 4, 6);
    for (const id of ['spot_gu10Pino1', 'spot_gu10Pino2']) {
      const pino = corpo(f, id);
      expect(pino.material).toBe('comp_cromado');
      const [pinoX, pinoY, pinoZ] = pino.quadro.origem.map((s) => numero(s, env));
      expect(pinoY!, `${id}: mesma face (y)`).toBeCloseTo(reflY!, 6);
      expect(pinoZ!, `${id}: face de encaixe atrás da base`).toBeCloseTo(baseZ! + 8, 6);
      expect(Math.abs(pinoX! - reflX!), `${id}: afastamento na face`).toBeCloseTo(10, 6);
      if (pino.forma.tipo === 'extrusao') {
        expect(numero(pino.forma.comprimento, env)).toBeCloseTo(8, 6);
      }
    }
  });

  it('A60: vidro leitoso branco e base E27 prateada; T8: leitoso branco, bocais brancos e 2 pinos por ponta', () => {
    const plafon = familia('fam_luminaria_plafon_redondo');
    const a60 = corpo(plafon, 'plafon_a60Bulbo');
    const visualBulbo = visualDe(a60.material);
    expect(resolverMaterialVisualCorpo(a60.material, projeto.materials)).toBe('comp_leitoso_branco');
    expect(visualBulbo.opacity).toBe(1);
    expect(resolverMaterialVisualCorpo(corpo(plafon, 'plafon_a60Base').material, projeto.materials)).toBe('comp_cromado');
    expect(visualDe(corpo(plafon, 'plafon_a60Base').material).color).toBe('#d2d6dc');

    const linear = familia('fam_luminaria_linear');
    expect(resolverMaterialVisualCorpo(corpo(linear, 'linear_t8Tubo').material, projeto.materials)).toBe('comp_leitoso_branco');
    for (const b of ['linear_t8BocalEsq', 'linear_t8BocalDir']) {
      materialOpacoClaro(corpo(linear, b).material, 'comp_pvc_branco_fosco', b);
    }
    const env = ambiente(linear);
    for (const id of ['linear_t8PinoE1', 'linear_t8PinoE2', 'linear_t8PinoD1', 'linear_t8PinoD2']) {
      const p = corpo(linear, id);
      expect(p.material).toBe('comp_cromado');
      if (p.forma.tipo === 'extrusao') {
        expect(p.forma.perfil.tipo).toBe('circulo');
        expect(numero(p.forma.comprimento, env)).toBeGreaterThan(0);
      }
    }
  });

  it('proporção: spot embutido mantém corpo Ø 90 × 62 (recorte 75) com aba 120; trilho 1000 e 3 cabeças', () => {
    const spot = familia('fam_luminaria_spot_embutido');
    const es = ambiente(spot);
    perto(numero('L', es), 90, 'spot.L');
    perto(numero('P', es), 90, 'spot.P');
    perto(numero('A', es), 62, 'spot.A');
    perto(numero('recorte', es), 75, 'spot.recorte');
    perto(numero('aba', es), 120, 'spot.aba');
    const trilho = familia('fam_luminaria_spot_trilho');
    const et = ambiente(trilho);
    perto(numero('L', et), 60, 'trilho.cabeca.L');
    perto(numero('A', et), 90, 'trilho.cabeca.A');
    perto(numero('comprimentoTrilho', et), 1000, 'trilho.comprimento');
    expect(numero('cabecas', et)).toBe(3);
  });
});
