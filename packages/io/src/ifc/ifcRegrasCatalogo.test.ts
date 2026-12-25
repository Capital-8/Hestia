import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  GERADORES_CORTINA,
  GERADORES_MOVEIS,
  classeIfcDaFamilia,
  createEmptyProject,
  makePool,
  type Component,
  type Familia,
  type Localizacao,
  type Project,
} from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

/** Classes IFC4 que uma ocorrência não pode usar: obsoletas, abstratas ou genéricas de fluxo. */
const CLASSES_PROIBIDAS: ReadonlySet<string> = new Set([
  // IFC102: entidades obsoletas no IFC4.
  'IFC2DCOMPOSITECURVE', 'IFCBEAMSTANDARDCASE', 'IFCCONNECTIONPORTGEOMETRY', 'IFCCOLUMNSTANDARDCASE',
  'IFCDOORSTANDARDCASE', 'IFCDOORSTYLE', 'IFCDOORSTYLEOPERATIONENUM', 'IFCELECTRICALELEMENT', 'IFCEQUIPMENTELEMENT',
  'IFCFACEBASEDSURFACEMODEL', 'IFCMATERIALCLASSIFICATIONRELATIONSHIP', 'IFCMATERIALLIST', 'IFCMEMBERSTANDARDCASE',
  'IFCNULLSTYLE', 'IFCOBJECTTYPEENUM', 'IFCOPENINGSTANDARDCASE', 'IFCPLATESTANDARDCASE',
  'IFCPRESENTATIONSTYLEASSIGNMENT', 'IFCPROXY', 'IFCRELCOVERSBLDGELEMENTS', 'IFCRELCOVERSSPACES',
  'IFCSLABELEMENTEDCASE', 'IFCSLABSTANDARDCASE', 'IFCTEXTLITERAL', 'IFCWALLELEMENTEDCASE', 'IFCWALLSTANDARDCASE',
  'IFCWINDOWSTANDARDCASE', 'IFCWINDOWSTYLE', 'IFCWINDOWSTYLEOPERATIONENUM',
  // IFC102: classes genéricas de fluxo não podem ser instanciadas diretamente.
  'IFCFLOWFITTING', 'IFCFLOWSEGMENT', 'IFCFLOWTERMINAL', 'IFCFLOWCONTROLLER', 'IFCFLOWMOVINGDEVICE',
  'IFCFLOWSTORAGEDEVICE', 'IFCFLOWTREATMENTDEVICE', 'IFCENERGYCONVERSIONDEVICE',
  // Classes abstratas do IFC4.
  'IFCADDRESS', 'IFCBOUNDARYCONDITION', 'IFCBOUNDEDCURVE', 'IFCBOUNDEDSURFACE', 'IFCBSPLINECURVE', 'IFCBSPLINESURFACE',
  'IFCBUILDINGELEMENT', 'IFCBUILDINGELEMENTTYPE', 'IFCCARTESIANPOINTLIST', 'IFCCARTESIANTRANSFORMATIONOPERATOR',
  'IFCCOLOURSPECIFICATION', 'IFCCONIC', 'IFCCONNECTIONGEOMETRY', 'IFCCONSTRAINT', 'IFCCONSTRUCTIONRESOURCE',
  'IFCCONSTRUCTIONRESOURCETYPE', 'IFCCONTEXT', 'IFCCONTROL', 'IFCCOORDINATEOPERATION', 'IFCCOORDINATEREFERENCESYSTEM',
  'IFCCSGPRIMITIVE3D', 'IFCCURVE', 'IFCDISTRIBUTIONCONTROLELEMENTTYPE', 'IFCDISTRIBUTIONFLOWELEMENTTYPE', 'IFCELEMENT',
  'IFCELEMENTARYSURFACE', 'IFCELEMENTCOMPONENT', 'IFCELEMENTCOMPONENTTYPE', 'IFCELEMENTTYPE',
  'IFCENERGYCONVERSIONDEVICETYPE', 'IFCEXTENDEDPROPERTIES', 'IFCEXTERNALINFORMATION', 'IFCEXTERNALREFERENCE',
  'IFCEXTERNALSPATIALSTRUCTUREELEMENT', 'IFCFEATUREELEMENT', 'IFCFEATUREELEMENTADDITION', 'IFCFEATUREELEMENTSUBTRACTION',
  'IFCFLOWCONTROLLERTYPE', 'IFCFLOWFITTINGTYPE', 'IFCFLOWMOVINGDEVICETYPE', 'IFCFLOWSEGMENTTYPE',
  'IFCFLOWSTORAGEDEVICETYPE', 'IFCFLOWTERMINALTYPE', 'IFCFLOWTREATMENTDEVICETYPE', 'IFCGEOMETRICREPRESENTATIONITEM',
  'IFCINDEXEDTEXTUREMAP', 'IFCLIGHTSOURCE', 'IFCMANIFOLDSOLIDBREP', 'IFCMATERIALDEFINITION', 'IFCMATERIALUSAGEDEFINITION',
  'IFCNAMEDUNIT', 'IFCOBJECT', 'IFCOBJECTDEFINITION', 'IFCOBJECTPLACEMENT', 'IFCPARAMETERIZEDPROFILEDEF',
  'IFCPHYSICALQUANTITY', 'IFCPHYSICALSIMPLEQUANTITY', 'IFCPLACEMENT', 'IFCPOINT', 'IFCPORT', 'IFCPREDEFINEDCOLOUR',
  'IFCPREDEFINEDCURVEFONT', 'IFCPREDEFINEDITEM', 'IFCPREDEFINEDPROPERTIES', 'IFCPREDEFINEDPROPERTYSET',
  'IFCPREDEFINEDTEXTFONT', 'IFCPRESENTATIONITEM', 'IFCPRESENTATIONSTYLE', 'IFCPROCESS', 'IFCPRODUCT',
  'IFCPRODUCTREPRESENTATION', 'IFCPROPERTY', 'IFCPROPERTYABSTRACTION', 'IFCPROPERTYDEFINITION', 'IFCPROPERTYSETDEFINITION',
  'IFCPROPERTYTEMPLATE', 'IFCPROPERTYTEMPLATEDEFINITION', 'IFCQUANTITYSET', 'IFCREINFORCINGELEMENT',
  'IFCREINFORCINGELEMENTTYPE', 'IFCRELASSIGNS', 'IFCRELASSOCIATES', 'IFCRELATIONSHIP', 'IFCRELCONNECTS',
  'IFCRELDECOMPOSES', 'IFCRELDEFINES', 'IFCREPRESENTATION', 'IFCREPRESENTATIONCONTEXT', 'IFCREPRESENTATIONITEM',
  'IFCRESOURCE', 'IFCRESOURCELEVELRELATIONSHIP', 'IFCROOT', 'IFCSCHEDULINGTIME', 'IFCSHAPEMODEL', 'IFCSIMPLEPROPERTY',
  'IFCSOLIDMODEL', 'IFCSPATIALELEMENT', 'IFCSPATIALELEMENTTYPE', 'IFCSPATIALSTRUCTUREELEMENT',
  'IFCSPATIALSTRUCTUREELEMENTTYPE', 'IFCSTRUCTURALACTION', 'IFCSTRUCTURALACTIVITY', 'IFCSTRUCTURALCONNECTION',
  'IFCSTRUCTURALCONNECTIONCONDITION', 'IFCSTRUCTURALITEM', 'IFCSTRUCTURALLOAD', 'IFCSTRUCTURALLOADORRESULT',
  'IFCSTRUCTURALLOADSTATIC', 'IFCSTRUCTURALMEMBER', 'IFCSTRUCTURALREACTION', 'IFCSTYLEMODEL', 'IFCSURFACE',
  'IFCSURFACETEXTURE', 'IFCSWEPTAREASOLID', 'IFCSWEPTSURFACE', 'IFCTESSELLATEDFACESET', 'IFCTESSELLATEDITEM',
  'IFCTEXTURECOORDINATE', 'IFCTIMESERIES', 'IFCTOPOLOGICALREPRESENTATIONITEM', 'IFCTYPEPROCESS', 'IFCTYPERESOURCE',
  'IFCWORKCONTROL',
]);

const CATALOGO: readonly Familia[] = [
  ...new Map(
    [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP, ...GERADORES_MOVEIS, ...GERADORES_CORTINA].map((f) => [f.id, f] as const),
  ).values(),
];

describe('catálogo IFC: classes de ocorrência válidas', () => {
  it('nenhuma família do catálogo resolve para classe obsoleta, abstrata ou genérica de fluxo', () => {
    for (const f of CATALOGO) {
      const classe = classeIfcDaFamilia(f).toUpperCase();
      expect(CLASSES_PROIBIDAS.has(classe), `${f.id}: ${classe}`).toBe(false);
    }
  });

  it('exportar uma instância de cada família do catálogo não emite classe proibida', () => {
    const p = createEmptyProject('Catálogo IFC');
    p.componentFamilies = {};
    CATALOGO.forEach((f, i) => {
      p.componentFamilies![f.id] = structuredClone(f);
      const comp: Component = {
        id: `c_${f.id}`,
        kind: 'component',
        familyId: f.id,
        typeId: null,
        levelId: 'lv_0',
        order: i + 1,
        x: (i % 20) * 3,
        y: Math.floor(i / 20) * 3,
        z: 0,
        rotation: 0,
        mirrored: false,
        mark: '',
      };
      p.elements[comp.id] = comp;
    });
    const text = exportIfc(p, EMPTY, { timestamp: TS });
    const classesEmitidas = [...text.matchAll(/^#\d+=(IFC[A-Z0-9]+)\(/gm)].map((m) => m[1]!);
    expect(classesEmitidas.length).toBeGreaterThan(0);
    const proibidas = [...new Set(classesEmitidas.filter((c) => CLASSES_PROIBIDAS.has(c)))];
    expect(proibidas).toEqual([]);
  }, 120_000);
});

/** Ids `#n` citados em uma lista/atributo STEP. */
const refsIn = (value: string): number[] => [...value.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

describe('IFC106: material só sai quando usado e sempre ligado', () => {
  const piscina = (): Project => {
    const p = createEmptyProject('Piscina e materiais');
    const m = (id: string, name: string, color: string): Project['materials'][string] => ({
      id, name, color, hatch: 'none', gloss: 0.2, opacity: 1, cost: 0, unit: 'm2',
    });
    p.materials = {
      ...p.materials,
      mat_revest: m('mat_revest', 'Revestimento', '#336699'),
      mat_agua: m('mat_agua', 'Agua', '#66aadd'),
      mat_sobra: m('mat_sobra', 'Material sem uso', '#ff0000'),
    };
    const poolBase = p.poolTypes?.pool_alvenaria;
    if (!poolBase) throw new Error('tipo de piscina padrão ausente');
    p.poolTypes = {
      ...p.poolTypes,
      pool_teste: {
        ...poolBase,
        id: 'pool_teste',
        wallMaterialId: 'mat_revest',
        waterMaterialId: 'mat_agua',
      },
    };
    p.elements.p1 = {
      ...makePool({ id: 'p1', levelId: 'lv_0', typeId: 'pool_teste', mark: 'PI-01', params: { center: { x: 0, y: 0 }, width: 4, length: 8 } }),
      order: 0,
    };
    return p;
  };

  it('material sem uso não sai; os usados saem ligados a produto por IFCRELASSOCIATESMATERIAL', () => {
    const p = piscina();
    const text = exportIfc(p, EMPTY, { timestamp: TS });
    expect(text).not.toContain("IFCMATERIAL('Material sem uso'");
    expect(text).not.toContain("IFCSURFACESTYLE('Material sem uso'");
    expect(text).toContain("IFCMATERIAL('Revestimento'");
    expect(text).toContain("IFCMATERIAL('Agua'");
    expect(count(text, 'IFCMATERIALDEFINITIONREPRESENTATION')).toBe(count(text, 'IFCMATERIAL'));

    const byId = new Map<number, string>();
    for (const m of text.matchAll(/^#(\d+)=(.*);$/gm)) byId.set(Number(m[1]), m[2]!);
    const materiais = [...byId].filter(([, body]) => body.startsWith('IFCMATERIAL(')).map(([id]) => id);
    expect(materiais.length).toBe(2);
    const ligados = new Set<number>();
    const ligarMateriais = (value: string): void => {
      for (const r of refsIn(value)) {
        const body = byId.get(r);
        if (!body) continue;
        if (body.startsWith('IFCMATERIAL(')) ligados.add(r);
        else if (body.startsWith('IFCMATERIALLAYER(')) ligarMateriais(body);
        else if (body.startsWith('IFCMATERIALCONSTITUENT(')) ligarMateriais(body);
        else if (body.startsWith('IFCMATERIALCONSTITUENTSET(')) ligarMateriais(body);
      }
    };
    for (const [, body] of byId) {
      if (!body.startsWith('IFCRELASSOCIATESMATERIAL(')) continue;
      ligarMateriais(body);
    }
    expect(materiais.filter((id) => !ligados.has(id))).toEqual([]);
    expect(count(text, 'IFCRELASSOCIATESMATERIAL')).toBe(1);
  });
});

describe('georreferência do projeto no IFC', () => {
  const localizacao: Localizacao = {
    origemE: 333000,
    origemN: 7394000,
    cotaZero: 760,
    norteVerdadeiro: Math.PI / 6,
    utmZona: 23,
    hemisferio: 'S',
  };

  it('com localização exporta IfcProjectedCRS e IfcMapConversion; sem localização não inventa CRS', () => {
    const sem = createEmptyProject('Sem localização');
    const semTexto = exportIfc(sem, EMPTY, { timestamp: TS });
    expect(semTexto).not.toContain('IFCPROJECTEDCRS');
    expect(semTexto).not.toContain('IFCMAPCONVERSION');

    const com: Project = { ...createEmptyProject('Com localização'), localizacao };
    const comTexto = exportIfc(com, EMPTY, { timestamp: TS });
    expect(comTexto).toContain('IFCPROJECTEDCRS');
    expect(comTexto).toContain('IFCMAPCONVERSION');
    expect(comTexto).toContain("'EPSG:31983'");
  });
});
