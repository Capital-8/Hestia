import type { Component, Id, Project } from './types.ts';
import type { FaseModulo, ModuloQuadro } from './quadroModulos.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';
import { dimensoesMontagemDoQuadro, ehTampaCega, ocupacaoDosModulos, polosOcupados } from './quadroMontagem.ts';
import { totalDoCircuito } from './circuitosEletricos.ts';

/*
 * Barramento pente como peça: as barras isoladas alternam as fases de posição em posição, então a fase de cada
 * disjuntor sob o pente é a do lugar onde ele está. Os elos (ligações com `pente`) são os dentes; o pente recebe um
 * só fio de alimentação por fase.
 */

/** Disjuntores que um pente alcança. */
const TIPOS_DE_PENTE: ReadonlySet<string> = new Set(['1P', '2P', '3P']);
const FASES: readonly FaseModulo[] = ['R', 'S', 'T'];

export const ehEloDePente = (l: Pick<LigacaoInternaQuadro, 'pente'>): boolean => typeof l.pente === 'string' && l.pente !== '';

export const ehDiferencial = (tipo: string): boolean => tipo === 'DR2P' || tipo === 'DR4P';

const circuitosDe = (m: ModuloQuadro): Id[] => [...(m.circuitoId ? [m.circuitoId] : []), ...(m.circuitosIds ?? [])];

/** DR que protege o módulo (algum circuito em comum), se houver. */
export function drDoModuloQuadro(modulos: readonly ModuloQuadro[], m: ModuloQuadro): ModuloQuadro | undefined {
  if (ehDiferencial(m.tipo)) return undefined;
  const meus = circuitosDe(m);
  if (meus.length === 0) return undefined;
  return modulos.find((dr) => ehDiferencial(dr.tipo) && circuitosDe(dr).some((x) => meus.includes(x)));
}

export interface PenteDoQuadro {
  id: string;
  /** Bornes com dente, na ordem em que aparecem nos elos. */
  bornes: string[];
  modulos: Id[];
}

export function pentesDasLigacoes(ligacoes: readonly LigacaoInternaQuadro[], pontos: ReadonlyMap<string, PontoLigacaoQuadro>): PenteDoQuadro[] {
  const out = new Map<string, PenteDoQuadro>();
  for (const l of ligacoes) {
    if (!ehEloDePente(l)) continue;
    const pente = out.get(l.pente!) ?? { id: l.pente!, bornes: [], modulos: [] };
    for (const id of [l.origem, l.destino]) {
      if (!pente.bornes.includes(id)) pente.bornes.push(id);
      const m = pontos.get(id)?.moduloId;
      if (m !== undefined && !pente.modulos.includes(m)) pente.modulos.push(m);
    }
    out.set(l.pente!, pente);
  }
  return [...out.values()];
}

export interface PecaNoTrilho {
  m: ModuloQuadro;
  trilho: number;
  slot: number;
  polos: number;
}

export function pecasNoTrilho(p: Pick<Project, 'componentFamilies'>, c: Component): PecaNoTrilho[] {
  const ocupacao = ocupacaoDosModulos(c.modulos ?? [], dimensoesMontagemDoQuadro(p as Project, c));
  return (c.modulos ?? [])
    .flatMap((m) => {
      const o = ocupacao.get(m.id);
      return o ? [{ m, trilho: o.trilho, slot: o.slot, polos: Math.max(1, polosOcupados(m)) }] : [];
    })
    .sort((a, b) => a.trilho - b.trilho || a.slot - b.slot);
}

/** Número de cada circuito: a ordem das peças que o protegem, da esquerda para a direita e de cima para baixo. */
export function numeracaoDosCircuitos(p: Pick<Project, 'componentFamilies'>, c: Component): Map<Id, number> {
  const numero = new Map<Id, number>();
  for (const { m } of pecasNoTrilho(p, c)) if (m.circuitoId && !ehDiferencial(m.tipo) && !numero.has(m.circuitoId)) numero.set(m.circuitoId, numero.size + 1);
  return numero;
}

export type ProblemaDePente = { pente: string; moduloId: Id; motivo: 'fases' | 'fonte' | 'vao' };

/** O pente cabe onde está? Mesmo trilho, só disjuntores (e tampas) no vão, uma fonte só e as fases por posição. */
export function problemasDosPentes(p: Pick<Project, 'componentFamilies'>, c: Component, pontos: ReadonlyMap<string, PontoLigacaoQuadro>, fases: number): ProblemaDePente[] {
  const pecas = pecasNoTrilho(p, c);
  const porId = new Map(pecas.map((x) => [x.m.id, x]));
  const modulos = c.modulos ?? [];
  const out: ProblemaDePente[] = [];
  for (const pente of pentesDasLigacoes(c.ligacoesQuadro ?? [], pontos)) {
    const dentes = pente.modulos.flatMap((id) => porId.get(id) ?? []).sort((a, b) => a.slot - b.slot);
    const primeiro = dentes[0];
    if (!primeiro) continue;
    const falha = (motivo: ProblemaDePente['motivo'], moduloId: Id): void => { out.push({ pente: pente.id, moduloId, motivo }); };
    const outroTrilho = dentes.find((x) => x.trilho !== primeiro.trilho);
    if (outroTrilho) { falha('vao', outroTrilho.m.id); continue; }
    const fim = Math.max(...dentes.map((x) => x.slot + x.polos));
    const noVao = pecas.filter((x) => x.trilho === primeiro.trilho && x.slot >= primeiro.slot && x.slot < fim && !ehTampaCega(x.m.tipo));
    const estranho = noVao.find((x) => !TIPOS_DE_PENTE.has(x.m.tipo));
    if (estranho) { falha('vao', estranho.m.id); continue; }
    const fonte = drDoModuloQuadro(modulos, primeiro.m)?.id;
    const outraFonte = noVao.find((x) => drDoModuloQuadro(modulos, x.m)?.id !== fonte);
    if (outraFonte) falha('fonte', outraFonte.m.id);
    const n = Math.max(1, fases);
    const passoDe = (x: PecaNoTrilho): number => (((FASES.indexOf(x.m.fase ?? 'R') - x.slot) % n) + n) % n;
    const padrao = passoDe(primeiro);
    const foraDeFase = noVao.find((x) => FASES.indexOf(x.m.fase ?? 'R') >= n || passoDe(x) !== padrao || (n === 2 && x.polos > 1 && x.m.fase !== 'R'));
    if (foraDeFase) falha('fases', foraDeFase.m.id);
  }
  return out;
}

export interface FasesPorPosicao {
  modulos: ModuloQuadro[];
  /** Trechos que recebem pente novo, cada um com os seus disjuntores em ordem. */
  trechos: Id[][];
  /** Disjuntores encostados num pente que já existe e que passam a fazer parte dele. */
  extensoes: Array<{ pente: string; moduloId: Id }>;
}

/**
 * Disjuntores vizinhos ainda sem alimentação, da mesma fonte, formam um trecho de pente: cada um passa a usar a fase da
 * sua posição. Quem já tem fio ou pente não muda.
 */
export function fasesPorPosicao(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component, pontos: readonly PontoLigacaoQuadro[], fases: number): FasesPorPosicao {
  const porPonto = new Map(pontos.map((x) => [x.id, x]));
  const modulos = c.modulos ?? [];
  const alimentados = new Set<Id>();
  for (const l of c.ligacoesQuadro ?? []) {
    for (const id of [l.origem, l.destino]) {
      const pt = porPonto.get(id);
      if (pt?.categoria === 'modulo_entrada' && pt.papel === 'fase' && pt.moduloId !== undefined) alimentados.add(pt.moduloId);
    }
  }
  const n = Math.max(1, Math.min(3, fases));
  const { extensoes, novas: estendidas } = esticarPentes(p, c, porPonto, alimentados, n);
  for (const id of estendidas.keys()) alimentados.add(id);
  const trechos: PecaNoTrilho[][] = [];
  let atual: PecaNoTrilho[] = [];
  const fechar = (): void => {
    if (atual.length > 1) trechos.push(atual);
    atual = [];
  };
  for (const x of pecasNoTrilho(p, c)) {
    const cabe = TIPOS_DE_PENTE.has(x.m.tipo) && !alimentados.has(x.m.id) && x.polos <= n;
    if (!cabe) { fechar(); continue; }
    const ultimo = atual[atual.length - 1];
    const vizinho = ultimo && ultimo.trilho === x.trilho && ultimo.slot + ultimo.polos === x.slot
      && drDoModuloQuadro(modulos, ultimo.m)?.id === drDoModuloQuadro(modulos, x.m)?.id;
    // Em duas fases, o bipolar só casa com o pente numa posição par a partir do começo.
    const deslocado = n === 2 && x.polos === 2 && atual.length > 0 && (x.slot - atual[0]!.slot) % 2 !== 0;
    if (!vizinho || deslocado) fechar();
    atual.push(x);
  }
  fechar();

  const carga = (m: ModuloQuadro): number => {
    const circuito = m.circuitoId ? p.circuitosEletricos?.[m.circuitoId] : undefined;
    return circuito ? totalDoCircuito(circuito) : 0;
  };
  const porFase = [0, 0, 0];
  const somar = (m: ModuloQuadro, fase: number): void => {
    const polos = Math.max(1, polosOcupados(m));
    for (let k = 0; k < polos; k += 1) porFase[(fase + k) % n]! += carga(m) / polos;
  };
  const emTrecho = new Set(trechos.flatMap((t) => t.map((x) => x.m.id)));
  for (const m of modulos) if (!emTrecho.has(m.id) && m.circuitoId && !ehDiferencial(m.tipo)) somar(m, FASES.indexOf(estendidas.get(m.id) ?? m.fase ?? 'R') % n);

  const nova = new Map<Id, FaseModulo>(estendidas);
  for (const trecho of trechos) {
    const temMultipolo = trecho.some((x) => x.polos > 1);
    const picoCom = (inicio: number): number => {
      const tentativa = [...porFase];
      for (const x of trecho) for (let k = 0; k < x.polos; k += 1) tentativa[(inicio + x.slot - trecho[0]!.slot + k) % n]! += carga(x.m) / x.polos;
      return Math.max(...tentativa);
    };
    let inicio = 0;
    if (!temMultipolo) for (let k = 1; k < n; k += 1) if (picoCom(k) < picoCom(inicio)) inicio = k;
    for (const x of trecho) {
      const fase = (inicio + x.slot - trecho[0]!.slot) % n;
      nova.set(x.m.id, FASES[fase]!);
      somar(x.m, fase);
    }
  }
  return {
    modulos: modulos.map((m) => {
      // Depois de um diferencial de fase e neutro só existe a fase dele, qualquer que seja a posição.
      const dr = m.tipo === '1P' || m.tipo === '1P_N' ? drDoModuloQuadro(modulos, m) : undefined;
      const doDr = dr?.tipo === 'DR2P' ? nova.get(dr.id) ?? dr.fase ?? 'R' : undefined;
      const fase = doDr ?? nova.get(m.id) ?? (n === 2 && m.tipo === '2P' && !alimentados.has(m.id) && m.fase !== 'R' ? 'R' : undefined);
      return fase !== undefined && fase !== m.fase ? { ...m, fase } : m;
    }),
    trechos: trechos.map((t) => t.map((x) => x.m.id)),
    extensoes,
  };
}

/** Disjuntores sem alimentação encostados num pente da mesma fonte entram nele, com a fase que o lugar manda. */
function esticarPentes(p: Pick<Project, 'componentFamilies'>, c: Component, pontos: ReadonlyMap<string, PontoLigacaoQuadro>, alimentados: ReadonlySet<Id>, n: number): { extensoes: FasesPorPosicao['extensoes']; novas: Map<Id, FaseModulo> } {
  const pecas = pecasNoTrilho(p, c);
  const modulos = c.modulos ?? [];
  const extensoes: FasesPorPosicao['extensoes'] = [];
  const novas = new Map<Id, FaseModulo>();
  for (const pente of pentesDasLigacoes(c.ligacoesQuadro ?? [], pontos)) {
    const dentes = pecas.filter((x) => pente.modulos.includes(x.m.id));
    const primeiro = dentes[0];
    if (!primeiro || dentes.some((x) => x.trilho !== primeiro.trilho)) continue;
    const fonte = drDoModuloQuadro(modulos, primeiro.m)?.id;
    const passo = (((FASES.indexOf(primeiro.m.fase ?? 'R') - primeiro.slot) % n) + n) % n;
    let inicio = primeiro.slot;
    let fim = Math.max(...dentes.map((x) => x.slot + x.polos));
    for (let mudou = true; mudou;) {
      mudou = false;
      const vizinho = pecas.find((x) => x.trilho === primeiro.trilho && (x.slot === fim || x.slot + x.polos === inicio)
        && TIPOS_DE_PENTE.has(x.m.tipo) && x.polos <= n && !alimentados.has(x.m.id) && !novas.has(x.m.id) && drDoModuloQuadro(modulos, x.m)?.id === fonte);
      if (!vizinho) break;
      const fase = (passo + vizinho.slot) % n;
      if (n === 2 && vizinho.polos === 2 && fase !== 0) break;
      novas.set(vizinho.m.id, FASES[fase]!);
      extensoes.push({ pente: pente.id, moduloId: vizinho.m.id });
      inicio = Math.min(inicio, vizinho.slot);
      fim = Math.max(fim, vizinho.slot + vizinho.polos);
      mudou = true;
    }
  }
  return { extensoes, novas };
}
