import { direction } from './ifcSolids.ts';
import { list, num, OMIT, ref, type StepWriter } from './ifcStep.ts';

/*
 * Passa a colocação de um produto a ser relativa à de outro (parte agregada, OJP001) sem movê-lo no mundo. Só colocações
 * com eixo Z vertical, que é o caso das instâncias (giro em planta). As entidades são reescritas no lugar, sem deixar
 * ponto ou direção sem quem os cite.
 */

interface Posicao {
  x: number;
  y: number;
  z: number;
  giro: number;
}

const argumentos = (w: StepWriter, id: number): string => {
  const linha = w.written[id - 1] ?? '';
  return linha.slice(linha.indexOf('(') + 1, -2);
};
const numeros = (s: string): number[] => (s.match(/-?\d+(\.\d*)?(E[-+]?\d+)?/g) ?? []).map(Number);
const referencia = (s: string | undefined): number | null => (s?.startsWith('#') ? Number(s.slice(1)) : null);

function colocacaoDoProduto(w: StepWriter, produto: number): number | null {
  // `ObjectPlacement` é o primeiro `#n` do produto que aponta para um `IFCLOCALPLACEMENT`.
  for (const m of argumentos(w, produto).matchAll(/#(\d+)/g)) {
    if (w.written[Number(m[1]) - 1]?.startsWith(`#${m[1]}=IFCLOCALPLACEMENT(`)) return Number(m[1]);
  }
  return null;
}

function local(w: StepWriter, colocacao: number): { pai: number | null; eixos: number; pos: Posicao } {
  const [pai, eixos] = argumentos(w, colocacao).split(',');
  const id = referencia(eixos)!;
  const [ponto, , x] = argumentos(w, id).split(',');
  const [px = 0, py = 0, pz = 0] = numeros(argumentos(w, referencia(ponto)!));
  const dir = referencia(x);
  const [dx = 1, dy = 0] = dir === null ? [] : numeros(argumentos(w, dir));
  return { pai: referencia(pai), eixos: id, pos: { x: px, y: py, z: pz, giro: Math.atan2(dy, dx) } };
}

function noMundo(w: StepWriter, colocacao: number): Posicao {
  const { pai, pos } = local(w, colocacao);
  if (pai === null) return pos;
  const base = noMundo(w, pai);
  const [c, s] = [Math.cos(base.giro), Math.sin(base.giro)];
  return { x: base.x + c * pos.x - s * pos.y, y: base.y + s * pos.x + c * pos.y, z: base.z + pos.z, giro: base.giro + pos.giro };
}

/** A colocação de `produto` passa a ser relativa à de `todo`. `false` quando um dos dois não tem colocação ou formaria ciclo. */
export function recolocarSob(w: StepWriter, produto: number, todo: number): boolean {
  const filho = colocacaoDoProduto(w, produto);
  const pai = colocacaoDoProduto(w, todo);
  if (filho === null || pai === null) return false;
  for (let p: number | null = pai; p !== null; p = local(w, p).pai) if (p === filho) return false;
  const a = noMundo(w, filho);
  const b = noMundo(w, pai);
  const [c, s] = [Math.cos(b.giro), Math.sin(b.giro)];
  const [dx, dy] = [a.x - b.x, a.y - b.y];
  const giro = a.giro - b.giro;
  const { eixos } = local(w, filho);
  const [ponto, z, x] = argumentos(w, eixos).split(',');
  w.replace(referencia(ponto)!, 'IFCCARTESIANPOINT', [list([num(c * dx + s * dy), num(-s * dx + c * dy), num(a.z - b.z)])]);
  const novaX = [num(Math.cos(giro)), num(Math.sin(giro)), num(0)];
  const dir = referencia(x);
  if (dir !== null) w.replace(dir, 'IFCDIRECTION', [list(novaX)]);
  else if (Math.abs(Math.sin(giro / 2)) > 1e-9) {
    w.replace(eixos, 'IFCAXIS2PLACEMENT3D', [ponto!, z === OMIT ? ref(direction(w, 0, 0, 1)) : z!, ref(direction(w, Math.cos(giro), Math.sin(giro), 0))]);
  }
  w.replace(filho, 'IFCLOCALPLACEMENT', [ref(pai), ref(eixos)]);
  return true;
}
