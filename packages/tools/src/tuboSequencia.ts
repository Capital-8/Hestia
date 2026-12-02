import { centroDaPeca, classeDe, emendaDoTubo, portasNoMundo } from '@hestia/engine';
import { isComponent, type Command, type Component, type Id, type Project } from '@hestia/model';
import { comandoDePose, vizinhoDaPonta } from './tuboPegadoresPlano.ts';
import { ehCorrugado, regrasDoTrecho, trechoDoProjeto, type TrechoAlvo } from './tuboTrecho.ts';

/*
 * Sequência de barras = 'trecho lógico' (fase 4, ficha F6c): tubos da mesma família, bitola e eixo ligados por luva do tipo ou por bolsa
 * direta (a emenda automática da F6b). Leitura pura do projeto; o recálculo das barras e das emendas está em `tuboReplanejar.ts`.
 * Um tubo sozinho é uma sequência de uma barra. Tê, joelho, redução e tubo de outra família ou eixo encerram a sequência.
 */

type V3 = [number, number, number];

const TOL_ANGULO = 0.0087;
const TOL_LATERAL = 0.002;
const LIMITE = 500;

export interface BarraDaSequencia {
  id: Id;
  /** Ligação voltada para o início `p0` da sequência e a voltada para o fim `p1`. */
  entra: string;
  sai: string;
}

export interface Vizinho {
  comp: Component;
  ligacaoId: string;
}

export interface Sequencia {
  barras: BarraDaSequencia[];
  trechos: TrechoAlvo[];
  /** Luva de cada emenda (`null` = bolsa direta); tem `barras.length - 1` itens. */
  luvas: Array<Id | null>;
  /** Pontas de fora (m): início da primeira barra e fim da última. */
  p0: V3;
  p1: V3;
  viz0?: Vizinho;
  viz1?: Vizinho;
}

const sub = (u: readonly number[], v: readonly number[]): V3 => [(u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0)];
const norma = (u: readonly number[]): number => Math.hypot(u[0] ?? 0, u[1] ?? 0, u[2] ?? 0);
const cruz = (u: readonly number[], v: readonly number[]): V3 => [(u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0), (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0), (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0)];
const unit = (u: readonly number[]): V3 => {
  const n = norma(u) || 1;
  return [(u[0] ?? 0) / n, (u[1] ?? 0) / n, (u[2] ?? 0) / n];
};

export const outraLig = (t: TrechoAlvo, lig: string): string => (lig === t.tubo.idA ? t.tubo.idB : t.tubo.idA);
export const posDaLig = (t: TrechoAlvo, lig: string): V3 => (lig === t.tubo.idA ? t.a : t.b);

function colineares(a: TrechoAlvo, b: TrechoAlvo): boolean {
  const ua = unit(sub(a.b, a.a));
  return norma(cruz(ua, unit(sub(b.b, b.a)))) <= TOL_ANGULO && norma(cruz(sub(b.a, a.a), ua)) <= TOL_LATERAL;
}

interface Passo {
  t: TrechoAlvo;
  entra: string;
  sai: string;
  luva: Id | null;
}

/** Barra seguinte a `t` saindo pela ligação `lig`: ligada direto (bolsa direta) ou por uma luva do tipo; `null` se a sequência acaba ali. */
function proxima(p: Project, t: TrechoAlvo, lig: string, luvaDoTipo: string): Passo | null {
  const v = vizinhoDaPonta(p, t.tubo.c, lig);
  if (!v) return null;
  let cand = v.comp;
  let entra = v.ligacaoId;
  let luva: Id | null = null;
  // Tubo ligado direto a tubo só é emenda quando o tipo emenda por bolsa direta; senão é o tubo contínuo do traçado (não é sequência).
  if (classeDe(p, v.comp) !== 'peca' && emendaDoTubo(p, t.tubo.c) !== 'bolsa_direta') return null;
  if (classeDe(p, v.comp) === 'peca') {
    if (luvaDoTipo === '' || v.comp.familyId !== luvaDoTipo) return null;
    const portas = portasNoMundo(p, v.comp);
    const saida = portas.length === 2 ? portas.find((x) => x.id !== v.ligacaoId) : undefined;
    const v2 = saida ? vizinhoDaPonta(p, v.comp, saida.id) : undefined;
    if (!v2) return null;
    cand = v2.comp;
    entra = v2.ligacaoId;
    luva = v.comp.id;
  }
  const n = trechoDoProjeto(p, cand.id);
  if (!n || n.tubo.c.familyId !== t.tubo.c.familyId || n.tubo.dn !== t.tubo.dn || !colineares(t, n)) return null;
  return { t: n, entra, sai: outraLig(n, entra), luva };
}

function caminhar(p: Project, t: TrechoAlvo, lig: string, luvaDoTipo: string, visto: Set<Id>): Passo[] {
  const out: Passo[] = [];
  let cur = t;
  let sai = lig;
  for (let i = 0; i < LIMITE; i++) {
    const n = proxima(p, cur, sai, luvaDoTipo);
    if (!n || visto.has(n.t.id)) break;
    visto.add(n.t.id);
    out.push(n);
    cur = n.t;
    sai = n.sai;
  }
  return out;
}

/** Sequência de barras a que o tubo `id` pertence (uma barra se está sozinho); `null` se `id` não é tubo rígido com regras de conexão. */
export function sequenciaDe(p: Project, id: Id): Sequencia | null {
  const t = trechoDoProjeto(p, id);
  if (!t || ehCorrugado(t.tubo)) return null;
  const regras = regrasDoTrecho(t.tubo);
  if (!regras) return null;
  const visto = new Set<Id>([id]);
  const adiante = caminhar(p, t, t.tubo.idB, regras.luva, visto);
  const atras = caminhar(p, t, t.tubo.idA, regras.luva, visto);
  const itens: Passo[] = [];
  const luvas: Array<Id | null> = [];
  // Para trás: a ordem se inverte e a luva de cada item liga-o ao que vem depois dele (no sentido p0 -> p1).
  for (let i = atras.length - 1; i >= 0; i--) {
    const x = atras[i] as Passo;
    itens.push({ t: x.t, entra: x.sai, sai: x.entra, luva: x.luva });
    luvas.push(x.luva);
  }
  itens.push({ t, entra: t.tubo.idA, sai: t.tubo.idB, luva: null });
  for (const x of adiante) {
    itens.push(x);
    luvas.push(x.luva);
  }
  const trechos = itens.map((x) => x.t);
  const barras = itens.map((x) => ({ id: x.t.id, entra: x.entra, sai: x.sai }));
  const primeira = itens[0] as Passo;
  const ultima = itens[itens.length - 1] as Passo;
  const v0 = vizinhoDaPonta(p, primeira.t.tubo.c, primeira.entra);
  const v1 = vizinhoDaPonta(p, ultima.t.tubo.c, ultima.sai);
  return {
    barras,
    trechos,
    luvas,
    p0: posDaLig(primeira.t, primeira.entra),
    p1: posDaLig(ultima.t, ultima.sai),
    ...(v0 ? { viz0: { comp: v0.comp, ligacaoId: v0.ligacaoId } } : {}),
    ...(v1 ? { viz1: { comp: v1.comp, ligacaoId: v1.ligacaoId } } : {}),
  };
}

/** Ids da sequência inteira (barras e luvas) de cada tubo de `ids`; o que não é barra de sequência com mais de uma barra fica como está. */
export function expandirSequencias(p: Project, ids: readonly Id[]): Id[] {
  const out = new Set<Id>(ids);
  for (const id of ids) {
    const s = sequenciaDe(p, id);
    if (!s || s.barras.length < 2) continue;
    for (const b of s.barras) out.add(b.id);
    for (const l of s.luvas) if (l) out.add(l);
  }
  return [...out];
}

/**
 * Comandos que recolhem a sequência numa barra só (a primeira, `barras[0].id`) de ponta a ponta `p0`→`p1`, com as ligações de fora
 * refeitas nela: o planejador de uma ferramenta de edição trabalha no trecho lógico como se fosse um tubo. `null` se a pose degenera.
 */
export function comandosDeColapso(p: Project, s: Sequencia): Command[] | null {
  const rep = s.trechos[0] as TrechoAlvo;
  const ult = s.trechos[s.trechos.length - 1] as TrechoAlvo;
  const pose = comandoDePose(p, rep, s.p0, s.p1);
  if (!pose) return null;
  const b0 = s.barras[0] as BarraDaSequencia;
  const bN = s.barras[s.barras.length - 1] as BarraDaSequencia;
  const cmds: Command[] = [];
  if (s.viz0) cmds.push({ type: 'disconnectComponents', a: rep.id, ligacaoA: b0.entra });
  cmds.push({ type: 'disconnectComponents', a: rep.id, ligacaoA: b0.sai });
  if (s.viz1) cmds.push({ type: 'disconnectComponents', a: ult.id, ligacaoA: bN.sai });
  cmds.push({ type: 'deleteElements', ids: [...s.barras.slice(1).map((b) => b.id), ...s.luvas.filter((l): l is Id => l !== null)] }, pose);
  if (s.viz0) cmds.push({ type: 'connectComponents', a: rep.id, ligacaoA: rep.tubo.idA, b: s.viz0.comp.id, ligacaoB: s.viz0.ligacaoId });
  if (s.viz1) cmds.push({ type: 'connectComponents', a: rep.id, ligacaoA: rep.tubo.idB, b: s.viz1.comp.id, ligacaoB: s.viz1.ligacaoId });
  return cmds;
}

/** Luva de emenda da sequência a até `tol` (m) de `at` em planta (o ponto de corte do Dividir cai na emenda); `null` se nenhuma. */
export function emendaMaisPerto(p: Project, s: Sequencia, at: { x: number; y: number }, tol: number): Id | null {
  let melhor: Id | null = null;
  let d0 = tol;
  for (const l of s.luvas) {
    const c = l ? p.elements[l] : undefined;
    if (!l || !isComponent(c)) continue;
    const ct = centroDaPeca(p, c);
    const d = Math.hypot(ct[0] - at.x, ct[1] - at.y);
    if (d <= d0) {
      melhor = l;
      d0 = d;
    }
  }
  return melhor;
}

/** Comandos que abrem a emenda: a luva sai e as duas barras ficam com as pontas livres no lugar onde estão. */
export function comandosDeAbrirEmenda(p: Project, luva: Id): Command[] {
  const c = p.elements[luva];
  if (!isComponent(c)) return [];
  const cmds: Command[] = portasNoMundo(p, c).filter((q) => vizinhoDaPonta(p, c, q.id)).map((q): Command => ({ type: 'disconnectComponents', a: luva, ligacaoA: q.id }));
  return [...cmds, { type: 'deleteElements', ids: [luva] }];
}
