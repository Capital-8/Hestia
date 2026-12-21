import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  bornesDoModuloQuadro,
  bornesDosModulosDoQuadro,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  fiosDasLigacoesDoQuadro,
  gerarAutoMontagem,
  layoutDosModulosDoQuadro,
  ligarAutomaticamenteQuadro,
  pontosDeConexaoDoQuadro,
  resultadoFiacaoDoQuadro,
  vistaFrontalDaFiacao,
  trilhosDoQuadro,
  validarLigacoesQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/*
 * Bornes reais dos módulos DIN e fiação ponto a ponto (ficha elet-quadro-bornes-corretos): posição x/z/lado/polo,
 * rótulos L1/L2/L3/N/T1/A1/A2, convenção de montagem em trilho, roteamento no borne de função compatível e
 * ligação de cada polo mono/bi/trifásico nos 12, 24 e 54 DIN. Valores literais de referência em mm.
 */

const CIRCUITOS_10: ReadonlyArray<readonly [string, string, CircuitoEletrico['tipo'], number, number]> = [
  ['c1', 'Iluminação sala', 'iluminacao', 127, 600],
  ['c2', 'Iluminação quartos', 'iluminacao', 127, 500],
  ['c3', 'Iluminação externa', 'iluminacao', 127, 400],
  ['c4', 'Tomadas sala', 'tomadas_uso_geral', 127, 1500],
  ['c5', 'Tomadas quartos', 'tomadas_uso_geral', 127, 1500],
  ['c6', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 2000],
  ['c7', 'Chuveiro banho', 'tomadas_uso_especifico', 220, 5500],
  ['c8', 'Ar condicionado', 'tomadas_uso_especifico', 220, 2200],
  ['c9', 'Alarme', 'alarme', 127, 100],
  ['c10', 'Bomba trifásica', 'tomadas_uso_especifico', 380, 4000],
];

function quadro(din: number, L: number, A: number, P = 95): { p: Project; c: Component } {
  const p = createEmptyProject(`bornes-${din}`);
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: din, montagem: 'embutir', L, A, P, posicoes: din, mostrarInterior: true },
  };
  p.elements.qd = c;
  return { p, c };
}

function addCircuitos(p: Project, lista: ReadonlyArray<readonly [string, string, CircuitoEletrico['tipo'], number, number]>): void {
  p.circuitosEletricos = {};
  for (const [id, nome, tipo, tensao, va] of lista) {
    p.circuitosEletricos[id] = { id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6', pontos: [{ componenteId: `p_${id}`, potenciaVA: va }] };
  }
}

function autoMontar(p: Project, c: Component): Component {
  const r = gerarAutoMontagem(p, c.id);
  const comMods = { ...c, modulos: r.modulos };
  p.elements.qd = comMods;
  return comMods;
}

function comFiacao(p: Project, c: Component): { c: Component; fios: ReturnType<typeof fiosDasLigacoesDoQuadro>; pontos: ReturnType<typeof pontosDeConexaoDoQuadro> } {
  const lig = ligarAutomaticamenteQuadro(p, c);
  const comLig = { ...c, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  const fios = fiosDasLigacoesDoQuadro(p, comLig);
  const comFios = { ...comLig, fiosQuadro: fios };
  p.elements.qd = comFios;
  const pontos = pontosDeConexaoDoQuadro(p, comFios);
  return { c: comFios, fios, pontos };
}

function conferirFios(p: Project, c: Component): void {
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const porId = new Map(pontos.map((pt) => [pt.id, pt] as const));
  expect(porId.size, 'ids de pontos únicos').toBe(pontos.length);
  const res = resultadoFiacaoDoQuadro(p, c);
  expect(res.fios.length).toBe(c.fiosQuadro!.length);
  const funcoesPorPonto = new Map<string, Set<string>>();
  for (const fio of c.fiosQuadro!) {
    const de = porId.get(fio.de);
    const para = porId.get(fio.para);
    expect(de, `ponto de origem ${fio.de}`).toBeDefined();
    expect(para, `ponto de destino ${fio.para}`).toBeDefined();
    if (!de || !para) continue;
    // Função do fio tem de bater com a função declarada do borne nas duas pontas.
    expect(de.funcao, `${fio.id} origem ${fio.de} (${fio.funcao})`).toBe(fio.funcao);
    expect(para.funcao, `${fio.id} destino ${fio.para} (${fio.funcao})`).toBe(fio.funcao);
    for (const pt of [de, para]) {
      const set = funcoesPorPonto.get(pt.id) ?? new Set<string>();
      set.add(fio.funcao);
      funcoesPorPonto.set(pt.id, set);
    }
    const rota = res.rotas.get(fio.id);
    expect(rota, `rota de ${fio.id}`).toBeDefined();
    if (!rota) continue;
    expect(rota.semRota, `${fio.id} sem rota`).toBe(false);
    const ini = rota.pontos[0]!;
    const fim = rota.pontos[rota.pontos.length - 1]!;
    // A ponta física é o borne (deslocada dentro da largura dele quando há vizinhos) ou o lugar na boca do eletroduto.
    const fisica = res.pontas.get(fio.id)!;
    for (const [ponta, terminal] of [[ini, fisica.de], [fim, fisica.para]] as const) {
      expect(Math.abs(ponta[0] - terminal.posicao[0]), `${fio.id} x em ${terminal.id}`).toBeLessThanOrEqual(8);
      expect(Math.hypot(ponta[1] - terminal.posicao[1], ponta[2] - terminal.posicao[2]), `${fio.id} y, z em ${terminal.id}`).toBeLessThanOrEqual(0.5);
    }
  }
  // Nenhum borne recebe fios de funções incompatíveis.
  for (const [pontoId, funcs] of funcoesPorPonto) expect([...funcs].length, `${pontoId} com funções ${[...funcs].join(',')}`).toBeLessThanOrEqual(1);

  // A tabela de bornes do módulo bate com os pontos de ligação e com as pontas dos fios.
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhos);
  const tabela = bornesDosModulosDoQuadro(layout, c.modulos ?? []);
  for (const d of layout) {
    const bornes = tabela.get(d.moduloId) ?? [];
    for (const b of bornes) {
      const pt = porId.get(b.id);
      expect(pt, `tabela ${b.id} nos pontos`).toBeDefined();
      if (!pt) continue;
      expect(pt.posicao).toEqual(b.posicao);
      expect(pt.rotulo).toBe(b.rotulo);
      expect(pt.lado).toBe(b.lado);
      expect(pt.polo).toBe(b.polo);
      expect(pt.funcao).toBe(b.funcao);
      expect(pt.papel).toBe(b.papel);
    }
    const doModulo = pontos.filter((pt) => pt.moduloId === d.moduloId);
    expect(doModulo.map((pt) => pt.id).sort()).toEqual(bornes.map((b) => b.id).sort());
  }
  // Erros elétricos das ligações: nenhum (avisos de terminal sem fio são aceitáveis).
  const erros = validarLigacoesQuadro(p, c).filter((x) => x.severidade === 'erro');
  expect(erros, JSON.stringify(erros.slice(0, 5))).toEqual([]);
}

function posicaoDoModulo(layout: ReturnType<typeof layoutDosModulosDoQuadro>, moduloId: string) {
  const d = layout.find((x) => x.moduloId === moduloId);
  if (!d) throw new Error(`módulo sem disposição: ${moduloId}`);
  return d;
}

describe('bornes reais dos módulos DIN e convenção de montagem em trilho', () => {
  const base = quadro(54, 380, 460);
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, fase: 'R' },
    { id: 'd1', tipo: '1P', polos: 1, corrente: 16, fase: 'S' },
    { id: 'd2', tipo: '2P', polos: 2, corrente: 25, fase: 'R' },
    { id: 'd3', tipo: '3P', polos: 3, corrente: 32, fase: 'R' },
    { id: 'dr2', tipo: 'DR2P', polos: 2, corrente: 40, fase: 'R' },
    { id: 'dr4', tipo: 'DR4P', polos: 4, corrente: 40 },
    { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, fase: 'R' },
    { id: 'ct', tipo: 'CONTATOR', polos: 3, corrente: 32 },
    { id: 'rl', tipo: 'RELE_IMPULSO', polos: 2, corrente: 16 },
    { id: 'med', tipo: 'MEDIDOR', polos: 6, corrente: 60 },
  ];
  const p = base.p;
  const c = { ...base.c, modulos };
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const layout = layoutDosModulosDoQuadro(modulos, dim, trilhos);
  const bornes = (id: string) => bornesDoModuloQuadro(modulos.find((m) => m.id === id)!, posicaoDoModulo(layout, id));

  it('disjuntor monopolar/bipolar/tripolar: entrada L1..Ln em cima e saída T1..Tn embaixo, polos da esquerda para a direita', () => {
    for (const [id, fases] of [['d1', ['S']], ['d2', ['R', 'S']], ['d3', ['R', 'S', 'T']]] as const) {
      const d = posicaoDoModulo(layout, id);
      const lista = bornes(id);
      const entradas = lista.filter((b) => b.funcaoBorne === 'entrada');
      const saidas = lista.filter((b) => b.funcaoBorne === 'saida');
      expect(entradas).toHaveLength(fases.length);
      expect(saidas).toHaveLength(fases.length);
      entradas.forEach((b, k) => {
        expect(b.rotulo).toBe(`L${k + 1}`);
        expect(b.lado).toBe('superior');
        expect(b.posicao[2]).toBeCloseTo(d.zCentroMm + d.alturaMm / 2, 6);
        expect(b.posicao[0]).toBeCloseTo(d.xInicioMm + (k + 0.5) * 18, 6);
        expect(b.funcao).toBe(fases[k] === 'S' ? 'faseS' : fases[k] === 'T' ? 'faseT' : 'faseR');
      });
      saidas.forEach((b, k) => {
        expect(b.rotulo).toBe(`T${k + 1}`);
        expect(b.lado).toBe('inferior');
        expect(b.posicao[2]).toBeCloseTo(d.zCentroMm - d.alturaMm / 2, 6);
        expect(b.posicao[0]).toBeCloseTo(d.xInicioMm + (k + 0.5) * 18, 6);
        expect(b.funcao).toBe(entradas[k]!.funcao);
      });
    }
  });

  it('DR 2P/4P: todos os polos (inclusive N) entram em cima e saem embaixo; N tem rótulo próprio', () => {
    for (const [id, rotulos] of [['dr2', ['L1', 'N']], ['dr4', ['L1', 'L2', 'L3', 'N']]] as const) {
      const lista = bornes(id);
      const entradas = lista.filter((b) => b.funcaoBorne === 'entrada');
      const saidas = lista.filter((b) => b.funcaoBorne === 'saida');
      expect(entradas.map((b) => b.rotulo)).toEqual([...rotulos]);
      expect(saidas.map((b) => b.rotulo)).toEqual(rotulos.map((r) => (r === 'N' ? 'N' : `T${Number(r.slice(1))}`)));
      expect(entradas.every((b) => b.lado === 'superior')).toBe(true);
      expect(saidas.every((b) => b.lado === 'inferior')).toBe(true);
      expect(entradas.find((b) => b.rotulo === 'N')!.funcao).toBe('neutro');
      expect(saidas.find((b) => b.rotulo === 'N')!.funcao).toBe('neutro');
      expect(entradas.map((b) => b.id)).toContain('borne_neutro_dr2'.replace('dr2', id));
      expect(saidas.map((b) => b.id)).toContain(`borne_neutro_saida_${id}`);
    }
  });

  it('DPS: bornes de fase em cima e bornes de terra embaixo, todos com função terra', () => {
    const lista = bornes('dps');
    const topo = lista.filter((b) => b.lado === 'superior');
    const base = lista.filter((b) => b.lado === 'inferior');
    expect(topo.map((b) => b.rotulo)).toEqual(['L1', 'L2']);
    expect(topo.every((b) => b.funcao === 'faseR' || b.funcao === 'faseS')).toBe(true);
    expect(base).toHaveLength(2);
    expect(base.every((b) => b.funcao === 'terra' && b.funcaoBorne === 'terra')).toBe(true);
    expect(base.map((b) => b.rotulo)).toEqual(['PE1', 'PE2']);
  });

  it('geral 3P: alimentação nos bornes L1/L2/L3 superiores e carga em T1/T2/T3 inferiores', () => {
    const lista = bornes('g');
    expect(lista.filter((b) => b.lado === 'superior').map((b) => [b.rotulo, b.funcao])).toEqual([['L1', 'faseR'], ['L2', 'faseS'], ['L3', 'faseT']]);
    expect(lista.filter((b) => b.lado === 'inferior').map((b) => [b.rotulo, b.funcao])).toEqual([['T1', 'faseR'], ['T2', 'faseS'], ['T3', 'faseT']]);
  });

  it('contator e relé: bobina A1/A2 em cima e contatos 1-2, 3-4, 5-6 em pares entrada em cima/saída embaixo', () => {
    for (const [id, pares] of [['ct', 3], ['rl', 2]] as const) {
      const lista = bornes(id);
      const topo = lista.filter((b) => b.lado === 'superior');
      const base = lista.filter((b) => b.lado === 'inferior');
      expect(topo.slice(0, 2).map((b) => [b.rotulo, b.funcao])).toEqual([['A1', 'comando'], ['A2', 'comando']]);
      expect(topo.slice(2).map((b) => b.rotulo)).toEqual(Array.from({ length: pares }, (_, k) => String(2 * k + 1)));
      expect(base.map((b) => b.rotulo)).toEqual(Array.from({ length: pares }, (_, k) => String(2 * k + 2)));
      expect(topo.slice(2).every((b) => b.funcaoBorne === 'entrada')).toBe(true);
      expect(base.every((b) => b.funcaoBorne === 'saida')).toBe(true);
    }
  });

  it('medidor DIN de 6 polos distribui os bornes em toda a largura, em cima e embaixo', () => {
    const d = posicaoDoModulo(layout, 'med');
    const lista = bornes('med');
    const entradas = lista.filter((b) => b.funcaoBorne === 'entrada');
    const saidas = lista.filter((b) => b.funcaoBorne === 'saida');
    expect(entradas).toHaveLength(6);
    expect(saidas).toHaveLength(6);
    for (let k = 0; k < 6; k += 1) {
      const x = d.xInicioMm + (k + 0.5) * (d.larguraMm / 6);
      expect(entradas[k]!.posicao[0]).toBeCloseTo(x, 6);
      expect(saidas[k]!.posicao[0]).toBeCloseTo(x, 6);
      expect(entradas[k]!.rotulo).toBe(`L${k + 1}`);
      expect(saidas[k]!.rotulo).toBe(`T${k + 1}`);
    }
  });

  it('rótulo do borne aparece na vista/lista de fiação (L1, T1, N...)', () => {
    const q = quadro(24, 330, 360);
    addCircuitos(q.p, CIRCUITOS_10);
    const c = autoMontar(q.p, q.c);
    const { c: cf, fios } = comFiacao(q.p, c);
    q.p.elements.qd = cf;
    const vista = vistaFrontalDaFiacao(q.p, cf);
    expect(vista.fios.length).toBe(fios.length);
    const textos = [...vista.fios.map((f) => `${f.deNome} ${f.paraNome}`), ...vista.lista.map((l) => `${l.deNome} ${l.paraNome}`)];
    expect(textos.some((x) => x.includes('L1') || x.includes('T1') || x.includes('N'))).toBe(true);
  });
});

describe('fiação automática nos bornes certos: 24 DIN com 10 circuitos e 12/54 DIN mono/bi/tri', () => {
  it('24 DIN com 10 circuitos: todo fio termina no borne de função compatível e cada polo do disjuntor vai ao circuito', () => {
    const q = quadro(24, 330, 360);
    addCircuitos(q.p, CIRCUITOS_10);
    const c = autoMontar(q.p, q.c);
    const { c: cf, fios } = comFiacao(q.p, c);
    expect(fios.length).toBeGreaterThan(20);
    conferirFios(q.p, cf);

    const pontos = pontosDeConexaoDoQuadro(q.p, cf);
    const porId = new Map(pontos.map((pt) => [pt.id, pt] as const));
    const lig = cf.ligacoesQuadro ?? [];
    const tocaPonto = (pred: (id: string) => boolean) => lig.filter((l) => pred(l.origem) || pred(l.destino));
    // Alimentação do geral: cada entrada L1..L3 vem do alimentador correspondente.
    for (const rotulo of ['L1', 'L2', 'L3']) {
      const pt = pontos.find((p2) => p2.moduloId === 'm1' && p2.rotulo === rotulo && p2.funcaoBorne === 'entrada');
      expect(pt, `entrada ${rotulo} do geral`).toBeDefined();
      if (!pt) continue;
      const fio = lig.find((l) => l.destino === pt.id);
      expect(fio, `fio de alimentação de ${rotulo}`).toBeDefined();
      expect(fio!.tipo).toBe('fase');
      expect(porId.get(fio!.origem)!.categoria).toBe('entrada_geral');
    }
    // Saída de cada disjuntor com circuito: uma ligação por polo ao ponto de carga do circuito.
    for (const m of cf.modulos ?? []) {
      if (!m.circuitoId) continue;
      if (['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'DPS', 'CAIXA_MOLDADA'].includes(String(m.tipo))) continue;
      const saidas = bornesDoModuloQuadro(m, posicaoDoModulo(layoutDosModulosDoQuadro(cf.modulos ?? [], dimensoesBasicasDoQuadro(q.p, cf), trilhosDoQuadro(q.p, cf)), m.id)).filter((b) => b.funcaoBorne === 'saida' && (b.funcao === 'faseR' || b.funcao === 'faseS' || b.funcao === 'faseT' || b.funcao === 'neutro'));
      for (const b of saidas) {
        const fio = lig.find((l) => l.origem === b.id && porId.get(l.destino)?.categoria === 'circuito');
        expect(fio, `saída ${b.id} para o circuito ${m.circuitoId}`).toBeDefined();
      }
    }
    // Neutro e terra passam pelos barramentos correspondentes.
    const neutros = tocaPonto((id) => id.startsWith('borne_neutro_'));
    expect(neutros.every((l) => l.tipo === 'neutro')).toBe(true);
    expect(neutros.some((l) => l.origem.startsWith('bus_') || l.destino.startsWith('bus_'))).toBe(true);
    const terras = tocaPonto((id) => id.startsWith('borne_terra_'));
    expect(terras.every((l) => l.tipo === 'terra')).toBe(true);
    expect(terras.some((l) => l.origem.startsWith('bus_') || l.destino.startsWith('bus_'))).toBe(true);
  });

  it('54 DIN com 10 circuitos: todos os polos roteiam no borne certo e nenhuma função se mistura', () => {
    const q = quadro(54, 380, 460);
    addCircuitos(q.p, CIRCUITOS_10);
    const c = autoMontar(q.p, q.c);
    const { c: cf } = comFiacao(q.p, c);
    conferirFios(q.p, cf);
    // Circuito trifásico presente: disjuntor 3P tem três saídas ligadas aos três bornes de carga.
    const tri = (cf.modulos ?? []).find((m) => m.tipo === '3P' && m.circuitoId);
    expect(tri).toBeDefined();
    if (tri) {
      const dim = dimensoesBasicasDoQuadro(q.p, cf);
      const layout = layoutDosModulosDoQuadro(cf.modulos ?? [], dim, trilhosDoQuadro(q.p, cf));
      const d = posicaoDoModulo(layout, tri.id);
      const lista = bornesDoModuloQuadro(tri, d);
      const saidas = lista.filter((b) => b.funcaoBorne === 'saida' && (b.funcao === 'faseR' || b.funcao === 'faseS' || b.funcao === 'faseT'));
      expect(saidas).toHaveLength(3);
      const lig = cf.ligacoesQuadro ?? [];
      for (const b of saidas) expect(lig.some((l) => l.origem === b.id && l.destino.startsWith('circuito_'))).toBe(true);
    }
  });

  it('12 DIN com circuitos mono/bifásico/trifásico: bornes e fiação continuam corretos no quadro menor', () => {
    const q = quadro(12, 275, 210);
    // Montagem manual compacta: geral 3P, DPS 2P, disjuntores 1P/2P/3P e circuitos mono/bi/tri.
    const modulos: ModuloQuadro[] = [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 40, fase: 'R', trilho: 1, slot: 0 },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, fase: 'R', trilho: 1, slot: 3 },
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16, fase: 'R', circuitoId: 'c1', trilho: 1, slot: 5 },
      { id: 'm2', tipo: '2P', polos: 2, corrente: 25, fase: 'S', circuitoId: 'c2', trilho: 1, slot: 6 },
      { id: 'm3', tipo: '3P', polos: 3, corrente: 32, fase: 'R', circuitoId: 'c3', trilho: 1, slot: 8 },
    ];
    q.c.modulos = modulos;
    q.p.elements.qd = q.c;
    addCircuitos(q.p, [
      ['c1', 'Mono', 'iluminacao', 127, 600],
      ['c2', 'Bi', 'tomadas_uso_especifico', 220, 2000],
      ['c3', 'Tri', 'tomadas_uso_especifico', 380, 3000],
    ]);
    const { c: cf } = comFiacao(q.p, q.c);
    conferirFios(q.p, cf);
    const lig = cf.ligacoesQuadro ?? [];
    for (const m of modulos.slice(2)) {
      const d = posicaoDoModulo(layoutDosModulosDoQuadro(cf.modulos ?? [], dimensoesBasicasDoQuadro(q.p, cf), trilhosDoQuadro(q.p, cf)), m.id);
      const saidas = bornesDoModuloQuadro(m, d).filter((b) => b.funcaoBorne === 'saida' && b.funcao !== 'terra');
      for (const b of saidas) expect(lig.some((l) => l.origem === b.id && l.destino.startsWith('circuito_'))).toBe(true);
    }
  });

  it('barramentos de fase recebem a fase do geral e alimentam as entradas dos disjuntores correspondentes', () => {
    const q = quadro(24, 330, 360);
    addCircuitos(q.p, CIRCUITOS_10);
    const c = autoMontar(q.p, q.c);
    const dim = dimensoesBasicasDoQuadro(q.p, c);
    const barras = [
      ...((c.barramentosQuadro ?? [])),
      { id: 'br', funcao: 'faseR' as const, terminais: 6, montagem: 'fundo' as const, lado: 'topo' as const, xMm: 40, zMm: dim.A - 20, rotacao: 0 as const, rotulo: 'R' },
      { id: 'bs', funcao: 'faseS' as const, terminais: 6, montagem: 'fundo' as const, lado: 'topo' as const, xMm: 140, zMm: dim.A - 20, rotacao: 0 as const, rotulo: 'S' },
      { id: 'bt', funcao: 'faseT' as const, terminais: 6, montagem: 'fundo' as const, lado: 'topo' as const, xMm: 240, zMm: dim.A - 20, rotacao: 0 as const, rotulo: 'T' },
    ];
    const comBarras = { ...c, barramentosQuadro: barras };
    q.p.elements.qd = comBarras;
    const lig = ligarAutomaticamenteQuadro(q.p, comBarras);
    const ligacoes = lig.ligacoes;
    const porId = new Map(pontosDeConexaoDoQuadro(q.p, { ...comBarras, barramentosQuadro: lig.barramentos }).map((pt) => [pt.id, pt] as const));
    // Cada barra de fase tem entrada vinda da saída do geral da mesma fase e terminais que alimentam entradas de disjuntores.
    for (const [barraId, funcao] of [['br', 'faseR'], ['bs', 'faseS'], ['bt', 'faseT']] as const) {
      const entrada = ligacoes.find((l) => l.destino === `bus_${barraId}_entrada`);
      expect(entrada, `entrada da barra ${barraId}`).toBeDefined();
      expect(porId.get(entrada!.origem)!.funcao).toBe(funcao);
      const derivacoes = ligacoes.filter((l) => l.origem.startsWith(`bus_${barraId}_t`) && porId.get(l.destino)?.moduloId !== undefined);
      expect(derivacoes.length, `derivações da barra ${barraId}`).toBeGreaterThan(0);
      expect(derivacoes.every((l) => porId.get(l.destino)!.funcao === funcao)).toBe(true);
    }
  });
});
