import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  createEmptyProject,
  familiaDaBiblioteca,
  FAMILIA_ARMARIO,
  type Component,
  type Familia,
  type Ligacao,
  type Project,
} from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/*
 * Exportador IFC do MEP (0.2.9): vínculo porta↔elemento por IFCRELNESTS, porta só quando existe fisicamente, cor por
 * sistema/material, material por trecho, classes residenciais novas e contenção por pavimento. Todos os projetos são
 * montados por código, como em `ifcRedeMep.test.ts`; nenhum arquivo externo entra aqui.
 */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`Família ${id} não está na biblioteca.`);
  return structuredClone(f);
}

function familiaMep(id: string): Familia {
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

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;
const linhas = (text: string, type: string): string[] =>
  [...text.matchAll(new RegExp(`^#\\d+=${type}\\(.*\\);$`, 'gm'))].map((m) => m[0]);
const refsNaLinha = (linha: string): number[] => [...linha.slice(linha.indexOf('(')).matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
const idDaLinha = (linha: string): number => Number(/^#(\d+)=/.exec(linha)![1]);

/** Todo `#n` citado tem de existir como entidade definida (texto entre aspas não é referência). */
function refsPendentes(text: string): number[] {
  const definidos = new Set([...text.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const semTextos = text.replace(/'(?:[^']|'')*'/g, "''");
  return [...semTextos.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((id) => !definidos.has(id));
}

describe('IFC4 do MEP: portas, estilos, material, classes e pavimentos', () => {
  it('liga porta↔elemento com IFCRELNESTS e mantém IFCRELCONNECTSPORTS entre portas ligadas', () => {
    ordem = 1;
    const p = createEmptyProject('Portas por nests');
    const t1 = componente(p, 't1', 'fam_tubo_esgoto');
    const k1 = componente(p, 'k1', 'fam_esgoto_curva90');
    ligar(t1, 'b', k1, 'a');
    const text = exportIfc(p, EMPTY, { timestamp: TS });

    expect(count(text, 'IFCDISTRIBUTIONPORT')).toBe(4);
    expect(count(text, 'IFCRELCONNECTSPORTTOELEMENT')).toBe(0);
    expect(count(text, 'IFCRELNESTS')).toBe(2);
    expect(count(text, 'IFCRELCONNECTSPORTS')).toBe(1);

    const ninhos = linhas(text, 'IFCRELNESTS');
    const produtos = new Set([
      idDaLinha(linhas(text, 'IFCPIPESEGMENT')[0]!),
      idDaLinha(linhas(text, 'IFCPIPEFITTING')[0]!),
    ]);
    const portas = new Set(linhas(text, 'IFCDISTRIBUTIONPORT').map(idDaLinha));
    for (const linha of ninhos) {
      const refs = refsNaLinha(linha);
      expect(produtos.has(refs[0]!)).toBe(true);
      for (const porta of refs.slice(1)) expect(portas.has(porta)).toBe(true);
    }
    expect(refsPendentes(text)).toEqual([]);
  });

  it('dispositivo de alarme sem ligação hidráulica não ganha porta de água, mas mantém as portas elétricas', () => {
    ordem = 1;
    const p = createEmptyProject('Alarme sem água');
    componente(p, 'det', 'fam_inc_detector_fumaca');
    componente(p, 'acionador', 'fam_inc_acionador_manual');
    componente(p, 'bloco', 'fam_inc_bloco_emergencia');
    componente(p, 'extintor', 'fam_inc_extintor_pqs');
    const text = exportIfc(p, EMPTY, { timestamp: TS });

    const portas = linhas(text, 'IFCDISTRIBUTIONPORT');
    expect(portas.length).toBeGreaterThan(0);
    for (const linha of portas) {
      expect(linha).not.toMatch(/\.(WATER|SEWAGE|STORMWATER|FIREPROTECTION|GAS|VENT)\./);
      expect(linha).not.toMatch(/\.(DOMESTICCOLDWATER|DOMESTICHOTWATER|SEWAGE|RAINWATER|FIREPROTECTION)\./);
    }
    expect(count(text, 'IFCDISTRIBUTIONPORT')).toBeGreaterThan(0);
  });

  it('ligação hidráulica em classe de alarme (dado inconsistente) é descartada pela regra de porta física', () => {
    ordem = 1;
    const p = createEmptyProject('Porta física');
    const det = familiaMep('fam_inc_detector_fumaca');
    const agua: Ligacao = {
      id: 'agua_falsa',
      nome: 'Água herdada',
      dominio: 'agua_fria',
      sistema: 'Água fria',
      secao: 'redonda',
      posicao: ['0', '0', '0'],
      direcao: ['0', '0', '1'],
      diametro: '20',
      fluxo: 'entrada',
    };
    det.ligacoes = [...(det.ligacoes ?? []), agua];
    p.componentFamilies = { [det.id]: det };
    p.elements.det = {
      id: 'det',
      kind: 'component',
      familyId: det.id,
      typeId: null,
      levelId: 'lv_0',
      order: 1,
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: 'DET',
    };
    const text = exportIfc(p, EMPTY, { timestamp: TS });
    const portas = linhas(text, 'IFCDISTRIBUTIONPORT');
    expect(portas.length).toBeGreaterThan(0);
    for (const linha of portas) expect(linha).not.toMatch(/\.(WATER|DOMESTICCOLDWATER)\./);
  });

  it('cada corpo MEP recebe IFCSURFACESTYLE/IFCSTYLEDITEM com a cor do sistema, em canais RGB literais', () => {
    ordem = 1;
    const p = createEmptyProject('Cor por sistema');
    p.sistemasMep = { sis_af: { id: 'sis_af', nome: 'Água fria', dominio: 'agua_fria', cor: '#123456' } };
    const t1 = componente(p, 't1', 'fam_tubo_agua_fria');
    const t2 = componente(p, 't2', 'fam_tubo_agua_fria');
    ligar(t1, 'b', t2, 'a', 'sis_af');
    const text = exportIfc(p, EMPTY, { timestamp: TS });

    const itens = new Set(linhas(text, 'IFCTRIANGULATEDFACESET').map(idDaLinha));
    const estilosDeProduto = linhas(text, 'IFCSTYLEDITEM').filter((l) => itens.has(refsNaLinha(l)[0]!));
    expect(estilosDeProduto).toHaveLength(count(text, 'IFCPIPESEGMENT'));
    expect(text).toContain('IFCCOLOURRGB($,0.070588,0.203922,0.337255)');
    // O estilo do item aponta para um IFCSURFACESTYLE que aponta para o IFCSURFACESTYLERENDERING da cor.
    expect(count(text, 'IFCSURFACESTYLE')).toBeGreaterThanOrEqual(count(text, 'IFCPIPESEGMENT'));
  });

  it('o material da família/tipo vira IFCMATERIAL + IFCRELASSOCIATESMATERIAL por produto', () => {
    ordem = 1;
    const p = createEmptyProject('Material do trecho');
    componente(p, 't1', 'fam_tubo_agua_fria');
    const text = exportIfc(p, EMPTY, { timestamp: TS });

    expect(text).toContain("IFCMATERIAL('PVC',$,$)");
    expect(count(text, 'IFCRELASSOCIATESMATERIAL')).toBe(1);
    expect(refsPendentes(text)).toEqual([]);
  });

  /*
   * Reconciliação 0.3.1: o plafon redondo realista tem cinco materiais (corpo translúcido, difusor, base PVC, bulbo leitoso e rosca
   * cromada), então o conjunto de constituintes tem 5 entradas (antes eram 2: corpo e difusor).
   */
  it('produto com cinco materiais (corpo, difusor, base, bulbo e rosca da lâmpada) usa IFCMATERIALCONSTITUENTSET (IfcMaterialList é obsoleto no IFC4)', () => {
    ordem = 1;
    const p = createEmptyProject('Material composto');
    componente(p, 'lum', 'fam_luminaria_plafon_redondo');
    const text = exportIfc(p, EMPTY, { timestamp: TS });

    expect(count(text, 'IFCMATERIALLIST')).toBe(0);
    expect(count(text, 'IFCMATERIALCONSTITUENTSET')).toBe(1);
    expect(count(text, 'IFCMATERIALCONSTITUENT')).toBe(5);
    expect(count(text, 'IFCRELASSOCIATESMATERIAL')).toBe(1);
    expect(refsPendentes(text)).toEqual([]);
  });

  it('hidrômetro, terminal de ventilação e conexões de eletroduto saem com a classe, o tipo e o Pset padrão', () => {
    ordem = 1;
    const casos: ReadonlyArray<readonly [string, string, string, string]> = [
      ['fam_hidrometro', 'IFCFLOWMETER', 'WATERMETER', 'Pset_FlowMeterTypeCommon'],
      ['fam_vent_terminal', 'IFCSTACKTERMINAL', 'COWL', 'Pset_StackTerminalTypeCommon'],
      ['fam_eletroduto_curva90', 'IFCCABLECARRIERFITTING', 'BEND', 'Pset_CableCarrierFittingTypeCommon'],
      ['fam_eletroduto_luva', 'IFCCABLECARRIERFITTING', 'NOTDEFINED', 'Pset_CableCarrierFittingTypeCommon'],
    ];
    for (const [id, classe, predefinido, pset] of casos) {
      const p = createEmptyProject(`Classe ${id}`);
      componente(p, 'c1', id);
      const text = exportIfc(p, EMPTY, { timestamp: TS });
      expect(text, id).toContain(`=${classe}(`);
      expect(text, id).toContain(`=${classe}TYPE(`);
      expect(text, id).toContain(`.${predefinido}.`);
      expect(text, id).toContain(`'${pset}'`);
      expect(refsPendentes(text), id).toEqual([]);
    }
  });

  it('ralo e caixa sifonada usam IfcWasteTerminal com o PredefinedType do tipo de terminal', () => {
    ordem = 1;
    const casos: ReadonlyArray<readonly [string, string]> = [
      ['fam_ralo_seco', 'FLOORWASTE'],
      ['fam_ralo_sifonado', 'FLOORTRAP'],
      ['fam_caixa_sifonada', 'GULLYSUMP'],
    ];
    for (const [id, predefinido] of casos) {
      const p = createEmptyProject(`Resíduo ${id}`);
      const f = familiaMep(id);
      f.ifc = { classe: 'IFCWASTETERMINAL' };
      p.componentFamilies = { [f.id]: f };
      p.elements.c1 = {
        id: 'c1',
        kind: 'component',
        familyId: f.id,
        typeId: null,
        levelId: 'lv_0',
        order: 1,
        x: 0,
        y: 0,
        z: 0,
        rotation: 0,
        mirrored: false,
        mark: 'C1',
      };
      const text = exportIfc(p, EMPTY, { timestamp: TS });
      expect(text, id).toContain('=IFCWASTETERMINAL(');
      expect(text, id).toContain('=IFCWASTETERMINALTYPE(');
      expect(text, id).toContain(`.${predefinido}.`);
      expect(text, id).toContain("'Pset_WasteTerminalTypeCommon'");
    }
  });

  it('IfcProtectiveDevice sai com PredefinedType CIRCUITBREAKER, tipo e Pset', () => {
    ordem = 1;
    const p = createEmptyProject('Proteção');
    const f: Familia = { ...structuredClone(FAMILIA_ARMARIO), ifc: { classe: 'IFCPROTECTIVEDEVICE' } };
    p.componentFamilies = { [f.id]: f };
    p.elements.c1 = {
      id: 'c1',
      kind: 'component',
      familyId: f.id,
      typeId: 'A80',
      levelId: 'lv_0',
      order: 1,
      x: 1,
      y: 2,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: 'DISJ',
    };
    const text = exportIfc(p, EMPTY, { timestamp: TS });
    expect(text).toContain('=IFCPROTECTIVEDEVICE(');
    expect(text).toContain('=IFCPROTECTIVEDEVICETYPE(');
    expect(text).toContain('.CIRCUITBREAKER.');
    expect(text).toContain("'Pset_ProtectiveDeviceTypeCommon'");
  });

  it('há uma IFCRELCONTAINEDINSPATIALSTRUCTURE por pavimento, com os produtos daquele pavimento', () => {
    ordem = 1;
    const p = createEmptyProject('Dois pavimentos');
    componente(p, 't0a', 'fam_tubo_agua_fria');
    componente(p, 't0b', 'fam_tubo_agua_fria');
    componente(p, 't1', 'fam_tubo_agua_fria', { levelId: 'lv_1', z: 0 });
    const text = exportIfc(p, EMPTY, { timestamp: TS });

    const contidos = linhas(text, 'IFCRELCONTAINEDINSPATIALSTRUCTURE');
    expect(contidos).toHaveLength(2);
    const membros = contidos.map((l) => refsNaLinha(l).length - 1).sort(); // os ids de produto, sem contar o pavimento
    expect(membros).toEqual([1, 2]);
    const pavimentos = new Set(contidos.map((l) => refsNaLinha(l).at(-1)));
    expect(pavimentos.size).toBe(2);
    expect(refsPendentes(text)).toEqual([]);
  });

  it('o mesmo projeto exportado duas vezes dá o mesmo texto', () => {
    const montar = (): Project => {
      ordem = 1;
      const p = createEmptyProject('Determinismo MEP');
      p.sistemasMep = { sis_es: { id: 'sis_es', nome: 'Esgoto', dominio: 'esgoto' } };
      const t1 = componente(p, 't1', 'fam_tubo_esgoto');
      const k1 = componente(p, 'k1', 'fam_esgoto_curva90');
      ligar(t1, 'b', k1, 'a', 'sis_es');
      componente(p, 'det', 'fam_inc_detector_fumaca');
      return p;
    };
    expect(exportIfc(montar(), EMPTY, { timestamp: TS })).toBe(exportIfc(montar(), EMPTY, { timestamp: TS }));
  });
});
