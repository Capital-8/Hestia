import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, type Component, type Familia, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/*
 * Rede MEP no IFC4 (0.2.9): a casa é montada POR CÓDIGO com as famílias da biblioteca e as conexões do próprio projeto —
 * nenhum arquivo de referência externa entra aqui. O teste cobre o que outro programa BIM precisa para abrir a rede igual:
 * classe e `PredefinedType` da ocorrência, `IfcTypeObject` + `Pset_*TypeCommon`, portas com domínio/sistema, sistemas,
 * circuitos e a contenção espacial por pavimento.
 */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`Família ${id} não está na biblioteca MEP.`);
  return structuredClone(f);
}

let ordem = 1;
function componente(p: Project, id: string, familyId: string, extra: Partial<Component> = {}): Component {
  p.componentFamilies = { ...(p.componentFamilies ?? {}), [familyId]: familia(familyId) };
  const c: Component = {
    id,
    kind: 'component',
    familyId,
    typeId: null,
    levelId: 'lv_0',
    order: ordem++,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: id.toUpperCase(),
    ...extra,
  };
  p.elements[id] = c;
  return c;
}

function ligar(a: Component, la: string, b: Component, lb: string, sistemaId?: string): void {
  const ca = (a.ligacoes ?? {}) as Record<string, { componenteId: string; ligacaoId: string; sistemaId?: string }>;
  const cb = (b.ligacoes ?? {}) as Record<string, { componenteId: string; ligacaoId: string; sistemaId?: string }>;
  ca[la] = { componenteId: b.id, ligacaoId: lb, ...(sistemaId ? { sistemaId } : {}) };
  cb[lb] = { componenteId: a.id, ligacaoId: la, ...(sistemaId ? { sistemaId } : {}) };
  a.ligacoes = ca;
  b.ligacoes = cb;
}

/** Casa térrea mínima com hidráulica, elétrica e incêndio, montada só com dados do projeto. */
function projetoDaRede(): Project {
  ordem = 1;
  const p = createEmptyProject('Rede MEP');
  p.sistemasMep = {
    sis_af: { id: 'sis_af', nome: 'Água fria 1', dominio: 'agua_fria' },
    sis_es: { id: 'sis_es', nome: 'Esgoto 1', dominio: 'esgoto' },
    sis_inc: { id: 'sis_inc', nome: 'Incêndio 1', dominio: 'incendio' },
    sis_ele: { id: 'sis_ele', nome: 'Eletroduto 1', dominio: 'eletroduto' },
  };

  // Hidráulica: caixa d'água → tubo → tubo → registro → pia; bacia → tubo → curva de esgoto.
  const cda = componente(p, 'cda', 'fam_caixa_dagua');
  const af1 = componente(p, 'af1', 'fam_tubo_agua_fria');
  const af2 = componente(p, 'af2', 'fam_tubo_agua_fria');
  const afreg = componente(p, 'afreg', 'fam_agua_fria_registro_esfera');
  const pia = componente(p, 'pia', 'fam_pia_cozinha');
  ligar(cda, 'saida', af1, 'a', 'sis_af');
  ligar(af1, 'b', af2, 'a', 'sis_af');
  ligar(af2, 'b', afreg, 'a', 'sis_af');
  ligar(afreg, 'b', pia, 'agua_fria', 'sis_af');

  const bacia = componente(p, 'bacia', 'fam_bacia_caixa_acoplada');
  const es1 = componente(p, 'es1', 'fam_tubo_esgoto');
  const curva = componente(p, 'curva', 'fam_esgoto_curva90');
  ligar(bacia, 'esgoto', es1, 'a', 'sis_es');
  ligar(es1, 'b', curva, 'a', 'sis_es');

  // Elétrica: quadro → eletroduto rígido → caixa de passagem → tomada e interruptor; luminária na mesma caixa.
  const quadro = componente(p, 'quadro', 'fam_quadro_distribuicao_eletrico');
  const eletro = componente(p, 'eletro', 'fam_eletroduto_rigido');
  const caixa = componente(p, 'caixa', 'fam_caixa_passagem');
  const tomada = componente(p, 'tomada', 'fam_tomada_2p_t', { caixaId: 'caixa' });
  const interruptor = componente(p, 'interruptor', 'fam_interruptor_simples', { caixaId: 'caixa' });
  const lum = componente(p, 'lum', 'fam_luminaria_plafon_redondo');
  ligar(quadro, 'a', eletro, 'a', 'sis_ele');
  ligar(eletro, 'b', caixa, 'a', 'sis_ele');
  ligar(tomada, 'eletroduto', caixa, 'b', 'sis_ele');
  ligar(interruptor, 'eletroduto', caixa, 'c', 'sis_ele');
  ligar(lum, 'eletroduto', caixa, 'd', 'sis_ele');
  p.quadrosEletricos = { [quadro.id]: { id: quadro.id, nome: 'QD1' } };
  p.circuitosEletricos = {
    c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: quadro.id, tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'tomada', potenciaVA: 100 }] },
    c2: { id: 'c2', nome: 'C2', tipo: 'iluminacao', quadroId: quadro.id, tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 'lum', potenciaVA: 60 }] },
    c3: { id: 'c3', nome: 'C3', tipo: 'alarme', quadroId: quadro.id, tensao: 127, cor: '#9c36b5', pontos: [{ componenteId: 'det', potenciaVA: 10 }] },
  };

  // Incêndio: caixa d'água → tubo → hidrante; extintor, detector, acionador e bloco de emergência.
  const inc = componente(p, 'inc', 'fam_tubo_inc');
  const hidrante = componente(p, 'hidrante', 'fam_inc_hidrante_abrigo');
  ligar(cda, 'incendio', inc, 'a', 'sis_inc');
  ligar(inc, 'b', hidrante, 'entrada', 'sis_inc');
  componente(p, 'extintor', 'fam_inc_extintor_pqs');
  componente(p, 'det', 'fam_inc_detector_fumaca');
  componente(p, 'acionador', 'fam_inc_acionador_manual');
  componente(p, 'bloco', 'fam_inc_bloco_emergencia');

  return p;
}

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;
const entidade = (text: string, type: string, fim: string): boolean => new RegExp(`=${type}\\([^;]*\\.${fim}\\.\\);`).test(text);

/** Todo `#n` citado tem de existir como entidade definida (texto entre aspas não é referência). */
function refsPendentes(text: string): number[] {
  const definidos = new Set([...text.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const semTextos = text.replace(/'(?:[^']|'')*'/g, "''");
  return [...semTextos.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((id) => !definidos.has(id));
}

describe('IFC4 da rede MEP montada por código', () => {
  const p = projetoDaRede();
  const text = exportIfc(p, EMPTY, { timestamp: TS });

  // O `PredefinedType` é do tipo; a ocorrência tipada o deixa vazio (OJT001, validador oficial).
  const tipado = (classe: string, valor: string): boolean => entidade(text, `${classe}TYPE`, valor) && !entidade(text, classe, valor);

  it('a hidráulica sai como tubo/conexão/aparelho com o PredefinedType do IFC4', () => {
    expect(tipado('IFCPIPESEGMENT', 'RIGIDSEGMENT')).toBe(true);
    expect(tipado('IFCPIPEFITTING', 'BEND')).toBe(true);
    expect(tipado('IFCSANITARYTERMINAL', 'SINK')).toBe(true);
    expect(tipado('IFCTANK', 'STORAGE')).toBe(true);
    expect(tipado('IFCVALVE', 'ISOLATING')).toBe(true);
  });

  it('a elétrica sai como conduto, caixa, tomada, interruptor, luminária e quadro', () => {
    expect(tipado('IFCCABLECARRIERSEGMENT', 'CONDUITSEGMENT')).toBe(true);
    expect(tipado('IFCJUNCTIONBOX', 'POWER')).toBe(true);
    expect(tipado('IFCOUTLET', 'POWEROUTLET')).toBe(true);
    expect(tipado('IFCSWITCHINGDEVICE', 'TOGGLESWITCH')).toBe(true);
    expect(entidade(text, 'IFCLIGHTFIXTURE', 'POINTSOURCE') || tipado('IFCLIGHTFIXTURE', 'POINTSOURCE')).toBe(true);
    expect(entidade(text, 'IFCLIGHTFIXTURETYPE', 'POINTSOURCE')).toBe(true);
    expect(tipado('IFCELECTRICDISTRIBUTIONBOARD', 'DISTRIBUTIONBOARD')).toBe(true);
  });

  it('o incêndio sai como extintor, hidrante, detector, acionador e bloco de emergência', () => {
    // premissa atualizada: liberado pelo dono 12/12 — FIREEXTINGUISHER não existe no IFC4; o extintor sai como USERDEFINED.
    expect(tipado('IFCFIRESUPPRESSIONTERMINAL', 'USERDEFINED')).toBe(true);
    expect(tipado('IFCFIRESUPPRESSIONTERMINAL', 'FIREHYDRANT')).toBe(true);
    expect(tipado('IFCSENSOR', 'SMOKESENSOR')).toBe(true);
    expect(tipado('IFCALARM', 'BREAKGLASSBUTTON')).toBe(true);
    expect(tipado('IFCALARM', 'LIGHT')).toBe(true);
  });

  it('cada família + tipo vira um IfcTypeObject ligado por IFCRELDEFINESBYTYPE, com Pset_*TypeCommon', () => {
    expect(entidade(text, 'IFCPIPESEGMENTTYPE', 'RIGIDSEGMENT')).toBe(true);
    expect(entidade(text, 'IFCJUNCTIONBOXTYPE', 'POWER')).toBe(true);
    expect(entidade(text, 'IFCOUTLETTYPE', 'POWEROUTLET')).toBe(true);
    expect(entidade(text, 'IFCELECTRICDISTRIBUTIONBOARDTYPE', 'DISTRIBUTIONBOARD')).toBe(true);
    expect(count(text, 'IFCRELDEFINESBYTYPE')).toBeGreaterThan(0);
    for (const pset of [
      'Pset_PipeSegmentTypeCommon',
      'Pset_PipeFittingTypeCommon',
      'Pset_SanitaryTerminalTypeCommon',
      'Pset_TankTypeCommon',
      'Pset_ValveTypeCommon',
      'Pset_CableCarrierSegmentTypeCommon',
      'Pset_JunctionBoxTypeCommon',
      'Pset_OutletTypeCommon',
      'Pset_SwitchingDeviceTypeCommon',
      'Pset_ElectricDistributionBoardTypeCommon',
      'Pset_LightFixtureTypeCommon',
      'Pset_FireSuppressionTerminalTypeCommon',
      'Pset_AlarmTypeCommon',
      'Pset_SensorTypeCommon',
    ]) {
      expect(text, pset).toContain(`'${pset}'`);
    }
  });

  it('o Pset do tipo traz Reference (IfcIdentifier) e o diâmetro nominal em mm', () => {
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Reference',$,IFCIDENTIFIER('fam_tubo_agua_fria'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('NominalDiameter',$,IFCPOSITIVELENGTHMEASURE(25.000000),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('LuminousFlux',$,IFCINTEGER(");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('ColorTemperature',$,IFCINTEGER(");
  });

  it('as portas dizem o meio em PredefinedType e o sistema em SystemType', () => {
    expect(text).toMatch(/IFCDISTRIBUTIONPORT\([^\n]*\.SINK\.,\.PIPE\.,\.DOMESTICCOLDWATER\.\);/);
    expect(text).toMatch(/IFCDISTRIBUTIONPORT\([^\n]*\.PIPE\.,\.SEWAGE\.\);/);
    expect(text).toMatch(/IFCDISTRIBUTIONPORT\([^\n]*\.PIPE\.,\.FIREPROTECTION\.\);/);
    expect(text).toMatch(/IFCDISTRIBUTIONPORT\([^\n]*\.CABLECARRIER\.,\.ELECTRICAL\.\);/);
  });

  it('sistemas e circuitos são grupos com membros, e as portas conectadas viram IFCRELCONNECTSPORTS', () => {
    expect(count(text, 'IFCDISTRIBUTIONSYSTEM')).toBe(4);
    expect(count(text, 'IFCDISTRIBUTIONCIRCUIT')).toBe(3);
    expect(count(text, 'IFCRELCONNECTSPORTS')).toBeGreaterThanOrEqual(7);
    expect(count(text, 'IFCRELASSIGNSTOGROUP')).toBe(7);
    // Cada sistema e cada circuito aponta para o edifício (IfcRelServicesBuildings).
    expect(count(text, 'IFCRELSERVICESBUILDINGS')).toBe(7);
  });

  it('todos os produtos ficam contidos no pavimento e o texto é determinístico, sem referência pendente', () => {
    expect(count(text, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')).toBe(1);
    expect(refsPendentes(text)).toEqual([]);
    expect(exportIfc(projetoDaRede(), EMPTY, { timestamp: TS })).toBe(text);
  });
});
