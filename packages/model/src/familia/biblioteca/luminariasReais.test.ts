import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Frente de luminárias e lâmpadas reais: cada medida do modelo confere com a referência escolhida em
 * docs/familias-parametricas/luminarias-lampadas-reais.md (tolerância de ±5 %) e cada entrada de eletroduto/cabo fica na
 * face e na posição literais descritas na tabela. Todos os números de referência aqui são literais escritos à mão;
 * nenhum é calculado pelo código testado.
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

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const perto = (modelo: number, referencia: number, rotulo: string): void => {
  expect(Math.abs(modelo - referencia) / referencia, `${rotulo}: modelo ${modelo} × referência ${referencia}`).toBeLessThanOrEqual(0.05);
};

const corpo = (f: Familia, id: string): Corpo => {
  const c = f.corpos?.find((x) => x.id === id);
  if (!c) throw new Error(`${f.id}: corpo ausente ${id}`);
  return c;
};

const diametroDoPerfil = (p: Perfil, env: Env): number => {
  if (p.tipo === 'circulo') return numero(p.diametro, env);
  if (p.tipo === 'anel') return numero(p.diametroExterno, env);
  throw new Error('perfil não circular no teste');
};

describe('luminárias e lâmpadas reais: validação e cadastro', () => {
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
  ];
  for (const id of IDS) {
    it(`${id}: valida sem erro, é luminária elétrica e resolve o tipo padrão`, () => {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('luminaria');
      expect(f.disciplina).toBe('eletrico');
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
    });
  }
});

describe('luminárias e lâmpadas reais: medidas do modelo contra a referência (±5 %)', () => {
  // Cada item: parâmetros do tipo padrão confrontados com a referência literal escolhida no doc.
  const MEDIDAS: ReadonlyArray<{ id: string; valores: ReadonlyArray<readonly [string, number]> }> = [
    { id: 'fam_luminaria_plafon_redondo', valores: [['L', 300], ['P', 300], ['A', 100]] },
    { id: 'fam_luminaria_plafon_quadrado', valores: [['L', 300], ['P', 300], ['A', 100]] },
    { id: 'fam_luminaria_painel_led_quadrado', valores: [['L', 600], ['P', 600], ['A', 40], ['recorte', 580], ['recorteP', 580]] },
    { id: 'fam_luminaria_painel_led_retangular', valores: [['L', 1200], ['P', 300], ['A', 40], ['recorte', 1180], ['recorteP', 280]] },
    { id: 'fam_luminaria_painel_led_redondo', valores: [['L', 200], ['P', 200], ['A', 40], ['recorte', 180], ['recorteP', 180]] },
    { id: 'fam_luminaria_spot_embutido', valores: [['L', 90], ['P', 90], ['A', 62], ['recorte', 75]] },
    { id: 'fam_luminaria_spot_sobrepor', valores: [['L', 90], ['P', 90], ['A', 62]] },
    { id: 'fam_luminaria_spot_trilho', valores: [['L', 60], ['P', 60], ['A', 90]] },
    { id: 'fam_luminaria_ponto_luz_teto', valores: [['L', 102], ['P', 102], ['A', 50]] },
  ];

  for (const item of MEDIDAS) {
    it(`${item.id}: medidas do modelo batem com a referência escolhida`, () => {
      const f = familia(item.id);
      const env = ambiente(f, f.tipoPadrao ?? f.tipos[0]!.id);
      for (const [param, ref] of item.valores) perto(numero(param, env), ref, `${item.id}.${param}`);
    });
  }

  it('plafons: têm base, difusor e glândulas no fundo e na lateral', () => {
    for (const id of ['fam_luminaria_plafon_redondo', 'fam_luminaria_plafon_quadrado']) {
      const f = familia(id);
      for (const nome of ['corpo', 'difusor', 'base', 'prensaFundo', 'prensaLateral']) expect(corpo(f, nome).id, `${id}.${nome}`).toBe(nome);
    }
  });

  it('painéis: têm aro, difusor, molas, recorte e driver externo 80 × 40 × 30 com cabo e conector', () => {
    for (const id of ['fam_luminaria_painel_led_quadrado', 'fam_luminaria_painel_led_retangular', 'fam_luminaria_painel_led_redondo']) {
      const f = familia(id);
      for (const nome of ['corpo', 'difusor', 'aro', 'molaEsq', 'molaDir', 'driver', 'caboDriver', 'conectorDriver']) expect(corpo(f, nome).id, `${id}.${nome}`).toBe(nome);
      const env = ambiente(f, f.tipoPadrao ?? f.tipos[0]!.id, { driverExterno: true });
      const driver = corpo(f, 'driver');
      const formaDriver = driver.forma;
      if (formaDriver.tipo !== 'extrusao' || formaDriver.perfil.tipo !== 'retangulo') throw new Error('driver deve ser caixa retangular');
      perto(numero(formaDriver.perfil.largura, env), 80, `${id}.driver.largura`);
      perto(numero(formaDriver.perfil.altura, env), 40, `${id}.driver.profundidade`);
      perto(numero(formaDriver.comprimento, env), 30, `${id}.driver.altura`);
      expect(driver.quando).toBe('driverExterno');
    }
  });

  it('spots: corpo, aro, refletor e soquete presentes; embutido com recorte', () => {
    for (const id of ['fam_luminaria_spot_embutido', 'fam_luminaria_spot_sobrepor', 'fam_luminaria_spot_trilho']) {
      const f = familia(id);
      for (const nome of ['corpo', 'difusor', 'aro', 'refletor', 'soquete']) expect(corpo(f, nome).id, `${id}.${nome}`).toBe(nome);
    }
    expect(familia('fam_luminaria_spot_embutido').parametros.some((p) => p.id === 'recorte')).toBe(true);
  });

  it('lâmpada A60: bulbo Ø 60 × 108 total, pescoço e base E27 Ø 27 roscada com 28 mm', () => {
    const f = familia('fam_luminaria_plafon_redondo');
    const env = ambiente(f, f.tipoPadrao!);
    const bulbo = corpo(f, 'plafon_a60Bulbo');
    const base = corpo(f, 'plafon_a60Base');
    if (bulbo.forma.tipo !== 'revolucao' || bulbo.forma.perfil.tipo !== 'poligono') throw new Error('bulbo A60 deve ser revolução poligonal');
    if (base.forma.tipo !== 'revolucao' || base.forma.perfil.tipo !== 'poligono') throw new Error('base A60 deve ser revolução poligonal');
    const raioBulbo = Math.max(...bulbo.forma.perfil.pontos.map(([u]) => numero(u, env)));
    const topoBulbo = Math.max(...bulbo.forma.perfil.pontos.map(([, v]) => numero(v, env)));
    perto(raioBulbo * 2, 60, 'A60.bulbo.diametro');
    perto(topoBulbo, 108, 'A60.comprimentoTotal');
    const raioBase = Math.max(...base.forma.perfil.pontos.map(([u]) => numero(u, env)));
    const alturaBase = Math.max(...base.forma.perfil.pontos.map(([, v]) => numero(v, env)));
    perto(raioBase * 2, 27, 'A60.base.diametro');
    perto(alturaBase, 28, 'A60.base.comprimento');
    expect(bulbo.quando).toBe('lampada == "a60"');
    expect(base.quando).toBe('lampada == "a60"');
  });

  it('lâmpada GU10/MR16: refletor Ø 50 × 45 e dois pinos Ø 5 × 8', () => {
    const f = familia('fam_luminaria_spot_embutido');
    const env = ambiente(f, f.tipoPadrao!);
    const refletor = corpo(f, 'spot_gu10Refletor');
    const formaRefletor = refletor.forma;
    if (formaRefletor.tipo !== 'transicao') throw new Error('refletor GU10 deve ser transição');
    if (formaRefletor.perfilB.tipo !== 'circulo') throw new Error('perfil B do refletor GU10 deve ser circular');
    perto(numero(formaRefletor.perfilB.diametro, env), 50, 'GU10.refletor.diametro');
    perto(numero(formaRefletor.comprimento, env), 45, 'GU10.refletor.comprimento');
    for (const id of ['spot_gu10Pino1', 'spot_gu10Pino2']) {
      const pino = corpo(f, id);
      if (pino.forma.tipo !== 'extrusao') throw new Error('pino GU10 deve ser extrusão');
      perto(diametroDoPerfil(pino.forma.perfil, env), 5, `${id}.diametro`);
      perto(numero(pino.forma.comprimento, env), 8, `${id}.comprimento`);
    }
  });

  it('lâmpada tubular T8: tubo Ø 26 com 1164 mm e dois bocais de 18 mm (total 1200 mm)', () => {
    const f = familia('fam_luminaria_linear');
    const env = ambiente(f, f.tipoPadrao!);
    const tubo = corpo(f, 'linear_t8Tubo');
    if (tubo.forma.tipo !== 'extrusao') throw new Error('tubo T8 deve ser extrusão');
    perto(diametroDoPerfil(tubo.forma.perfil, env), 26, 'T8.tubo.diametro');
    const comprimentoTubo = numero(tubo.forma.comprimento, env);
    perto(comprimentoTubo, 1164, 'T8.tubo.comprimento');
    const bocalEsq = corpo(f, 'linear_t8BocalEsq');
    const bocalDir = corpo(f, 'linear_t8BocalDir');
    if (bocalEsq.forma.tipo !== 'extrusao' || bocalDir.forma.tipo !== 'extrusao') throw new Error('bocais T8 devem ser extrusão');
    const e = numero(bocalEsq.forma.comprimento, env);
    const d = numero(bocalDir.forma.comprimento, env);
    perto(e, 18, 'T8.bocalEsq.comprimento');
    perto(d, 18, 'T8.bocalDir.comprimento');
    perto(comprimentoTubo + e + d, 1200, 'T8.comprimentoTotal');
  });
});

describe('luminárias e lâmpadas reais: cada entrada na face e posição descritas', () => {
  type Face = 'topo' | 'base' | 'fundo' | 'frente' | 'esq' | 'dir' | 'driver-fundo' | 'driver-dir';
  interface Entrada {
    id: string;
    face: Face;
    posicao: [number, number, number];
    direcao: [number, number, number];
  }

  const ESPERADAS: Record<string, Entrada[]> = {
    fam_luminaria_plafon_redondo: [
      { id: 'forca', face: 'topo', posicao: [150, 150, 2600], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [150, 300, 2550], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 150, 2550], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [300, 150, 2550], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [150, 0, 2550], direcao: [0, -1, 0] },
    ],
    fam_luminaria_plafon_quadrado: [
      { id: 'forca', face: 'topo', posicao: [150, 150, 2600], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [150, 300, 2550], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 150, 2550], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [300, 150, 2550], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [150, 0, 2550], direcao: [0, -1, 0] },
    ],
    fam_luminaria_painel_led_quadrado: [
      { id: 'forca', face: 'topo', posicao: [300, 300, 2540], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [300, 600, 2520], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 300, 2520], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [600, 300, 2520], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [300, 0, 2520], direcao: [0, -1, 0] },
      { id: 'eletroduto_driver', face: 'driver-fundo', posicao: [300, 320, 2555], direcao: [0, 1, 0] },
      { id: 'forca_driver', face: 'driver-dir', posicao: [340, 300, 2555], direcao: [1, 0, 0] },
    ],
    fam_luminaria_painel_led_retangular: [
      { id: 'forca', face: 'topo', posicao: [600, 150, 2540], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [600, 300, 2520], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 150, 2520], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [1200, 150, 2520], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [600, 0, 2520], direcao: [0, -1, 0] },
      { id: 'eletroduto_driver', face: 'driver-fundo', posicao: [600, 170, 2555], direcao: [0, 1, 0] },
      { id: 'forca_driver', face: 'driver-dir', posicao: [640, 150, 2555], direcao: [1, 0, 0] },
    ],
    fam_luminaria_painel_led_redondo: [
      { id: 'forca', face: 'topo', posicao: [100, 100, 2540], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [100, 200, 2520], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 100, 2520], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [200, 100, 2520], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [100, 0, 2520], direcao: [0, -1, 0] },
      { id: 'eletroduto_driver', face: 'driver-fundo', posicao: [100, 120, 2555], direcao: [0, 1, 0] },
      { id: 'forca_driver', face: 'driver-dir', posicao: [140, 100, 2555], direcao: [1, 0, 0] },
    ],
    fam_luminaria_spot_embutido: [
      { id: 'forca', face: 'topo', posicao: [45, 45, 2562], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [45, 90, 2531], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 45, 2531], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [90, 45, 2531], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [45, 0, 2531], direcao: [0, -1, 0] },
    ],
    fam_luminaria_spot_sobrepor: [
      { id: 'forca', face: 'topo', posicao: [45, 45, 2562], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [45, 90, 2531], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 45, 2531], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [90, 45, 2531], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [45, 0, 2531], direcao: [0, -1, 0] },
    ],
    fam_luminaria_spot_trilho: [
      { id: 'forca', face: 'topo', posicao: [30, 30, 2590], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicao: [30, 60, 2545], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 30, 2545], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [60, 30, 2545], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [30, 0, 2545], direcao: [0, -1, 0] },
    ],
    fam_luminaria_arandela: [
      { id: 'forca', face: 'frente', posicao: [60, 0, 1990], direcao: [0, 1, 0] },
      { id: 'eletroduto', face: 'frente', posicao: [60, 0, 1900], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, -50, 1990], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [120, -50, 1990], direcao: [1, 0, 0] },
      { id: 'eletroduto_topo', face: 'topo', posicao: [60, -50, 2080], direcao: [0, 0, 1] },
      { id: 'eletroduto_base', face: 'base', posicao: [60, -50, 1900], direcao: [0, 0, -1] },
    ],
    fam_luminaria_linear: [
      { id: 'forca', face: 'esq', posicao: [0, 30, 2520], direcao: [-1, 0, 0] },
      { id: 'eletroduto', face: 'dir', posicao: [1200, 30, 2520], direcao: [1, 0, 0] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 30, 2520], direcao: [-1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [600, 0, 2520], direcao: [0, -1, 0] },
    ],
    fam_luminaria_ponto_luz_teto: [
      { id: 'forca', face: 'topo', posicao: [51, 51, 2550], direcao: [0, 0, 1] },
      { id: 'eletroduto_esq', face: 'esq', posicao: [0, 51, 2525], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'dir', posicao: [102, 51, 2525], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicao: [51, 0, 2525], direcao: [0, -1, 0] },
      { id: 'eletroduto_fundo', face: 'fundo', posicao: [51, 102, 2525], direcao: [0, 1, 0] },
      { id: 'eletroduto_topo', face: 'topo', posicao: [30.6, 51, 2550], direcao: [0, 0, 1] },
      { id: 'eletroduto_base', face: 'base', posicao: [51, 51, 2500], direcao: [0, 0, -1] },
    ],
  };

  const faceDe = (face: Face, env: Env): { eixo: 'x' | 'y' | 'z'; valor: number } => {
    const L = numero('L', env);
    const P = numero('P', env);
    const h = numero('hInst', env);
    const A = numero('A', env);
    switch (face) {
      case 'topo': return { eixo: 'z', valor: h + A };
      case 'base': return { eixo: 'z', valor: h };
      case 'fundo': return { eixo: 'y', valor: P };
      case 'frente': return { eixo: 'y', valor: 0 };
      case 'esq': return { eixo: 'x', valor: 0 };
      case 'dir': return { eixo: 'x', valor: L };
      case 'driver-fundo': return { eixo: 'y', valor: P / 2 + 20 };
      case 'driver-dir': return { eixo: 'x', valor: L / 2 + 40 };
    }
  };

  for (const [id, entradas] of Object.entries(ESPERADAS)) {
    it(`${id}: todas as entradas estão na face e na posição descritas para o tipo padrão`, () => {
      const f = familia(id);
      const env = ambiente(f, f.tipoPadrao ?? f.tipos[0]!.id, { driverExterno: true });
      const ligacoes = f.ligacoes ?? [];
      for (const e of entradas) {
        const l = ligacoes.find((x) => x.id === e.id);
        expect(l, `${id}.${e.id}`).toBeDefined();
        const pos = l!.posicao.map((s) => numero(s, env));
        const dir = l!.direcao.map((s) => numero(s, env));
        for (let k = 0; k < 3; k++) {
          expect(pos[k], `${id}.${e.id}.posicao[${k}]`).toBeCloseTo(e.posicao[k]!, 6);
          expect(dir[k], `${id}.${e.id}.direcao[${k}]`).toBeCloseTo(e.direcao[k]!, 6);
        }
        const face = faceDe(e.face, env);
        const indice = face.eixo === 'x' ? 0 : face.eixo === 'y' ? 1 : 2;
        expect(pos[indice], `${id}.${e.id} fora da face ${e.face}`).toBeCloseTo(face.valor, 6);
      }
    });
  }
});
