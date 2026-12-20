import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { isComponent, type Component, type Familia, type Id, type Project } from '@hestia/model';

/*
 * Encaixe da lâmpada avulsa no soquete de uma luminária: a ligação `soquete` da lâmpada (base em z = 0, eixo −Z) vai ao
 * encontro da ligação `soquete` mais próxima no mesmo nível. Sem alvo dentro do alcance, a lâmpada fica solta onde o
 * cursor mandou (teto, parede, piso ou mesa). Consulta em índice por projeto/nível, montado uma vez; o índice guarda só
 * os componentes cujas famílias declaram a ligação `soquete`, sem resolver geometria nem tocar nos demais.
 */

const RAIO_SOQUETE_M = 0.4;
const CACHE = new WeakMap<Project, Map<Id, Component[]>>();
const PORTAIS = new WeakMap<Project, Map<Id, Array<{ posicao: [number, number, number] }>>>();

function candidatosDoNivel(p: Project, levelId: Id): Component[] {
  let porNivel = CACHE.get(p);
  if (!porNivel) {
    porNivel = new Map();
    CACHE.set(p, porNivel);
  }
  const existente = porNivel.get(levelId);
  if (existente) return existente;
  const familias = new Set<string>();
  for (const f of Object.values(p.componentFamilies ?? {})) {
    if ((f.ligacoes ?? []).some((l) => l.id === 'soquete')) familias.add(f.id);
  }
  const lista: Component[] = [];
  if (familias.size > 0) {
    for (const e of Object.values(p.elements)) {
      if (isComponent(e) && e.levelId === levelId && familias.has(e.familyId)) lista.push(e);
    }
  }
  porNivel.set(levelId, lista);
  return lista;
}

function portasDoComponente(p: Project, c: Component): Array<{ posicao: [number, number, number] }> {
  let porProjeto = PORTAIS.get(p);
  if (!porProjeto) {
    porProjeto = new Map();
    PORTAIS.set(p, porProjeto);
  }
  const existente = porProjeto.get(c.id);
  if (existente) return existente;
  const res = resolverComponente(p, c);
  const portas = ligacoesDoComponenteNoMundo(res, c)
    .filter((l) => l.id === 'soquete')
    .map((l) => ({ posicao: l.posicaoMundo }));
  porProjeto.set(c.id, portas);
  return portas;
}

/** Posição do soquete mais próximo do ponto (plano XY), dentro de `raioM`; `null` sem alvo. */
export function soqueteMaisProximo(p: Project, levelId: Id, at: Vec2, raioM = RAIO_SOQUETE_M, excluir?: { id?: Id; familyId?: string }): [number, number, number] | null {
  let melhor: { posicao: [number, number, number]; d: number } | null = null;
  for (const c of candidatosDoNivel(p, levelId)) {
    if (c.id === excluir?.id || (excluir?.familyId !== undefined && c.familyId === excluir.familyId)) continue;
    for (const porta of portasDoComponente(p, c)) {
      const d = Math.hypot(porta.posicao[0] - at.x, porta.posicao[1] - at.y);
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
  if (!(familia.ligacoes ?? []).some((l) => l.id === 'soquete')) return c;
  const pos = soqueteMaisProximo(p, opts?.levelId ?? c.levelId, { x: c.x, y: c.y }, opts?.raioM ?? RAIO_SOQUETE_M, { id: c.id, familyId: familia.id });
  if (!pos) return c;
  return { ...c, x: pos[0], y: pos[1], z: pos[2] };
}
