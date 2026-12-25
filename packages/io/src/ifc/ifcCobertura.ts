/**
 * Cobertura IFC: o destino de CADA tipo de elemento do modelo (regra R1 de `docs/ifc/regras-exportacao.md`).
 *
 * A tabela é tipada por `Element['kind']`: criar um tipo de elemento novo sem declarar aqui o destino IFC não compila.
 * Quem cria uma ferramenta preenche a entrada (classes IFC, módulo que escreve, prefixos de GlobalId) ou declara
 * "nao-exportado" com o motivo, e leva o tipo para a fixture "todos os elementos" (R2, `scripts/ifc-quality/`).
 */
import type { Element } from '@hestia/model';

export type TipoElemento = Element['kind'];

/** Elemento que vira produto IFC. */
export interface CoberturaExportada {
  status: 'exportado';
  /** Classes IFC principais que o tipo gera (com o `PredefinedType` quando há). */
  classes: readonly string[];
  /** Módulo(s) de `packages/io/src/ifc/` que as escrevem. */
  modulo: string;
  /**
   * Onde o tipo é exercitado de ponta a ponta (R2): `todos` = fixture "todos os elementos" (`scripts/ifc-quality/fixture-todos.ts`);
   * `wasm` = só roda com o kernel (arquivo de teste `tests/kernel-*.wasm.test.ts` indicado em `teste`).
   */
  fixture: 'todos' | { wasm: string };
  /** Prefixos do GlobalId do produto (`gid('<prefixo>:<id>')`), onde o pset `Hestia_Element` se anexa. */
  prefixos: readonly string[];
}

/** Elemento que não vira produto IFC: o motivo é obrigatório, e `decisao` diz se é definitivo ou ainda a decidir. */
export interface CoberturaOmitida {
  status: 'nao-exportado';
  motivo: string;
  decisao: 'definitivo' | 'pendente';
}

export type Cobertura = CoberturaExportada | CoberturaOmitida;

const ok = (classes: readonly string[], modulo: string, prefixos: readonly string[], fixture: CoberturaExportada['fixture'] = 'todos'): CoberturaExportada => ({
  status: 'exportado',
  classes,
  modulo,
  prefixos,
  fixture,
});

export const COBERTURA_IFC: Record<TipoElemento, Cobertura> = {
  wall: ok(['IfcWall', 'IfcCurtainWall'], 'ifcExport.ts, ifcCurtainWall.ts', ['wall', 'curtain']), // parede reta na fixture; a cortina só com o kernel (tests/kernel-cortina*.wasm.test.ts)
  door: ok(['IfcDoor', 'IfcDoorType'], 'ifcExport.ts, ifcOpeningTypes.ts', ['door']),
  window: ok(['IfcWindow', 'IfcWindowType'], 'ifcExport.ts, ifcOpeningTypes.ts', ['window']),
  floor: ok(['IfcSlab (FLOOR)'], 'ifcElements.ts', ['floor']),
  slab: ok(['IfcSlab (BASESLAB)'], 'ifcElements.ts', ['slab']),
  ceiling: ok(['IfcCovering (CEILING)'], 'ifcElements.ts', ['ceiling', 'ceil']),
  roof: ok(['IfcRoof', 'IfcSlab (ROOF)'], 'ifcElements.ts', ['roof']),
  stair: ok(['IfcStair', 'IfcStairFlight'], 'ifcElements.ts', ['stair']),
  ramp: ok(['IfcRamp', 'IfcRampFlight'], 'ifcElements.ts', ['ramp']),
  pool: ok(['IfcBuildingElementProxy'], 'ifcPool.ts', ['pool']),
  railing: ok(['IfcRailing'], 'ifcGuardaCorpo.ts', ['railing'], { wasm: 'tests/kernel-gc-integracao.wasm.test.ts' }),
  brise: ok(['IfcShadingDevice'], 'ifcBrise.ts', ['brise']),
  planta: ok(['IfcGeographicElement (USERDEFINED VEGETATION)'], 'ifcVegetacao.ts', ['planta']),
  espalhamento: ok(['IfcGeographicElement (USERDEFINED VEGETATION)'], 'ifcVegetacao.ts', ['planta']), // uma por planta gerada; o id carrega o do espalhamento
  trepadeira: { status: 'nao-exportado', motivo: 'A trepadeira é folhagem de fachada (cobertura de uma face); não tem produto próprio no IFC, v1.', decisao: 'definitivo' },
  mass: ok(['IfcBuildingElementProxy'], 'ifcMassa.ts', ['mass'], { wasm: 'tests/kernel-massa-exporta.wasm.test.ts' }),
  terrain: ok(['IfcGeographicElement (TERRAIN)'], 'ifcTerreno.ts', [], { wasm: 'tests/kernel-terreno-x1.wasm.test.ts' }),
  terrainRegion: { status: 'nao-exportado', motivo: 'A região já está resolvida na malha do terreno; não sai produto próprio (A.7, v1).', decisao: 'definitivo' },
  lot: ok(['IfcAnnotation'], 'ifcLote.ts', ['lote']), // contorno do lote como IfcPolyline fechada numa IfcAnnotation sob o IfcSite (o IfcSite não admite representação, SPS008)
  room: ok(['IfcSpace'], 'ifcSpaces.ts', ['space', 'room', 'ifcspace']),
  generic: ok(['IfcBuildingElementProxy'], 'ifcGeneric.ts', ['generic']),
  cad: { status: 'nao-exportado', motivo: 'O CAD importado é desenho de referência, não produto.', decisao: 'definitivo' },
  column: ok(['IfcColumn'], 'ifcStructural.ts', ['column', 'col']),
  beam: ok(['IfcBeam'], 'ifcStructural.ts', ['beam']),
  footing: ok(['IfcFooting'], 'ifcStructural.ts', ['footing', 'foot']),
  pile: { status: 'nao-exportado', motivo: 'A exportação IFC de estacas isoladas ainda não está implementada nesta versão.', decisao: 'pendente' },
  component: ok(['IfcFurniture', 'IfcLightFixture'], 'ifcComponentes.ts', ['component']),
  furniture: ok(['IfcFurniture'], 'ifcMovel.ts', ['movel']), // móvel importado: malha das peças do bloco no mundo; asset sem malha vira aviso
};

/** Prefixos de GlobalId do produto do tipo (vazio quando não há produto). */
export function prefixosDoTipo(kind: TipoElemento): readonly string[] {
  const c = COBERTURA_IFC[kind];
  return c.status === 'exportado' ? c.prefixos : [];
}
