/** Rampas retas criadas pela ferramenta Rampa, com os apoios pelos mesmos comandos das escadas. */
import { ProjectStore, createEmptyProject, type ArmaduraApoioSuperiorEscada, type Id, type NegativaNoApoio, type Ramp } from '@hestia/model';
import { clickAt, makeEnv, tool } from '../../packages/tools/src/testEnv.ts';
import { apoios, type Obra } from './projetos.ts';

export interface OpcoesRampa {
  /** Desnível entre o térreo e o nível de cima (m). */
  altura: number;
  /** Comprimento em planta do trecho clicado (modo comprimento). */
  comprimento?: number;
  /** Modo inclinação: a ferramenta divide em lances e patamares pela tabela do tipo. */
  inclinacao?: number;
  largura?: number;
  /** Giro do eixo em planta (graus). */
  giro?: number;
}

export function rampaPelaFerramenta(o: OpcoesRampa): Obra {
  const store = new ProjectStore(createEmptyProject());
  const nivel = store.project.levels.find((l) => l.id === 'lv_1')!;
  store.exec({ type: 'upsertLevel', level: { ...nivel, elevation: o.altura } });
  const ctx = makeEnv(store);
  ctx.options.ramp = { shape: 'straight', turn: 'left', mode: o.inclinacao ? 'slope' : 'length', ...(o.inclinacao ? { slope: o.inclinacao } : {}), width: o.largura ?? 1.2 } as never;
  const t = tool('ramp', ctx.env);
  const c = o.comprimento ?? 10;
  const a = ((o.giro ?? 0) * Math.PI) / 180;
  clickAt(t, 0, 0);
  clickAt(t, c * Math.cos(a), c * Math.sin(a));
  const id = Object.values(store.project.elements).find((e): e is Ramp => e.kind === 'ramp')!.id as Id;
  return { store, stairId: id };
}

const laje = { laje: true };
const vigaELaje = { laje: true, viga: true };
const semPatamar = { altura: 1, comprimento: 6 };
const comPatamar = { altura: 1.2, inclinacao: 1 / 8 };

export const CASOS_RAMPA: [string, () => Obra][] = [
  ['r01-rampa-laje', () => apoios(rampaPelaFerramenta(semPatamar), laje, laje)],
  ['r02-rampa-viga', () => apoios(rampaPelaFerramenta(semPatamar), vigaELaje, vigaELaje)],
  ['r03-rampa-patamar-laje', () => apoios(rampaPelaFerramenta(comPatamar), laje, laje)],
  ['r04-rampa-patamar-viga', () => apoios(rampaPelaFerramenta(comPatamar), vigaELaje, vigaELaje)],
  ['r05-rampa-girada', () => apoios(rampaPelaFerramenta({ ...semPatamar, giro: 30 }), vigaELaje, vigaELaje)],
];

/** Liga a armadura superior nos apoios, no tipo de rampa (como em "Editar tipo"). */
export function comSuperior(o: Obra, valor: ArmaduraApoioSuperiorEscada | undefined): Obra {
  const rampa = o.store.project.elements[o.stairId] as Ramp;
  o.store.exec({ type: 'upsertRampType', rampType: { ...o.store.project.rampTypes[rampa.typeId]!, armaduraApoioSuperior: valor } });
  return o;
}

export const NEGATIVA: NegativaNoApoio = { bitolaMm: 8, espacamentoCm: 15, avancoLanceM: 1, entraLajeM: 0.5, distribuicao: { bitolaMm: 6.3, espacamentoCm: 20 } };
const AMBOS: ArmaduraApoioSuperiorEscada = { saida: NEGATIVA, chegada: NEGATIVA };

export const CASOS_RAMPA_SUPERIOR: [string, () => Obra][] = [
  ['r06-rampa-superior-viga', () => comSuperior(apoios(rampaPelaFerramenta(semPatamar), vigaELaje, vigaELaje), AMBOS)],
  ['r07-rampa-superior-laje', () => comSuperior(apoios(rampaPelaFerramenta(semPatamar), laje, laje), AMBOS)],
];
