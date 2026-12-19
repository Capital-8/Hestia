import {
  CATALOGO_PADRAO,
  FAMILIA_ARMARIO,
  corpoEstofadoInflado,
  type Catalogo,
  type Familia,
  type OpcoesEstofadoInflar,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { listaDePecas } from './listaPecas.ts';
import {
  CABECALHO_PRODUCAO,
  COLUNAS_PRODUCAO,
  criarCacheProducao,
  listaProducao,
  listaProducaoCsv,
  medidasEstofado,
} from './listaProducao.ts';
import { malhaDasPecas } from './malha.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

const pecaBase = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'p', nome: 'P', indice: 1, papel: 'painel', eixo: 'z', vazio: false,
  origem: [0, 0, 0], tamanho: [0.5, 0.3], espessura: 0.018, extensao: [0.5, 0.3, 0.018],
  contorno: null, material: null, fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null,
  ...extra,
});

const pedacoCurvo = (extra: Partial<PecaResolvida> = {}): PecaResolvida => pecaBase({
  id: 'curva', nome: 'Balcão curvo', chapa: 'mdf_flex', material: 'mdf_flex',
  curva: { raio: 0.5, angulo: Math.PI / 2, largura: 0.3, arco: 0.5 * (Math.PI / 2) },
  fita: { n: 'fita_pvc_1', s: 'fita_pvc_1', o: 'fita_pvc_1' },
  ...extra,
});

const catalogoFlex = (raioCurvaturaMm: number): Catalogo => ({
  ...CATALOGO_PADRAO,
  chapas: [
    ...CATALOGO_PADRAO.chapas,
    { id: 'mdf_flex', nome: 'MDF flexível 18 mm', material: 'MDF flexível', espessura: 18, largura: 2750, altura: 1850, veio: false, refilo: 10, raioCurvaturaMm },
  ],
});

const OPCOES_CAIXA: OpcoesEstofadoInflar = {
  contorno: 'retangulo',
  larguraM: 0.6,
  profundidadeM: 0.4,
  espessuraBordaM: 0.1,
  pressaoM: 0,
  vincoBorda: 0,
  divisoes: 8,
  raioCantoM: 0,
};

const familiaComEstofado = (): Familia => {
  const f = structuredClone(FAMILIA_ARMARIO);
  f.corpos = [corpoEstofadoInflado('est1', 'Almofada 600 × 400 × 100', OPCOES_CAIXA, { material: 'comp_tecido_linho' })];
  return f;
};

describe('lista de produção: peça curva laminada/MDF flexível', () => {
  it('quarto de círculo com raio 500 mm e espessura 18 mm tem comprimento de arco 785,4 mm', () => {
    const p = pedacoCurvo();
    const l = listaDePecas([p])[0]!;
    expect(l.comprimento).toBeCloseTo(785.398, 3);
    expect(l.largura).toBe(300);
    expect(l.espessura).toBe(18);
    expect(l.curva).toEqual({ raio: 500, angulo: 90, arco: 785.398, sobraFita: null });
    const prod = listaProducao([p], [], [], { catalogo: catalogoFlex(400) });
    expect(prod.pecasCurvas.linhas).toHaveLength(1);
    expect(prod.pecasCurvas.linhas[0]!.comprimento).toBe(785.398);
    expect(prod.pecasCurvas.linhas[0]!.raioMinimoMm).toBe(400);
    expect(prod.avisos).toEqual([]);
  });

  it('avisa quando o raio da peça é menor que o raio de curvatura do material (configurável por material)', () => {
    const p = pedacoCurvo();
    const prod = listaProducao([p], [], [], { catalogo: catalogoFlex(600) });
    expect(prod.avisos).toHaveLength(1);
    expect(prod.avisos[0]).toMatchObject({ codigo: 'raio_abaixo_minimo', nome: 'Balcão curvo', raio: 500, raioMinimo: 600 });
    expect(prod.pecasCurvas.linhas[0]!.avisoRaioMinimo).toEqual({ raio: 500, raioMinimo: 600 });
    // Opção explícita por material sobrepõe o catálogo.
    const prod2 = listaProducao([p], [], [], { catalogo: catalogoFlex(400), raioMinimoPorMaterial: { mdf_flex: 550 } });
    expect(prod2.avisos[0]?.raioMinimo).toBe(550);
  });

  it('fita em aresta curva usa o comprimento REAL do arco, acrescenta sobra por aresta e conta por tipo de fita', () => {
    const p = pedacoCurvo();
    const prod = listaProducao([p], [], [], { catalogo: catalogoFlex(400), sobraFitaMm: 50 });
    expect(prod.fita.itens).toHaveLength(1);
    const fita = prod.fita.itens[0]!;
    expect(fita.fita).toBe('fita_pvc_1');
    expect(fita.metrosCurvo).toBeCloseTo(2 * 0.785398, 6);
    expect(fita.sobraMetros).toBeCloseTo(2 * 0.05, 6);
    expect(fita.metrosReto).toBeCloseTo(0.3, 6);
    expect(fita.metros).toBeCloseTo(2 * (0.785398 + 0.05) + 0.3, 6);
    expect(prod.totais.totalFitaMetros).toBeCloseTo(fita.metros, 6);
  });
});

describe('lista de produção: estofado como peça de serviço', () => {
  it('tecido = área da malha + margem, em m² e metros lineares para rolo de 1,4 m por padrão', () => {
    const r = resolverFamilia(familiaComEstofado());
    expect(r.erros).toEqual([]);
    const prod = listaProducao(r.pecas, r.corpos, [], { catalogo: CATALOGO_PADRAO, margemTecido: 0.15 });
    expect(prod.estofados.itens).toHaveLength(1);
    const item = prod.estofados.itens[0]!;
    // Caixa 0,6 × 0,4 × 0,1: área = 2·(0,24 + 0,06 + 0,04) = 0,68 m².
    expect(item.areaMalhaM2).toBeCloseTo(0.68, 6);
    expect(item.tecidoM2).toBeCloseTo(0.68 * 1.15, 6);
    expect(item.tecidoLinearM).toBeCloseTo((0.68 * 1.15) / 1.4, 6);
    expect(prod.estofados.tecidoM2).toBeCloseTo(item.tecidoM2, 9);
    expect(prod.estofados.tecidoLinearM).toBeCloseTo(item.tecidoLinearM, 9);
    const prodSemMargem = listaProducao(r.pecas, r.corpos, [], { margemTecido: 0, larguraRoloM: 2 });
    expect(prodSemMargem.estofados.itens[0]!.tecidoM2).toBeCloseTo(0.68, 6);
    expect(prodSemMargem.estofados.itens[0]!.tecidoLinearM).toBeCloseTo(0.34, 6);
  });

  it('espuma por volume da malha fechada: caixa 600 × 400 × 100 = 0,024 m³, com densidade e espessura na lista', () => {
    const r = resolverFamilia(familiaComEstofado());
    const prod = listaProducao(r.pecas, r.corpos, [], { densidadeEspumaKgM3: 30 });
    const item = prod.estofados.itens[0]!;
    expect(item.espumaM3).toBeCloseTo(0.024, 6);
    expect(item.densidadeKgM3).toBe(30);
    expect(item.espessuraEspumaMm).toBe(100);
    expect(item.massaEspumaKg).toBeCloseTo(0.024 * 30, 6);
    expect(prod.estofados.espumaM3).toBeCloseTo(0.024, 6);
    expect(prod.totais.espumaM3).toBeCloseTo(0.024, 6);
  });

  it('mede cada malha uma vez no cache e reaproveita ao recalcular a lista', () => {
    const r = resolverFamilia(familiaComEstofado());
    const cache = criarCacheProducao();
    const primeira = listaProducao(r.pecas, r.corpos, [], {}, cache);
    const segunda = listaProducao(r.pecas, r.corpos, [], {}, cache);
    expect(cache.estatisticas.medicoesEstofado).toBe(1);
    expect(segunda.estofados.espumaM3).toBeCloseTo(primeira.estofados.espumaM3, 12);
    const medidas = medidasEstofado(r.corpos![0]!, cache);
    expect(medidas.volumeM3).toBeCloseTo(0.024, 6);
  });
});

describe('lista de produção: grupos, totais e CSV', () => {
  it('mostra os cinco grupos na ordem e totaliza chapas, curvas, fita, estofados e ferragens', () => {
    const r = resolverFamilia(familiaComEstofado());
    const chapa = pecaBase({ id: 'chapa1', nome: 'Lateral', chapa: 'mdf18', material: 'mdf18', fita: { n: 'fita_pvc_1' } });
    const curva = pedacoCurvo();
    const ferragens = [{ id: 'dobradica', nome: 'Dobradiça', codigo: 'D35', quantidade: 4, custo: null }];
    const prod = listaProducao([chapa, curva], r.corpos, ferragens, { catalogo: catalogoFlex(400), sobraFitaMm: 50 });
    expect([...new Set(prod.linhas.map((l) => l.grupo))]).toEqual(['chapas', 'pecas_curvas', 'fita', 'estofados', 'ferragens']);
    expect(prod.chapas.totalPecas).toBe(1);
    expect(prod.pecasCurvas.totalPecas).toBe(1);
    expect(prod.pecasCurvas.comprimentoM).toBeCloseTo(0.785398, 6);
    expect(prod.pecasCurvas.areaM2).toBeCloseTo(0.785398 * 0.3, 6);
    expect(prod.estofados.totalItens).toBe(1);
    expect(prod.ferragens.totalItens).toBe(4);
    expect(prod.totais).toMatchObject({
      totalPecasChapas: 1,
      totalPecasCurvas: 1,
      totalEstofados: 1,
      totalFerragens: 4,
    });
    expect(prod.totais.areaChapasM2).toBeCloseTo(0.5 * 0.3, 9);
  });

  it('CSV tem todas as colunas da tela, separador ;, vírgula decimal e uma linha por item', () => {
    const r = resolverFamilia(familiaComEstofado());
    const chapa = pecaBase({ id: 'chapa1', nome: 'Lateral', chapa: 'mdf18', material: 'mdf18' });
    const curva = pedacoCurvo();
    const prod = listaProducao([chapa, curva], r.corpos, [{ id: 'dobradica', nome: 'Dobradiça', codigo: 'D35', quantidade: 4, custo: null }], {
      catalogo: catalogoFlex(600),
      sobraFitaMm: 50,
    });
    const csv = listaProducaoCsv(prod);
    const linhas = csv.split('\n');
    expect(linhas).toHaveLength(prod.linhas.length + 1);
    expect(linhas[0]).toBe(CABECALHO_PRODUCAO);
    expect(linhas[0]!.split(';')).toEqual([...COLUNAS_PRODUCAO]);
    for (const coluna of ['Grupo', 'Raio', 'Ângulo', 'Comp. arco', 'Raio mín.', 'Aviso', 'Fita tipo', 'Metros fita', 'Tecido m²', 'Tecido linear m', 'Espuma m³', 'Densidade kg/m³', 'Espessura espuma mm']) {
      expect(linhas[0]).toContain(coluna);
    }
    const curvaCsv = linhas.find((l) => l.includes('Balcão curvo'))!;
    expect(curvaCsv).toContain('Peças curvas');
    expect(curvaCsv).toContain('785,398');
    expect(curvaCsv).toContain('500');
    expect(curvaCsv).toContain('90');
    expect(curvaCsv).toContain('600');
    expect(curvaCsv).toContain('raio abaixo do mínimo');
    const estofo = linhas.find((l) => l.includes('Almofada 600'))!;
    expect(estofo).toContain('0,0240');
    expect(estofo).toContain('0,7820');
    expect(estofo).toContain('0,559');
    const ferragem = linhas.find((l) => l.includes('Dobradiça'))!;
    expect(ferragem).toContain('Ferragens');
    expect(ferragem).toContain('D35');
  });
});

describe('peça curva: resolução e malha própria', () => {
  it('resolve a curva em fórmulas e gera malha curva fechada sem afetar as peças planas', () => {
    const f = structuredClone(FAMILIA_ARMARIO);
    f.pecas = [{
      id: 'curva', nome: 'Balcão curvo', papel: 'painel', eixo: 'z', origem: ['0', '0', '0'],
      tamanho: ['300', '300'], espessura: '18', chapa: 'mdf18', material: 'mdf18',
      curva: { raio: '500', angulo: '90', largura: '300', sobraFita: '50' },
    }];
    const r = resolverFamilia(f);
    expect(r.erros).toEqual([]);
    const p = r.pecas[0]!;
    expect(p.curva?.raio).toBeCloseTo(0.5, 9);
    expect(p.curva?.angulo).toBeCloseTo(Math.PI / 2, 9);
    expect(p.curva?.arco).toBeCloseTo(0.5 * (Math.PI / 2), 6);
    expect(p.curva?.sobraFita).toBeCloseTo(0.05, 9);
    const malha = malhaDasPecas([p]).solidas;
    expect(malha.indices.length / 3).toBeGreaterThan(20);
    expect(malha.positions.every((v) => Number.isFinite(v))).toBe(true);
    expect(malha.faceDoTriangulo?.length).toBe(malha.indices.length / 3);
  });

  it('recusa curva com raio, ângulo ou largura fora do domínio', () => {
    const base = structuredClone(FAMILIA_ARMARIO);
    base.pecas = [{
      id: 'ruim', nome: 'Ruim', papel: 'painel', eixo: 'z', origem: ['0', '0', '0'],
      tamanho: ['300', '300'], espessura: '18', curva: { raio: '0', angulo: '90', largura: '300' },
    }];
    const r = resolverFamilia(base);
    expect(r.pecas).toHaveLength(0);
    expect(r.erros.some((e) => e.onde === 'peca:ruim.curva.raio')).toBe(true);
  });
});
