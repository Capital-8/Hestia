import { ligacoesDoComponenteNoMundo, resolverComponente, type LigacaoNoMundo } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { ID_LAMPADA, isComponent, levelElevation, type Component, type Familia, type Id, type Project } from '@hestia/model';

/*
 * Encaixe da lâmpada avulsa no soquete de uma luminária: a ligação `soquete` da lâmpada (base no centro em z = 0, eixo −Z)
 * vai ao encontro da ligação `soquete` mais próxima no mesmo nível, com a base coincidindo com o soquete e o corpo da
 * lâmpada alinhado ao sentido para fora do soquete da luminária (o eixo local +Z da lâmpada segue essa direção). Sem alvo
 * dentro do alcance, a lâmpada fica solta onde o cursor mandou.
 *
 * Consulta em índice por projeto/nível, montado uma vez. O índice guarda só as famílias hospedeiras que declaram `soquete`
 * e outra ligação (luminária, não lâmpada); a filtragem barata pelo alcance local evita resolver as luminárias distantes:
 * o cursor só resolve (uma vez, em cache) as que podem alcançar o ponto. Nenhum componente do projeto é alterado.
 */

const RAIO_SOQUETE_M = 0.4;
const TOLERANCIA_BASE_MM = 0.6;

const CACHE = new WeakMap<Project, Map<Id, Component[]>>();
const PORTAIS = new WeakMap<Project, Map<Id, LigacaoNoMundo[]>>();
const ALCANCES = new WeakMap<Component, number>();

/** Famílias de luminária que expõem o soquete: ligação `soquete` e pelo menos outra (força/eletroduto); a lâmpada tem só o soquete. */
function ehHospedeiraDeSoquete(f: Familia): boolean {
  const ligs = f.ligacoes ?? [];
  return ligs.some((l) => l.id === 'soquete') && ligs.some((l) => l.id !== 'soquete');
}

/** A família inserida é uma lâmpada avulsa (só a ligação de soquete, ou a família própria de lâmpada). */
function ehLampadaAvulsa(familia: Familia): boolean {
  if (familia.id === ID_LAMPADA) return true;
  const ligs = familia.ligacoes ?? [];
  return ligs.length > 0 && ligs.every((l) => l.id === 'soquete');
}

function valorBruto(familia: Familia, c: Component, id: string): unknown {
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao)) ?? familia.tipos[0];
  return c.values?.[id] ?? tipo?.valores[id] ?? familia.parametros.find((p) => p.id === id)?.padrao;
}

/** Diâmetro da base (mm) do catálogo de lâmpada avulsa, para casar com o soquete da luminária; `null` sem base conhecida. */
function diametroBaseDaFamilia(familia: Familia, c: Component): number | null {
  const base = valorBruto(familia, c, 'base');
  if (typeof base === 'string') {
    switch (base) {
      case 'E27': return 27;
      case 'E14': return 14;
      case 'GU10': return 28;
      case 'GU5.3': return 35;
      case 'G13': return 30;
      default: break;
    }
  }
  const db = valorBruto(familia, c, 'DB');
  return typeof db === 'number' && Number.isFinite(db) && db > 0 ? db : null;
}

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
    if (ehHospedeiraDeSoquete(f)) familias.add(f.id);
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

/** Alcance local aproximado (m) do componente: a diagonal dos parâmetros L × P cobre qualquer soquete da família. */
function alcanceDoComponente(p: Project, c: Component): number {
  const guardado = ALCANCES.get(c);
  if (guardado !== undefined) return guardado;
  const familia = p.componentFamilies?.[c.familyId];
  const L = familia ? valorBruto(familia, c, 'L') : undefined;
  const P = familia ? valorBruto(familia, c, 'P') : undefined;
  const alcance = typeof L === 'number' && Number.isFinite(L) && typeof P === 'number' && Number.isFinite(P)
    ? Math.hypot(Math.abs(L), Math.abs(P)) / 1000 + 0.02
    : 50;
  ALCANCES.set(c, alcance);
  return alcance;
}

function portasDoComponente(p: Project, c: Component): LigacaoNoMundo[] {
  let porProjeto = PORTAIS.get(p);
  if (!porProjeto) {
    porProjeto = new Map();
    PORTAIS.set(p, porProjeto);
  }
  const existente = porProjeto.get(c.id);
  if (existente) return existente;
  const res = resolverComponente(p, c);
  const portas = ligacoesDoComponenteNoMundo(res, c).filter((l) => l.id === 'soquete');
  porProjeto.set(c.id, portas);
  return portas;
}

interface DadosSoquete {
  porta: LigacaoNoMundo;
  distancia: number;
}

function soqueteMaisProximoDados(
  p: Project,
  levelId: Id,
  at: Vec2,
  raioM: number,
  excluir?: { id?: Id; familyId?: string },
  diametroBaseMm: number | null = null,
): DadosSoquete | null {
  let melhor: DadosSoquete | null = null;
  for (const c of candidatosDoNivel(p, levelId)) {
    if (c.id === excluir?.id || (excluir?.familyId !== undefined && c.familyId === excluir.familyId)) continue;
    // Filtro barato pela posição do componente + alcance local: não resolve geometria de luminárias distantes do cursor.
    const alcance = raioM + alcanceDoComponente(p, c);
    if (Math.abs(c.x - at.x) > alcance || Math.abs(c.y - at.y) > alcance) continue;
    for (const porta of portasDoComponente(p, c)) {
      if (diametroBaseMm !== null && porta.sistema === 'Soquete' && Math.abs(porta.diametro * 1000 - diametroBaseMm) > TOLERANCIA_BASE_MM + 1e-9) continue;
      const d = Math.hypot(porta.posicaoMundo[0] - at.x, porta.posicaoMundo[1] - at.y);
      if (d <= raioM && (!melhor || d < melhor.distancia)) melhor = { porta, distancia: d };
    }
  }
  return melhor;
}

/** Posição do soquete mais próximo do ponto (plano XY), dentro de `raioM`; `null` sem alvo. */
export function soqueteMaisProximo(p: Project, levelId: Id, at: Vec2, raioM = RAIO_SOQUETE_M, excluir?: { id?: Id; familyId?: string }): [number, number, number] | null {
  const melhor = soqueteMaisProximoDados(p, levelId, at, raioM, excluir);
  return melhor ? [melhor.porta.posicaoMundo[0], melhor.porta.posicaoMundo[1], melhor.porta.posicaoMundo[2]] : null;
}

/**
 * Orientação do componente para o eixo local +Z seguir `u` (direção para fora do soquete da luminária): a base da lâmpada
 * fica no soquete e o corpo (bulbo/tubo) se estende nesse sentido. Usa a mesma decomposição `Rz(rotation)·E·Ry(inclinacao)`
 * de `matrizDoComponente`, com `inclinacao = [inc, 0]`. Vetor nulo mantém a pose atual.
 */
function orientacaoParaDirecao(c: Component, u: readonly [number, number, number]): { rotation: number; inclinacao: [number, number] } | null {
  const comprimento = Math.hypot(u[0], u[1], u[2]);
  if (!(comprimento > 1e-12)) return null;
  const dx = u[0] / comprimento;
  const dy = u[1] / comprimento;
  const dz = u[2] / comprimento;
  const inc = Math.acos(Math.max(-1, Math.min(1, dz)));
  const sen = Math.hypot(dx, dy);
  const e = c.mirrored ? -1 : 1;
  const rotation = sen > 1e-9 ? Math.atan2(dy, e * dx) : 0;
  return { rotation, inclinacao: [inc, 0] };
}

/**
 * Ajusta a pose de uma lâmpada avulsa para a base coincidir com o soquete mais próximo e o corpo seguir a direção do
 * soquete da luminária. Devolve o próprio componente quando não há soquete no alcance ou quando a família não é de lâmpada.
 */
export function ajustarLampadaAoSoquete(p: Project, familia: Familia, c: Component, opts?: { levelId?: Id; raioM?: number }): Component {
  if (!ehLampadaAvulsa(familia)) return c;
  const levelId = opts?.levelId ?? c.levelId;
  const baseMm = diametroBaseDaFamilia(familia, c);
  const melhor = soqueteMaisProximoDados(p, levelId, { x: c.x, y: c.y }, opts?.raioM ?? RAIO_SOQUETE_M, { id: c.id, familyId: familia.id }, baseMm);
  if (!melhor) return c;
  const porta = melhor.porta;
  const orientacao = orientacaoParaDirecao(c, porta.direcaoMundo);
  return {
    ...c,
    x: porta.posicaoMundo[0],
    y: porta.posicaoMundo[1],
    z: porta.posicaoMundo[2] - levelElevation(p, levelId),
    ...(orientacao ? { rotation: orientacao.rotation, inclinacao: orientacao.inclinacao } : {}),
  };
}
