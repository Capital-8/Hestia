import { describe, expect, it } from 'vitest';
import { isComponent } from '@hestia/model';
import { projetoSobradoMep } from '../../scripts/ifc-quality/fixture-sobrado.ts';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';
import { ifcGuid } from '../../packages/io/src/ifc/ifcGuid.ts';

/*
 * Qualidade IFC do sobrado MEP (fixture `scripts/ifc-quality/fixture-sobrado.ts`): o projeto é montado por código e
 * exportado pelo mesmo caminho do produto (`projectIfc`). O teste confere o que outro programa BIM precisa para abrir a
 * instalação: classes MEP nos dois pavimentos, portas conectadas de verdade (IFCRELCONNECTSPORTS), sistemas, circuitos,
 * condutores e a contenção espacial por pavimento. A fixture não depende de nenhum arquivo externo.
 */

const DATA = new Date('2026-10-29T00:00:00Z');
const projeto = projetoSobradoMep();
const texto = projectIfc(projeto, DATA);

const count = (t: string, type: string): number => (t.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;
const linhas = (t: string, type: string): string[] => t.split('\n').filter((l) => new RegExp(`^#\\d+=${type}\\(`).test(l));
const idDaLinha = (l: string): number => Number(/^#(\d+)=/.exec(l)![1]);
const refsNaLinha = (l: string): number[] => [...l.slice(l.indexOf('(')).matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

/** Todo `#n` citado tem de existir como entidade definida (texto entre aspas não é referência). */
function refsPendentes(t: string): number[] {
  const definidos = new Set([...t.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const semTextos = t.replace(/'(?:[^']|'')*'/g, "''");
  return [...semTextos.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((id) => !definidos.has(id));
}

/** Tipo IFC de cada entidade escrita, por id STEP. */
const tipoPorId = new Map<number, string>([...texto.matchAll(/^#(\d+)=([A-Z0-9]+)\(/gm)].map((m) => [Number(m[1]), m[2]!] as const));

/** Id do pavimento pelo GlobalId determinístico de `storey:<levelId>`. */
function pavimento(levelId: string): number {
  const guid = ifcGuid(`storey:${levelId}`);
  const linha = linhas(texto, 'IFCBUILDINGSTOREY').find((l) => l.includes(`'${guid}'`));
  if (linha === undefined) throw new Error(`Pavimento ${levelId} não foi escrito.`);
  return idDaLinha(linha);
}

/** Produtos contidos no pavimento (`IFCRELCONTAINEDINSPATIALSTRUCTURE`, o pavimento é o último atributo). */
function contidosNoPavimento(storeyId: number): number[] {
  const linha = linhas(texto, 'IFCRELCONTAINEDINSPATIALSTRUCTURE').find((l) => refsNaLinha(l).at(-1) === storeyId);
  if (linha === undefined) throw new Error('Pavimento sem IFCRELCONTAINEDINSPATIALSTRUCTURE.');
  return refsNaLinha(linha).slice(0, -1);
}

const tiposContidos = (storeyId: number, tipo: string): number[] => contidosNoPavimento(storeyId).filter((id) => tipoPorId.get(id) === tipo);

/** Produtos do tipo no pavimento: os contidos e os agregados a um contido (dispositivo dentro da caixa). */
function tiposNoPavimento(storeyId: number, tipo: string): number[] {
  const contidos = new Set(contidosNoPavimento(storeyId));
  const partes = linhas(texto, 'IFCRELAGGREGATES').flatMap((l) => {
    const [todo, ...filhos] = refsNaLinha(l);
    return contidos.has(todo!) ? filhos : [];
  });
  return [...contidos, ...partes].filter((id) => tipoPorId.get(id) === tipo);
}

describe('IFC do sobrado MEP: arquitetura e redes', () => {
  it('a fixture tem dois pavimentos e as instalações pedidas (água fria/quente, esgoto com declive, vent, pluvial, caixa, prumadas, elétrica e incêndio)', () => {
    expect(projeto.levels.map((l) => l.id)).toEqual(['lv_0', 'lv_1']);
    const familias = new Set(Object.values(projeto.elements).filter(isComponent).map((c) => c.familyId));
    for (const id of [
      'fam_tubo_agua_fria',
      'fam_tubo_aq',
      'fam_tubo_esgoto',
      'fam_tubo_vent',
      'fam_tubo_pluvial',
      'fam_caixa_dagua',
      'fam_prumada_af',
      'fam_prumada_esgoto',
      'fam_quadro_distribuicao_eletrico',
      'fam_eletroduto_rigido',
    ]) {
      expect(familias.has(id), id).toBe(true);
    }
    const esgotoComDeclive = Object.values(projeto.elements).filter((e) => isComponent(e) && e.familyId === 'fam_tubo_esgoto' && e.inclinacao !== undefined && e.inclinacao[0] !== 0);
    expect(esgotoComDeclive.length).toBeGreaterThan(0);
    expect(Object.keys(projeto.circuitosEletricos ?? {})).toHaveLength(4);
    expect(Object.keys(projeto.sistemasMep ?? {})).toHaveLength(7);
  });

  it('exporta as classes MEP dos dois pavimentos, com a arquitetura em volta', () => {
    expect(count(texto, 'IFCBUILDINGSTOREY')).toBe(2);
    expect(count(texto, 'IFCDOOR')).toBe(4);
    expect(count(texto, 'IFCWINDOW')).toBe(4);
    expect(count(texto, 'IFCSPACE')).toBe(6);
    expect(count(texto, 'IFCPIPESEGMENT')).toBeGreaterThan(30);
    expect(count(texto, 'IFCPIPEFITTING')).toBeGreaterThan(20);
    expect(count(texto, 'IFCSANITARYTERMINAL')).toBeGreaterThanOrEqual(4);
    expect(count(texto, 'IFCTANK')).toBeGreaterThanOrEqual(5);
    expect(count(texto, 'IFCBOILER')).toBe(1);
    expect(count(texto, 'IFCSTACKTERMINAL')).toBe(1);
    expect(count(texto, 'IFCCABLECARRIERSEGMENT')).toBeGreaterThanOrEqual(6);
    expect(count(texto, 'IFCJUNCTIONBOX')).toBeGreaterThanOrEqual(6);
    expect(count(texto, 'IFCOUTLET')).toBeGreaterThanOrEqual(4);
    expect(count(texto, 'IFCSWITCHINGDEVICE')).toBeGreaterThanOrEqual(2);
    expect(count(texto, 'IFCLIGHTFIXTURE')).toBeGreaterThanOrEqual(2);
    expect(count(texto, 'IFCELECTRICDISTRIBUTIONBOARD')).toBe(2);
    expect(count(texto, 'IFCFIRESUPPRESSIONTERMINAL')).toBeGreaterThanOrEqual(2);
    expect(count(texto, 'IFCALARM')).toBeGreaterThanOrEqual(2);
    expect(count(texto, 'IFCSENSOR')).toBeGreaterThanOrEqual(2);
  });

  it('as portas saem no produto e cada IFCRELCONNECTSPORTS liga duas portas existentes', () => {
    const portas = new Set(linhas(texto, 'IFCDISTRIBUTIONPORT').map(idDaLinha));
    const conexoes = linhas(texto, 'IFCRELCONNECTSPORTS');
    expect(portas.size).toBeGreaterThan(300);
    expect(conexoes).toHaveLength(114);
    for (const linha of conexoes) {
      const refs = refsNaLinha(linha);
      expect(refs).toHaveLength(2);
      for (const id of refs) expect(portas.has(id), `porta ${id}`).toBe(true);
    }
    // Toda porta é aninhada no produto por IFCRELNESTS (IFC4), e nenhuma porta fica de fora.
    const aninhadas = new Set<number>();
    // O outro IFCRELNESTS do arquivo é o de dispositivo na caixa: entram aqui só os de portas.
    for (const linha of linhas(texto, 'IFCRELNESTS')) {
      const filhos = refsNaLinha(linha).slice(1);
      if (portas.has(filhos[0]!)) for (const id of filhos) aninhadas.add(id);
    }
    expect([...aninhadas].sort((a, b) => a - b)).toEqual([...portas].sort((a, b) => a - b));
    expect(refsPendentes(texto)).toEqual([]);
  });

  it('os sete sistemas e os quatro circuitos são grupos com membros e apontam para o edifício', () => {
    const sistemas = linhas(texto, 'IFCDISTRIBUTIONSYSTEM');
    const circuitos = linhas(texto, 'IFCDISTRIBUTIONCIRCUIT');
    expect(sistemas).toHaveLength(7);
    expect(circuitos).toHaveLength(4);
    for (const tipo of ['DOMESTICCOLDWATER', 'DOMESTICHOTWATER', 'SEWAGE', 'VENT', 'RAINWATER', 'FIREPROTECTION']) {
      expect(sistemas.some((l) => l.includes(`.${tipo}.`)), tipo).toBe(true);
    }
    expect(sistemas.some((l) => l.includes('.ELECTRICAL.'))).toBe(true);
    for (const nome of ['Eletroduto', 'Esgoto', 'Pluvial']) expect(sistemas.some((l) => l.includes(`'${nome}'`)), nome).toBe(true);
    expect(circuitos.map((l) => /,'(C\d)',/.exec(l)?.[1]).sort()).toEqual(['C1', 'C2', 'C3', 'C4']);
    expect((texto.match(/'Hestia_Circuito'/g) ?? [])).toHaveLength(4);

    // A relação de serviços é (RelatingSystem, RelatedBuildings): primeiro o sistema/circuito, depois o edifício.
    const servicos = linhas(texto, 'IFCRELSERVICESBUILDINGS');
    expect(servicos).toHaveLength(11);
    const grupos = new Set([...sistemas, ...circuitos].map(idDaLinha));
    const edificio = idDaLinha(linhas(texto, 'IFCBUILDING')[0]!);
    for (const linha of servicos) {
      const refs = refsNaLinha(linha);
      expect(refs).toHaveLength(2);
      expect(grupos.has(refs[0]!)).toBe(true);
      expect(refs[1]).toBe(edificio);
    }
  });

  it('os condutores saem por pavimento: 14 cabos, 7 contidos no térreo e 7 no pavimento superior', () => {
    expect(count(texto, 'IFCCABLESEGMENT')).toBe(14);
    expect((texto.match(/'Hestia_Condutor'/g) ?? [])).toHaveLength(14);
    const terreo = pavimento('lv_0');
    const superior = pavimento('lv_1');
    const cabosTerreo = tiposContidos(terreo, 'IFCCABLESEGMENT');
    const cabosSuperior = tiposContidos(superior, 'IFCCABLESEGMENT');
    expect(cabosTerreo).toHaveLength(7);
    expect(cabosSuperior).toHaveLength(7);
    expect(new Set([...cabosTerreo, ...cabosSuperior]).size).toBe(14);
    // Cada pavimento tem a sua rede: tubos/condutos, caixas e pontos contidos nele.
    for (const storey of [terreo, superior]) {
      expect(tiposNoPavimento(storey, 'IFCPIPESEGMENT').length).toBeGreaterThan(0);
      expect(tiposNoPavimento(storey, 'IFCCABLECARRIERSEGMENT').length).toBeGreaterThan(0);
      expect(tiposNoPavimento(storey, 'IFCJUNCTIONBOX').length).toBeGreaterThan(0);
      expect(tiposNoPavimento(storey, 'IFCOUTLET').length).toBeGreaterThan(0);
      expect(tiposNoPavimento(storey, 'IFCLIGHTFIXTURE').length).toBeGreaterThan(0);
    }
  });

  it('é determinístico: o mesmo projeto exportado duas vezes dá o mesmo texto', () => {
    expect(projectIfc(projetoSobradoMep(), DATA)).toBe(texto);
  });
});
