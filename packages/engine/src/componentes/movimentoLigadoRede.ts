import { isComponent, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { resolverComponente } from './instancia.ts';
import { ligacaoNoMundo, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import { categoriaDaFamilia } from './categoriaPeca.ts';
import { tipoSemConexoes } from './curvaturaFlexivel.ts';

/*
 * Leitura da rede para o movimento com as peças ligadas (fase 4, ficha F4). Funções puras sobre o projeto, em metros. Três classes de
 * componente: `tubo` (trecho reto de duas ligações no eixo Z local, família sem categoria de conexão), `peca` (conexão de alguma regra
 * de tipo de tubulação: joelho, tê, luva, redução, tampão) e `terminal` (caixa, tomada, quadro, equipamento: o resto).
 */

export type V3 = [number, number, number];
export type Classe = 'tubo' | 'peca' | 'terminal';

/** Tubo lido no mundo: as duas pontas (início = menor z local), o DN (mm, 0 se a família não tem) e o intervalo de `L` (mm). */
export interface TuboLido {
  c: Component;
  familia: Familia;
  a: LigacaoNoMundo;
  b: LigacaoNoMundo;
  idA: string;
  idB: string;
  dn: number;
  lMin: number;
  lMax: number | undefined;
  /** Eletroduto corrugado (tipo sem conexões): muda de direção e de cota livremente. */
  flexivel: boolean;
}

export const subV = (u: readonly number[], v: readonly number[]): V3 => [(u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0)];
export const somaV = (u: readonly number[], v: readonly number[], k = 1): V3 => [(u[0] ?? 0) + k * (v[0] ?? 0), (u[1] ?? 0) + k * (v[1] ?? 0), (u[2] ?? 0) + k * (v[2] ?? 0)];
export const normaV = (u: readonly number[]): number => Math.hypot(u[0] ?? 0, u[1] ?? 0, u[2] ?? 0);
export const dotV = (u: readonly number[], v: readonly number[]): number => (u[0] ?? 0) * (v[0] ?? 0) + (u[1] ?? 0) * (v[1] ?? 0) + (u[2] ?? 0) * (v[2] ?? 0);
export function unitarioV(u: readonly number[]): V3 {
  const n = normaV(u);
  return n < 1e-12 ? [0, 0, 0] : [(u[0] ?? 0) / n, (u[1] ?? 0) / n, (u[2] ?? 0) / n];
}

const EPS = 1e-6;

/** Tubo da instância `c`; `null` se não é um trecho reto de duas ligações em Z (curvas, caixas e conexões não são). */
export function lerTuboMov(p: Project, c: Component): TuboLido | null {
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia || categoriaDaFamilia(c.familyId) !== null) return null;
  const L = familia.parametros.find((q) => q.id === 'L');
  if (!L) return null;
  const ligs = [...(resolverComponente(p, c).ligacoes ?? [])].sort((x, y) => x.posicao[2] - y.posicao[2]);
  const i = ligs[0];
  const f = ligs[ligs.length - 1];
  if (ligs.length !== 2 || !i || !f) return null;
  const noEixo = [i, f].every((l) => Math.abs(l.posicao[0]) < EPS && Math.abs(l.posicao[1]) < EPS && Math.abs(l.direcao[0]) < EPS && Math.abs(l.direcao[1]) < EPS);
  if (!noEixo || Math.abs(i.posicao[2]) > EPS || i.direcao[2] > -0.999 || f.direcao[2] < 0.999) return null;
  const dn = typeof c.values?.DN === 'number' ? c.values.DN : 0;
  const a = ligacaoNoMundo(i, c);
  let b = ligacaoNoMundo(f, c);
  // F6c: o resolvedor trunca o extremo no `L` máximo da família; o tubo gravado com `L` acima dele (esticado antes de as barras serem
  // recalculadas) vale pelo comprimento gravado, para o planejador enxergar o trecho lógico inteiro.
  const gravado = typeof c.values?.L === 'number' ? c.values.L : 0;
  const visto = normaV(subV(b.posicaoMundo, a.posicaoMundo)) * 1000;
  if (L.max !== undefined && gravado > L.max + 0.5 && gravado > visto + 0.5 && visto > EPS) {
    const k = gravado / 1000 / (visto / 1000);
    b = { ...b, posicaoMundo: somaV(a.posicaoMundo, subV(b.posicaoMundo, a.posicaoMundo), k) };
  }
  return { c, familia, a, b, idA: i.id, idB: f.id, dn, lMin: L.min ?? 0, lMax: L.max, flexivel: tipoSemConexoes(c.familyId) !== undefined };
}

/** Classe do componente na rede. */
export function classeDe(p: Project, c: Component): Classe {
  if (categoriaDaFamilia(c.familyId) !== null) return 'peca';
  return lerTuboMov(p, c) ? 'tubo' : 'terminal';
}

/** Ligações resolvidas de `c`, já no mundo, na ordem da família. */
export function portasNoMundo(p: Project, c: Component): LigacaoNoMundo[] {
  const base = (resolverComponente(p, c).ligacoes ?? []).map((l) => ligacaoNoMundo(l, c));
  // F6c: tubo gravado com `L` acima do máximo (esticado antes de as barras serem recalculadas) tem a ponta B no comprimento gravado.
  if (typeof c.values?.L !== 'number' || base.length !== 2) return base;
  const t = lerTuboMov(p, c);
  return t ? base.map((l) => (l.id === t.idB ? t.b : l)) : base;
}

/**
 * Centro do nó da peça (m): onde os eixos dos tubos se cruzam. É a origem da família, exceto na luva de duas bocas, cuja origem fica
 * numa boca e cujo centro é o ponto médio das duas (mesma regra de `posicionarConexao`).
 */
export function centroDaPeca(p: Project, c: Component): V3 {
  const portas = portasNoMundo(p, c);
  const [x, y] = portas;
  if (categoriaDaFamilia(c.familyId)?.categoria === 'luva' && portas.length === 2 && x && y) return [(x.posicaoMundo[0] + y.posicaoMundo[0]) / 2, (x.posicaoMundo[1] + y.posicaoMundo[1]) / 2, (x.posicaoMundo[2] + y.posicaoMundo[2]) / 2];
  return [c.x, c.y, c.z];
}

/**
 * Deslocamento lateral (m, mundo) do eixo do tubo ligado à porta `ligacaoId` da peça `c` em relação ao centro do nó (ficha B6b): só a
 * redução excêntrica tem portas com eixos distintos (a boca menor fica Dx = (De - Db) / 2 do eixo da maior, lido da posição da porta no
 * catálogo). Zero nas demais peças.
 */
export function lateralDaPorta(p: Project, c: Component, ligacaoId: string): V3 {
  if (categoriaDaFamilia(c.familyId)?.categoria !== 'reducao') return [0, 0, 0];
  const porta = portasNoMundo(p, c).find((l) => l.id === ligacaoId);
  if (!porta) return [0, 0, 0];
  const v = subV(porta.posicaoMundo, centroDaPeca(p, c));
  const d = unitarioV(porta.direcaoMundo);
  const k = dotV(v, d);
  return [v[0] - k * d[0], v[1] - k * d[1], v[2] - k * d[2]];
}

/** Vizinho da ligação `ligacaoId` de `c` e a ligação dele; `undefined` se está aberta. */
export function vizinhoDe(p: Project, c: Component, ligacaoId: string): { comp: Component; ligacaoId: string } | undefined {
  const cx = c.ligacoes?.[ligacaoId];
  const o = cx ? p.elements[cx.componenteId] : undefined;
  return cx && isComponent(o) ? { comp: o, ligacaoId: cx.ligacaoId } : undefined;
}

/** Chave estável de uma ponta de ligação, para o conjunto de ligações cortadas. */
export const chaveLigacao = (id: Id, ligacaoId: string): string => `${id}\n${ligacaoId}`;

/** Ids dos componentes a até `profundidade` ligações dos `ids` (inclusive eles). */
export function vizinhanca(p: Project, ids: Iterable<Id>, profundidade: number): Set<Id> {
  const vistos = new Set<Id>(ids);
  let borda = [...vistos];
  for (let n = 0; n < profundidade && borda.length > 0; n++) {
    const proxima: Id[] = [];
    for (const id of borda) {
      const c = p.elements[id];
      if (!isComponent(c)) continue;
      for (const cx of Object.values(c.ligacoes ?? {})) {
        if (!vistos.has(cx.componenteId) && isComponent(p.elements[cx.componenteId])) {
          vistos.add(cx.componenteId);
          proxima.push(cx.componenteId);
        }
      }
    }
    borda = proxima;
  }
  return vistos;
}
