import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  newId,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import {
  DEFAULT_DISJOIN,
  createTool,
  opcoesEletroduto,
  opcoesTubo,
  type PointerInfo,
  type Tool,
  type ToolEnv,
  type ToolOptions,
} from '@hestia/tools';

/**
 * Gerador determinístico do projeto pesado da ficha M03 (4 pavimentos, ~300 tubos e conexões
 * por pavimento cobrindo esgoto, água fria e ventilação, 120 pontos elétricos, 40 circuitos e
 * 1 quadro por pavimento). Grava `tests/fixtures/mep029-pesado.json`.
 */

const ESG = 'fam_pvc_esgoto_tubo_corte';
const AGUA = 'fam_pvc_soldavel_tubo_corte';
const FAMILIAS_ELETRICAS = [
  'fam_quadro_distribuicao_eletrico',
  'fam_krona_eletrica_caixa_4x4',
  'fam_krona_eletrica_tubo_corte',
  'fam_krona_eletrica_curva90',
  'fam_krona_eletrica_luva',
  'fam_tomada_2p_t',
  'fam_interruptor_simples',
] as const;

const P = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });
const clicar = (t: Tool, x: number, y: number): void => {
  t.move(P(x, y));
  t.click(P(x, y));
};

function criarAmbiente(store: ProjectStore, levelIdRef: { id: Id }): { env: ToolEnv; options: ToolOptions } {
  let selection: Id[] = [];
  const options: ToolOptions = {
    wallTypeId: 'wt_conc15',
    locationLine: 'wallCenter',
    wallHeight: 2.8,
    chain: true,
    wallShape: 'line',
    doorTypeId: 'ot_p80',
    windowTypeId: 'ot_j120',
    orthoLock: false,
    arrayCount: 3,
    offsetDistance: 1,
    rotateCopy: false,
    mirrorCopy: false,
    offsetCopy: true,
    moveDisjoin: DEFAULT_DISJOIN.move,
    rotateDisjoin: DEFAULT_DISJOIN.rotate,
    mirrorDisjoin: DEFAULT_DISJOIN.mirror,
    floorTypeId: 'ft_ceram',
    floorOffset: 0,
    slabTypeId: 'ls_mac12',
    slabOffset: 0,
    slabSlopePercent: 2,
    ceilingTypeId: 'ct_gesso',
    ceilingOffset: 2.6,
  };
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => levelIdRef.id,
    selection: () => selection,
    setSelection: (ids) => { selection = ids; },
    exec: (c) => store.exec(c),
    transaction: (l, fn, s) => store.transaction(l, fn, s),
    metersPerPixel: () => 0.01,
    areaPlanId: () => null,
    gridStep: () => 0.1,
    say: () => {},
    alert: () => {},
    done: () => {},
    options: () => options,
    setOptions: (patch) => { Object.assign(options, patch); },
  };
  return { env, options };
}

function tracarLinhaHidraulica(
  env: ToolEnv,
  options: ToolOptions,
  cfg: { familia: string; dnTronco: number; dnRamal: number; y0: number; z: number; x0: number; trechos: number; sinal: number; altZ?: number },
): void {
  options.componentFamilyId = cfg.familia;
  options.componentTypeId = null;
  opcoesTubo.dn = cfg.dnTronco;
  opcoesTubo.z = cfg.z;
  opcoesTubo.declividade = 0;

  const t = createTool('tubo', env);
  t.start();
  for (let k = 0; k <= cfg.trechos; k++) clicar(t, cfg.x0 + k * 2.2, cfg.y0);
  t.cancel();

  for (let k = 0; k < cfg.trechos; k++) {
    const x = cfg.x0 + 1.1 + k * 2.2;
    opcoesTubo.dn = cfg.dnRamal;
    opcoesTubo.z = cfg.altZ ?? cfg.z;
    t.start();
    clicar(t, x, cfg.y0);
    clicar(t, x, cfg.y0 + cfg.sinal * 0.75);
    clicar(t, x + 0.6, cfg.y0 + cfg.sinal * 0.75);
    t.cancel();
  }
}

function comp(id: Id, familyId: string, levelId: Id, x: number, y: number, z: number): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId, order: 0, x, y, z, rotation: 0, mirrored: false, mark: '' };
}

function portaDe(p: Project, id: Id, lid: string): [number, number, number] {
  const c = p.elements[id] as Component;
  const rc = resolverComponente(p, c);
  const l = (rc.ligacoes ?? []).find((q) => q.id === lid);
  if (!l) throw new Error(`Ligação ${lid} ausente em ${id}`);
  return ligacaoNoMundo(l, c).posicaoMundo;
}

function montarEletrica(store: ProjectStore, env: ToolEnv, nivel: Id, indicePav: number): void {
  const qd = `qd_${nivel}`;
  const yBase = 14.2;
  store.transaction('Eletrica pesada', () => {
    store.exec({ type: 'addComponent', component: comp(qd, 'fam_quadro_distribuicao_eletrico', nivel, 0.6, yBase - 0.06, 1.5) });
    // 15 caixas + 15 pontos (tomadas/interruptores) = 30 pontos elétricos por pavimento (120 no total)
    for (let i = 0; i < 15; i++) {
      const x = 1.8 + 1.15 * i;
      store.exec({ type: 'addComponent', component: comp(`cx_${nivel}_${i}`, 'fam_krona_eletrica_caixa_4x4', nivel, x, yBase - 0.0235, 1.9445) });
      const fam = i % 3 === 0 ? 'fam_interruptor_simples' : 'fam_tomada_2p_t';
      store.exec({ type: 'addComponent', component: comp(`pt_${nivel}_${i}`, fam, nivel, x, yBase + 0.55, i % 3 === 0 ? 1.1 : 0.3) });
    }
  });

  const p0 = store.project;
  const pares: Array<[[number, number, number], [number, number, number]]> = [
    [portaDe(p0, qd, 'a'), portaDe(p0, `cx_${nivel}_0`, 'c')],
  ];
  for (let i = 0; i < 14; i++) pares.push([portaDe(p0, `cx_${nivel}_${i}`, 'd'), portaDe(p0, `cx_${nivel}_${i + 1}`, 'c')]);

  const elet = createTool('eletroduto', env);
  for (const [a, b] of pares) {
    opcoesEletroduto.dn = 20;
    opcoesEletroduto.z = a[2];
    elet.start();
    clicar(elet, a[0], a[1]);
    clicar(elet, b[0], b[1]);
    elet.cancel();
  }

  // 10 circuitos por pavimento = 40 circuitos no total
  for (let c = 0; c < 10; c++) {
    const cid = `circ_${indicePav}_${c}`;
    const tipo = c < 3 ? 'iluminacao' : 'tomadas_uso_geral';
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: cid, nome: `C${indicePav * 10 + c + 1} (${nivel})`, tipo, quadroId: qd, tensao: 127, pontos: [], cor: c % 2 === 0 ? '#1c7ed6' : '#e8590c' },
    });
  }
  for (let i = 0; i < 15; i++) {
    store.exec({ type: 'assignPontoCircuito', circuitoId: `circ_${indicePav}_${i % 10}`, ponto: { componenteId: `pt_${nivel}_${i}`, potenciaVA: i % 3 === 0 ? 100 : 600 } });
    store.exec({ type: 'assignPontoCircuito', circuitoId: `circ_${indicePav}_${(i + 3) % 10}`, ponto: { componenteId: `cx_${nivel}_${i}`, potenciaVA: 100 } });
  }
}

export function gerarProjetoPesado(): Project {
  const store = new ProjectStore(createEmptyProject('Projeto Pesado MEP 0.2.9'));
  for (const fid of [ESG, AGUA, ...FAMILIAS_ELETRICAS]) {
    if (!store.project.componentFamilies?.[fid]) {
      store.exec({ type: 'upsertFamily', family: familiaDaBiblioteca(fid) });
    }
  }
  for (let i = 1; i < 4; i++) {
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: `lv_${i}`, name: `Pav. ${i}`, elevation: 3 * i }) });
  }

  const levelRef = { id: 'lv_0' };
  const { env, options } = criarAmbiente(store, levelRef);

  for (let i = 0; i < 4; i++) {
    const nivel = `lv_${i}`;
    levelRef.id = nivel;

    // Esgoto (~145 peças por pavimento)
    for (let f = 0; f < 6; f++) {
      tracarLinhaHidraulica(env, options, {
        familia: ESG, dnTronco: 100, dnRamal: 50, y0: -0.5 + f * 0.9, z: 0.3 + 0.03 * f, x0: 0.5, trechos: 6, sinal: 1,
      });
    }
    // Água fria (~105 peças por pavimento)
    for (let f = 0; f < 5; f++) {
      tracarLinhaHidraulica(env, options, {
        familia: AGUA, dnTronco: 25, dnRamal: 20, y0: 5.2 + f * 0.9, z: 0.9 + 0.04 * f, x0: 0.5, trechos: 6, sinal: 1,
      });
    }
    // Ventilação (~70 peças por pavimento)
    for (let f = 0; f < 4; f++) {
      tracarLinhaHidraulica(env, options, {
        familia: ESG, dnTronco: 50, dnRamal: 40, y0: 9.8 + f * 0.9, z: 2.2 + 0.04 * f, altZ: 2.2 + 0.04 * f, x0: 0.5, trechos: 5, sinal: 1,
      });
    }

    montarEletrica(store, env, nivel, i);

    // Paredes do pavimento (arquitetura ao redor e divisórias)
    const addWall = (ax: number, ay: number, bx: number, by: number): void => {
      store.exec({ type: 'addWall', wall: makeWall({ id: newId('wall'), typeId: 'wt_conc15', levelId: nivel, a: { x: ax, y: ay }, b: { x: bx, y: by } }) });
    };
    addWall(-1, -1.8, 19, -1.8);
    addWall(19, -1.8, 19, 16.0);
    addWall(19, 16.0, -1, 16.0);
    addWall(-1, 16.0, -1, -1.8);
    addWall(6, -1.8, 6, 16.0);
    addWall(12, -1.8, 12, 16.0);
    addWall(-1, 4.85, 19, 4.85);
    addWall(-1, 9.6, 19, 9.6);
  }

  // Vistas de corte e elevação para medição de troca de vista
  store.exec({ type: 'addView', view: { id: 'v_corte_esgoto', name: 'Corte esgoto', kind: 'section', a: { x: -2, y: 1.5 }, b: { x: 20, y: 1.5 }, depth: 6 } });
  store.exec({ type: 'addView', view: { id: 'v_corte_agua', name: 'Corte transversal', kind: 'section', a: { x: 4.5, y: -2 }, b: { x: 4.5, y: 14 }, depth: 8 } });
  store.exec({ type: 'addView', view: { id: 'v_elev_sul', name: 'Elevação sul', kind: 'elevation', a: { x: -2, y: -4 }, b: { x: 20, y: -4 }, depth: 20 } });
  store.exec({ type: 'addView', view: { id: 'v_elev_oeste', name: 'Elevação oeste', kind: 'elevation', a: { x: -4, y: 14 }, b: { x: -4, y: -2 }, depth: 24 } });

  return store.project;
}

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (!process.env.VITEST) {
  const projeto = gerarProjetoPesado();
  const comps = Object.values(projeto.elements).filter(isComponent);
  const compCount = comps.length;
  const eletricaIds = new Set(['fam_quadro_distribuicao_eletrico', 'fam_krona_eletrica_caixa_4x4', 'fam_krona_eletrica_tubo_corte', 'fam_krona_eletrica_curva90', 'fam_krona_eletrica_luva', 'fam_tomada_2p_t', 'fam_interruptor_simples']);
  const hidCount = comps.filter((c) => !eletricaIds.has(c.familyId)).length;
  const pontosEletricos = comps.filter((c) => c.familyId === 'fam_tomada_2p_t' || c.familyId === 'fam_interruptor_simples' || c.familyId === 'fam_krona_eletrica_caixa_4x4').length;
  const quadros = comps.filter((c) => c.familyId === 'fam_quadro_distribuicao_eletrico').length;
  const circuitosCount = Object.keys(projeto.circuitosEletricos ?? {}).length;
  const destino = path.resolve(RAIZ, 'tests/fixtures/mep029-pesado.json');
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, JSON.stringify(projeto));
  console.log(JSON.stringify({ destino, pavimentos: projeto.levels.length, componentes: compCount, hidraulica: hidCount, pontosEletricos, quadros, circuitos: circuitosCount, sistemas: Object.keys(projeto.sistemasMep ?? {}).length }));
}
