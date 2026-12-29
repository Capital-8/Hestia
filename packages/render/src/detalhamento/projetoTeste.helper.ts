/** Projeto de teste do gerador de detalhamento (testes e ferramenta de ciclo curto): vigas de 2 a 6 m com pilares de apoio e armaduras típicas, gerado por código. */
import { createEmptyProject, makeBeam, makeColumn, makeLevel, ProjectStore, type ArmaduraDef, type BeamType, type Element, type Project } from '@hestia/model';

export interface VigaTeste {
  id: string;
  marca: string;
  comprimento: number;
  tipo: Partial<BeamType> & { id: string };
  regras: ArmaduraDef[];
}

const ESTRIBO = (cm: number, bitola = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm: bitola, espacamentoCm: cm });

export const VIGAS_TESTE: VigaTeste[] = [
  {
    id: 'v1', marca: 'V1', comprimento: 4,
    tipo: { id: 'bt_v1', name: 'V 15x40', width: 0.15, depth: 0.4, shape: 'rect' },
    regras: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, camada: 1, inicioParcial: 0, fimParcial: 0.3 },
      ESTRIBO(15),
    ],
  },
  {
    id: 'v2', marca: 'V2', comprimento: 6,
    tipo: { id: 'bt_v2', name: 'V 15x60', width: 0.15, depth: 0.6, shape: 'rect' },
    regras: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, camada: 1, inicioParcial: 0.15, fimParcial: 0.75 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, camada: 1, inicioParcial: 0, fimParcial: 0.25 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, camada: 1, inicioParcial: 0.7, fimParcial: 1 },
      { papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, zonas: [{ de: 0, ate: 1.2, espacamentoCm: 10 }, { de: 4.8, ate: 6, espacamentoCm: 10 }] },
    ],
  },
  {
    id: 'v3', marca: 'V3', comprimento: 3,
    tipo: { id: 'bt_v3', name: 'VT 15x50', width: 0.15, depth: 0.5, shape: 't-section', flangeWidth: 0.55, flangeThickness: 0.1, webThickness: 0.15 },
    regras: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 8, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
      ESTRIBO(20),
    ],
  },
  {
    id: 'v4', marca: 'V4', comprimento: 2,
    tipo: { id: 'bt_v4', name: 'V 12x30', width: 0.12, depth: 0.3, shape: 'rect' },
    regras: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 8, quantidade: 2 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
      ESTRIBO(12, 5),
    ],
  },
  {
    id: 'v5', marca: 'V5', comprimento: 5,
    tipo: { id: 'bt_v5', name: 'V 20x50', width: 0.2, depth: 0.5, shape: 'rect' },
    regras: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
      { papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 15 },
      ESTRIBO(15, 6.3),
    ],
  },
];

/** Projeto com uma viga por linha, pilares 20x40 (30 cm no sentido da viga) nas pontas. */
export function projetoDeTeste(vigas: VigaTeste[] = VIGAS_TESTE): Project {
  const p = createEmptyProject('Detalhamento de teste');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Pavimento', elevation: 0 })];
  p.columnTypes!['ct_p'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_p', width: 0.3, depth: 0.2 };
  const elementos: Record<string, Element> = {};
  let ordem = 1;
  vigas.forEach((v, i) => {
    const y = i * 8;
    p.beamTypes![v.tipo.id] = { ...p.beamTypes!['bt_conc_15x40']!, ...v.tipo, armadura: v.regras } as BeamType;
    elementos[`c_${v.id}_a`] = { ...makeColumn({ id: `c_${v.id}_a`, typeId: 'ct_p', levelId: 'lv_0', at: { x: 0, y }, height: 3, marca: `P${2 * i + 1}` }), order: ordem++ } as Element;
    elementos[`c_${v.id}_b`] = { ...makeColumn({ id: `c_${v.id}_b`, typeId: 'ct_p', levelId: 'lv_0', at: { x: v.comprimento, y }, height: 3, marca: `P${2 * i + 2}` }), order: ordem++ } as Element;
    elementos[v.id] = { ...makeBeam({ id: v.id, typeId: v.tipo.id, levelId: 'lv_0', a: { x: 0, y }, b: { x: v.comprimento, y }, zOffset: 3, marca: v.marca, estrutural: true }), order: ordem++ } as Element;
  });
  p.elements = elementos;
  return new ProjectStore(p).project;
}
