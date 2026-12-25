import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  isGeneric,
  ProjectStore,
  type Component,
  type Generic,
  type Project,
} from '@hestia/model';
import { aplicarFamiliaAosGenericos, reconhecer } from './reconhecerEletrica.ts';
import { reconhecerLigacoesEletricas } from './reconhecerEletricaLigacoes.ts';
import { importIfc, type Ctx } from './mapping.ts';
import { ifcBoxes, ref, type TestBox } from './ifcTestKit.ts';
import type { IfcFile } from './ifc.ts';
import type { Limites3D, SegmentoReta } from './reconhecerEletricaGeometria.ts';
import type { EletricoReconhecido } from './reconhecerEletricaDados.ts';

const PISO_LONGE = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };

/** Pset de teste ligado ao produto `id` (produto em ref(id)). */
function propriedades(id: number, base: number, itens: Array<[string, string | number]>): string[] {
  const pset = base + itens.length;
  const rel = pset + 1;
  const linhas = itens.map(([nome, valor], i) => {
    const v = typeof valor === 'number' ? `IFCREAL(${valor})` : `IFCLABEL('${valor.replace(/'/g, "''")}')`;
    return `#${base + i}=IFCPROPERTYSINGLEVALUE('${nome.replace(/'/g, "''")}',$ ,${v},$);`;
  });
  return [
    ...linhas,
    `#${pset}=IFCPROPERTYSET('PS${base}',$,'Pset_Teste',$,(${itens.map((_, i) => `#${base + i}`).join(',')}));`,
    `#${rel}=IFCRELDEFINESBYPROPERTIES('RD${base}',$,$,$,(${ref(id)}),#${pset});`,
  ];
}

const desc = (texto: string): [string, string][] => [['Descrição', texto]];

function caixa(id: number, type: string, name: string, x: number, y: number, z: number, dx: number, dy: number, dz: number, angle?: number): TestBox {
  return { id, type, name, x, y, z, dx, dy, dz, ...(angle !== undefined ? { angle } : {}) };
}

function eletroduto(id: number, x: number, y: number, z: number, altura = 1): TestBox {
  return caixa(id, 'IFCCABLECARRIERSEGMENT', `Eletroduto ${id}`, x, y, z, 0.04, 0.04, altura);
}

function luz(id: number, x: number, y: number, z: number): TestBox {
  return caixa(id, 'IFCLIGHTFIXTURE', `Luz ${id}`, x, y, z, 0.1, 0.1, 0.08);
}

function componentesPorFamilia(p: Project, familia: string): Component[] {
  return Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.familyId === familia)
    .sort((a, b) => a.order - b.order);
}

function descricaoLuz(id: number, base: number, texto = 'Ponto de luz 15W', extra: Array<[string, string | number]> = []): string[] {
  return propriedades(id, base, [...desc(texto), ...extra]);
}

describe('ponto de luz no reconhecimento', () => {
  it('ponto de luz em português, inglês e espanhol vira a família de ponto de luz de teto com certeza', () => {
    for (const texto of ['Ponto de luz 15W', 'Ponto genérico de luz 15W', 'Light point 15W', 'Punto de luz 15W']) {
      const r = reconhecer('IFCLIGHTFIXTURE', undefined, [texto], undefined, undefined);
      expect(r, texto).toMatchObject({ familyId: 'fam_luminaria_ponto_luz_teto', typeId: 'dn20', confianca: 'certa' });
    }
    const claro = reconhecer('IFCLIGHTFIXTURE', undefined, ['Lâmpada sem pista 15W'], undefined, undefined);
    expect(claro).toMatchObject({ familyId: 'fam_luz_plafon', confianca: 'duvida' });
  });

  it('ponto de luz na parede não vira ponto de luz de teto quando não há família de parede', () => {
    const r = reconhecer('IFCLIGHTFIXTURE', undefined, ['Ponto de luz na parede 15W'], undefined, undefined);
    expect(r.familyId).not.toBe('fam_luminaria_ponto_luz_teto');
    expect(r.confianca).toBe('duvida');
  });

  it('luminária ponto de luz importada guarda as propriedades originais', () => {
    const extra = descricaoLuz(1, 1000, 'Ponto de luz 15W', [['Potência', '15W'], ['Circuito', 'Circuito_1']]);
    const texto = ifcBoxes([PISO_LONGE, luz(1, 4, 2, 2.5)], extra);
    const { project, report } = importIfc(texto);
    const comp = Object.values(project.elements).find(isComponent)!;
    expect(comp.familyId).toBe('fam_luminaria_ponto_luz_teto');
    expect(report.reconhecimento?.[0]).toMatchObject({ familyId: 'fam_luminaria_ponto_luz_teto', confianca: 'certa' });
    expect(comp.ifcProperties?.some((p) => p.name === 'Descrição')).toBe(true);
    expect(comp.ifcProperties?.some((p) => p.name === 'Potência' && p.value === '15W')).toBe(true);
  });
});

describe('ligações de eletrodutos', () => {
  it('une pontas coincidentes de dois eletrodutos e deixa as demais soltas', () => {
    const texto = ifcBoxes([
      PISO_LONGE,
      eletroduto(1, 1, 1, 0, 1),
      eletroduto(2, 1, 1, 1, 1),
    ]);
    const { project, report } = importIfc(texto);
    expect(report.ligacoesFeitas).toBe(1);
    expect(report.ligacoesAmbiguas).toBe(0);
    expect(report.ligacoesSoltas).toBe(2);
    const todos = componentesPorFamilia(project, 'fam_eletroduto_rigido');
    const primeira = todos[0]!;
    const segunda = todos[1]!;
    const conexao = Object.values(primeira.ligacoes ?? {});
    expect(conexao).toHaveLength(1);
    expect(conexao[0]?.componenteId).toBe(segunda.id);
    const volta = segunda.ligacoes?.[conexao[0]!.ligacaoId];
    expect(volta?.componenteId).toBe(primeira.id);
    expect(project.sistemasMep?.[conexao[0]!.sistemaId ?? '']?.dominio).toBe('eletroduto');
  });

  it('liga a ponta do eletroduto à tomada quando a folga cabe na tolerância e não liga fora dela', () => {
    const dentro = ifcBoxes([
      PISO_LONGE,
      eletroduto(1, 4.03, 2.03, 1.49, 1.0),
      caixa(2, 'IFCJUNCTIONBOX', 'Tomada', 4, 2, 2.5, 0.1, 0.1, 0.08),
    ], propriedades(2, 1500, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')));
    const rDentro = importIfc(dentro);
    expect(rDentro.report.ligacoesFeitas).toBe(1);
    expect(rDentro.report.ligacoesAmbiguas).toBe(0);
    expect(rDentro.report.ligacoesSoltas).toBe(1);
    const tomada = componentesPorFamilia(rDentro.project, 'fam_tomada_2p_t')[0]!;
    expect(Object.keys(tomada.ligacoes ?? {}).length).toBeGreaterThan(0);

    const fora = ifcBoxes([
      PISO_LONGE,
      eletroduto(1, 4.03, 2.03, 1.46, 1.0),
      caixa(2, 'IFCJUNCTIONBOX', 'Tomada', 4, 2, 2.5, 0.1, 0.1, 0.08),
    ], propriedades(2, 1700, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')));
    const rFora = importIfc(fora);
    expect(rFora.report.ligacoesFeitas).toBe(0);
    expect(rFora.report.ligacoesSoltas).toBe(2);
    const tomadaFora = componentesPorFamilia(rFora.project, 'fam_tomada_2p_t')[0]!;
    expect(tomadaFora.ligacoes).toBeUndefined();
  });

  it('mais de um candidato na mesma ponta: não liga e conta como ambígua', () => {
    const texto = ifcBoxes([
      PISO_LONGE,
      eletroduto(1, 4.03, 2.03, 1.49, 1.0),
      caixa(2, 'IFCJUNCTIONBOX', 'Tomada A', 4, 2, 2.5, 0.1, 0.1, 0.08),
      caixa(3, 'IFCJUNCTIONBOX', 'Tomada B', 4, 2, 2.5, 0.1, 0.1, 0.08),
    ], [
      ...propriedades(2, 1900, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
      ...propriedades(3, 2100, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
    ]);
    const { project, report } = importIfc(texto);
    expect(report.ligacoesFeitas).toBe(0);
    expect(report.ligacoesAmbiguas).toBe(1);
    expect(report.ligacoesSoltas).toBe(1);
    const e = componentesPorFamilia(project, 'fam_eletroduto_rigido')[0]!;
    expect(e.ligacoes).toBeUndefined();
    for (const t of [...componentesPorFamilia(project, 'fam_tomada_2p_t')]) expect(t.ligacoes).toBeUndefined();
  });

  it('IfcRelConnectsPorts vence a geometria: liga as portas nomeadas e tira a porta da disputa geométrica', () => {
    const extra = [
      '#5000=IFCCARTESIANPOINT((0.,0.,0.));',
      "#5001=IFCDISTRIBUTIONPORT('P000000000000000000001',$ ,'a',$,$,$,$,$);",
      "#5002=IFCDISTRIBUTIONPORT('P000000000000000000002',$ ,'b',$,$,$,$,$);",
      "#5003=IFCDISTRIBUTIONPORT('P000000000000000000003',$ ,'a',$,$,$,$,$);",
      "#5010=IFCRELCONNECTSPORTTOELEMENT('R000000000000000000001',$,$,$,#5001,#1050);",
      "#5011=IFCRELCONNECTSPORTTOELEMENT('R000000000000000000002',$,$,$,#5002,#1030);",
      "#5012=IFCRELCONNECTSPORTTOELEMENT('R000000000000000000003',$,$,$,#5003,#1070);",
      "#5020=IFCRELCONNECTSPORTS('C000000000000000000001',$,$,$,#5002,#5003,$);",
    ];
    // id1 e id2 coincidem no z=1; id3 está longe. A porta b do id1 liga explicitamente à porta a do id3.
    const texto = ifcBoxes([
      PISO_LONGE,
      eletroduto(1, 1, 1, 0, 1),
      eletroduto(2, 1, 1, 1, 1),
      eletroduto(3, 10, 10, 0, 1),
    ], extra);
    const { project, report } = importIfc(texto);
    expect(report.ligacoesFeitas).toBe(1);
    const condutos = componentesPorFamilia(project, 'fam_eletroduto_rigido');
    const c1 = condutos[0]!, c2 = condutos[1]!, c3 = condutos[2]!;
    expect(c1.ligacoes?.b).toMatchObject({ componenteId: c3.id, ligacaoId: 'a' });
    expect(c3.ligacoes?.a).toMatchObject({ componenteId: c1.id, ligacaoId: 'b' });
    expect(c1.ligacoes && Object.values(c1.ligacoes).some((x) => x.componenteId === c2.id)).toBeFalsy();
    expect(c2.ligacoes).toBeUndefined();
    expect(report.ligacoesSoltas).toBe(4);
  });
});

describe('circuitos, comandos e quadros', () => {
  it('dois quadros com o mesmo número de circuito geram circuitos diferentes, com pontos, tipo e tensão informada', () => {
    const extra = [
      ...propriedades(1, 3000, desc('Quadro de distribuição - embutir a 1,50m do piso')),
      ...propriedades(2, 3100, desc('Quadro de distribuição - embutir a 1,50m do piso')),
      ...descricaoLuz(3, 3200, 'Ponto de luz 15W', [
        ['Circuito_1', '1 - ILUMINAÇÃO'],
        ['Quadro_1', 'QD1'],
        ['Potência (W)', 15],
      ]),
      ...descricaoLuz(4, 3300, 'Ponto de luz 15W', [
        ['Circuito_1', '1 - ILUMINAÇÃO'],
        ['Quadro_1', 'QD2'],
        ['Tensão_1', 220],
        ['Potência (W)', 10],
      ]),
    ];
    const texto = ifcBoxes([
      PISO_LONGE,
      caixa(1, 'IFCELECTRICDISTRIBUTIONBOARD', 'QD1', 0, 1, 1.3, 0.3, 0.1, 0.4),
      caixa(2, 'IFCELECTRICDISTRIBUTIONBOARD', 'QD2', 3, 1, 1.3, 0.3, 0.1, 0.4),
      luz(3, 5, 2, 2.5),
      luz(4, 6, 2, 2.5),
    ], extra);
    const { project, report } = importIfc(texto);
    expect(report.circuitosCriados).toBe(2);
    const circuitos = Object.values(project.circuitosEletricos ?? {});
    expect(circuitos).toHaveLength(2);
    expect(new Set(circuitos.map((c) => c.id)).size).toBe(2);
    const quadros = project.quadrosEletricos ?? {};
    const qd1 = Object.values(quadros).find((q) => q.nome === 'QD1')!.id;
    const qd2 = Object.values(quadros).find((q) => q.nome === 'QD2')!.id;
    expect(qd1).toBeTruthy();
    expect(qd2).toBeTruthy();
    expect(new Set(circuitos.map((c) => c.quadroId))).toEqual(new Set([qd1, qd2]));
    const [luz1, luz2] = componentesPorFamilia(project, 'fam_luminaria_ponto_luz_teto');
    const c1 = circuitos.find((c) => c.quadroId === qd1)!;
    const c2 = circuitos.find((c) => c.quadroId === qd2)!;
    expect(c1.tipo).toBe('iluminacao');
    expect(c1.tensao).toBe(127);
    expect(c1.nome).toBe('1 - ILUMINAÇÃO');
    expect(c1.pontos.map((x) => x.componenteId)).toEqual([luz1!.id]);
    expect(c1.pontos[0]?.potenciaVA).toBe(15);
    expect(c2.tipo).toBe('iluminacao');
    expect(c2.tensao).toBe(220);
    expect(c2.nome).not.toBe(c1.nome);
    expect(c2.pontos.map((x) => x.componenteId)).toEqual([luz2!.id]);
    expect(c2.pontos[0]?.potenciaVA).toBe(10);
  });

  it('circuito sem quadro identificável fica sem quadro e gera aviso', () => {
    const texto = ifcBoxes([
      PISO_LONGE,
      luz(1, 4, 2, 2.5),
    ], descricaoLuz(1, 3500, 'Ponto de luz 15W', [['Circuito_1', '1 - ILUMINAÇÃO'], ['Quadro_1', 'QD9']]));
    const { project, report } = importIfc(texto);
    expect(report.circuitosCriados).toBe(1);
    const circ = Object.values(project.circuitosEletricos ?? {})[0]!;
    expect(circ.quadroId).toBeUndefined();
    expect(report.warnings.some((w) => w.includes('sem quadro'))).toBe(true);
  });

  it('lê IfcDistributionCircuit com membros, quadro, tipo e tensão do pset', () => {
    const extra = [
      ...propriedades(1, 3600, desc('Quadro de distribuição - embutir a 1,50m do piso')),
      ...descricaoLuz(2, 3620, 'Ponto de luz 15W'),
      "#6000=IFCDISTRIBUTIONCIRCUIT('CIR00000000000000000001',$,'C1','Iluminação','QD1',$,'ELECTRICAL');",
      "#6001=IFCRELASSIGNSTOGROUP('REL00000000000000000001',$,$,$,(#1050),$,#6000);",
      "#6010=IFCPROPERTYSINGLEVALUE('Tensao',$ ,IFCREAL(220.),$);",
      "#6011=IFCPROPERTYSET('PS6000',$,'Pset_Hestia_Circuito',$,(#6010));",
      "#6012=IFCRELDEFINESBYPROPERTIES('RD6000',$,$,$,(#6000),#6011);",
    ];
    const texto = ifcBoxes([
      PISO_LONGE,
      caixa(1, 'IFCELECTRICDISTRIBUTIONBOARD', 'QD1', 0, 1, 1.3, 0.3, 0.1, 0.4),
      luz(2, 5, 2, 2.5),
    ], extra);
    const { project, report } = importIfc(texto);
    expect(report.circuitosCriados).toBe(1);
    const circuito = Object.values(project.circuitosEletricos ?? {})[0]!;
    expect(circuito).toMatchObject({ nome: 'C1', tipo: 'iluminacao', tensao: 220 });
    const qd1 = Object.values(project.quadrosEletricos ?? {}).find((q) => q.nome === 'QD1')!.id;
    expect(circuito.quadroId).toBe(qd1);
    const luzComp = componentesPorFamilia(project, 'fam_luminaria_ponto_luz_teto')[0]!;
    expect(circuito.pontos.map((p) => p.componenteId)).toEqual([luzComp.id]);
  });

  it('comando a liga o primeiro interruptor à primeira luminária e o comando b aos segundos', () => {
    const extra = [
      ...propriedades(1, 3700, desc('Interruptor simples 1 tecla - 1,20m do piso')),
      ...propriedades(2, 3750, desc('Interruptor simples 1 tecla - 1,20m do piso')),
      ...descricaoLuz(3, 3800, 'Ponto de luz 15W', [['Circuito_1', '1 - ILUMINAÇÃO'], ['Comando_1', 'a'], ['Quadro_1', 'QD1']]),
      ...descricaoLuz(4, 3850, 'Ponto de luz 15W', [['Circuito_1', '1 - ILUMINAÇÃO'], ['Comando_1', 'b'], ['Quadro_1', 'QD1']]),
    ];
    const texto = ifcBoxes([
      PISO_LONGE,
      caixa(1, 'IFCJUNCTIONBOX', 'Interruptor A', 1, 1, 1.1, 0.08, 0.05, 0.08),
      caixa(2, 'IFCJUNCTIONBOX', 'Interruptor B', 2, 1, 1.1, 0.08, 0.05, 0.08),
      luz(3, 5, 2, 2.5),
      luz(4, 6, 2, 2.5),
    ], [
      ...extra,
      ...propriedades(1, 3900, [['Circuito_1', '1 - ILUMINAÇÃO'], ['Comando_1', 'a'], ['Quadro_1', 'QD1']]),
      ...propriedades(2, 3950, [['Circuito_1', '1 - ILUMINAÇÃO'], ['Comando_1', 'b'], ['Quadro_1', 'QD1']]),
    ]);
    const { project, report } = importIfc(texto);
    expect(report.circuitosCriados).toBe(1);
    const interruptores = componentesPorFamilia(project, 'fam_interruptor_simples');
    const luzes = componentesPorFamilia(project, 'fam_luminaria_ponto_luz_teto');
    expect(interruptores).toHaveLength(2);
    expect(luzes).toHaveLength(2);
    const comandos = Object.values(project.comandosEletricos ?? {});
    expect(comandos).toHaveLength(2);
    const cmdA = comandos.find((c) => c.interruptorId === interruptores[0]!.id)!;
    const cmdB = comandos.find((c) => c.interruptorId === interruptores[1]!.id)!;
    expect(cmdA.luminariaIds).toEqual([luzes[0]!.id]);
    expect(cmdB.luminariaIds).toEqual([luzes[1]!.id]);
    expect(cmdA.tipo).toBe('simples');
    expect(cmdB.tipo).toBe('simples');
  });

  it('cria módulos unipolar, bipolar, tripolar, DR e DPS das propriedades e liga ao circuito quando informado', () => {
    const extra = [
      ...propriedades(1, 4100, [
        ...desc('Quadro de distribuição - embutir a 1,50m do piso'),
        ['Dispositivo de Proteção - Disjuntor Unipolar Termomagnético - Curva C - 10 A - 3 kA', 2],
        ['Dispositivo de Proteção - Disjuntor Bipolar Termomagnético - Curva B - 20 A - 3 kA', 1],
        ['Dispositivo de Proteção - Disjuntor Tripolar Termomagnético - Curva D - 32 A - 5 kA', 1],
        ['Dispositivo de Proteção - Interruptor tetrapolar DR - 3 fases/neutro - In 30mA - 40 A', 1],
        ['Dispositivo de Proteção - Dispositivo de proteção contra surto - 3P - 20 A', 1],
        ['Disjuntor_1', 'Disjuntor unipolar 10 A Curva C'],
        ['Circuito_1', '1 - ILUMINAÇÃO'],
      ]),
      ...descricaoLuz(2, 4200, 'Ponto de luz 15W', [['Circuito_1', '1 - ILUMINAÇÃO'], ['Quadro_1', 'QD1']]),
    ];
    const texto = ifcBoxes([
      PISO_LONGE,
      caixa(1, 'IFCELECTRICDISTRIBUTIONBOARD', 'QD1', 0, 1, 1.3, 0.3, 0.1, 0.4),
      luz(2, 5, 2, 2.5),
    ], extra);
    const { project, report } = importIfc(texto);
    expect(report.modulosCriados).toBe(7);
    const quadro = componentesPorFamilia(project, 'fam_quadro_distribuicao_eletrico')[0]!;
    const modulos = quadro.modulos ?? [];
    expect(modulos).toHaveLength(7);
    const unipolares = modulos.filter((m) => m.tipo === '1P');
    expect(unipolares).toHaveLength(3);
    expect(unipolares.every((m) => m.polos === 1 && m.corrente === 10 && m.curva === 'C')).toBe(true);
    expect(modulos.find((m) => m.tipo === '2P')).toMatchObject({ polos: 2, corrente: 20, curva: 'B' });
    expect(modulos.find((m) => m.tipo === '3P')).toMatchObject({ polos: 3, corrente: 32, curva: 'D' });
    const dr = modulos.find((m) => m.tipo === 'DR4P');
    expect(dr).toMatchObject({ polos: 4, corrente: 40 });
    const dps = modulos.find((m) => m.tipo === 'DPS');
    expect(dps).toMatchObject({ polos: 3, corrente: 20 });
    const circuitos = Object.values(project.circuitosEletricos ?? {});
    expect(circuitos).toHaveLength(1);
    const ligados = modulos.filter((m) => m.circuitoId === circuitos[0]!.id);
    expect(ligados).toHaveLength(1);
    expect(ligados[0]).toMatchObject({ tipo: '1P', corrente: 10, curva: 'C' });
  });
});

describe('cabos por trecho e desfazer', () => {
  it('cabo fica em ifcProperties com seção, cor e quantidade sem recalcular bitola', () => {
    const extra = propriedades(1, 4500, [
      ...desc('Cabo de cobre 2,5 mm²'),
      ['Seção (mm²)', 2.5],
      ['Cor', 'Azul'],
      ['Quantidade', 3],
    ]);
    const texto = ifcBoxes([
      PISO_LONGE,
      caixa(1, 'IFCCABLESEGMENT', 'Cabo 1', 1, 1, 0.2, 0.01, 0.01, 1),
    ], extra);
    const { project } = importIfc(texto);
    const generico = Object.values(project.elements).find(isGeneric) as Generic | undefined;
    expect(generico?.sourceClass).toBe('IFCCABLESEGMENT');
    const props = generico?.ifcProperties ?? [];
    expect(props.find((p) => p.name === 'Seção (mm²)')?.value).toBe(2.5);
    expect(props.find((p) => p.name === 'Cor')?.value).toBe('Azul');
    expect(props.find((p) => p.name === 'Quantidade')?.value).toBe(3);
  });

  it('trocar a família de um genérico é um passo de desfazer e preserva circuitos e ligações', () => {
    const extra = [
      ...propriedades(1, 4700, desc('Caixa estranha sem regra')),
      ...descricaoLuz(2, 4800, 'Ponto de luz 15W', [['Circuito_1', '1 - ILUMINAÇÃO']]),
      ...propriedades(3, 4900, desc('Eletroduto de PVC rígido')),
    ];
    const texto = ifcBoxes([
      PISO_LONGE,
      caixa(1, 'IFCJUNCTIONBOX', 'Sem regra', 2, 3, 0.26, 0.08, 0.05, 0.08),
      luz(2, 5, 2, 2.5),
      eletroduto(3, 5, 2, 1.5, 1),
    ], extra);
    const { project } = importIfc(texto);
    const generico = Object.values(project.elements).find(isGeneric)!;
    expect(Object.keys(project.circuitosEletricos ?? {})).toHaveLength(1);
    const store = new ProjectStore(project);
    const antes = structuredClone(store.project);
    store.exec(aplicarFamiliaAosGenericos(store.project, [generico.id], 'fam_caixa_4x2', 'dn20'));
    expect(isComponent(store.project.elements[generico.id])).toBe(true);
    expect(store.canUndo).toBe(true);
    store.undo();
    expect(store.project.elements[generico.id]?.kind).toBe('generic');
    expect(store.project.circuitosEletricos).toEqual(antes.circuitosEletricos);
    expect(store.project.sistemasMep).toEqual(antes.sistemasMep);
    expect(store.canUndo).toBe(false);
  });
});

describe('desempenho das ligações', () => {
  it('seis mil trechos são ligados em menos de 1 segundo com índice espacial', () => {
    const p = createEmptyProject('desempenho ligacoes');
    const familia = familiaDaBiblioteca('fam_eletroduto_rigido')!;
    p.componentFamilies = { [familia.id]: structuredClone(familia) };
    const reconhecidos: EletricoReconhecido[] = [];
    let i = 0;
    for (let col = 0; col < 3000; col++) {
      const x = (col % 60) * 2;
      const y = Math.floor(col / 60) * 2;
      for (let k = 0; k < 2; k++) {
        i++;
        const id = `e_${i}`;
        p.elements[id] = {
          id,
          kind: 'component',
          familyId: familia.id,
          typeId: 'dn20',
          levelId: p.levels[0]!.id,
          order: i,
          x,
          y,
          z: k,
          rotation: 0,
          mirrored: false,
          mark: '',
          values: { L: 1000 },
        };
        const segmento: SegmentoReta = {
          a: { x, y, z: k },
          b: { x, y, z: k + 1 },
          diametro: 0.025,
          comprimento: 1,
        };
        reconhecidos.push({
          entidadeId: i,
          componenteId: id,
          classe: 'IFCCABLECARRIERSEGMENT',
          conduto: true,
          limites: null as Limites3D | null,
          segmento,
          props: [],
          nomeIfc: id,
        });
      }
    }
    const ctx = {
      p,
      f: { byType: () => [] } as unknown as IfcFile,
      levels: p.levels,
      lang: 'pt',
      warn: () => {},
    } as unknown as Ctx;
    const t0 = Date.now();
    const r = reconhecerLigacoesEletricas(ctx, reconhecidos);
    const ms = Date.now() - t0;
    expect(r.feitas).toBe(3000);
    expect(r.soltas).toBe(6000);
    expect(r.ambiguas).toBe(0);
    expect(ms).toBeLessThan(1000);
  });
});
