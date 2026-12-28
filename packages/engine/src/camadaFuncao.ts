import { isCurtainType, type LayerFunction, type Project } from '@hestia/model';

/**
 * Função de uma camada de elemento composto (parede, piso, laje, telhado, forro), para a pena dela no corte e na planta. A função
 * viaja como dado ao lado da geometria: não entra na união por material nem na chave da origem.
 */
export function funcaoDaCamada(p: Project, elementId: string, layerIndex: number): LayerFunction | undefined {
  const e = p.elements[elementId];
  if (!e) return undefined;
  switch (e.kind) {
    case 'wall': {
      const t = p.wallTypes[e.typeId];
      // A cortina só tem camada-sombra: montante e painel seguem as penas deles, não a de uma função de camada.
      return !t || isCurtainType(t) ? undefined : t.layers[layerIndex]?.function;
    }
    case 'floor': return p.floorTypes[e.typeId]?.layers[layerIndex]?.function;
    case 'slab': return p.slabTypes[e.typeId]?.layers[layerIndex]?.function;
    case 'roof': return p.roofTypes[e.typeId]?.layers[layerIndex]?.function;
    case 'ceiling': return p.ceilingTypes[e.typeId]?.layers[layerIndex]?.function;
    default: return undefined;
  }
}
