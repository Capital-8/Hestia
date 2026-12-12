/**
 * Exporta os modelos de partida do Hestia para IFC4, com data fixa (determinismo), em `test-results/ifc-quality/`.
 * Uso: `npx vite-node scripts/ifc-quality/export-fixtures.mts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createEmptyProject, makeCeiling, makeRoof, makeRoom, makeWall, ProjectStore, type Project } from '../../packages/model/src/index.ts';
import { buildTemplate, type TemplateId } from '../../packages/model/src/templates.ts';
import { projetoTodosOsElementos } from './fixture-todos.ts';
import { projetoSobradoMep } from './fixture-sobrado.ts';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';

const MODELOS: TemplateId[] = ['house2', 'studio', 'house-premium', 'predio10', 'esquadrias'];
const SAIDA = join('test-results', 'ifc-quality');
const DATA = new Date('2026-10-29T00:00:00Z');

/** Projeto de qualidade com ambientes e grades: os templates do Hestia não criam `Room` nem `Grid`. */
function casaComAmbientes(): Project {
  const store = new ProjectStore(createEmptyProject('Casa com ambientes'));
  const anel: Array<[number, number]> = [
    [0, 0],
    [0, 5],
    [4, 5],
    [4, 0],
  ];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    store.exec({
      type: 'addWall',
      wall: makeWall({
        id: `qw${i}`,
        typeId: store.project.defaults.wallTypeId,
        levelId: 'lv_0',
        a: { x: a[0], y: a[1] },
        b: { x: b[0], y: b[1] },
        locationLine: 'finishInterior',
      }),
    });
  });
  store.exec({ type: 'addRoom', room: makeRoom({ id: 'qr1', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 2, y: 2.5 } }) });
  const ceilingTypeId = Object.keys(store.project.ceilingTypes)[0]!;
  store.exec({
    type: 'addCeiling',
    ceiling: makeCeiling({
      id: 'qc1',
      typeId: ceilingTypeId,
      levelId: 'lv_0',
      boundary: anel.map(([x, y]) => ({ x, y })),
      heightOffset: 2.6,
    }),
  });
  store.exec({ type: 'addGrid', grid: { id: 'qgA', name: 'A', typeId: 'gt_6mm', points: [{ x: 0, y: 0 }, { x: 0, y: 5 }], sag: 0, bubbleStart: true, bubbleEnd: true } });
  store.exec({ type: 'addGrid', grid: { id: 'qg1', name: '1', typeId: 'gt_6mm', points: [{ x: 0, y: 0 }, { x: 4, y: 0 }], sag: 0, bubbleStart: true, bubbleEnd: true } });
  return store.project;
}

mkdirSync(SAIDA, { recursive: true });
for (const id of MODELOS) {
  const projeto = buildTemplate(id);
  const texto = projectIfc(projeto, DATA);
  const arquivo = join(SAIDA, `${id}.ifc`);
  writeFileSync(arquivo, texto);
  console.log(`${arquivo}: ${projeto.levels.length} nível(is), ${Object.keys(projeto.elements).length} elemento(s), ${(texto.length / 1024).toFixed(0)} kB`);
}

const ambientes = casaComAmbientes();
const texto = projectIfc(ambientes, DATA);
const arquivo = join(SAIDA, 'casa-ambientes.ifc');
writeFileSync(arquivo, texto);
console.log(`${arquivo}: ${ambientes.levels.length} nível(is), ${Object.keys(ambientes.elements).length} elemento(s), ${(texto.length / 1024).toFixed(0)} kB`);

// Casa com ambientes georreferenciada (São Paulo, SIRGAS 2000 / UTM 23S, norte a 30°): cobre IfcProjectedCRS + IfcMapConversion.
const georref: Project = {
  ...casaComAmbientes(),
  localizacao: { origemE: 333000, origemN: 7394000, cotaZero: 760, norteVerdadeiro: (30 * Math.PI) / 180, utmZona: 23, hemisferio: 'S', latitude: -23.55, longitude: -46.63 },
};
const textoGeorref = projectIfc(georref, DATA);
const arquivoGeorref = join(SAIDA, 'casa-georref.ifc');
writeFileSync(arquivoGeorref, textoGeorref);
console.log(`${arquivoGeorref}: ${georref.levels.length} nível(is), ${Object.keys(georref.elements).length} elemento(s), ${(textoGeorref.length / 1024).toFixed(0)} kB`);

/** Casa de telhado de duas águas com as quatro paredes anexadas ao telhado: as de oitão (y = 0 e y = 8) sobem em V até a cumeeira. */
export function casaComOitao(): Project {
  const store = new ProjectStore(createEmptyProject('Casa com oitão'));
  store.exec({
    type: 'addRoof',
    roof: makeRoof({
      id: 'qr_telhado',
      typeId: 'rt_ceramica',
      levelId: 'lv_0',
      boundary: [{ x: -1, y: -1 }, { x: 7, y: -1 }, { x: 7, y: 9 }, { x: -1, y: 9 }],
      shape: 'gable',
      slopePercent: 30,
      dir: { x: 0, y: 1 },
      heightOffset: 3,
    }),
  });
  const anel: Array<[number, number]> = [[0, 0], [6, 0], [6, 8], [0, 8]];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    store.exec({
      type: 'addWall',
      wall: makeWall({ id: `qo${i}`, typeId: store.project.defaults.wallTypeId, levelId: 'lv_0', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, height: 3, attachTopToRoof: true }),
    });
  });
  return store.project;
}
const oitao = casaComOitao();
const textoOitao = projectIfc(oitao, DATA);
const arquivoOitao = join(SAIDA, 'casa-oitao.ifc');
writeFileSync(arquivoOitao, textoOitao);
console.log(`${arquivoOitao}: ${oitao.levels.length} nível(is), ${Object.keys(oitao.elements).length} elemento(s), ${(textoOitao.length / 1024).toFixed(0)} kB`);

// Todos os tipos de elemento que saem sem kernel (regra R2): `fixture-todos.ts`.
const todos = projetoTodosOsElementos();
const textoTodos = projectIfc(todos, DATA);
const arquivoTodos = join(SAIDA, 'todos-elementos.ifc');
writeFileSync(arquivoTodos, textoTodos);
console.log(`${arquivoTodos}: ${todos.levels.length} nível(is), ${Object.keys(todos.elements).length} elemento(s), ${(textoTodos.length / 1024).toFixed(0)} kB`);

// Sobrado MEP de dois pavimentos: arquitetura + hidrossanitário, elétrica e incêndio com as redes conectadas.
const sobrado = projetoSobradoMep();
const textoSobrado = projectIfc(sobrado, DATA);
const arquivoSobrado = join(SAIDA, 'sobrado-mep.ifc');
writeFileSync(arquivoSobrado, textoSobrado);
console.log(`${arquivoSobrado}: ${sobrado.levels.length} nível(is), ${Object.keys(sobrado.elements).length} elemento(s), ${(textoSobrado.length / 1024).toFixed(0)} kB`);
