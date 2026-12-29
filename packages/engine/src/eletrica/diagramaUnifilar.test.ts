import { createEmptyProject, familiaDaBiblioteca, type CircuitoEletrico, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { montarDiagramaUnifilar } from './diagramaUnifilar.ts';

/*
 * Diagrama unifilar sobre uma cena sintética: um quadro com duas tomadas e uma luminária. Sem traçado, o dimensionamento
 * devolve seção mínima e o menor disjuntor da tabela, com a situação "sem comprimento"; é o suficiente para conferir que
 * o diagrama mostra o disjuntor e a seção que já aparecem no quadro de cargas.
 */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_tomada_2p_t', 'fam_luminaria_plafon_redondo'];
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

function cena(values: Record<string, number | string | boolean> = {}): Project {
  const elementos: Component[] = [
    comp('qd', 'fam_quadro_distribuicao_eletrico', { values: { posicoes: 6, ...values } }),
    comp('tom1', 'fam_tomada_2p_t'),
    comp('lum1', 'fam_luminaria_plafon_redondo'),
  ];
  const circuitos: Record<string, CircuitoEletrico> = {
    cir_1: circuito('cir_1', {
      nome: 'C1',
      tipo: 'iluminacao',
      tensao: 220,
      cor: '#1c7ed6',
      pontos: [{ componenteId: 'lum1', potenciaVA: 30 }],
    }),
    cir_2: circuito('cir_2', {
      nome: 'C2',
      tipo: 'tomadas_uso_geral',
      notas: 'cozinha',
      pontos: [{ componenteId: 'tom1', potenciaVA: 700 }],
    }),
  };
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    elements: Object.fromEntries(elementos.map((e) => [e.id, e])),
    circuitosEletricos: circuitos,
    quadrosEletricos: { qd: { id: 'qd', nome: 'QD 1A' } },
  };
}

describe('montarDiagramaUnifilar: circuitos do quadro de cargas', () => {
  it('lista uma linha por circuito, na ordem do quadro de cargas', () => {
    const d = montarDiagramaUnifilar(cena(), 'qd');
    expect(d.quadroId).toBe('qd');
    expect(d.nome).toBe('QD 1A');
    expect(d.circuitos.map((c) => c.nome)).toEqual(['C1', 'C2']);
    expect(d.totalVA).toBe(730);
    expect(d.posicoes).toBe(6);
  });

  it('traz nome, tipo, tensão, potência e cor do circuito', () => {
    const d = montarDiagramaUnifilar(cena(), 'qd');
    expect(d.circuitos[0]).toMatchObject({ nome: 'C1', tipo: 'iluminacao', tensaoV: 220, potenciaVA: 30, cor: '#1c7ed6' });
    expect(d.circuitos[1]).toMatchObject({ nome: 'C2', tipo: 'tomadas_uso_geral', tensaoV: 127, potenciaVA: 700, notas: 'cozinha' });
  });

  it('usa a seção e o disjuntor finais do dimensionamento básico', () => {
    const d = montarDiagramaUnifilar(cena(), 'qd');
    expect(d.circuitos[0]).toMatchObject({ secaoMm2: 1.5, disjuntorA: 6, quedaPct: null, situacao: 'sem_comprimento' });
    expect(d.circuitos[1]).toMatchObject({ secaoMm2: 2.5, disjuntorA: 6, quedaPct: null, situacao: 'sem_comprimento' });
  });

  it('a escolha manual do projetista vence a sugestão', () => {
    const p = cena();
    p.dimensionamentoEletrico = { escolhas: { cir_2: { secaoMm2: 4, disjuntorA: 16 } } };
    expect(montarDiagramaUnifilar(p, 'qd').circuitos[1]).toMatchObject({ secaoMm2: 4, disjuntorA: 16 });
  });

  it('tensões sem repetição, na ordem do quadro', () => {
    const p = cena();
    p.circuitosEletricos = {
      ...p.circuitosEletricos,
      cir_3: circuito('cir_3', { nome: 'C3', tensao: 220, pontos: [] }),
    };
    expect(montarDiagramaUnifilar(p, 'qd').alimentacao.tensoesV).toEqual([220, 127]);
  });
});

describe('montarDiagramaUnifilar: alimentação, DR e DPS', () => {
  it('sem montagem nem declaração não inventa peça: mostra o calculado só como sugestão, sem DR nem DPS', () => {
    // 700 VA em 127 V na fase mais carregada = 5,51 A → o geral mínimo (40 A, o mesmo da montagem), marcado como sugestão.
    const a = montarDiagramaUnifilar(cena(), 'qd').alimentacao;
    expect(a.disjuntorGeralA).toBe(40);
    expect(a.disjuntorGeralSugerido).toBe(true);
    expect(a.dr).toBe(false);
    expect(a.dps).toBe(false);
    expect(a.avisos).toEqual([]);
  });

  it('lê disjuntor geral, DR e DPS declarados na instância do quadro', () => {
    const a = montarDiagramaUnifilar(cena({ disjuntorGeral: 40, dr: true, dps: true }), 'qd').alimentacao;
    expect(a.disjuntorGeralA).toBe(40);
    expect(a.dr).toBe(true);
    expect(a.dps).toBe(true);
  });

  it('aceita o nome alternativo "geral" para o disjuntor geral', () => {
    expect(montarDiagramaUnifilar(cena({ geral: 63 }), 'qd').alimentacao.disjuntorGeralA).toBe(63);
  });
});

describe('montarDiagramaUnifilar: quadro virtual e ausências', () => {
  it('quadro virtual "Sem quadro": nome próprio, sem posições, circuitos sem quadro', () => {
    const p = cena();
    p.circuitosEletricos = { cir_1: circuito('cir_1', { nome: 'S', quadroId: undefined, pontos: [{ componenteId: 'tom1', potenciaVA: 100 }] }) };
    const d = montarDiagramaUnifilar(p, null);
    expect(d.quadroId).toBeNull();
    expect(d.nome).toBe('Sem quadro');
    expect(d.posicoes).toBeNull();
    expect(d.circuitos.map((c) => c.nome)).toEqual(['S']);
  });

  it('quadro sem circuitos devolve lista vazia e total zero', () => {
    const p = cena();
    p.circuitosEletricos = {};
    const d = montarDiagramaUnifilar(p, 'qd');
    expect(d.circuitos).toEqual([]);
    expect(d.totalVA).toBe(0);
    expect(d.alimentacao.tensoesV).toEqual([]);
  });

  it('quadro inexistente não lança: devolve a listagem vazia do quadro de cargas', () => {
    const d = montarDiagramaUnifilar(cena(), 'nao_existe');
    expect(d.nome).toBe('Quadro inexistente');
    expect(d.circuitos).toEqual([]);
  });

  it('não altera o projeto de entrada', () => {
    const p = cena({ dr: true });
    const antes = structuredClone(p);
    montarDiagramaUnifilar(p, 'qd');
    expect(p).toEqual(antes);
  });
});

describe('montarDiagramaUnifilar: corrente, sensibilidade, grandeza e bitola da alimentação', () => {
  it('lê os dados dos módulos e sugere a bitola da alimentação pela mesma tabela da montagem', () => {
    const p = cena();
    (p.elements.qd as Component).modulos = [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
      { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, curva: 'C', ligado: true },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, capacidadeInterrupcaoKa: 20 },
    ];
    expect(montarDiagramaUnifilar(p, 'qd').alimentacao).toMatchObject({
      disjuntorGeralA: 63,
      dr: true,
      drCorrenteA: 40,
      drSensibilidadeMa: 30,
      dps: true,
      dpsCorrenteA: 20,
      dpsCapacidadeInterrupcaoKa: 20,
      secaoMm2: 25,
    });
  });

  it('sem montagem nem bitola declarada não inventa seção; com geral declarado usa a seção sugerida', () => {
    expect(montarDiagramaUnifilar(cena(), 'qd').alimentacao.secaoMm2).toBeNull();
    const p = cena({ disjuntorGeral: 40, dr: true, dps: true });
    expect(montarDiagramaUnifilar(p, 'qd').alimentacao).toMatchObject({ secaoMm2: 10, drSensibilidadeMa: 30 });
  });
});

