import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { resolverMaterialVisualCorpo } from '../materiaisInstalacoes.ts';
import { materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';
import { CORES_PLACA, facePlaca } from './placaFace.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Itens do preventivo realistas (ficha elet-preventivo-visual): cada medida do modelo confere com a referência
 * escolhida em docs/familias-parametricas/itens-preventivo-reais.md (tolerância de ±5 %) e cada corpo usa material
 * da biblioteca única com a cor realista pelo id. Todos os números de referência são literais escritos à mão.
 */

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

function ambiente(f: Familia, tipoId?: string, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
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

const corpo = (f: Familia, id: string): Corpo => {
  const c = f.corpos?.find((x) => x.id === id);
  if (!c) throw new Error(`${f.id}: corpo ausente ${id}`);
  return c;
};

const materiais = (f: Familia): string[] => [...new Set((f.corpos ?? []).map((c) => c.material ?? ''))];

const r = (hex: string): [number, number, number] => {
  const v = hex.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
};

const corDe = (id: string): [number, number, number] => {
  const m = materialDoCatalogoUnico(id);
  if (!m) throw new Error(`material ausente no catálogo único: ${id}`);
  return r(m.color);
};

function diametroDoPerfil(p: Perfil, env: Env): number {
  if (p.tipo === 'circulo') return numero(p.diametro, env);
  if (p.tipo === 'anel') return numero(p.diametroExterno, env);
  throw new Error('perfil não circular');
}

describe('itens do preventivo realistas: cadastro, validação e medidas (±5 %)', () => {
  const IDS = [
    'fam_inc_extintor_pqs',
    'fam_inc_extintor_co2',
    'fam_inc_extintor_agua',
    'fam_inc_suporte_extintor',
    'fam_inc_hidrante_abrigo',
    'fam_inc_hidrante_mangotinho',
    'fam_inc_hidrante_recalque',
    'fam_inc_sprinkler_pendente',
    'fam_inc_detector_fumaca',
    'fam_inc_detector_temperatura',
    'fam_inc_acionador_manual',
    'fam_inc_avisador_sonoro',
    'fam_inc_central_alarme',
    'fam_inc_bloco_emergencia',
  ];
  const PLACAS = ['fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_placa_hidrante', 'fam_inc_placa_alarme', 'fam_inc_placa_seta'];

  for (const id of IDS) {
    it(`${id}: valida sem erro, resolve o tipo padrão e tem corpos 3D`, () => {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      expect((f.corpos ?? []).length).toBeGreaterThan(0);
      for (const c of f.corpos ?? []) {
        const visual = resolverMaterialVisualCorpo(c.material);
        expect(visual, `${f.id}.${c.id} material ${c.material}`).not.toBe('comp_cinza_neutro');
        expect(materialDoCatalogoUnico(visual), `${f.id}.${c.id} visual ${visual}`).toBeDefined();
      }
    });
  }

  for (const id of PLACAS) {
    it(`${id}: valida sem erro, resolve o tipo padrão e tem peça nominal da placa`, () => {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      expect(f.pecas.length).toBeGreaterThan(0);
      expect(f.simbolos?.length).toBeGreaterThan(0);
    });
  }

  const MEDIDAS: ReadonlyArray<{ id: string; tipo?: string; valores: ReadonlyArray<readonly [string, number]> }> = [
    { id: 'fam_inc_extintor_pqs', tipo: 'pqs4', valores: [['D', 137], ['H', 445]] },
    { id: 'fam_inc_extintor_pqs', tipo: 'pqs6', valores: [['D', 137], ['H', 590]] },
    { id: 'fam_inc_extintor_co2', tipo: 'co2_4', valores: [['D', 165], ['H', 470]] },
    { id: 'fam_inc_extintor_co2', tipo: 'co2_6', valores: [['D', 165], ['H', 620]] },
    { id: 'fam_inc_extintor_agua', tipo: 'agua10', valores: [['D', 200], ['H', 600]] },
    { id: 'fam_inc_hidrante_abrigo', tipo: 'hid_65', valores: [['L', 600], ['A', 900], ['P', 200], ['DN', 65]] },
    { id: 'fam_inc_hidrante_mangotinho', tipo: 'mgt25', valores: [['L', 500], ['A', 700], ['P', 250], ['DN', 25]] },
    { id: 'fam_inc_hidrante_recalque', tipo: 'rec65', valores: [['L', 400], ['P', 300], ['A', 400]] },
    { id: 'fam_inc_sprinkler_pendente', tipo: 'spk25', valores: [['L', 60], ['P', 60], ['A', 90], ['DN', 25]] },
    { id: 'fam_inc_detector_fumaca', valores: [['L', 100], ['P', 100], ['A', 45]] },
    { id: 'fam_inc_detector_temperatura', valores: [['L', 100], ['P', 100], ['A', 45]] },
    { id: 'fam_inc_acionador_manual', valores: [['L', 90], ['A', 90], ['P', 50]] },
    { id: 'fam_inc_central_alarme', valores: [['L', 300], ['A', 400], ['P', 100]] },
    { id: 'fam_inc_bloco_emergencia', valores: [['L', 275], ['A', 260], ['P', 70]] },
  ];

  for (const item of MEDIDAS) {
    it(`${item.id}${item.tipo ? `/${item.tipo}` : ''}: medidas do modelo batem com a referência`, () => {
      const f = familia(item.id);
      const env = ambiente(f, item.tipo);
      for (const [param, ref] of item.valores) perto(numero(param, env), ref, `${item.id}.${param}`);
    });
  }

  it('extintores: o diâmetro do perfil do cilindro acompanha D e D = 137 no PQS e 165 no CO2', () => {
    for (const [id, tipo, refD] of [
      ['fam_inc_extintor_pqs', 'pqs6', 137],
      ['fam_inc_extintor_co2', 'co2_6', 165],
      ['fam_inc_extintor_agua', 'agua10', 200],
    ] as const) {
      const f = familia(id);
      const env = ambiente(f, tipo);
      const cil = corpo(f, 'cilindroPerfil');
      if (cil.forma.tipo !== 'revolucao' || cil.forma.perfil.tipo !== 'poligono') throw new Error('cilindro deve ser revolução poligonal');
      const raio = Math.max(...cil.forma.perfil.pontos.map(([u]) => numero(u, env)));
      perto(raio * 2, refD, `${id}.cilindro.diametro`);
    }
  });

  it('suporte de extintor: parede tem chapa, apoio, cinta e gancho; piso acrescenta base, poste e 3 pernas de tripé', () => {
    const f = familia('fam_inc_suporte_extintor');
    for (const id of ['chapaParede', 'apoio', 'abaApoio', 'maoFrancesa', 'cinta', 'gancho']) {
      expect(corpo(f, id).id).toBe(id);
    }
    for (let n = 1; n <= 3; n++) {
      const perna = corpo(f, `pernaTripe${n}`);
      expect(perna.quando).toBe('fixacao == "piso"');
    }
    expect(corpo(f, 'basePisoCorpo').quando).toBe('fixacao == "piso"');
    expect(corpo(f, 'posteCorpo').quando).toBe('fixacao == "piso"');
  });

  it('abrigo, mangotinho e recalque: corpos de hidrante esperados', () => {
    const abrigo = familia('fam_inc_hidrante_abrigo');
    for (const id of ['gabinete', 'portaFolha', 'visor', 'mangueiraRolo', 'registroVolante', 'registroAng', 'esguicho', 'placaIncendio']) {
      expect(corpo(abrigo, id).id).toBe(id);
    }
    expect(corpo(abrigo, 'registroVolante').material).toBe('mat_vermelho_incendio');
    const mangotinho = familia('fam_inc_hidrante_mangotinho');
    for (const id of ['gabinete', 'visor', 'carretelDisco', 'mangueiraRolo', 'esguicho', 'registroVolante', 'placaIncendio']) {
      expect(corpo(mangotinho, id).id).toBe(id);
    }
    const recalque = familia('fam_inc_hidrante_recalque');
    for (const id of ['caixaRecalque', 'aroTampa', 'tampaCentro', 'bocaEngate', 'placaIncendio']) {
      expect(corpo(recalque, id).id).toBe(id);
    }
    expect(corpo(recalque, 'tampaCentro').material).toBe('mat_vermelho_incendio');
  });

  it('sprinkler: rosca, corpo, arco, defletor, ampola de vidro colorida e roseta', () => {
    const f = familia('fam_inc_sprinkler_pendente');
    for (const id of ['spkRosca', 'spkCorpo', 'spkArcoEsq', 'spkArcoDir', 'spkDeflector', 'spkAmpola', 'spkRoseta']) {
      expect(corpo(f, id).id).toBe(id);
    }
    expect(corpo(f, 'spkAmpola').material).toBe('mat_vidro_ampola_vermelho');
    expect(corpo(f, 'spkCorpo').material).toBe('mat_latao');
  });

  it('detectores: disco branco com base, ranhuras laterais, LED e entradas em relevo; temperatura difere pelo sensor', () => {
    for (const id of ['fam_inc_detector_fumaca', 'fam_inc_detector_temperatura']) {
      const f = familia(id);
      for (const cid of ['corpo', 'base', 'anelAletas', 'ranhuraFrente', 'led', 'conectorTopo', 'conectorEsq', 'conectorDir', 'conectorFrente', 'conectorFundo']) {
        expect(corpo(f, cid).id).toBe(cid);
      }
      expect(corpo(f, 'corpo').material).toBe('mat_eletro');
    }
    expect(corpo(familia('fam_inc_detector_fumaca'), 'camaraFumaca').id).toBe('camaraFumaca');
    expect(corpo(familia('fam_inc_detector_temperatura'), 'sensorTermico').id).toBe('sensorTermico');
  });

  it('acionador, avisador, central e bloco: tampa de vidro, corneta, 6 laços, faróis e LED de carga', () => {
    const acionador = familia('fam_inc_acionador_manual');
    for (const id of ['caixa', 'tampaVidro', 'botao', 'martelo', 'lacre', 'letreiro', 'entradaBaseEsq', 'entradaBaseDir']) {
      expect(corpo(acionador, id).id).toBe(id);
    }
    expect(corpo(acionador, 'caixa').material).toBe('mat_vermelho_incendio');
    expect(corpo(acionador, 'tampaVidro').material).toBe('mat_vidro');
    expect(corpo(acionador, 'martelo').id).toBe('martelo');

    const avisador = familia('fam_inc_avisador_sonoro');
    for (const id of ['caixa', 'frenteElemento', 'cornetaAro', 'sinalizador']) expect(corpo(avisador, id).id).toBe(id);
    expect(corpo(avisador, 'caixa').material).toBe('mat_vermelho_incendio');

    const central = familia('fam_inc_central_alarme');
    for (const id of ['caixa', 'porta', 'frenteElemento', 'visor', 'ledL1', 'ledL2', 'ledL3', 'ledL4', 'ledL5', 'ledL6', 'ledAlarme', 'ledFalhaLaco', 'ledFalhaSirene', 'ledFalhaFonte', 'botao1', 'botao2', 'botao3', 'botao4', 'fechadura', 'entradaBase1']) {
      expect(corpo(central, id).id).toBe(id);
    }
    expect(corpo(central, 'caixa').material).toBe('mat_eletro');

    const bloco = familia('fam_inc_bloco_emergencia');
    for (const id of ['gabinete', 'farolEsq', 'farolDir', 'lenteEsq', 'lenteDir', 'hasteFarolEsq', 'hasteFarolDir', 'indicadorLuminoso', 'entradaBaseEsq', 'entradaTopo']) {
      expect(corpo(bloco, id).id).toBe(id);
    }
    expect(corpo(bloco, 'gabinete').material).toBe('mat_placa_claro_ilum');
    expect(corpo(bloco, 'indicadorLuminoso').material).toBe('mat_placa_verde');
  });
});

describe('itens do preventivo realistas: cor e opacidade pelos ids de material', () => {
  it('vermelho de incêndio é vermelho vivo e opaco', () => {
    const [rr, gg, bb] = corDe('mat_vermelho_incendio');
    expect(rr).toBeGreaterThan(170);
    expect(rr).toBeGreaterThan(gg * 2);
    expect(rr).toBeGreaterThan(bb * 2);
    expect(materialDoCatalogoUnico('mat_vermelho_incendio')?.opacity).toBe(1);
  });

  it('branco e cinza dos dispositivos são claros e opacos', () => {
    const [wr, wg, wb] = corDe('mat_eletro');
    expect(Math.min(wr, wg, wb)).toBeGreaterThan(200);
    expect(materialDoCatalogoUnico('mat_eletro')?.opacity).toBe(1);
    const [gr, gg, gb] = corDe('mat_cinza_quadro');
    expect(Math.min(gr, gg, gb)).toBeGreaterThan(150);
    expect(materialDoCatalogoUnico('mat_cinza_quadro')?.opacity).toBe(1);
  });

  it('vidro de visor e ampola são os únicos translúcidos e a ampola é vermelha', () => {
    expect(materialDoCatalogoUnico('mat_vidro')?.opacity).toBeLessThan(1);
    const ampola = materialDoCatalogoUnico('mat_vidro_ampola_vermelho');
    expect(ampola?.opacity).toBeLessThan(1);
    const [ar, ag, ab] = corDe('mat_vidro_ampola_vermelho');
    expect(ar).toBeGreaterThan(ag * 2);
    expect(ar).toBeGreaterThan(ab * 2);
  });

  it('latão e cromado dos metais hidráulicos/elétricos têm cor metálica distinta', () => {
    const [lr, lg, lb] = corDe('mat_latao');
    expect(lr).toBeGreaterThan(lb);
    expect(lg).toBeGreaterThan(lb);
    expect(materialDoCatalogoUnico('mat_latao')?.opacity).toBe(1);
    const [cr, cg, cb] = corDe('mat_cromado');
    expect(Math.min(cr, cg, cb)).toBeGreaterThan(150);
    expect(materialDoCatalogoUnico('mat_cromado')?.opacity).toBe(1);
  });

  it('materiais opacos dos corpos do preventivo não são translúcidos (só mat_vidro e ampola)', () => {
    const translucidos = new Set(['mat_vidro', 'mat_vidro_ampola_vermelho']);
    const ids = [
      'fam_inc_extintor_pqs',
      'fam_inc_extintor_co2',
      'fam_inc_extintor_agua',
      'fam_inc_suporte_extintor',
      'fam_inc_hidrante_abrigo',
      'fam_inc_hidrante_mangotinho',
      'fam_inc_hidrante_recalque',
      'fam_inc_sprinkler_pendente',
      'fam_inc_detector_fumaca',
      'fam_inc_detector_temperatura',
      'fam_inc_acionador_manual',
      'fam_inc_avisador_sonoro',
      'fam_inc_central_alarme',
      'fam_inc_bloco_emergencia',
    ];
    for (const id of ids) {
      for (const mat of materiais(familia(id))) {
        if (mat === '') continue;
        const m = materialDoCatalogoUnico(resolverMaterialVisualCorpo(mat));
        if (!m) continue;
        if (translucidos.has(mat)) continue;
        expect(m.opacity, `${id}.${mat}`).toBe(1);
      }
    }
  });

  it('placas: verde de saída, vermelho de extintor/alarme e amarelo de alerta pelos materiais da biblioteca', () => {
    expect(materialDoCatalogoUnico('comp_placa_verde')?.color).toBe(CORES_PLACA.verde);
    expect(materialDoCatalogoUnico('comp_placa_vermelho')?.color).toBe(CORES_PLACA.vermelho);
    expect(materialDoCatalogoUnico('comp_placa_amarelo')?.color).toBe(CORES_PLACA.amarelo);
    expect(materialDoCatalogoUnico('comp_placa_branco')?.color).toBe(CORES_PLACA.branco);
    const [vr, vg, vb] = r(CORES_PLACA.verde);
    expect(vg).toBeGreaterThan(vr);
    expect(vg).toBeGreaterThan(vb);
    const [rr, rg, rb] = r(CORES_PLACA.vermelho);
    expect(rr).toBeGreaterThan(rg * 2);
    expect(rr).toBeGreaterThan(rb * 2);
    const [yr, yg, yb] = r(CORES_PLACA.amarelo);
    expect(yr).toBeGreaterThan(180);
    expect(yg).toBeGreaterThan(150);
    expect(yb).toBeLessThan(80);

    // Face real das placas: saída com fundo verde; extintor/alarme com fundo vermelho; proporção 2:1 na saída.
    const saida = facePlaca({ conteudo: 'saida_sem_seta', modo: 'figura_texto', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    expect(saida.corFundo).toBe(CORES_PLACA.verde);
    expect(saida.largura / saida.altura).toBeCloseTo(2, 6);
    const extintor = facePlaca({ conteudo: 'extintor', modo: 'figura', lang: 'pt', largura: 200, altura: 200, tecnologia: 'fotoluminescente' });
    expect(extintor.corFundo).toBe(CORES_PLACA.vermelho);
    const alerta = facePlaca({ conteudo: 'risco_choque_eletrico', modo: 'figura', lang: 'pt', largura: 200, altura: 200, tecnologia: 'fotoluminescente' });
    expect(alerta.corFundo).toBe(CORES_PLACA.amarelo);
  });
});

describe('itens do preventivo realistas: entradas e ligações', () => {
  const ponto = (p: readonly string[], env: Env): [number, number, number] => [numero(p[0]!, env), numero(p[1]!, env), numero(p[2]!, env)];
  const ligacao = (f: Familia, id: string) => {
    const l = f.ligacoes?.find((x) => x.id === id);
    if (!l) throw new Error(`${f.id}: ligação ausente ${id}`);
    return l;
  };

  it('detectores: forças no topo e eletrodutos laterais nas faces reais', () => {
    for (const id of ['fam_inc_detector_fumaca', 'fam_inc_detector_temperatura']) {
      const f = familia(id);
      const env = ambiente(f, 'dn20');
      const forca = f.ligacoes?.find((l) => l.id === 'forca');
      const esq = f.ligacoes?.find((l) => l.id === 'eletroduto_esq');
      const dir = f.ligacoes?.find((l) => l.id === 'eletroduto_dir');
      expect(forca).toBeDefined();
      expect(ponto(forca!.posicao, env)).toEqual([50, 50, 2645]);
      expect(ponto(forca!.direcao, env)).toEqual([0, 0, 1]);
      expect(ponto(esq!.posicao, env)).toEqual([0, 50, 2622.5]);
      expect(ponto(esq!.direcao, env)).toEqual([-1, 0, 0]);
      expect(ponto(dir!.posicao, env)).toEqual([100, 50, 2622.5]);
      expect(ponto(dir!.direcao, env)).toEqual([1, 0, 0]);
    }
  });

  it('acionador manual: força e eletroduto saem do fundo (parede em y = 0) na face da caixa L × A × P', () => {
    const f = familia('fam_inc_acionador_manual');
    const env = ambiente(f, 'dn20');
    const forca = ligacao(f, 'forca');
    const eletro = ligacao(f, 'eletroduto');
    expect(ponto(forca.posicao, env)).toEqual([45, 0, 1245]);
    expect(ponto(forca.direcao, env)).toEqual([0, 1, 0]);
    expect(ponto(eletro.posicao, env)).toEqual([45, 0, 1200]);
    expect(ponto(eletro.direcao, env)).toEqual([0, 1, 0]);
  });

  it('hidrante e sprinkler mantêm as ligações de incêndio existentes', () => {
    const abrigo = familia('fam_inc_hidrante_abrigo');
    const envA = ambiente(abrigo, 'hid_65');
    expect(ponto(ligacao(abrigo, 'entrada').posicao, envA)).toEqual([200, 0, 1300]);
    expect(ponto(ligacao(abrigo, 'passagem').posicao, envA)).toEqual([400, 0, 1300]);
    const spk = familia('fam_inc_sprinkler_pendente');
    const envS = ambiente(spk, 'spk25');
    expect(ponto(ligacao(spk, 'entrada').posicao, envS)).toEqual([30, 30, 2390]);
    const defletor = corpo(spk, 'spkDeflector');
    if (defletor.forma.tipo !== 'extrusao') throw new Error('defletor deve ser extrusão');
    expect(diametroDoPerfil(defletor.forma.perfil, envS)).toBeCloseTo(60, 6);
  });
});
