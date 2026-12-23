import { describe, expect, it } from 'vitest';
import {
  capacidadeDoBorne,
  condutoresNoBorne,
  contextoDeCapacidade,
  MOTIVOS_QUE_IMPEDEM,
  pontosDeConexaoDoQuadro,
  arrumarTrilhosDoQuadro,
  barramentosDoQuadro,
  chegadaDoQuadro,
  compatibilidadeDeBornes,
  conferirQuadro,
  createEmptyProject,
  disjuntorParaCircuito,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  ligarOQueFaltaQuadro,
  necessidadesDoQuadro,
  validarLigacoesQuadro,
  type CircuitoEletrico,
  type Component,
  type LigacaoInternaQuadro,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/* Montagem manual do quadro: ligar o que falta nunca apaga o que a pessoa fez; arrumar, compatibilidade e conferência. */

const circuito = (id: string, nome: string, tipo: CircuitoEletrico['tipo'], tensao: number, va: number): CircuitoEletrico => ({
  id, nome, tipo, quadroId: 'qd', tensao, cor: '#d9480f', pontos: [{ componenteId: `p_${id}`, potenciaVA: va }],
});

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 2, corrente: 40, curva: 'C', fase: 'R', rotulo: 'Geral', trilho: 1, slot: 0 },
  { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, fase: 'R', trilho: 1, slot: 2 },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, fase: 'R', circuitosIds: ['c2'], trilho: 1, slot: 4 },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 10, curva: 'B', fase: 'R', circuitoId: 'c1', trilho: 1, slot: 6 },
  { id: 'm2', tipo: '1P', polos: 1, corrente: 20, fase: 'S', circuitoId: 'c2', trilho: 1, slot: 7 },
  { id: 'm5', tipo: '2P', polos: 2, corrente: 32, fase: 'R', circuitoId: 'c5', trilho: 1, slot: 8 },
];

function projeto(modulos: ModuloQuadro[] = MODULOS, ligacoes: LigacaoInternaQuadro[] = []): { p: Project; c: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO)!);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 36 }, modulos,
    barramentosQuadro: [
      { id: 'b1', funcao: 'neutro', terminais: 16, montagem: 'fundo', lado: 'base', distanciaMm: 62 },
      { id: 'b2', funcao: 'terra', terminais: 16, montagem: 'fundo', lado: 'base', distanciaMm: 38 },
      { id: 'b3', funcao: 'neutro', terminais: 8, montagem: 'fundo', lado: 'base', distanciaMm: 14, origemDrId: 'dr' },
    ],
    ligacoesQuadro: ligacoes,
  };
  p.elements.qd = c;
  p.circuitosEletricos = Object.fromEntries([
    circuito('c1', 'C1', 'iluminacao', 127, 600),
    circuito('c2', 'C2', 'tomadas_uso_geral', 127, 1200),
    circuito('c5', 'C5', 'tomadas_uso_especifico', 220, 5500),
  ].map((x) => [x.id, x]));
  return { p, c };
}

/** Como a janela faz: liga o que dá, cria as barras de distribuição pedidas e liga de novo. */
function ligarTudo(p: Project, c: Component) {
  let atual = c;
  const primeira = ligarOQueFaltaQuadro(p, atual);
  let r = primeira;
  for (let volta = 0; volta < 4; volta += 1) {
    const barras = [...(atual.barramentosQuadro ?? []), ...r.barrasPedidas.map((b, i) => ({
      id: `d${volta}${i}`, funcao: b.funcao, terminais: Math.max(4, b.terminais), montagem: 'fundo' as const, lado: 'base' as const,
      distanciaMm: 110 + 24 * (volta * 3 + i), ...(b.origemDrId !== undefined ? { origemDrId: b.origemDrId } : {}),
    }))];
    atual = { ...atual, modulos: r.modulos, barramentosQuadro: barras, ligacoesQuadro: r.ligacoes };
    if (r.barrasPedidas.length === 0) break;
    r = ligarOQueFaltaQuadro(p, atual);
  }
  return { quadro: atual, ligacoes: atual.ligacoesQuadro!, semSolucao: r.semSolucao };
}

const DIM = { c1: { secaoMm2: 1.5, disjuntorA: 10 }, c2: { secaoMm2: 2.5, disjuntorA: 20 }, c5: { secaoMm2: 6, disjuntorA: 32 } };

describe('ligar o que falta', () => {
  it('num quadro sem fios atende todos os bornes, sem neutro no circuito fase-fase', () => {
    const { p, c } = projeto();
    expect(necessidadesDoQuadro(p, c).some((n) => n.pontoId === 'borne_neutro_m5')).toBe(false);
    const r = ligarTudo(p, c);
    expect(r.semSolucao).toEqual([]);
    const completo = r.quadro;
    expect(necessidadesDoQuadro(p, completo).filter((n) => !n.atendida)).toEqual([]);
    expect(r.ligacoes.some((l) => l.origem === 'borne_neutro_m5' || l.destino === 'borne_neutro_m5')).toBe(false);
    expect(validarLigacoesQuadro(p, completo).filter((x) => x.severidade === 'erro')).toEqual([]);
    // O neutro do circuito protegido pelo DR vai para a barra própria dele.
    const doM2 = r.ligacoes.find((l) => l.origem === 'borne_neutro_m2' || l.destino === 'borne_neutro_m2')!;
    expect([doM2.origem, doM2.destino].some((x) => x.startsWith('bus_b3_'))).toBe(true);
  });

  it('nunca apaga nem altera o que já foi ligado à mão, mesmo fora do padrão', () => {
    const manual: LigacaoInternaQuadro[] = [
      { id: 'l1', origem: 'entrada_geral', destino: 'borne_entrada_g', tipo: 'fase', secaoMm2: 16 },
      // Escolhas incomuns: terminal distante e seção maior que a sugerida.
      { id: 'l2', origem: 'bus_b2_t9', destino: 'borne_terra_m1', tipo: 'terra', secaoMm2: 6 },
      { id: 'meu', origem: 'bus_b1_t1', destino: 'borne_neutro_m1', tipo: 'neutro', secaoMm2: 4 },
    ];
    const { p, c } = projeto(MODULOS, structuredClone(manual));
    const r = ligarTudo(p, c);
    expect(r.ligacoes.slice(0, 3)).toEqual(manual);
    expect(new Set(r.ligacoes.map((l) => l.id)).size).toBe(r.ligacoes.length);
    const pares = r.ligacoes.map((l) => [l.origem, l.destino].sort().join('|'));
    expect(new Set(pares).size).toBe(pares.length);
    // Os bornes já ligados não ganham um segundo fio, e o terminal ocupado não é reaproveitado.
    for (const id of ['borne_terra_m1', 'borne_neutro_m1', 'bus_b2_t9', 'bus_b1_t1']) {
      expect(r.ligacoes.filter((l) => l.origem === id || l.destino === id), id).toHaveLength(1);
    }
    // O borne de linha do geral recebe a chegada e, no máximo, a derivação do DPS.
    expect(r.ligacoes.filter((l) => l.origem === 'borne_entrada_g' || l.destino === 'borne_entrada_g').length).toBeLessThanOrEqual(2);
    expect(necessidadesDoQuadro(p, r.quadro).filter((n) => !n.atendida)).toEqual([]);
    // Rodar de novo não acrescenta nada.
    expect(ligarOQueFaltaQuadro(p, r.quadro).novas).toEqual([]);
  });
});

describe('compatibilidade, arrumação e conferência', () => {
  it('recusa neutro em fase, ponta de outro circuito e avisa neutro fora da barra do DR', () => {
    const { p, c } = projeto();
    expect(compatibilidadeDeBornes(p, c, 'entrada_geral', 'borne_entrada_g')).toEqual({ nivel: 'ok' });
    expect(compatibilidadeDeBornes(p, c, 'entrada_geral_neutro', 'borne_entrada_g')).toMatchObject({ nivel: 'nao', motivo: 'funcao' });
    expect(compatibilidadeDeBornes(p, c, 'circuito_c1_m1_T1', 'borne_saida_m2')).toMatchObject({ nivel: 'nao', motivo: 'outro_circuito' });
    expect(compatibilidadeDeBornes(p, c, 'circuito_c1_m1_T1', 'borne_saida_m1')).toEqual({ nivel: 'ok' });
    expect(compatibilidadeDeBornes(p, c, 'borne_neutro_m2', 'bus_b1_t2')).toMatchObject({ nivel: 'nao', motivo: 'barra_do_dr' });
    expect(compatibilidadeDeBornes(p, c, 'borne_neutro_m2', 'bus_b3_t2')).toEqual({ nivel: 'ok' });
    expect(compatibilidadeDeBornes(p, c, 'borne_neutro_m1', 'bus_b3_t2')).toMatchObject({ nivel: 'nao', motivo: 'barra_do_dr' });
  });

  it('a chegada não entra pelo borne de saída, não passa por fora do geral e nunca vai no terra sem insistência', () => {
    const { p, c } = projeto();
    expect(compatibilidadeDeBornes(p, c, 'entrada_geral', 'borne_saida_g')).toMatchObject({ nivel: 'nao', motivo: 'saida' });
    expect(compatibilidadeDeBornes(p, c, 'borne_saida_m1', 'entrada_geral')).toMatchObject({ nivel: 'nao', motivo: 'saida' });
    expect(compatibilidadeDeBornes(p, c, 'entrada_geral', 'borne_entrada_m1')).toMatchObject({ nivel: 'nao', motivo: 'antes_do_geral' });
    expect(compatibilidadeDeBornes(p, c, 'entrada_geral', 'borne_entrada_dps')).toMatchObject({ nivel: 'aviso', motivo: 'antes_do_geral' });
    expect(compatibilidadeDeBornes(p, c, 'entrada_geral', 'terra_carcaca')).toMatchObject({ nivel: 'nao', motivo: 'funcao' });
    // A saída do geral alimentando as peças seguintes continua certa.
    expect(compatibilidadeDeBornes(p, c, 'borne_saida_g', 'borne_entrada_m1')).toEqual({ nivel: 'ok' });
  });

  it('arrumar trilhos põe geral, DPS, DR com os seus e o resto, sem mexer nos fios', () => {
    const embaralhado = [...MODULOS].reverse().map((m, i) => ({ ...m, trilho: 1, slot: i * 2 }));
    const { p, c } = projeto(embaralhado);
    const r = arrumarTrilhosDoQuadro(p, c);
    expect(r.sobraram).toEqual([]);
    const ordem = [...r.modulos].sort((a, b) => a.trilho! - b.trilho! || a.slot! - b.slot!).map((m) => m.id);
    // Fora do grupo do DR, o de dois polos vem antes e os de um polo se alternam nas fases.
    expect(ordem).toEqual(['g', 'dps', 'dr', 'm2', 'm5', 'm1']);
    expect(r.modulos.map((m) => m.id)).toEqual(embaralhado.map((m) => m.id));
  });

  it('sugere o disjuntor do circuito pela tensão que chega e confere o que falta', () => {
    const { p, c } = projeto([]);
    expect(chegadaDoQuadro(p, c)).toMatchObject({ fases: 2, tensaoFaseNeutro: 127 });
    expect(disjuntorParaCircuito(p, c, p.circuitosEletricos!.c5!, 32)).toMatchObject({ catalogoId: 'disjuntor-2p', corrente: 32, curva: 'C' });
    expect(disjuntorParaCircuito(p, c, p.circuitosEletricos!.c1!, 10)).toMatchObject({ catalogoId: 'disjuntor-1p', curva: 'B' });
    const vazio = conferirQuadro(p, c, DIM).map((x) => x.codigo);
    expect(vazio).toEqual(expect.arrayContaining(['sem_geral', 'sem_dps', 'sem_dr', 'circuito_sem_disjuntor']));
    const acima = projeto(MODULOS.map((m) => (m.id === 'm1' ? { ...m, corrente: 40 } : m)));
    expect(conferirQuadro(acima.p, acima.c, DIM).some((x) => x.codigo === 'disjuntor_acima_cabo' && x.moduloId === 'm1')).toBe(true);
    const montado = projeto();
    const ligado = ligarTudo(montado.p, montado.c).quadro;
    expect(conferirQuadro(montado.p, ligado, DIM).filter((x) => x.severidade === 'erro')).toEqual([]);
    expect(barramentosDoQuadro(ligado).filter((b) => b.funcao === 'neutro' || b.funcao === 'terra')).toHaveLength(3);
  });
});

describe('quantos fios cada borne recebe', () => {
  const fio = (origem: string, destino: string, i: number): LigacaoInternaQuadro => ({ id: `x${i}`, origem, destino, tipo: 'fase', secaoMm2: 10 });
  const com = (pares: Array<[string, string]>, modulos: ModuloQuadro[] = MODULOS) => projeto(modulos, pares.map(([a, b], i) => fio(a, b, i)));
  const comparar = (x: { p: Project; c: Component }, a: string, b: string) => compatibilidadeDeBornes(x.p, x.c, a, b);
  const acima = (x: { p: Project; c: Component }): string[] => {
    const pontos = pontosDeConexaoDoQuadro(x.p, x.c);
    const ctx = contextoDeCapacidade(x.p, x.c, pontos);
    return pontos.filter((pt) => condutoresNoBorne(ctx, pt, x.c.ligacoesQuadro ?? []) > capacidadeDoBorne(ctx, pt)).map((pt) => pt.id);
  };

  it('saída de disjuntor de circuito leva um condutor', () => {
    const x = com([['borne_saida_m1', 'circuito_c1_m1_T1']]);
    expect(comparar(x, 'borne_saida_m1', 'borne_entrada_m2')).toEqual({ nivel: 'nao', motivo: 'um_circuito' });
    expect(MOTIVOS_QUE_IMPEDEM.has('um_circuito')).toBe(true);
  });

  it('parafuso de barra de neutro ou terra leva um fio', () => {
    const x = com([['bus_b1_t1', 'borne_neutro_m1'], ['bus_b2_t1', 'borne_terra_m1']]);
    expect(comparar(x, 'borne_neutro_m2', 'bus_b1_t1')).toEqual({ nivel: 'nao', motivo: 'um_fio' });
    expect(comparar(x, 'borne_terra_m2', 'bus_b2_t1')).toEqual({ nivel: 'nao', motivo: 'um_fio' });
    expect(comparar(x, 'borne_terra_m2', 'bus_b2_t2')).toEqual({ nivel: 'ok' });
  });

  it('a ponta da chegada é um condutor só', () => {
    const x = com([['entrada_geral', 'borne_entrada_g']]);
    expect(comparar(x, 'entrada_geral', 'borne_entrada_dps')).toEqual({ nivel: 'nao', motivo: 'ponta_usada' });
  });

  it('borne de entrada aceita o segundo fio com aviso de ponte e recusa o terceiro', () => {
    expect(comparar(com([['entrada_geral', 'borne_entrada_g']]), 'borne_entrada_g', 'borne_entrada_dps')).toEqual({ nivel: 'aviso', motivo: 'ponte' });
    const cheio = com([['entrada_geral', 'borne_entrada_g'], ['borne_entrada_g', 'borne_entrada_dps']]);
    expect(comparar(cheio, 'borne_entrada_g', 'borne_entrada_dr')).toEqual({ nivel: 'nao', motivo: 'borne_cheio' });
  });

  it('saída do geral e do diferencial: cada fio ocupa o borne, e o pente entra por um só', () => {
    const fios = com([['borne_saida_g', 'borne_entrada_m1'], ['borne_saida_g', 'borne_entrada_m2']]);
    expect(comparar(fios, 'borne_saida_g', 'borne_entrada_m5')).toEqual({ nivel: 'nao', motivo: 'borne_cheio' });
    // Com os dentes escritos como pente, a saída do geral leva um fio só: o que o alimenta.
    const pente = com([['borne_saida_g', 'borne_entrada_m1'], ['borne_entrada_m1', 'borne_entrada_m2']]);
    pente.c.ligacoesQuadro![1]!.pente = 'p1';
    expect(comparar(pente, 'borne_saida_g', 'borne_entrada_m5')).toEqual({ nivel: 'aviso', motivo: 'ponte' });
    expect(acima(pente)).toEqual([]);
  });

  it('ligar o que falta nunca passa do que o borne aceita, com ou sem pente', () => {
    const extras: ModuloQuadro[] = [...MODULOS, { id: 'dr9', tipo: 'DR2P', polos: 2, corrente: 40, fase: 'R', circuitosIds: ['c1'], trilho: 1, slot: 10 }];
    for (const pentes of [undefined, []]) {
      const x = projeto(extras);
      x.c.barramentosQuadro!.push({ id: 'b4', funcao: 'neutro', terminais: 8, montagem: 'fundo', lado: 'base', distanciaMm: 90, origemDrId: 'dr9' });
      if (pentes) x.c.pentesQuadro = pentes;
      const r = ligarTudo(x.p, x.c);
      const depois = { p: x.p, c: r.quadro };
      expect(acima(depois)).toEqual([]);
      expect(r.semSolucao).toEqual([]);
    }
  });

  it('projeto já montado fora da regra não é alterado e a conferência aponta o borne', () => {
    const x = com([['bus_b1_t1', 'borne_neutro_m1'], ['bus_b1_t1', 'borne_neutro_m2'], ['borne_saida_g', 'borne_entrada_dr'], ['borne_saida_g', 'borne_entrada_m1']]);
    const itens = conferirQuadro(x.p, x.c, DIM);
    expect(itens.filter((i) => i.codigo === 'borne_com_fios_demais')).toEqual([
      expect.objectContaining({ severidade: 'erro', pontoId: 'bus_b1_t1', dados: { n: 2, max: 1 } }),
    ]);
    // Borne do geral é feito para dois condutores; num disjuntor de circuito o segundo vira aviso com o nome do borne.
    expect(itens.find((i) => i.codigo === 'pontes')).toBeUndefined();
    const ponte = com([['borne_saida_g', 'borne_entrada_m1'], ['borne_entrada_m1', 'borne_entrada_m2']]);
    expect(conferirQuadro(ponte.p, ponte.c, DIM).filter((i) => i.codigo === 'pontes')).toEqual([
      expect.objectContaining({ severidade: 'aviso', pontoId: 'borne_entrada_m1' }),
    ]);
    expect(itens.some((i) => i.codigo === 'quadro-terminal-sobrecarregado')).toBe(false);
  });
});

describe('conferência dos fios que faltam', () => {
  it('só a carcaça vira aviso da caixa; o fio que segue para o circuito conta no disjuntor dele', () => {
    const { p, c } = projeto();
    const itens = conferirQuadro(p, c);
    expect(itens.filter((x) => x.codigo === 'falta_terra_caixa').map((x) => x.pontoId)).toEqual(['terra_carcaca']);
    const semPeca = itens.filter((x) => x.codigo === 'falta_fio' && !x.moduloId);
    expect(semPeca).toEqual([]);
    const doC5 = itens.filter((x) => x.codigo === 'falta_fio' && x.moduloId === 'm5');
    expect(doC5).toHaveLength(1);
    const pedidos = necessidadesDoQuadro(p, c).filter((n) => !n.atendida && n.circuitoId === 'c5');
    expect(doC5[0]!.dados?.n).toBe(pedidos.length);
  });
});
