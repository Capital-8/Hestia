import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { isComponent, type Component, type Familia, type Id, type Project } from '@hestia/model';

/*
 * Encaixe da lâmpada avulsa no soquete de uma luminária: a ligação `soquete` da lâmpada (base em z = 0, eixo −Z) vai ao
 * encontro da ligação `soquete` mais próxima no mesmo nível, em distância 3D. Sem alvo dentro do alcance, a lâmpada fica
 * solta onde o cursor mandou (teto, parede, piso ou mesa). Consulta em índice por projeto/nível, montado uma vez e
 * validado contra o tamanho atual da lista de elementos; o índice guarda só os ids dos componentes cujas famílias
 * declaram a ligação `soquete`, sem resolver geometria nem tocar nos demais. As portas são cacheadas pela pose e pelo
 * componente, nunca só pela referência do projeto.
 */

const RAIO_SOQUETE_M = 0.4;
interface PortaSoquete {
  posicao: [number, number, number];
}
interface PortasDoComponente {
  componente: Component;
  familyId: string;
  typeId: Component['typeId'];
  x: number;
  y: number;
  z: number;
  rotation: number;
  inc0: number | undefined;
  inc1: number | undefined;
  mirrored: boolean;
  valores: Component['values'];
  portas: PortaSoquete[];
}
interface CacheProjeto {
  elementos: Project['elements'];
  familias: Project['componentFamilies'];
  total: number;
  familiasComSoquete: Set<string>;
  porNivel: Map<Id, Id[]>;
  portais: Map<Id, PortasDoComponente>;
}
const CACHE = new WeakMap<Project, CacheProjeto>();

function contarElementos(elementos: Project['elements']): number {
  let n = 0;
  for (const _ in elementos) n += 1;
  return n;
}

function familiaTemSoquete(f: Familia | undefined): boolean {
  return (f?.ligacoes ?? []).some((l) => l.id === 'soquete');
}

function cacheDoProjeto(p: Project): CacheProjeto {
  const total = contarElementos(p.elements);
  const guardado = CACHE.get(p);
  if (guardado && guardado.elementos === p.elements && guardado.familias === p.componentFamilies && guardado.total === total) {
    return guardado;
  }
  const familias = new Set<string>();
  for (const f of Object.values(p.componentFamilies ?? {})) {
    if (familiaTemSoquete(f)) familias.add(f.id);
  }
  const cache: CacheProjeto = {
    elementos: p.elements,
    familias: p.componentFamilies,
    total,
    familiasComSoquete: familias,
    porNivel: new Map(),
    portais: new Map(),
  };
  CACHE.set(p, cache);
  return cache;
}

function candidatosDoNivel(p: Project, cache: CacheProjeto, levelId: Id): Id[] {
  const existente = cache.porNivel.get(levelId);
  if (existente) return existente;
  const lista: Id[] = [];
  if (cache.familiasComSoquete.size > 0) {
    for (const e of Object.values(p.elements)) {
      if (isComponent(e) && e.levelId === levelId && cache.familiasComSoquete.has(e.familyId)) lista.push(e.id);
    }
  }
  cache.porNivel.set(levelId, lista);
  return lista;
}

function mesmasPortas(e: PortasDoComponente, c: Component): boolean {
  return e.componente === c
    && e.familyId === c.familyId
    && e.typeId === c.typeId
    && e.x === c.x
    && e.y === c.y
    && e.z === c.z
    && e.rotation === c.rotation
    && e.inc0 === c.inclinacao?.[0]
    && e.inc1 === c.inclinacao?.[1]
    && e.mirrored === c.mirrored
    && e.valores === c.values;
}

function portasDoComponente(p: Project, cache: CacheProjeto, c: Component): PortaSoquete[] {
  const existente = cache.portais.get(c.id);
  if (existente && mesmasPortas(existente, c)) return existente.portas;
  const res = resolverComponente(p, c);
  const portas = ligacoesDoComponenteNoMundo(res, { ...c })
    .filter((l) => l.id === 'soquete')
    .map((l) => ({ posicao: l.posicaoMundo }));
  cache.portais.set(c.id, {
    componente: c,
    familyId: c.familyId,
    typeId: c.typeId,
    x: c.x,
    y: c.y,
    z: c.z,
    rotation: c.rotation,
    inc0: c.inclinacao?.[0],
    inc1: c.inclinacao?.[1],
    mirrored: c.mirrored,
    valores: c.values,
    portas,
  });
  return portas;
}

/** Posição do soquete mais próximo do ponto, dentro de `raioM` (em 3D quando `at.z` é informado); `null` sem alvo. */
export function soqueteMaisProximo(
  p: Project,
  levelId: Id,
  at: Vec2 & { z?: number },
  raioM = RAIO_SOQUETE_M,
  excluir?: { id?: Id; familyId?: string },
): [number, number, number] | null {
  const cache = cacheDoProjeto(p);
  const temZ = typeof at.z === 'number' && Number.isFinite(at.z);
  let melhor: { posicao: [number, number, number]; d: number } | null = null;
  for (const id of candidatosDoNivel(p, cache, levelId)) {
    const c = p.elements[id];
    if (!isComponent(c) || c.levelId !== levelId || !cache.familiasComSoquete.has(c.familyId)) continue;
    if (c.id === excluir?.id || (excluir?.familyId !== undefined && c.familyId === excluir.familyId)) continue;
    for (const porta of portasDoComponente(p, cache, c)) {
      const dz = temZ ? porta.posicao[2] - at.z! : 0;
      const d = Math.hypot(porta.posicao[0] - at.x, porta.posicao[1] - at.y, dz);
      if (d <= raioM && (!melhor || d < melhor.d)) melhor = { posicao: porta.posicao, d };
    }
  }
  return melhor?.posicao ?? null;
}

/**
 * Ajusta a pose de uma lâmpada (família com ligação `soquete`) para a base coincidir com o soquete mais próximo.
 * Devolve o próprio componente quando não há soquete no alcance ou quando a família não é de lâmpada.
 */
export function ajustarLampadaAoSoquete(p: Project, familia: Familia, c: Component, opts?: { levelId?: Id; raioM?: number }): Component {
  if (!familiaTemSoquete(familia)) return c;
  // Em planta o rascunho ainda não tem cota (z = 0): o clique é resolvido no plano XY, como sempre. Com cota
  // informada (abajur, bancada, laje apontada) a escolha considera também a altura para não pegar soquete de outro nível.
  const at = Math.abs(c.z) > 1e-9 ? { x: c.x, y: c.y, z: c.z } : { x: c.x, y: c.y };
  const pos = soqueteMaisProximo(p, opts?.levelId ?? c.levelId, at, opts?.raioM ?? RAIO_SOQUETE_M, { id: c.id, familyId: familia.id });
  if (!pos) return c;
  return { ...c, x: pos[0], y: pos[1], z: pos[2] };
}
