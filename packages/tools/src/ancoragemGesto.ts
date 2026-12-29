import type { Vec2 } from '@hestia/geom';
import { levelElevation, type Id } from '@hestia/model';
import { ancoraMaisProxima, ancorasDoNivel, type Ancora } from './ancoras.ts';
import { pontosDaSelecao } from './caixaAncoras.ts';
import { ancoraNaFace } from './ancorasParede.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

/** Alcance (px) da captura de uma âncora na planta; na 3D a captura é em pixels de tela, feita pela vista. */
export const TOL_ANCORA_PX = 10;

export interface PontoDoGesto {
  x: number;
  y: number;
  z: number;
}

/** Ponto onde o raio do mouse cruza o plano horizontal z (m); null se não cruza. */
export function pontoNaCota(ray: NonNullable<PointerInfo['ray3d']>, z: number): Vec2 | null {
  const dz = ray.direcao[2];
  if (Math.abs(dz) < 1e-6) return null;
  const t = (z - ray.origem[2]) / dz;
  if (t <= 0) return null;
  return { x: ray.origem[0] + ray.direcao[0] * t, y: ray.origem[1] + ray.direcao[1] * t };
}

/** Âncoras da peça que está sendo movida (origem do gesto). */
export const ancorasDaSelecao = (env: ToolEnv, em3d = false): Ancora[] => pontosDaSelecao(env.project(), env.selection(), em3d);

// Filtrar milhares de pontos a cada movimento do cursor pesa: o resultado vale enquanto o projeto e a seleção não mudam.
const semAsMovidas = new WeakMap<readonly Ancora[], { chave: string; lista: Ancora[] }>();

/** Âncoras das outras peças (destino). Na cópia a própria peça também serve de alvo. */
export function ancorasAlvo(env: ToolEnv, copia: boolean): Ancora[] {
  const todas = ancorasDoNivel(env.project(), env.levelId());
  if (copia) return todas;
  const chave = env.selection().join();
  const guardada = semAsMovidas.get(todas);
  if (guardada?.chave === chave) return guardada.lista;
  const fora = new Set<Id>(env.selection());
  const lista = todas.filter((a) => !fora.has(a.id) && !(a.parceiro && fora.has(a.parceiro)));
  semAsMovidas.set(todas, { chave, lista });
  return lista;
}

/** Ponto sobre uma face de parede (menos as que estão sendo movidas). */
export const faceAlvo = (env: ToolEnv, q: Vec2, tol: number, copia: boolean): Ancora | null =>
  ancoraNaFace(env.project(), env.levelId(), q, tol, new Set(copia ? [] : env.selection()));

/**
 * Captura da planta: a âncora mais próxima do ponto, dentro do alcance. Quem captura é a vista (na 3D, em pixels de
 * tela), que informa a ferramenta; sem vista, todo clique é um ponto livre.
 */
export function ancoraDoPonteiro(env: ToolEnv, q: Vec2, destino: boolean, copia: boolean): Ancora | null {
  const tol = TOL_ANCORA_PX * env.metersPerPixel();
  const lista = destino ? ancorasAlvo(env, copia) : ancorasDaSelecao(env);
  return ancoraMaisProxima(lista, q, tol) ?? (destino ? faceAlvo(env, q, tol, copia) : null);
}

/** Cota de um ponto livre: a superfície sob o cursor na 3D, senão o piso do nível. */
export const cotaLivre = (env: ToolEnv, p: PointerInfo): number => p.hitZ ?? levelElevation(env.project(), env.levelId());
