import { describe, expect, it } from 'vitest';
import { definicaoMaterialUnico, materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca, LAMPADAS } from './index.ts';
import { ID_LAMPADA } from './lampadas.ts';
import {
  MATERIAL_LAMPADA_BASE,
  MATERIAL_LAMPADA_VIDRO_FOSCO,
  MATERIAL_LAMPADA_VIDRO_LEITOSO,
  MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
  MATERIAIS_LAMPADA_ACESA,
} from './lampadasMateriais.ts';

/*
 * Lâmpada avulsa (ficha elet-lampada): validação/cadastro, parâmetros, medidas de referência (±5 %), cor e emissivo
 * pelo id do material da biblioteca única, ligação `soquete` na base e símbolo 2D. Todos os números de referência deste
 * teste são literais escritos à mão (valores típicos de mercado, conferir); nenhum é calculado pelo código testado.
 */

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

const familia = (): Familia => {
  const f = familiaDaBiblioteca(ID_LAMPADA);
  if (!f) throw new Error(`família ausente: ${ID_LAMPADA}`);
  return f;
};

function ativos(f: Familia, env: Env): Corpo[] {
  const out: Corpo[] = [];
  for (const c of f.corpos ?? []) {
    if (c.quando === undefined) {
      out.push(c);
      continue;
    }
    const r = tentar(c.quando, env);
    if (r.ok && (typeof r.valor === 'string' ? r.valor !== '' : Boolean(r.valor))) out.push(c);
  }
  return out;
}

const corpo = (corpos: readonly Corpo[], id: string): Corpo => {
  const c = corpos.find((x) => x.id === id);
  if (!c) throw new Error(`corpo ausente: ${id}`);
  return c;
};

function materialResolvido(c: Corpo, env: Env): string {
  const m = c.material;
  if (m === undefined) throw new Error(`${c.id} sem material`);
  const valor = env[m];
  return typeof valor === 'string' ? valor : m;
}

const diametroDoPerfil = (p: Perfil, env: Env): number => {
  if (p.tipo === 'circulo') return numero(p.diametro, env);
  if (p.tipo === 'anel') return numero(p.diametroExterno, env);
  throw new Error('perfil não circular no teste');
};

describe('lâmpada avulsa: cadastro e validação', () => {
  it('é uma família própria registrada na biblioteca, categoria luminária, disciplina elétrica e IFC IFCLIGHTFIXTURE', () => {
    expect(ID_LAMPADA).toBe('fam_lampada');
    expect(LAMPADAS.map((f) => f.id)).toEqual(['fam_lampada']);
    const f = familia();
    expect(f.id).toBe(ID_LAMPADA);
    expect(f.nome).toBe('Lâmpada');
    expect(f.categoria).toBe('luminaria');
    expect(f.disciplina).toBe('eletrico');
    expect(f.ifc?.classe).toBe('IFCLIGHTFIXTURE');
    expect(f.hospedagem).toBe('nivel');
    expect(f.origem).toBe('centro');
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
  });

  it('traz os 17 tipos pedidos, cada um com os parâmetros editáveis e o formato escolhido', () => {
    const f = familia();
    const ids = f.tipos.map((t) => t.id);
    expect(ids).toEqual([
      'a60_led',
      'a60_filamento',
      'vela_e14',
      'globo_g95_e27',
      'par20_e27',
      'par30_e27',
      'par38_e27',
      'mr16_gu53',
      'gu10',
      'dicroica',
      't8_600',
      't8_1200',
      't8_1500',
      'circular',
      'compacta_espiral_e27',
      'mini_bulbo',
      'fita_led_12v',
    ]);
    expect(f.tipoPadrao).toBe('a60_led');
    for (const id of ['L', 'A', 'P', 'potencia', 'fluxoLuminoso', 'temperaturaCor', 'base', 'corVidro', 'dimerizavel', 'formato']) {
      expect(f.parametros.some((p) => p.id === id), id).toBe(true);
    }
    for (const t of f.tipos) {
      for (const chave of ['L', 'A', 'P', 'potencia', 'fluxoLuminoso', 'temperaturaCor', 'base', 'corVidro', 'dimerizavel', 'formato']) {
        expect(t.valores[chave], `${t.id}.${chave}`).toBeDefined();
      }
      expect(typeof t.valores.dimerizavel).toBe('boolean');
    }
  });

  it('parâmetros: temperatura 2700/3000/4000/6500 K, bases e vidros são as opções da biblioteca', () => {
    const f = familia();
    const temp = f.parametros.find((p) => p.id === 'temperaturaCor')!;
    expect(temp.tipo).toBe('enum');
    expect(temp.opcoes?.map((o) => o.valor)).toEqual([2700, 3000, 4000, 6500]);
    const base = f.parametros.find((p) => p.id === 'base')!;
    expect(base.opcoes?.map((o) => o.valor)).toEqual(['E27', 'E14', 'GU10', 'GU5.3', 'G13']);
    const vidro = f.parametros.find((p) => p.id === 'corVidro')!;
    expect(vidro.opcoes?.map((o) => o.valor)).toEqual([
      MATERIAL_LAMPADA_VIDRO_LEITOSO,
      MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      MATERIAL_LAMPADA_VIDRO_FOSCO,
    ]);
    expect(vidro.opcoes?.map((o) => o.rotulo)).toEqual(['Leitoso', 'Transparente', 'Fosco']);
  });

  it('tem símbolo 2D de planta simples: círculo com oito raios, substituindo a geometria', () => {
    const f = familia();
    const s = f.simbolos?.[0];
    expect(s?.vistas).toEqual(['planta']);
    expect(s?.substituiGeometria).toBe(true);
    expect(s?.primitivos.some((p) => p.tipo === 'circulo')).toBe(true);
    expect(s?.primitivos.filter((p) => p.tipo === 'linha').length).toBeGreaterThanOrEqual(8);
  });

  it('ligação única `soquete` na base: centro em z = 0, direção −Z unitária e diâmetro positivo', () => {
    const f = familia();
    expect(f.ligacoes).toHaveLength(1);
    const l = f.ligacoes![0]!;
    expect(l.id).toBe('soquete');
    expect(l.secao).toBe('redonda');
    for (const t of f.tipos) {
      const env = ambiente(f, t.id);
      expect(l.posicao.map((s) => numero(s, env))).toEqual([0, 0, 0]);
      expect(l.direcao.map((s) => numero(s, env))).toEqual([0, 0, -1]);
      expect(Math.hypot(...l.direcao.map((s) => numero(s, env)))).toBeCloseTo(1, 9);
      expect(numero(l.diametro ?? '', env)).toBeGreaterThan(0);
    }
  });
});

describe('lâmpada avulsa: medidas de referência literais (±5 %)', () => {
  // L, A, P, potência, fluxo e temperatura de referência escolhidos no doc docs/familias-parametricas/lampadas.md.
  const REFERENCIAS: ReadonlyArray<[string, number, number, number, number, number, number]> = [
    ['a60_led', 60, 108, 60, 9, 806, 3000],
    ['a60_filamento', 60, 105, 60, 4, 470, 2700],
    ['vela_e14', 35, 100, 35, 4, 400, 3000],
    ['globo_g95_e27', 95, 135, 95, 9, 806, 3000],
    ['par20_e27', 64, 85, 64, 6, 480, 3000],
    ['par30_e27', 95, 100, 95, 9, 750, 3000],
    ['par38_e27', 121, 135, 121, 13, 1100, 3000],
    ['mr16_gu53', 50, 53, 50, 5, 400, 3000],
    ['gu10', 50, 53, 50, 5, 450, 3000],
    ['dicroica', 50, 58, 50, 5, 400, 3000],
    ['t8_600', 26, 600, 26, 9, 900, 4000],
    ['t8_1200', 26, 1200, 26, 18, 1800, 3000],
    ['t8_1500', 26, 1500, 26, 24, 2400, 4000],
    ['circular', 150, 65, 150, 12, 1000, 4000],
    ['compacta_espiral_e27', 50, 130, 50, 15, 1200, 3000],
    ['mini_bulbo', 45, 63, 45, 4, 400, 3000],
    ['fita_led_12v', 100, 5, 10, 4.8, 400, 4000],
  ];
  for (const [id, L, A, P, pot, fluxo, temp] of REFERENCIAS) {
    it(`${id}: L, A, P, potência, fluxo e temperatura do tipo batem com a referência`, () => {
      const f = familia();
      const env = ambiente(f, id);
      perto(numero('L', env), L, `${id}.L`);
      perto(numero('A', env), A, `${id}.A`);
      perto(numero('P', env), P, `${id}.P`);
      perto(numero('potencia', env), pot, `${id}.potencia`);
      perto(numero('fluxoLuminoso', env), fluxo, `${id}.fluxoLuminoso`);
      expect(Number(env.temperaturaCor)).toBe(temp);
    });
  }

  it('A60: bulbo Ø 60 × 108 total, base E27 Ø 27 × 28 roscada', () => {
    const f = familia();
    const env = ambiente(f, 'a60_led');
    const cs = ativos(f, env);
    const bulbo = corpo(cs, 'a60_bulbo');
    if (bulbo.forma.tipo !== 'revolucao' || bulbo.forma.perfil.tipo !== 'poligono') throw new Error('bulbo A60 deve ser revolução poligonal');
    const diam = Math.max(...bulbo.forma.perfil.pontos.map(([u]) => numero(u, env))) * 2;
    const topo = Math.max(...bulbo.forma.perfil.pontos.map(([, v]) => numero(v, env)));
    perto(diam, 60, 'A60.bulbo.diametro');
    perto(topo, 108, 'A60.comprimentoTotal');
    const base = corpo(cs, 'a60_base');
    if (base.forma.tipo !== 'revolucao' || base.forma.perfil.tipo !== 'poligono') throw new Error('base A60 deve ser revolução poligonal');
    const diamBase = Math.max(...base.forma.perfil.pontos.map(([u]) => numero(u, env))) * 2;
    const alturaBase = Math.max(...base.forma.perfil.pontos.map(([, v]) => numero(v, env)));
    perto(diamBase, 27, 'A60.base.diametro');
    perto(alturaBase, 28, 'A60.base.comprimento');
  });

  it('GU10: corpo Ø 50 com 45 de corpo+lente e dois pinos Ø 5 × 8 espaçados 20', () => {
    const f = familia();
    const env = ambiente(f, 'gu10');
    const cs = ativos(f, env);
    const corpoGu10 = corpo(cs, 'gu10_corpo');
    if (corpoGu10.forma.tipo !== 'transicao' || corpoGu10.forma.perfilB.tipo !== 'circulo') throw new Error('corpo GU10 deve ser transição circular');
    perto(numero(corpoGu10.forma.perfilB.diametro, env), 50, 'GU10.corpo.diametro');
    const lente = corpo(cs, `gu10_lente_${String(env.temperaturaCor)}`);
    if (lente.forma.tipo !== 'extrusao') throw new Error('lente GU10 deve ser extrusão');
    perto(numero(corpoGu10.forma.comprimento, env) + numero(lente.forma.comprimento, env), 45, 'GU10.corpo.comprimento');
    const pinos = cs.filter((c) => c.id.startsWith('gu10_pino'));
    expect(pinos).toHaveLength(2);
    for (const pino of pinos) {
      if (pino.forma.tipo !== 'extrusao') throw new Error('pino GU10 deve ser extrusão');
      perto(diametroDoPerfil(pino.forma.perfil, env), 5, `${pino.id}.diametro`);
      perto(numero(pino.forma.comprimento, env), 8, `${pino.id}.comprimento`);
    }
    const xs = pinos.map((p) => numero(p.quadro.origem[0], env));
    perto(Math.max(...xs) - Math.min(...xs), 20, 'GU10.espacamentoPinos');
  });

  it('MR16 GU5.3: pinos finos Ø 2 espaçados 5; dicroica com 2 pinos', () => {
    const f = familia();
    const m = ativos(f, ambiente(f, 'mr16_gu53'));
    const pinos = m.filter((c) => c.id.startsWith('mr16_pino'));
    expect(pinos).toHaveLength(2);
    for (const pino of pinos) {
      if (pino.forma.tipo !== 'extrusao') throw new Error('pino MR16 deve ser extrusão');
      perto(diametroDoPerfil(pino.forma.perfil, ambiente(f, 'mr16_gu53')), 2, `${pino.id}.diametro`);
    }
    expect(ativos(f, ambiente(f, 'dicroica')).filter((c) => c.id.startsWith('dicroica_pino'))).toHaveLength(2);
  });

  it('T8 1200: tubo Ø 26 × 1156 (referência 1164 ±5 %), bocais Ø 30 × 18 e dois pinos por ponta', () => {
    const f = familia();
    const env = ambiente(f, 't8_1200');
    const cs = ativos(f, env);
    const tubo = corpo(cs, 't8_tubo');
    if (tubo.forma.tipo !== 'extrusao') throw new Error('tubo T8 deve ser extrusão');
    perto(diametroDoPerfil(tubo.forma.perfil, env), 26, 'T8.tubo.diametro');
    perto(numero(tubo.forma.comprimento, env), 1164, 'T8.tubo.comprimento');
    for (const id of ['t8_bocal_inferior', 't8_bocal_superior']) {
      const b = corpo(cs, id);
      if (b.forma.tipo !== 'extrusao') throw new Error('bocal T8 deve ser extrusão');
      perto(diametroDoPerfil(b.forma.perfil, env), 30, `${id}.diametro`);
      perto(numero(b.forma.comprimento, env), 18, `${id}.comprimento`);
    }
    expect(cs.filter((c) => c.id.startsWith('t8_pino_'))).toHaveLength(4);
    for (const id of ['t8_600', 't8_1500']) {
      const outros = ambiente(f, id);
      perto(numero('A', outros), id === 't8_600' ? 600 : 1500, `${id}.A`);
    }
  });

  it('fita/módulo 12 V: trecho 100 mm × 10 mm × 5 mm com placa e lente emissiva', () => {
    const f = familia();
    const env = ambiente(f, 'fita_led_12v');
    const cs = ativos(f, env);
    const placa = corpo(cs, 'fita_placa');
    if (placa.forma.tipo !== 'extrusao' || placa.forma.perfil.tipo !== 'retangulo') throw new Error('placa 12 V deve ser retângulo extrudado');
    perto(numero(placa.forma.perfil.largura, env), 100, 'fita.placa.largura');
    perto(numero(placa.forma.perfil.altura, env), 10, 'fita.placa.profundidade');
    perto(numero(placa.forma.comprimento, env) + 1, 5, 'fita.altura');
    const lente = corpo(cs, `fita_lente_${String(env.temperaturaCor)}`);
    expect(lente.papel).toBe('visor');
  });
});

describe('lâmpada avulsa: cor e luz emissiva pelo id do material da biblioteca', () => {
  it('vidro leitoso e fosco são opacos; transparente usa o vidro incolor; cores literais do catálogo', () => {
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_VIDRO_LEITOSO)?.color).toBe('#f7f7f2');
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_VIDRO_LEITOSO)?.opacity).toBe(1);
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_VIDRO_FOSCO)?.color).toBe('#eceeea');
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_VIDRO_FOSCO)?.opacity).toBe(1);
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_VIDRO_TRANSPARENTE)?.color).toBe('#cfe6ea');
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_VIDRO_TRANSPARENTE)?.opacity).toBeLessThan(1);
    expect(materialDoCatalogoUnico(MATERIAL_LAMPADA_BASE)?.color).toBe('#d2d6dc');
  });

  it('cada tipo usa o material de vidro escolhido e a base/pinos da biblioteca', () => {
    const f = familia();
    const esperados: Readonly<Record<string, string>> = {
      a60_led: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      a60_filamento: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      vela_e14: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      globo_g95_e27: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      par20_e27: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      par30_e27: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      par38_e27: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      mr16_gu53: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      gu10: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      dicroica: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
      t8_600: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      t8_1200: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      t8_1500: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      circular: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      compacta_espiral_e27: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      mini_bulbo: MATERIAL_LAMPADA_VIDRO_LEITOSO,
      fita_led_12v: MATERIAL_LAMPADA_VIDRO_LEITOSO,
    };
    for (const t of f.tipos) {
      const env = ambiente(f, t.id);
      const cs = ativos(f, env);
      const vidro = cs.find((c) => c.material === 'corVidro');
      if (t.id !== 'fita_led_12v') {
        expect(vidro, `${t.id} sem corpo de vidro`).toBeDefined();
        const id = materialResolvido(vidro!, env);
        expect(id, t.id).toBe(esperados[t.id]);
        expect(definicaoMaterialUnico(id), `${t.id} material fora da biblioteca`).toBeDefined();
        expect(materialDoCatalogoUnico(id)?.color, t.id).toMatch(/^#[0-9a-f]{6}$/);
      } else {
        expect(cs.some((c) => c.material === 'corVidro')).toBe(false);
      }
      for (const c of cs) {
        const mat = materialResolvido(c, env);
        expect(materialDoCatalogoUnico(mat), `${t.id}/${c.id} material ${mat}`).toBeDefined();
      }
    }
  });

  it('trocar corVidro troca o material do bulbo entre os ids da biblioteca', () => {
    const f = familia();
    for (const id of [MATERIAL_LAMPADA_VIDRO_LEITOSO, MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, MATERIAL_LAMPADA_VIDRO_FOSCO]) {
      const env = ambiente(f, 'a60_led', { corVidro: id });
      const cs = ativos(f, env);
      expect(materialResolvido(corpo(cs, 'a60_bulbo'), env)).toBe(id);
    }
  });

  it('luz emissiva coerente com a temperatura de cor: material aceso 2700/3000/4000/6500 K e cores distintas', () => {
    const f = familia();
    const cores: Record<number, string> = { 2700: '#ffb65c', 3000: '#ffd28f', 4000: '#fff0d6', 6500: '#d9e9ff' };
    for (const k of [2700, 3000, 4000, 6500] as const) {
      const env = ambiente(f, 'a60_led', { temperaturaCor: k });
      const cs = ativos(f, env);
      const acesa = cs.find((c) => materialResolvido(c, env).startsWith('comp_lampada_acesa_'));
      expect(acesa, `${k} K sem corpo emissivo`).toBeDefined();
      const id = materialResolvido(acesa!, env);
      expect(id).toBe(MATERIAIS_LAMPADA_ACESA[k]);
      const def = definicaoMaterialUnico(id);
      expect(def?.emissivo).toEqual({ cor: cores[k], forca: 2 });
      const material = materialDoCatalogoUnico(id);
      expect(material?.aparencia?.emissivo).toEqual({ cor: cores[k], forca: 2 });
      expect(material?.aparencia?.tipo).toBe('emissivo');
    }
    expect(new Set(Object.values(cores)).size).toBe(4);
  });
});
