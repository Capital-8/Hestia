import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, isGeneric, ProjectStore, type Component } from '@hestia/model';
import { caixaDoComponente, resolverComponente } from '@hestia/engine';
import { exportIfc } from '../ifc/ifcExport.ts';
import type { IfcGeometry } from '../ifc/ifcTypes.ts';
import { importIfc } from './mapping.ts';
import { ifcBoxes, meshProduct } from './ifcTestKit.ts';
import { aplicarFamiliaAosGenericos, reconhecer, type ResultadoReconhecimento } from './reconhecerEletrica.ts';

const VAZIO: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

/** Propriedade de texto ligada ao produto `id` (o produto fica em #1000+id*20+10 no kit de teste). */
function descricao(id: number, base: number, texto: string): string[] {
  const produto = 1000 + id * 20 + 10;
  return [
    `#${base}=IFCPROPERTYSINGLEVALUE('Descrição',$,IFCLABEL('${texto}'),$);`,
    `#${base + 1}=IFCPROPERTYSET('PS${base}',$, 'Pset_Teste',$,(#${base}));`,
    `#${base + 2}=IFCRELDEFINESBYPROPERTIES('RD${base}',$, $, $, (#${produto}), #${base + 1});`,
  ];
}

/** Laje distante no piso para fixar o nível em 0 (sem parede perto, para o ponto ficar livre). */
const PISO_LONGE = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };

function centroDoComponente(p: ReturnType<typeof importIfc>['project'], c: Component): [number, number, number] {
  const caixa = caixaDoComponente(p, c, resolverComponente(p, c));
  if (!caixa) throw new Error('componente sem caixa');
  return [(caixa.min[0] + caixa.max[0]) / 2, (caixa.min[1] + caixa.max[1]) / 2, (caixa.min[2] + caixa.max[2]) / 2];
}

describe('reconhecer — tabela de regras elétricas', () => {
  const casos: Array<[string, string, string, string, 'certa' | 'duvida']> = [
    ['IFCJUNCTIONBOX', 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso', 'fam_tomada_2p_t', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Tomada hexagonal - 2P+T 20 A a 2,20m do piso', 'fam_tomada_especifica', 'ar_condicionado', 'certa'],
    ['IFCJUNCTIONBOX', '2 Tomadas hexagonais - 2P+T 20 A a 0,30m do piso', 'fam_tomada_dupla_4x2', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', '3 Tomadas hexagonais - 2P+T 20 A a 0,30m do piso', 'fam_tomada_tripla_4x2', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Tomada hexagonal - 2P+T 10 A no piso', 'fam_tomada_piso', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Interruptor simples 1 tecla - 1,20m do piso', 'fam_interruptor_simples', 'simples', 'certa'],
    ['IFCJUNCTIONBOX', 'Interruptor simples 2 teclas - 1,20m do piso', 'fam_interruptor_simples', 'duplo', 'certa'],
    ['IFCJUNCTIONBOX', 'Interruptor simples 3 teclas - 1,20m do piso', 'fam_interruptor_simples', 'triplo', 'certa'],
    ['IFCJUNCTIONBOX', 'Interruptor paralelo 2 teclas - 1,20m do piso', 'fam_interruptor_paralelo', 'paralelo', 'certa'],
    ['IFCJUNCTIONBOX', 'Interruptor intermediário 1 tecla - 1,20m do piso', 'fam_interruptor_paralelo', 'intermediario', 'certa'],
    ['IFCJUNCTIONBOX', 'Interruptor simples e Tomada hexagonal a 1,20m do piso', 'fam_interruptor_tomada', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Sensor de presença a 2,20m do piso', 'fam_sensor_presenca', 'padrao', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa de passagem de embutir no piso', 'fam_caixa_passagem_piso', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa de passagem de embutir no teto', 'fam_caixa_passagem', 'dn25', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa 4x2 de embutir', 'fam_caixa_4x2', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa 4x4 de embutir', 'fam_caixa_4x4', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa octogonal de embutir', 'fam_caixa_octogonal', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa de telefone', 'fam_caixa_telefone', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Tomada RJ45 a 0,30m do piso', 'fam_ponto_dados', 'padrao', 'certa'],
    ['IFCJUNCTIONBOX', 'Tomada RJ45 a 2,20m do piso', 'fam_ponto_dados', 'alto', 'certa'],
    ['IFCJUNCTIONBOX', 'Tomada telefone RJ11 a 1,20m do piso', 'fam_ponto_telefone', 'padrao', 'certa'],
    ['IFCJUNCTIONBOX', 'Ponto de TV a 0,30m do piso', 'fam_ponto_tv', 'padrao', 'certa'],
    ['IFCJUNCTIONBOX', 'Cigarra a 2,20m do piso', 'fam_cigarra', 'dn20', 'certa'],
    ['IFCELECTRICDISTRIBUTIONBOARD', 'Quadro de distribuição - embutir a 1,50m do piso', 'fam_quadro_distribuicao_eletrico', 'dn20', 'certa'],
    ['IFCELECTRICDISTRIBUTIONBOARD', 'Caixa de medição embutir a 1,60m do piso', 'fam_caixa_medicao', 'mono', 'certa'],
    ['IFCELECTRICDISTRIBUTIONBOARD', 'Caixa de medição trifásica', 'fam_caixa_medicao', 'tri', 'certa'],
    ['IFCPROTECTIVEDEVICE', 'Haste de aterramento cobreada - 3/4" x 2,40m', 'fam_haste_aterramento', 'padrao', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa de inspeção de aterramento', 'fam_caixa_inspecao_aterramento', 'padrao', 'certa'],
    ['IFCCABLECARRIERSEGMENT', 'Eletroduto PVC rígido', 'fam_eletroduto_rigido', 'dn20', 'certa'],
    ['IFCCABLECARRIERSEGMENT', 'Eletroduto PVC flexível', 'fam_eletroduto_corrugado_amarelo', 'dn20', 'certa'],
    ['IFCCABLECARRIERSEGMENT', 'Eletroduto corrugado reforçado', 'fam_eletroduto_corrugado_reforcado', 'dn20', 'certa'],
    ['IFCCABLECARRIERSEGMENT', 'Leito de cabos reto', 'fam_leito_cabos_reta', 'c100x50', 'certa'],
    ['IFCCABLECARRIERSEGMENT', 'Eletrocalha reta', 'fam_eletrocalha_reta', 'l100', 'certa'],
    ['IFCLIGHTFIXTURE', 'Spot de embutir', 'fam_luz_spot_embutir', 'padrao', 'certa'],
    ['IFCLIGHTFIXTURE', 'Plafon redondo', 'fam_luz_plafon', 'padrao', 'certa'],
    ['IFCLIGHTFIXTURE', 'Pendente de teto', 'fam_luz_pendente', 'a1500', 'certa'],
    ['IFCLIGHTFIXTURE', 'Arandela de parede', 'fam_luz_arandela', 'padrao', 'certa'],
    ['IFCLIGHTFIXTURE', 'Painel LED', 'fam_luz_painel_led', 'padrao', 'certa'],
    ['IFCLIGHTFIXTURE', 'Fita LED linear', 'fam_luz_fita_led', 'f1000', 'certa'],
    ['IFCLIGHTFIXTURE', 'Lustre de teto', 'fam_luz_lustre', 'padrao', 'certa'],
    ['IFCLIGHTFIXTURE', 'Bloco autônomo de emergência no teto', 'fam_luminaria_emergencia_embutir', 'padrao', 'certa'],
    ['IFCLIGHTFIXTURE', 'Ponto genérico de luz 15W', 'fam_luminaria_ponto_luz_teto', 'dn20', 'certa'],
    ['IFCJUNCTIONBOX', 'Caixa 2x4 + Placa com furo a 2,20m do piso', 'fam_tomada_especifica', 'ar_condicionado', 'duvida'],
  ];

  it.each(casos)('%s | %s -> %s/%s (%s)', (classe, texto, familyId, typeId, confianca) => {
    const r: ResultadoReconhecimento = reconhecer(classe, undefined, [texto], undefined, undefined);
    expect(r.familyId).toBe(familyId);
    expect(r.typeId).toBe(typeId);
    expect(r.confianca).toBe(confianca);
    const familia = familiaDaBiblioteca(familyId);
    expect(familia, familyId).toBeDefined();
    expect(familia!.tipos.some((t) => t.id === typeId), `${familyId}/${typeId}`).toBe(true);
  });

  it('sem correspondência devolve família nula e não inventa tipo', () => {
    const r = reconhecer('IFCJUNCTIONBOX', undefined, ['Ponto de câmera fixa no teto'], undefined, undefined);
    expect(r.familyId).toBeNull();
    expect(r.typeId).toBeNull();
    expect(r.confianca).toBe('duvida');
  });

  it('texto em inglês e espanhol também reconhece tomada e interruptor', () => {
    expect(reconhecer('IFCJUNCTIONBOX', undefined, ['Power outlet 2P+T 10 A at 0.30m floor'], undefined, undefined).familyId).toBe('fam_tomada_2p_t');
    expect(reconhecer('IFCJUNCTIONBOX', undefined, ['Interruptor simple 2 teclas 1,20m del piso'], undefined, undefined).familyId).toBe('fam_interruptor_simples');
    expect(reconhecer('IFCJUNCTIONBOX', undefined, ['Caja de paso en el suelo'], undefined, undefined).familyId).toBe('fam_caixa_passagem_piso');
  });

  it('altura escrita vira hInst sugerido (centro menos meia altura do tipo)', () => {
    const r = reconhecer('IFCJUNCTIONBOX', undefined, ['Interruptor simples 1 tecla - 1,20m do piso'], undefined, undefined);
    expect(r.valores.hInst).toBe(1143);
  });

  it('caixa de passagem não vira caixa de telefone; espera de telefone é ponto de telefone', () => {
    const props = { Classe: 'Caixa de passagem - telefonia', 'Aplicação': 'Caixa' };
    expect(reconhecer('IFCJUNCTIONBOX', undefined, ['Caixa de passagem de embutir no piso'], props).familyId).toBe('fam_caixa_passagem_piso');
    expect(reconhecer('IFCJUNCTIONBOX', undefined, ['Caixa de passagem de embutir no teto'], props).familyId).toBe('fam_caixa_passagem');
    expect(reconhecer('IFCJUNCTIONBOX', undefined, ['Espera para telefone a 0,30m do piso'], { ...props, Classe: 'Biblioteca BIM - Lógica' }).familyId).toBe('fam_ponto_telefone');
  });

  it('pulsador de campainha é o botão, não a cigarra; cigarra e campainha continuam como eram', () => {
    const familia = (texto: string) => reconhecer('IFCJUNCTIONBOX', undefined, [texto], undefined, undefined).familyId;
    expect(familia('Pulsador de campainha 1 tecla - 1,20m do piso')).toBe('fam_botao_campainha_parede');
    expect(familia('Botão de campainha')).toBe('fam_botao_campainha_parede');
    expect(familia('Cigarra a 2,20m do piso')).toBe('fam_cigarra');
    expect(familia('Campainha 1,80m do piso')).toBe('fam_cigarra');
  });

  it('combinação mista de interruptores vira placa modular em dúvida', () => {
    const a = reconhecer('IFCJUNCTIONBOX', undefined, ['Interruptor 1 simples e 1 paralelo - 1,20m do piso'], undefined, undefined);
    expect(a).toMatchObject({ familyId: 'fam_placa_modular', confianca: 'duvida' });
    const b = reconhecer('IFCJUNCTIONBOX', undefined, ['2 teclas paralelo & 1 tomada - 1,20m do piso'], undefined, undefined);
    expect(b).toMatchObject({ familyId: 'fam_placa_modular', confianca: 'duvida' });
  });
});

describe('importIfc — reconhecimento de elétrica', () => {
  it('tomada declarada como caixa vira componente nativo, com posição e altura da malha', () => {
    const extra = descricao(1, 500, 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso');
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCJUNCTIONBOX', name: 'Ponto', x: 1, y: 2, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
      ],
      extra,
    );
    const { project, report } = importIfc(texto);
    const comps = Object.values(project.elements).filter(isComponent);
    expect(comps).toHaveLength(1);
    const comp = comps[0]!;
    expect(comp.familyId).toBe('fam_tomada_2p_t');
    expect(comp.typeId).toBe('dn20');
    expect(comp.ifcProperties?.some((p) => p.name === 'Descrição' && String(p.value).includes('Tomada hexagonal'))).toBe(true);
    const centro = centroDoComponente(project, comp);
    expect(Math.abs(centro[0] - 1.04)).toBeLessThan(0.05);
    expect(Math.abs(centro[1] - 2.025)).toBeLessThan(0.05);
    expect(Math.abs(centro[2] - 0.30)).toBeLessThan(0.05);
    const grupos = report.reconhecimento ?? [];
    expect(grupos).toHaveLength(1);
    expect(grupos[0]).toMatchObject({
      classe: 'IFCJUNCTIONBOX',
      quantidade: 1,
      familyId: 'fam_tomada_2p_t',
      typeId: 'dn20',
      confianca: 'certa',
      elementoIds: [comp.id],
    });
    expect(grupos[0]!.texto).toBe('Tomada hexagonal - 2P+T 10 A a 0,30m do piso');
    expect(grupos[0]!.chave).toBe(grupos[0]!.chave.toLowerCase());
  });

  it('dúvida fica genérica com a sugestão no relatório; luminária sem pista vira plafon em dúvida', () => {
    const extra = [
      ...descricao(1, 600, 'Caixa 2x4 + Placa com furo a 2,20m do piso'),
      ...descricao(2, 630, 'Lâmpada sem pista de família 15W'),
    ];
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCJUNCTIONBOX', name: 'Duvidoso', x: 1, y: 2, z: 0.3, dx: 0.08, dy: 0.05, dz: 0.08 },
        { id: 2, type: 'IFCLIGHTFIXTURE', name: 'Luz', x: 4, y: 2, z: 2.5, dx: 0.1, dy: 0.1, dz: 0.08 },
      ],
      extra,
    );
    const { project, report } = importIfc(texto);
    const generico = Object.values(project.elements).find(isGeneric);
    expect(generico?.sourceClass).toBe('IFCJUNCTIONBOX');
    const luz = Object.values(project.elements).find((e): e is Component => isComponent(e));
    expect(luz?.familyId).toBe('fam_luz_plafon');
    const grupos = report.reconhecimento ?? [];
    const grupoCaixa = grupos.find((g) => g.classe === 'IFCJUNCTIONBOX')!;
    expect(grupoCaixa.familyId).toBe('fam_tomada_especifica');
    expect(grupoCaixa.confianca).toBe('duvida');
    expect(grupoCaixa.elementoIds).toEqual([generico!.id]);
    const grupoLuz = grupos.find((g) => g.classe === 'IFCLIGHTFIXTURE')!;
    expect(grupoLuz.familyId).toBe('fam_luz_plafon');
    expect(grupoLuz.confianca).toBe('duvida');
    expect(grupoLuz.elementoIds).toEqual([luz!.id]);
  });

  it('escolhas vencem as regras e "generico" mantém o objeto genérico', () => {
    const d = 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso';
    const extra = descricao(1, 700, d);
    const boxes = [
      PISO_LONGE,
      { id: 1, type: 'IFCJUNCTIONBOX', name: 'Ponto', x: 1, y: 2, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
    ];
    const base = importIfc(ifcBoxes(boxes, extra));
    const chave = base.report.reconhecimento![0]!.chave;
    const trocado = importIfc(ifcBoxes(boxes, extra), undefined, undefined, undefined, {
      escolhas: { [chave]: { familyId: 'fam_caixa_4x2', typeId: 'dn25' } },
    });
    const comp = Object.values(trocado.project.elements).find(isComponent)!;
    expect(comp.familyId).toBe('fam_caixa_4x2');
    expect(comp.typeId).toBe('dn25');
    expect(trocado.report.reconhecimento?.[0]).toMatchObject({ familyId: 'fam_caixa_4x2', typeId: 'dn25', confianca: 'certa' });
    const generico = importIfc(ifcBoxes(boxes, extra), undefined, undefined, undefined, { escolhas: { [chave]: 'generico' } });
    expect(Object.values(generico.project.elements).filter(isComponent)).toHaveLength(0);
    expect(Object.values(generico.project.elements).find(isGeneric)?.sourceClass).toBe('IFCJUNCTIONBOX');
  });

  it('altura divergente acima de 10 cm: vale a geometria, com aviso, e a tomada fica hospedada virada para o ambiente', () => {
    const extra = descricao(2, 800, 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso');
    const texto = ifcBoxes(
      [
        { id: 1, type: 'IFCWALL', name: 'Parede', x: 0, y: 0, z: 0, dx: 3, dy: 0.2, dz: 2.7, tail: '.SOLIDWALL.' },
        { id: 2, type: 'IFCJUNCTIONBOX', name: 'Tomada', x: 1, y: 0.2, z: 1.2, dx: 0.08, dy: 0.05, dz: 0.08 },
      ],
      extra,
    );
    const { project, report } = importIfc(texto);
    const comp = Object.values(project.elements).find(isComponent)!;
    expect(comp.familyId).toBe('fam_tomada_2p_t');
    expect(comp.hospedeiro).toMatchObject({ tipo: 'parede', lado: 'esquerda', aoLongo: 1.04, profundidadeMm: 0 });
    expect(comp.rotation).toBeCloseTo(3.14159265, 5);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(report.warnings.some((w) => w.includes('1,24 m') && w.includes('0,30 m'))).toBe(true);
    const centro = centroDoComponente(project, comp);
    expect(Math.abs(centro[0] - 1.04)).toBeLessThan(0.05);
    expect(Math.abs(centro[1] - 0.225)).toBeLessThan(0.05);
    expect(Math.abs(centro[2] - 1.24)).toBeLessThan(0.05);
  });

  it('sem parede, a tomada fica livre na posição da malha', () => {
    const extra = descricao(1, 830, 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso');
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCJUNCTIONBOX', name: 'Tomada', x: 4, y: 5, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
      ],
      extra,
    );
    const { project } = importIfc(texto);
    const comp = Object.values(project.elements).find(isComponent)!;
    expect(comp.hospedeiro).toBeUndefined();
    const centro = centroDoComponente(project, comp);
    expect(Math.abs(centro[0] - 4.04)).toBeLessThan(0.05);
    expect(Math.abs(centro[1] - 5.025)).toBeLessThan(0.05);
    expect(Math.abs(centro[2] - 0.30)).toBeLessThan(0.05);
  });

  it('eletroduto reto vira segmento nativo com diâmetro, comprimento e pontas do arquivo; trecho curvo continua genérico', () => {
    const extra = [
      ...descricao(1, 900, 'Eletroduto de PVC rígido'),
      ...descricao(2, 930, 'Eletroduto de PVC rígido'),
    ];
    // Segundo produto: malha em L (dois trechos perpendiculares), que não cabe em segmento reto.
    const v = [
      [5, 6, 0.1], [5.025, 6, 0.1], [5.025, 6.025, 0.1], [5, 6.025, 0.1],
      [5, 6, 0.8], [5.025, 6, 0.8], [5.025, 6.025, 0.8], [5, 6.025, 0.8],
      [5.625, 6, 0.8], [5.625, 6.025, 0.8], [5.65, 6, 0.8], [5.65, 6.025, 0.8],
    ];
    const faces = [
      [0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [3, 2, 6], [3, 6, 7], [0, 3, 7], [0, 7, 4], [1, 5, 6], [1, 6, 2],
      [4, 8, 9], [4, 9, 7], [8, 10, 11], [8, 11, 9], [4, 10, 8], [4, 5, 10], [7, 9, 11], [7, 11, 6], [4, 7, 11], [4, 11, 10], [5, 6, 11], [5, 11, 10],
    ];
    const texto = ifcBoxes(
      [
        { id: 1, type: 'IFCCABLECARRIERSEGMENT', name: 'Trecho reto', x: 5, y: 6, z: 0.1, dx: 0.025, dy: 0.025, dz: 1.5 },
        PISO_LONGE,
      ],
      [...extra, ...meshProduct(2, 'IFCCABLECARRIERSEGMENT', 'Trecho em L', v, faces)],
    );
    const { project, report } = importIfc(texto);
    const reto = Object.values(project.elements).find((e): e is Component => isComponent(e) && e.familyId === 'fam_eletroduto_rigido');
    expect(reto).toBeDefined();
    expect(reto!.typeId).toBe('dn20');
    expect(reto!.values?.L).toBe(1500);
    expect(reto!.values?.DN).toBe(20);
    const centro = centroDoComponente(project, reto!);
    expect(Math.abs(centro[0] - 5.0125)).toBeLessThan(0.01);
    expect(Math.abs(centro[1] - 6.0125)).toBeLessThan(0.01);
    expect(Math.abs(centro[2] - 0.85)).toBeLessThan(0.01);
    expect(reto!.ifcProperties?.some((p) => p.name === 'Descrição')).toBe(true);
    const generico = Object.values(project.elements).find(isGeneric);
    expect(generico?.sourceClass).toBe('IFCCABLECARRIERSEGMENT');
    const grupos = report.reconhecimento ?? [];
    expect(grupos.filter((g) => g.classe === 'IFCCABLECARRIERSEGMENT' && g.confianca === 'duvida')).toHaveLength(1);
    expect(grupos.find((g) => g.classe === 'IFCCABLECARRIERSEGMENT' && g.confianca === 'duvida')!.motivo).toContain('curvo');
  });

  it('IFC exportado pelo Hestia volta igual, sem passar pelas regras de reconhecimento', () => {
    const p = createEmptyProject('Ida e volta');
    const fam = familiaDaBiblioteca('fam_tomada_2p_t')!;
    p.componentFamilies = { [fam.id]: structuredClone(fam) };
    const original: Component = {
      id: 'tomada1',
      kind: 'component',
      familyId: 'fam_tomada_2p_t',
      typeId: 'dn20',
      levelId: p.levels[0]!.id,
      order: 1,
      x: 1.25,
      y: -0.5,
      z: 0,
      rotation: 0.5,
      mirrored: false,
      values: { hInst: 300 },
      mark: 'T-01',
    };
    p.elements[original.id] = original;
    const texto = exportIfc(p, VAZIO, { timestamp: '2026-01-01T00:00:00' });
    const lido = importIfc(texto);
    expect(lido.report.reconhecimento).toBeUndefined();
    expect(lido.project.elements.tomada1).toEqual(original);
  });

  it('luminária em dúvida guarda as propriedades originais (circuito, comando, quadro, potência, descrição)', () => {
    const extra = [
      "#300=IFCPROPERTYSET('PS300',$,'Pset_Eletrica',$,(#304,#305,#306,#307,#308));",
      "#304=IFCPROPERTYSINGLEVALUE('Descrição',$,IFCLABEL('Lâmpada sem pista de família 15W'),$);",
      "#305=IFCPROPERTYSINGLEVALUE('Circuito',$,IFCLABEL('Circuito_1'),$);",
      "#306=IFCPROPERTYSINGLEVALUE('Comando',$,IFCLABEL('Comando_1'),$);",
      "#307=IFCPROPERTYSINGLEVALUE('Quadro',$,IFCLABEL('QG1'),$);",
      "#308=IFCPROPERTYSINGLEVALUE('Potência',$,IFCLABEL('15W'),$);",
      "#309=IFCRELDEFINESBYPROPERTIES('RD300',$,$,$,(#1030),#300);",
    ];
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCLIGHTFIXTURE', name: 'Luz', x: 4, y: 2, z: 2.5, dx: 0.1, dy: 0.1, dz: 0.08 },
      ],
      extra,
    );
    const { project, report } = importIfc(texto);
    const luz = Object.values(project.elements).find((e): e is Component => isComponent(e))!;
    expect(luz.familyId).toBe('fam_luz_plafon');
    expect(report.reconhecimento?.[0]).toMatchObject({ classe: 'IFCLIGHTFIXTURE', confianca: 'duvida' });
    const props = luz.ifcProperties ?? [];
    for (const nome of ['Descrição', 'Circuito', 'Comando', 'Quadro', 'Potência']) {
      expect(props.some((p) => p.name === nome), nome).toBe(true);
    }
  });

  it('arquivo sem elétrica fica idêntico ao caminho de antes (sem reconhecimento)', () => {
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCFURNITURE', name: 'Móvel', x: 1, y: 2, z: 0, dx: 0.5, dy: 0.5, dz: 0.8 },
      ],
      [],
    );
    const { project, report } = importIfc(texto);
    expect(report.reconhecimento).toBeUndefined();
    expect(Object.keys(report).sort()).toEqual(['approximate', 'broken', 'generic', 'geometry', 'imported', 'levels', 'schema', 'skipped', 'warnings']);
    const movel = Object.values(project.elements).find(isGeneric);
    expect(movel?.sourceClass).toBe('IFCFURNITURE');
  });
});

describe('aplicarFamiliaAosGenericos — troca em um passo de desfazer', () => {
  it('troca genérico pela família pedida na mesma posição, preserva ifcProperties e desfaz de uma vez', () => {
    const extra = descricao(1, 950, 'Caixa estranha sem regra');
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCJUNCTIONBOX', name: 'Sem regra', x: 2, y: 3, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
      ],
      extra,
    );
    const { project } = importIfc(texto);
    const generico = Object.values(project.elements).find(isGeneric)!;
    const store = new ProjectStore(project);
    const cmd = aplicarFamiliaAosGenericos(store.project, [generico.id], 'fam_caixa_4x2', 'dn20');
    store.exec(cmd);
    const comp = store.project.elements[generico.id] as Component;
    expect(comp.kind).toBe('component');
    expect(comp.familyId).toBe('fam_caixa_4x2');
    expect(comp.typeId).toBe('dn20');
    expect(comp.ifcProperties?.some((p) => p.name === 'Descrição')).toBe(true);
    const centro = centroDoComponente(store.project, comp);
    expect(Math.abs(centro[0] - 2.04)).toBeLessThan(0.05);
    expect(Math.abs(centro[1] - 3.025)).toBeLessThan(0.05);
    expect(Math.abs(centro[2] - 0.30)).toBeLessThan(0.05);
    expect(store.canUndo).toBe(true);
    store.undo();
    expect(store.project.elements[generico.id]?.kind).toBe('generic');
    expect(store.canUndo).toBe(false);
  });

  it('troca componente reconhecido pela família escolhida e desfaz num passo', () => {
    const extra = descricao(1, 980, 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso');
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        { id: 1, type: 'IFCJUNCTIONBOX', name: 'Tomada', x: 1, y: 2, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
      ],
      extra,
    );
    const { project } = importIfc(texto);
    const comp = Object.values(project.elements).find(isComponent)!;
    const store = new ProjectStore(project);
    const cmd = aplicarFamiliaAosGenericos(store.project, [comp.id], 'fam_interruptor_simples', 'simples');
    store.exec(cmd);
    const trocado = store.project.elements[comp.id] as Component;
    expect(trocado.familyId).toBe('fam_interruptor_simples');
    expect(trocado.typeId).toBe('simples');
    expect([trocado.x, trocado.y, trocado.z, trocado.rotation]).toEqual([comp.x, comp.y, comp.z, comp.rotation]);
    expect(trocado.ifcProperties?.some((p) => p.name === 'Descrição')).toBe(true);
    store.undo();
    expect((store.project.elements[comp.id] as Component).familyId).toBe('fam_tomada_2p_t');
  });
});
