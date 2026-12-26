/**
 * Conferência rápida do IFC exportado (sem Python): o projeto com todos os elementos, o sobrado com instalações e uma
 * instância de cada família da biblioteca passam sem violação; e um IFC sintético com cada defeito é acusado. A
 * conferência completa (esquema, EXPRESS e regras normativas) é a de `scripts/ifc-quality`.
 */
import { describe, expect, it } from 'vitest';
import { importIfc } from '../../packages/io/src/index.ts';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, createEmptyProject, type Component, type Project } from '../../packages/model/src/index.ts';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';
import { projetoSobradoMep } from '../../scripts/ifc-quality/fixture-sobrado.ts';
import { projetoTodosOsElementos } from '../../scripts/ifc-quality/fixture-todos.ts';
import { conferirTextoIfc } from './conferirTexto.ts';

const DATA = new Date('2026-10-29T00:00:00Z');

/** Uma instância de cada família da biblioteca, lado a lado: cobre todas as classes, tipos e conjuntos que o catálogo gera. */
function projetoDaBiblioteca(): Project {
  const p = createEmptyProject('Catálogo');
  p.componentFamilies = {};
  [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP].forEach((familia, i) => {
    p.componentFamilies![familia.id] = familia;
    const comp: Component = {
      id: `cat_${familia.id}`,
      kind: 'component',
      familyId: familia.id,
      typeId: familia.tipoPadrao ?? familia.tipos[0]?.id ?? null,
      levelId: 'lv_0',
      order: i,
      x: (i % 25) * 3,
      y: Math.floor(i / 25) * 3,
      z: 0,
      rotation: 0.3,
      mirrored: false,
      mark: '',
    };
    p.elements[comp.id] = comp;
  });
  return p;
}

describe('conferência rápida do IFC', () => {
  it.each([
    ['todos os elementos', projetoTodosOsElementos],
    ['sobrado com instalações', projetoSobradoMep],
    ['uma de cada família da biblioteca', projetoDaBiblioteca],
  ])('%s: nenhuma violação', (_nome, montar) => {
    const falhas = conferirTextoIfc(projectIfc(montar(), DATA));
    expect([...new Set(falhas.map((f) => f.replace(/#\d+ /g, '')))]).toEqual([]);
  }, 60_000);

  it('acusa cada defeito num IFC sintético', () => {
    const ifc = [
      'ISO-10303-21;',
      'HEADER;',
      "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
      "FILE_NAME('x','2026-01-01T00:00:00',(''),(''),'Hestia','Hestia','');",
      "FILE_SCHEMA(('IFC4'));",
      'ENDSEC;',
      'DATA;',
      "#1=IFCCARTESIANPOINT((0.,0.,0.));",
      '#2=IFCDIRECTION((1.,0.,0.));',
      '#3=IFCAXIS2PLACEMENT3D(#1,$,#2);',
      "#4=IFCSENSORTYPE('a',$,'t',$,$,$,$,$,$,.SMOKESENSOR.);",
      "#5=IFCPROPERTYSINGLEVALUE('LuminousFlux',$,IFCREAL(1.),$);",
      "#6=IFCPROPERTYSET('b',$,'Pset_LightFixtureTypeCommon',$,(#5));",
      "#7=IFCRELDEFINESBYPROPERTIES('c',$,$,$,(#4),#6);",
      "#8=IFCWINDOW('d',$,'j',$,$,$,$,$,$,$,$,$,$);",
      "#9=IFCWINDOWPANELPROPERTIES('e',$,'j',$,.TOPHUNG.,.LEFT.,$,$,$);",
      "#10=IFCRELDEFINESBYPROPERTIES('f',$,$,$,(#8),#9);",
      "#11=IFCSENSOR('g',$,'s',$,$,$,$,$,.SMOKESENSOR.);",
      "#12=IFCRELDEFINESBYTYPE('h',$,$,$,(#11),#4);",
      "#13=IFCDISTRIBUTIONPORT('i',$,$,$,$,$,$,.SOURCE.,.CONDUIT.,.ELECTRICAL.);",
      "#14=IFCMEMBER('j',$,$,$,$,$,$,$,.RAIL.);",
      "#15=IFCPROPERTYSET('k',$,'Pset_HestiaFamilia',$,(#5));",
      "#16=IFCRELASSOCIATESMATERIAL('l',$,$,$,(#8),#1);",
      "#17=IFCRELASSOCIATESMATERIAL('m',$,$,$,(#8),#1);",
      'ENDSEC;',
      'END-ISO-10303-21;',
    ].join('\n');
    const falhas = conferirTextoIfc(ifc).join('\n');
    for (const codigo of ['A1:', 'A2:', 'A3:', 'A4:', 'A5:', 'A6:', 'A7:', 'Material:']) expect(falhas).toContain(codigo);
    expect(falhas).toContain('CONDUIT');
    expect(falhas).toContain('RAIL');
    expect(falhas).toContain('Pset_HestiaFamilia');
    expect(falhas).toContain('LuminousFlux');
  });
});

/** O mesmo arquivo com os nomes de conjunto que as versões anteriores gravavam. */
const comNomesAntigos = (ifc: string): string =>
  ifc
    .replaceAll("'Hestia_Familia'", "'Pset_HestiaFamilia'")
    .replaceAll("'Hestia_Circuito'", "'Pset_Hestia_Circuito'")
    .replaceAll("'Hestia_Luminaria'", "'Pset_LightFixtureTypeCommon'");

/** Arquivo "de outro programa": sem o registro nativo, só as propriedades, para a volta depender dos nomes lidos. */
const semRegistro = (ifc: string): string => ifc.replaceAll("'Hestia_Element'", "'Outro_Element'").replaceAll("'HestiaJSON'", "'OutroJSON'");

describe('ida e volta com os conjuntos antigos', () => {
  it('arquivo gravado com os nomes antigos volta igual ao novo, com e sem o registro nativo', () => {
    const novo = projectIfc(projetoSobradoMep(), DATA);
    expect(comNomesAntigos(novo)).not.toBe(novo);
    for (const preparar of [(t: string) => t, semRegistro]) {
      const a = importIfc(preparar(novo)).project;
      const b = importIfc(preparar(comNomesAntigos(novo))).project;
      // O nome do conjunto de origem fica registrado nas propriedades dos objetos genéricos: é a única diferença aceita.
      const comNomeNovo = JSON.stringify(b.elements).replaceAll('Pset_HestiaFamilia', 'Hestia_Familia').replaceAll('Pset_Hestia_Circuito', 'Hestia_Circuito');
      expect(JSON.parse(comNomeNovo)).toEqual(JSON.parse(JSON.stringify(a.elements)));
    }
  }, 60_000);

  it('a luminária de fora recupera a fotometria do conjunto novo e do antigo', () => {
    const projeto = projetoDaBiblioteca();
    const luz = Object.values(projeto.elements).find((e) => e.kind === 'component' && projeto.componentFamilies![e.familyId]!.luz)!;
    projeto.elements = { [luz.id]: luz };
    const novo = semRegistro(projectIfc(projeto, DATA));
    for (const texto of [novo, comNomesAntigos(novo)]) {
      const voltou = Object.values(importIfc(texto).project.elements).find((e) => e.kind === 'component') as Component;
      expect(voltou.familyId).toBe((luz as Component).familyId);
      expect(Object.keys(voltou.values ?? {}).length).toBeGreaterThan(0);
    }
  });
});
