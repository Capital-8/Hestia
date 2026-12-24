/** Os projetos 05 a 15: cada um criado como o usuário cria (ferramentas e comandos). */
import { readFileSync } from 'node:fs';
import { ProjectStore, migrateProject, type Stair } from '@hestia/model';
import { apoios, escadaPelaFerramenta, retaComPatamar, type Obra } from './projetos.ts';

const rad = (g: number): number => (g * Math.PI) / 180;
const ambas = { laje: true, viga: true };

/** 14: outra largura, outro piso, laje mais fina e outras bitolas, mudadas no tipo por comando. */
function medidasDiferentes(): Obra {
  const o = apoios(retaComPatamar({ piso: 0.3, n1: 7, n2: 10, largura: 0.9, patamar: 0.95 }), ambas, ambas);
  const escada = o.store.project.elements[o.stairId] as Stair;
  const tipo = o.store.project.stairTypes[escada.typeId]!;
  o.store.exec({
    type: 'upsertStairType',
    stairType: {
      ...tipo,
      structuralDepth: 0.14,
      landingThickness: 0.12,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 12 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 5, espacamentoCm: 25 },
      ],
    },
  });
  return o;
}

/** 15: cópia da casa estrutural de vitrine; o original não é tocado. */
function casaVitrine(): Obra {
  const p = migrateProject(JSON.parse(readFileSync(new URL('../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')));
  const store = new ProjectStore(p);
  const escada = Object.values(store.project.elements).find((e) => e.kind === 'stair')!;
  return { store, stairId: escada.id };
}

export const CASOS_05_A_11: [string, () => Obra][] = [
  ['05-l-esquerda', () => apoios(escadaPelaFerramenta('lshape', [[0, 0], [5, 0]], { giro: 'left' }), ambas, ambas)],
  ['06-l-direita', () => apoios(escadaPelaFerramenta('lshape', [[0, 0], [5, 0]], { giro: 'right' }), ambas, ambas)],
  ['07-u', () => apoios(escadaPelaFerramenta('ushape', [[0, 0], [5, 0]]), ambas, ambas)],
  ['08-livre-45', () => apoios(escadaPelaFerramenta('free', [[0, 0], [2.8, 0], [5.3, 2.5]]), ambas, ambas)],
  ['09-reta-girada-30', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6 * Math.cos(rad(30)), 6 * Math.sin(rad(30))]]), ambas, ambas)],
  ['10-viga-so-na-chegada', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), { laje: true }, ambas)],
  ['11-ponta-sem-apoio', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), {}, ambas)],
];

export const CASOS_14_E_15: [string, () => Obra][] = [
  ['14-medidas-diferentes', medidasDiferentes],
  ['15-casa-vitrine', casaVitrine],
];
