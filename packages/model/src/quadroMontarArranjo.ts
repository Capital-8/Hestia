import type { Component, Id, Project } from './types.ts';
import type { FaseModulo, ModuloQuadro } from './quadroModulos.ts';
import { calcularEquilibrioFases, dimensoesMontagemDoQuadro, ehTampaCega, ocupacaoDosModulos, polosOcupados, posicoesDoTrilhoEm } from './quadroMontagem.ts';
import { correntesPadraoDoTipo } from './moduloDinPotenciaDados.ts';
import { ehModuloDePotencia } from './moduloDinPotenciaMontagem.ts';
import { totalDoCircuito, type CircuitoEletrico } from './circuitosEletricos.ts';
import { chegadaDoQuadro, type ChegadaQuadro } from './quadroChegada.ts';
import { drDoModuloQuadro } from './quadroMontarPente.ts';

/*
 * Arranjo dos módulos na montagem manual: criar o disjuntor de um circuito e arrumar os trilhos na ordem que o
 * eletricista usa (geral, proteção contra surto, cada DR com os seus disjuntores, demais circuitos e reserva).
 */

/** Polos do disjuntor de um circuito, pela tensão do circuito e pela tensão fase-neutro que chega. */
export function polosDoCircuitoNaChegada(tensaoV: number, chegada: Pick<ChegadaQuadro, 'tensaoFaseNeutro' | 'fases'>): 1 | 2 | 3 {
  if (!Number.isFinite(tensaoV) || tensaoV <= chegada.tensaoFaseNeutro * 1.2) return 1;
  // Tensão entre fases: 3 polos só quando é circuito trifásico.
  if (chegada.fases === 3 && tensaoV >= 300) return 3;
  return 2;
}

const SEGUINTE: Readonly<Record<FaseModulo, FaseModulo>> = { R: 'S', S: 'T', T: 'R' };

/**
 * Carga por fase como os bornes são alimentados: o bifásico divide a carga entre a fase marcada e a seguinte (as dos
 * seus dois polos).
 */
export function cargaPorFaseNosPolos(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[]): Record<FaseModulo, number> {
  const bifasicos = modulos.filter((m) => m.tipo === '2P' && m.circuitoId !== undefined && m.fase !== undefined);
  const porFase = { ...calcularEquilibrioFases(p, modulos.filter((m) => !bifasicos.includes(m))).porFase };
  for (const m of bifasicos) {
    const circuito = p.circuitosEletricos?.[m.circuitoId!];
    const metade = (circuito ? totalDoCircuito(circuito) : 0) / 2;
    porFase[m.fase!] += metade;
    porFase[SEGUINTE[m.fase!]] += metade;
  }
  return porFase;
}

/** Fase menos carregada entre as que chegam. */
export function faseMenosCarregada(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[], fases: 1 | 2 | 3): FaseModulo {
  const porFase = cargaPorFaseNosPolos(p, modulos);
  const candidatas = (['R', 'S', 'T'] as const).slice(0, fases);
  return candidatas.reduce<FaseModulo>((m, f) => (porFase[f] < porFase[m] ? f : m), 'R');
}

export interface DisjuntorDoCircuito {
  catalogoId: 'disjuntor-1p' | 'disjuntor-2p' | 'disjuntor-3p';
  polos: 1 | 2 | 3;
  corrente: number;
  curva: 'B' | 'C';
  fase: FaseModulo;
  circuitoId: Id;
}

/** O disjuntor sugerido para o circuito; `disjuntorA` é o do dimensionamento (ausente usa a corrente da carga). */
export function disjuntorParaCircuito(p: Project, c: Component, circuito: CircuitoEletrico, disjuntorA?: number | null): DisjuntorDoCircuito {
  const chegada = chegadaDoQuadro(p, c);
  const polos = polosDoCircuitoNaChegada(circuito.tensao, chegada);
  const carga = circuito.tensao > 0 ? totalDoCircuito(circuito) / circuito.tensao : 0;
  const corrente = disjuntorA ?? correntesPadraoDoTipo('1P').find((a) => a >= carga) ?? 63;
  // Bifásico em alimentação de duas fases usa R e S; nos demais casos vale a fase menos carregada.
  const fase = polos === 3 || (polos === 2 && chegada.fases === 2) ? 'R' : faseMenosCarregada(p, c.modulos ?? [], chegada.fases);
  return {
    catalogoId: `disjuntor-${polos}p` as DisjuntorDoCircuito['catalogoId'],
    polos,
    corrente,
    curva: circuito.tipo === 'iluminacao' ? 'B' : 'C',
    fase,
    circuitoId: circuito.id,
  };
}

/**
 * Depois de uma montagem automática: nenhum disjuntor pode ficar numa fase que não chega ao quadro. Em alimentação de
 * duas fases o bifásico usa R e S, e o que estava na terceira passa para a menos carregada.
 */
export function ajustarFasesAChegada(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[], fases: 1 | 2 | 3): ModuloQuadro[] {
  if (fases === 3) return [...modulos];
  const out = modulos.map((m) => (m.tipo === '2P' && fases === 2 ? { ...m, fase: 'R' as const } : m));
  for (let i = 0; i < out.length; i += 1) {
    const m = out[i]!;
    if (m.tipo === '2P' || m.tipo === '3P' || m.fase === undefined || (['R', 'S', 'T'] as const).indexOf(m.fase) < fases) continue;
    out[i] = { ...m, fase: faseMenosCarregada(p, out.filter((x) => x.id !== m.id), fases) };
  }
  return out;
}

/**
 * Ordem dos disjuntores sob um mesmo pente. Com mais de uma fase, os de vários polos vêm primeiro e os de um polo são
 * postos do maior para o menor em vaivém, para que as posições (que dão a fase) fiquem com cargas parecidas.
 */
function equilibrar(p: Pick<Project, 'circuitosEletricos'>, lista: readonly ModuloQuadro[], fases: number): ModuloQuadro[] {
  if (fases < 2) return [...lista];
  const carga = (m: ModuloQuadro): number => {
    const circuito = m.circuitoId ? p.circuitosEletricos?.[m.circuitoId] : undefined;
    return circuito ? totalDoCircuito(circuito) : 0;
  };
  const varios = lista.filter((m) => polosOcupados(m) > 1);
  const um = lista.filter((m) => polosOcupados(m) === 1).sort((a, b) => carga(b) - carga(a));
  const vaivem: ModuloQuadro[] = [];
  for (let i = 0, ida = true; i < um.length; i += fases, ida = !ida) {
    const volta = um.slice(i, i + fases);
    vaivem.push(...(ida ? volta : volta.reverse()));
  }
  return [...varios, ...vaivem];
}

/** Ordem de montagem dos módulos, da esquerda para a direita e de cima para baixo. */
export function ordemDeMontagemDoQuadro(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[], fases = 1): ModuloQuadro[] {
  const nomeDe = (m: ModuloQuadro): string => (m.circuitoId ? p.circuitosEletricos?.[m.circuitoId]?.nome ?? '' : m.rotulo ?? '');
  const porCircuito = (a: ModuloQuadro, b: ModuloQuadro): number => nomeDe(a).localeCompare(nomeDe(b), undefined, { numeric: true });
  const resto = new Set(modulos.filter((m) => !ehModuloDePotencia(m.tipo)));
  const out: ModuloQuadro[] = [];
  const tirar = (filtro: (m: ModuloQuadro) => boolean, ordem?: (a: ModuloQuadro, b: ModuloQuadro) => number): ModuloQuadro[] => {
    const lista = [...resto].filter(filtro);
    if (ordem) lista.sort(ordem);
    for (const m of lista) resto.delete(m);
    out.push(...(ordem ? equilibrar(p, lista, fases) : lista));
    return lista;
  };
  tirar((m) => m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR');
  tirar((m) => m.tipo === 'DPS');
  for (const dr of modulos.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P')) {
    if (!resto.has(dr)) continue;
    resto.delete(dr);
    out.push(dr);
    tirar((m) => !ehTampaCega(m.tipo) && drDoModuloQuadro(modulos, m)?.id === dr.id, porCircuito);
  }
  tirar((m) => m.circuitoId !== undefined, porCircuito);
  tirar((m) => !ehTampaCega(m.tipo));
  tirar(() => true);
  return out;
}

export interface ResultadoArrumarTrilhos {
  modulos: ModuloQuadro[];
  /** Módulos que não couberam em nenhum trilho e ficaram onde estavam. */
  sobraram: Id[];
}

/** Reposiciona os módulos na ordem de montagem. Só muda trilho e posição: ids e fios continuam os mesmos. */
export function arrumarTrilhosDoQuadro(p: Project, c: Component): ResultadoArrumarTrilhos {
  const modulos = c.modulos ?? [];
  const d = dimensoesMontagemDoQuadro(p, c);
  const atual = ocupacaoDosModulos(modulos, d);
  const posicao = new Map<Id, { trilho: number; slot: number }>();
  const sobraram: Id[] = [];
  const ordem = ordemDeMontagemDoQuadro(p, modulos, chegadaDoQuadro(p, c).fases);
  // Primeiro tentando deixar cada DR no mesmo trilho dos seus disjuntores; sem espaço para isso, em sequência.
  const distribuir = (juntarGrupos: boolean): void => {
    posicao.clear();
    sobraram.length = 0;
    let trilho = 1;
    let slot = 0;
    for (const m of ordem) {
      const largura = polosOcupados(m);
      if (juntarGrupos && (m.tipo === 'DR2P' || m.tipo === 'DR4P') && slot > 0 && trilho < d.trilhos) {
        const grupo = ordem.filter((x) => drDoModuloQuadro(modulos, x)?.id === m.id).reduce((s, x) => s + polosOcupados(x), largura);
        if (slot + grupo > posicoesDoTrilhoEm(d, trilho) && grupo <= posicoesDoTrilhoEm(d, trilho + 1)) { trilho += 1; slot = 0; }
      }
      while (trilho <= d.trilhos && slot + largura > posicoesDoTrilhoEm(d, trilho)) { trilho += 1; slot = 0; }
      if (trilho > d.trilhos) { sobraram.push(m.id); continue; }
      posicao.set(m.id, { trilho, slot });
      slot += largura;
    }
  };
  distribuir(true);
  if (sobraram.length > 0) distribuir(false);
  if (sobraram.length > 0) {
    return { modulos: modulos.map((m) => ({ ...m, ...(atual.get(m.id) ? { trilho: atual.get(m.id)!.trilho, slot: atual.get(m.id)!.slot } : {}) })), sobraram };
  }
  return { modulos: modulos.map((m) => ({ ...m, ...(posicao.get(m.id) ?? {}) })), sobraram };
}
