import { isComponent, resolverFonteDeLuz, type Component, type FonteDeLuz, type Project } from '@hestia/model';
import { caixaDoComponente, malhaDoComponente, resolverComponente, type ResolucaoFamilia } from '@hestia/engine';
import { gid, optStr, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { faceSetOf, tessellatedShape } from './ifcGeneric.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { localPlacement } from './ifcSolids.ts';
import { en, OMIT, ref, stepString } from './ifcStep.ts';

/** Nome do property set dos componentes de marcenaria e equipamentos colocados no projeto. */
const PSET_NAME = 'Pset_Hestia_Componente';

/** Property set próprio da luminária (`LUMINARIA §5 L6`): fluxo, temperatura, feixe, fontes e sombra. */
export const PSET_LUZ = 'Pset_LightFixtureTypeCommon';

/** `PredefinedType` do IFC4 para cada tipo de fonte de luz (spot = fonte direcional; as demais, pontual). */
const PREDEFINIDO_DA_LUZ: Record<FonteDeLuz['tipo'], string> = {
  pontual: 'POINTSOURCE',
  spot: 'DIRECTIONSOURCE',
  hemisferica: 'POINTSOURCE',
  area: 'POINTSOURCE',
};

/** Nome do produto: o nome da família e a marca, quando a instância tem uma. */
function nomeDoComponente(p: Project, comp: Component): string {
  const familia = p.componentFamilies?.[comp.familyId]?.nome ?? comp.familyId;
  const marca = comp.mark.trim();
  return marca ? `${familia} ${marca}` : familia;
}

/** Propriedades do componente: família, tipo, marca, dimensões da caixa (mm) e a quantidade de peças não vazias. */
function propriedadesDoComponente(p: Project, comp: Component, res: ResolucaoFamilia): Array<[string, PropValue]> {
  const props: Array<[string, PropValue]> = [
    ['Familia', comp.familyId],
    ['Tipo', comp.typeId ?? 'padrao'],
    ['Marca', comp.mark],
    ['Pecas', res.pecas.filter((q) => !q.vazio).length],
  ];
  const caixa = caixaDoComponente(p, comp, res);
  if (caixa) {
    // A caixa vem em metros; o pset publica as três medidas em milímetros, como o resto da família.
    props.push(
      ['Largura', (caixa.max[0] - caixa.min[0]) * 1000],
      ['Altura', (caixa.max[2] - caixa.min[2]) * 1000],
      ['Profundidade', (caixa.max[1] - caixa.min[1]) * 1000],
    );
  }
  return props;
}

/** Propriedades da luminária: referência da família/tipo e a fotometria efetiva da instância (lm, K, °). */
export function propriedadesDaLuz(comp: Component, luz: FonteDeLuz): Array<[string, PropValue]> {
  const props: Array<[string, PropValue]> = [
    ['Reference', comp.familyId],
    ['Familia', comp.familyId],
    ['Tipo', comp.typeId ?? 'padrao'],
    ['LightType', luz.tipo],
    ['NumberOfSources', 1],
    ['LuminousFlux', luz.fluxoLm],
    ['CastsShadow', luz.projetaSombra],
  ];
  if (luz.cor.modo === 'kelvin' && typeof luz.cor.kelvin === 'number') props.push(['ColorTemperature', luz.cor.kelvin]);
  else if (typeof luz.cor.rgb === 'string') props.push(['ColorRgb', luz.cor.rgb]);
  if (luz.conesGraus) props.push(['BeamAngle', luz.conesGraus.externo], ['InnerBeamAngle', luz.conesGraus.interno]);
  if (luz.forma) props.push(['Shape', luz.forma]);
  return props;
}

/**
 * Malha do componente em coordenadas LOCAIS da família (m): desfaz a translação, a rotação e o espelho de
 * `malhaDoComponente` (que devolve o mundo), para o `IfcLocalPlacement` carregar posição e rotação de verdade — é o que
 * permite ler a instância de volta sem a extensão Hestia.
 */
function malhaLocal(malha: { positions: ArrayLike<number>; indices: ArrayLike<number> }, comp: Component, elev: number): { positions: number[]; indices: ArrayLike<number> } {
  const cos = Math.cos(comp.rotation);
  const sen = Math.sin(comp.rotation);
  const baseZ = elev + comp.z;
  const positions = new Array<number>(malha.positions.length);
  for (let i = 0; i < malha.positions.length; i += 3) {
    const dx = malha.positions[i]! - comp.x;
    const dy = malha.positions[i + 1]! - comp.y;
    const rx = dx * cos + dy * sen;
    const ry = -dx * sen + dy * cos;
    positions[i] = comp.mirrored ? -rx : rx;
    positions[i + 1] = ry;
    positions[i + 2] = malha.positions[i + 2]! - baseZ;
  }
  return { positions, indices: malha.indices };
}

/**
 * Luminária (família com bloco `luz`): `IFCLIGHTFIXTURE` (IFC4) com `ObjectType` = família, `PredefinedType` coerente
 * com o tipo (spot = `.DIRECTIONSOURCE.`, demais = `.POINTSOURCE.`), posição/rotação no `IfcLocalPlacement` e o corpo
 * local. O `Pset_LightFixtureTypeCommon` leva fluxo (lm), temperatura (K), feixe (°), fontes (1) e sombra.
 */
function addLuminaria(c: IfcCtx, comp: Component, luz: FonteDeLuz, res: ResolucaoFamilia): void {
  const st = storeyOf(c, comp.levelId);
  if (!st) return;
  const malha = malhaDoComponente(c.p, comp, res).solidas;
  const faceSet = faceSetOf(c.w, malhaLocal(malha, comp, st.elev), 0);
  const shape = faceSet === null ? OMIT : ref(tessellatedShape(c.w, c.ctx, faceSet));
  const place = localPlacement(c.w, st.place, [comp.x, comp.y, comp.z], { x: Math.cos(comp.rotation), y: Math.sin(comp.rotation) });
  const produto = c.w.add('IFCLIGHTFIXTURE', [
    gid(`component:${comp.id}`),
    OMIT,
    stepString(nomeDoComponente(c.p, comp)),
    OMIT,
    stepString(comp.familyId),
    ref(place),
    shape,
    optStr(comp.mark.trim() || undefined),
    en(PREDEFINIDO_DA_LUZ[luz.tipo]),
  ]);
  st.contained.push(produto);
  addPropertySet(c, `pset:component:${comp.id}`, PSET_NAME, propriedadesDoComponente(c.p, comp, res), produto);
  addPropertySet(c, `pset:luz:${comp.id}`, PSET_LUZ, propriedadesDaLuz(comp, luz), produto);
}

/**
 * Componente colocado vira `IFCFURNITURE` (IFC4) no pavimento do nível: `ObjectType` = id da família, `Name` = nome da
 * família com a marca, `PredefinedType` omitido e o corpo em `IFCTRIANGULATEDFACESET` com a malha das peças sólidas
 * (metros, cota local do nível). Componente sem malha sai como produto sem forma. Família com bloco `luz` sai como
 * `IFCLIGHTFIXTURE` (`addLuminaria`).
 */
function addComponente(c: IfcCtx, comp: Component): void {
  const st = storeyOf(c, comp.levelId);
  if (!st) return;
  const res = resolverComponente(c.p, comp);
  const familia = c.p.componentFamilies?.[comp.familyId];
  if (familia?.luz) {
    addLuminaria(c, comp, resolverFonteDeLuz(familia, comp.values), res);
    return;
  }
  const malha = malhaDoComponente(c.p, comp, res).solidas;
  const faceSet = faceSetOf(c.w, malha, st.elev);
  const shape = faceSet === null ? OMIT : ref(tessellatedShape(c.w, c.ctx, faceSet));
  const place = localPlacement(c.w, st.place, [0, 0, 0]);
  const produto = c.w.add('IFCFURNITURE', [
    gid(`component:${comp.id}`),
    OMIT,
    stepString(nomeDoComponente(c.p, comp)),
    OMIT,
    stepString(comp.familyId),
    ref(place),
    shape,
    optStr(comp.mark.trim() || undefined),
    OMIT,
  ]);
  st.contained.push(produto);
  addPropertySet(c, `pset:component:${comp.id}`, PSET_NAME, propriedadesDoComponente(c.p, comp, res), produto);
}

/** Ordem estável dos componentes: a ordem de criação e, no empate, o id. */
const byOrderAndId = (a: Component, b: Component): number => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Componentes do projeto, depois dos elementos nativos e dos importados, contidos no pavimento pelo exportador. */
export function addComponents(c: IfcCtx): void {
  for (const comp of Object.values(c.p.elements).filter(isComponent).sort(byOrderAndId)) addComponente(c, comp);
}
