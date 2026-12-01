import { isCurtainType, isWall, type Project } from '@hestia/model';

/** Ferramentas que só existem em parede cortina: porta, janela e linha de grade na cortina. */
export const FERRAMENTAS_SO_CORTINA: ReadonlySet<string> = new Set(['curtainDoor', 'curtainWindow', 'curtainGridLine']);

const cache = new WeakMap<Project, boolean>();

/** Há alguma parede de tipo cortina no projeto? Cacheado por objeto de projeto (a faixa redesenha a cada mudança). */
export function temParedeCortina(p: Project): boolean {
  const hit = cache.get(p);
  if (hit !== undefined) return hit;
  const tem = Object.values(p.elements).some((e) => isWall(e) && isCurtainType(p.wallTypes[e.typeId]));
  cache.set(p, tem);
  return tem;
}
