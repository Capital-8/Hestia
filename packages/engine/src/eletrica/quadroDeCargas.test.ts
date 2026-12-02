import { createEmptyProject, familiaDaBiblioteca, type CircuitoEletrico, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { comprimentoDoCircuito } from './comprimentoCircuito.ts';
import { listarOpcoesQuadroDeCargas, montarQuadroDeCargas, NOME_SEM_QUADRO } from './quadroDeCargas.ts';

/*
 * Quadro de cargas (ficha F9) sobre cenas sintéticas. Traçado: qd -(t1 3 m)- cx -(t2 2 m)- tom1 e cx -(t3 1 m)- int1.
 * `posicoes` é o valor da instância do quadro (padrão 6, salvo quando o teste diz outro).
 */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_4x4', 'fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luminaria_plafon_redondo', 'fam_luminaria_teto'];
const FAMILIAS: Familia[] = IDS.map((id) => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente da biblioteca: ${id}`);
  return structuredClone(f);
});

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id,
  kind: 'component',
  familyId,
  typeId: null,
  levelId: 'lv_0',
  order: 0,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
  ...extra,
});

const eletroduto = (id: string, L: number, lig: Component['ligacoes']): Component => comp(id, 'fam_eletroduto_rigido', { typeId: 'dn20', values: { L }, ligacoes: lig });

const circuito = (id: string, extra: Partial<CircuitoEletrico> = {}): CircuitoEletrico => ({
  id,
  nome: id.toUpperCase(),
  tipo: 'tomadas_uso_geral',
  quadroId: 'qd',
  tensao: 127,
  cor: '#d9480f',
  pontos: [],
  ...extra,
});

/** Cena base: quadro com 6 posições, 4 eletrodutos ligados à caixa, duas tomadas, um interruptor e uma luminária. */
function cena(extra: { circuitos?: Record<string, CircuitoEletrico>; elementos?: Component[]; posicoes?: number; semQuadroNome?: boolean } = {}): Project {
  const elementos: Component[] = extra.elementos ?? [
    comp('qd', 'fam_quadro_distribuicao_eletrico', { values: { posicoes: extra.posicoes ?? 6 }, ligacoes: { a: { componenteId: 't1', ligacaoId: 'a' } } }),
    eletroduto('t1', 3000, { a: { componenteId: 'qd', ligacaoId: 'a' }, b: { componenteId: 'cx', ligacaoId: 'a' } }),
    comp('cx', 'fam_caixa_4x4', {
      ligacoes: {
        a: { componenteId: 't1', ligacaoId: 'b' },
        b: { componenteId: 't2', ligacaoId: 'a' },
        c: { componenteId: 't3', ligacaoId: 'a' },
        d: { componenteId: 't4', ligacaoId: 'a' },
      },
    }),
    eletroduto('t2', 2000, { a: { componenteId: 'cx', ligacaoId: 'b' }, b: { componenteId: 'tom1', ligacaoId: 'a' } }),
    eletroduto('t3', 1000, { a: { componenteId: 'cx', ligacaoId: 'c' }, b: { componenteId: 'int1', ligacaoId: 'a' } }),
    eletroduto('t4', 500, { a: { componenteId: 'cx', ligacaoId: 'd' }, b: { componenteId: 'lum1', ligacaoId: 'a' } }),
    comp('tom1', 'fam_tomada_2p_t', { ligacoes: { a: { componenteId: 't2', ligacaoId: 'b' } } }),
    comp('tom2', 'fam_tomada_2p_t'),
    comp('int1', 'fam_interruptor_simples', { ligacoes: { a: { componenteId: 't3', ligacaoId: 'b' } } }),
    comp('lum1', 'fam_luminaria_plafon_redondo', { ligacoes: { a: { componenteId: 't4', ligacaoId: 'b' } } }),
  ];
  const circuitos = extra.circuitos ?? {
    cir_1: circuito('cir_1', {
      nome: 'C2',
      tipo: 'tomadas_uso_geral',
      notas: 'cozinha',
      pontos: [
        { componenteId: 'tom1', potenciaVA: 600 },
        { componenteId: 'int1', potenciaVA: 100 },
      ],
    }),
    cir_2: circuito('cir_2', { nome: 'C1', tipo: 'iluminacao', tensao: 220, cor: '#1c7ed6', pontos: [{ componenteId: 'lum1', potenciaVA: 60, fator: 0.5 }] }),
  };
  const base = createEmptyProject('t');
  return {
    ...base,
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    elements: Object.fromEntries(elementos.map((e) => [e.id, e])),
    circuitosEletricos: circuitos,
    quadrosEletricos: { qd: { id: 'qd', nome: 'QD 1A' } },
  };
}

describe('montarQuadroDeCargas: linhas por circuito', () => {
  it('lista uma linha por circuito do quadro, em ordem de nome', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.linhas.map((l) => l.nome)).toEqual(['C1', 'C2']);
    expect(q.circuitos).toBe(2);
    expect(q.nome).toBe('QD 1A');
  });

  it('traz o tipo em português e as notas do usuário', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.linhas[0]!).toMatchObject({ tipo: 'Iluminação', notas: '' });
    expect(q.linhas[1]!).toMatchObject({ tipo: 'Tomadas de uso geral', notas: 'cozinha' });
  });

  it('traz tensão e cor do circuito', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.linhas[0]!).toMatchObject({ tensao: 220, cor: '#1c7ed6' });
    expect(q.linhas[1]!).toMatchObject({ tensao: 127, cor: '#d9480f' });
  });

  it('conta os pontos por tipo (tomada, interruptor, luminária, outros)', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.linhas[1]!.pontos).toEqual({ tomadas: 1, interruptores: 1, luminarias: 0, outros: 0 });
    expect(q.linhas[0]!.pontos).toEqual({ tomadas: 0, interruptores: 0, luminarias: 1, outros: 0 });
  });

  it('luminária de família de categoria "equipamento" (fam_luminaria_teto) conta como luminária, não como outro ponto', () => {
    const p = cena();
    p.elements.lum1 = { ...(p.elements.lum1 as Component), familyId: 'fam_luminaria_teto' };
    const l = montarQuadroDeCargas(p, 'qd').linhas[0]!;
    expect(l.pontos).toEqual({ tomadas: 0, interruptores: 0, luminarias: 1, outros: 0 });
  });

  it('potência do circuito é a soma de potência × fator dos pontos', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.linhas[0]!.potenciaVA).toBe(30);
    expect(q.linhas[1]!.potenciaVA).toBe(700);
  });

  it('comprimento é o do ponto mais distante, o mesmo de comprimentoDoCircuito (a rede, não o parâmetro L)', () => {
    const p = cena();
    const q = montarQuadroDeCargas(p, 'qd');
    const c2 = p.circuitosEletricos!.cir_1!;
    expect(q.linhas[1]!.comprimentoM).toBeCloseTo(comprimentoDoCircuito(p, c2).comprimentoM!, 9);
    expect(q.linhas[1]!.semCaminho).toBe(0);
    expect(q.linhas[1]!.comprimentoM!).toBeGreaterThan(q.linhas[0]!.comprimentoM!);
  });

  it('ponto que o traçado não alcança deixa o circuito sem comprimento e conta o sem caminho', () => {
    const p = cena({
      circuitos: {
        cir_1: circuito('cir_1', { nome: 'C1', pontos: [{ componenteId: 'tom2', potenciaVA: 100 }] }),
      },
    });
    const l = montarQuadroDeCargas(p, 'qd').linhas[0]!;
    expect(l.comprimentoM).toBeNull();
    expect(l.semCaminho).toBe(1);
  });

  it('circuito sem quadro entra em "Sem quadro" (quadroId null) e fica sem comprimento', () => {
    const p = cena({ circuitos: { cir_1: circuito('cir_1', { nome: 'SQ', quadroId: undefined, pontos: [{ componenteId: 'tom1', potenciaVA: 200 }] }) } });
    const q = montarQuadroDeCargas(p, null);
    expect(q.nome).toBe(NOME_SEM_QUADRO);
    expect(q.linhas.map((l) => l.nome)).toEqual(['SQ']);
    expect(q.linhas[0]!.comprimentoM).toBeNull();
    expect(q.posicoes).toBeNull();
    expect(q.posicoesLivres).toBeNull();
  });

  it('circuito com quadroId que não existe conta como "Sem quadro"', () => {
    const p = cena({ circuitos: { cir_1: circuito('cir_1', { nome: 'X', quadroId: 'nao_existe', pontos: [] }) } });
    expect(montarQuadroDeCargas(p, null).linhas.map((l) => l.nome)).toEqual(['X']);
    expect(montarQuadroDeCargas(p, 'qd').linhas).toEqual([]);
  });
});

describe('montarQuadroDeCargas: totais e posições', () => {
  it('total de VA é a soma só dos circuitos do quadro', () => {
    const p = cena({ circuitos: { ...cena().circuitosEletricos, cir_3: circuito('cir_3', { nome: 'C3', quadroId: undefined, pontos: [{ componenteId: 'tom2', potenciaVA: 999 }] }) } });
    const q = montarQuadroDeCargas(p, 'qd');
    expect(q.totalVA).toBe(730);
  });

  it('posições livres = posições do quadro − nº de circuitos', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.posicoes).toBe(6);
    expect(q.posicoesLivres).toBe(4);
  });

  it('mais circuitos que posições deixa as posições livres negativas', () => {
    const q = montarQuadroDeCargas(cena({ posicoes: 1 }), 'qd');
    expect(q.posicoesLivres).toBe(-1);
  });

  it('quadro sem circuitos: linhas vazias, total zero e todas as posições livres', () => {
    const p = cena({ circuitos: {} });
    const q = montarQuadroDeCargas(p, 'qd');
    expect(q.linhas).toEqual([]);
    expect(q.totalVA).toBe(0);
    expect(q.circuitos).toBe(0);
    expect(q.posicoesLivres).toBe(6);
  });

  it('quadro inexistente devolve uma listagem vazia e sem posições', () => {
    const q = montarQuadroDeCargas(cena(), 'nao_existe');
    expect(q.linhas).toEqual([]);
    expect(q.posicoes).toBeNull();
    expect(q.posicoesLivres).toBeNull();
  });
});

describe('montarQuadroDeCargas: alertas de listagem', () => {
  it('circuito vazio gera o alerta "circuito vazio"', () => {
    const p = cena({ circuitos: { cir_1: circuito('cir_1', { nome: 'V', pontos: [] }) } });
    expect(montarQuadroDeCargas(p, 'qd').linhas[0]!.alertas).toEqual(['circuito vazio']);
  });

  it('ponto órfão (componente apagado) é contado no alerta e fica fora da potência', () => {
    const p = cena({
      circuitos: { cir_1: circuito('cir_1', { nome: 'O', pontos: [{ componenteId: 'tom1', potenciaVA: 300 }, { componenteId: 'fantasma', potenciaVA: 500 }] }) },
    });
    const l = montarQuadroDeCargas(p, 'qd').linhas[0]!;
    expect(l.alertas).toEqual(['1 ponto(s) órfão(s)']);
    expect(l.potenciaVA).toBe(300);
    expect(l.pontos.tomadas).toBe(1);
  });

  it('ponto com 0 VA gera o alerta com a contagem', () => {
    const p = cena({ circuitos: { cir_1: circuito('cir_1', { nome: 'Z', pontos: [{ componenteId: 'tom1', potenciaVA: 0 }, { componenteId: 'int1', potenciaVA: 100, fator: 0 }] }) } });
    expect(montarQuadroDeCargas(p, 'qd').linhas[0]!.alertas).toEqual(['2 ponto(s) com 0 VA']);
  });

  it('circuito regular não tem alertas', () => {
    const q = montarQuadroDeCargas(cena(), 'qd');
    expect(q.linhas.every((l) => l.alertas.length === 0)).toBe(true);
  });
});

describe('listarOpcoesQuadroDeCargas e propriedades gerais', () => {
  it('seletor lista os quadros do projeto e não inclui "Sem quadro" quando todo circuito tem quadro', () => {
    expect(listarOpcoesQuadroDeCargas(cena())).toEqual([{ quadroId: 'qd', nome: 'QD 1A' }]);
  });

  it('seletor inclui "Sem quadro" quando há circuito sem quadro válido', () => {
    const p = cena({ circuitos: { cir_1: circuito('cir_1', { nome: 'S', quadroId: undefined, pontos: [] }) } });
    expect(listarOpcoesQuadroDeCargas(p)).toEqual([
      { quadroId: 'qd', nome: 'QD 1A' },
      { quadroId: null, nome: NOME_SEM_QUADRO },
    ]);
  });

  it('não altera o projeto de entrada', () => {
    const p = cena();
    const antes = structuredClone(p);
    montarQuadroDeCargas(p, 'qd');
    expect(p).toEqual(antes);
  });

  it('a linha não carrega campo de corrente, seção, disjuntor, queda ou demanda', () => {
    const proibidos = /corrente|secao|seção|disjuntor|queda|demanda|current|breaker|section/i;
    for (const l of montarQuadroDeCargas(cena(), 'qd').linhas) {
      expect(Object.keys(l).filter((k) => proibidos.test(k))).toEqual([]);
    }
    expect(Object.keys(montarQuadroDeCargas(cena(), 'qd')).filter((k) => proibidos.test(k))).toEqual([]);
  });
});
