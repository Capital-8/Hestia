import type { Id } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { DisposicaoModuloQuadro } from './quadroModulosDisposicao.ts';
import type { FuncaoFioQuadro } from './quadroFiacao.ts';

/*
 * Catálogo geométrico dos bornes dos módulos DIN do quadro de distribuição (ficha elet-quadro-bornes-corretos).
 * Cada borne tem posição real no plano do espelho (x em mm a partir do início do módulo, z no sistema local da
 * família), lado (superior/inferior), polo, função elétrica e rótulo impresso (L1, L2, L3, N, T1, A1, A2...).
 * A convenção de montagem em trilho fica num só lugar: entrada/alimentação em cima, saída/carga embaixo, polos da
 * esquerda para a direita na ordem de fase; DR e 1P+N incluem o polo neutro; DPS tem fase em cima e terra embaixo;
 * contator/relé têm bobina A1/A2 em cima e contatos em pares ímpares (cima) e pares (baixo).
 * Medidas típicas de mercado em mm (conferir); sem marcas nem nomes de normas.
 */

export type LadoBorneQuadro = 'superior' | 'inferior';
export type FuncaoBorneQuadro = 'entrada' | 'saida' | 'neutro' | 'terra' | 'comando' | 'circuito';
export type PapelBorneQuadro = 'fase' | 'neutro' | 'terra';
export type FaseBorneQuadro = 'R' | 'S' | 'T' | 'N';

export interface BorneModuloQuadro {
  id: string;
  moduloId: Id;
  /** Rótulo curto impresso no borne (L1, L2, L3, N, T1, PE, A1, A2, 1, 2...). */
  rotulo: string;
  nome: string;
  funcaoBorne: FuncaoBorneQuadro;
  funcao: FuncaoFioQuadro;
  papel: PapelBorneQuadro;
  /** 1-based entre os polos do módulo; 0 nos bornes auxiliares de derivação. */
  polo: number;
  fase?: FaseBorneQuadro;
  lado: LadoBorneQuadro;
  posicao: [number, number, number];
  direcao: [number, number, number];
  fuga: { dx: number; dz: number };
  /** x local (mm) a partir do início do módulo e z local (mm) a partir da base do módulo. */
  xLocalMm: number;
  zLocalMm: number;
  circuitoId?: Id;
  diametroCaboMm?: number;
}

const ORDEM_FASES: readonly ('R' | 'S' | 'T')[] = ['R', 'S', 'T'];

function normalizarTipo(tipo: string): string {
  return tipo.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

function polosEfetivosParaBornes(m: Pick<ModuloQuadro, 'tipo' | 'polos'>, tipo: string): number {
  if (tipo === '1P' || tipo === 'SINALIZADOR' || tipo === 'BORNE_PASSAGEM') return 1;
  if (tipo === '2P' || tipo === 'DR2P' || tipo === '1P_N') return 2;
  if (tipo === '3P' || tipo === 'RELE_FALTA_FASE') return 3;
  if (tipo === '4P' || tipo === 'DR4P') return 4;
  if (tipo === 'VOLTIMETRO' || tipo === 'AMPERIMETRO') return 2;
  const n = Math.max(1, Math.round(Number.isFinite(m.polos) ? m.polos : 1));
  if (tipo === 'DPS' || tipo === 'GERAL' || tipo === 'SECCIONADOR' || tipo === 'SECCIONADORA') return Math.min(4, n);
  return n;
}

export function ehModuloPassivoQuadro(tipo: string): boolean {
  const t = normalizarTipo(tipo);
  return t === 'CEGO' || t === 'ESPACADOR' || t === 'TAMPA' || t === 'RESERVA' || t === 'BLOCO_CEGO';
}

function ehContatorOuReleQuadro(tipo: string): boolean {
  const t = normalizarTipo(tipo);
  return t === 'CONTATOR' || t === 'RELE' || t === 'RELE_IMPULSO' || t === 'RELE_DE_IMPULSO';
}

function ehDpsQuadro(tipo: string): boolean {
  return normalizarTipo(tipo) === 'DPS';
}

function faseDoModulo(m: Pick<ModuloQuadro, 'fase'>): 'R' | 'S' | 'T' {
  return m.fase === 'S' || m.fase === 'T' ? m.fase : 'R';
}

function proximaFase(inicio: 'R' | 'S' | 'T', indice: number): 'R' | 'S' | 'T' {
  const i = ORDEM_FASES.indexOf(inicio);
  return ORDEM_FASES[(i + indice) % ORDEM_FASES.length]!;
}

function funcaoDaFase(fase: FaseBorneQuadro): FuncaoFioQuadro {
  if (fase === 'N') return 'neutro';
  return fase === 'S' ? 'faseS' : fase === 'T' ? 'faseT' : 'faseR';
}

function papelDaFase(fase: FaseBorneQuadro): PapelBorneQuadro {
  return fase === 'N' ? 'neutro' : 'fase';
}

/** Fases dos polos de entrada/saída da carga, na ordem real esquerda → direita. */
export function fasesDosPolosDoModulo(m: Pick<ModuloQuadro, 'tipo' | 'polos' | 'fase' | 'poloNeutro'>): FaseBorneQuadro[] {
  // Protetor contra surto com polo de neutro: as fases e, por último, o neutro.
  if (m.poloNeutro && m.polos > 1 && normalizarTipo(m.tipo) === 'DPS') return [...fasesDosPolosDoModulo({ tipo: m.tipo, polos: m.polos - 1, ...(m.fase !== undefined ? { fase: m.fase } : {}) }), 'N'];
  const tipo = normalizarTipo(m.tipo);
  const polos = Math.max(1, Math.round(Number.isFinite(m.polos) ? m.polos : 1));
  if (tipo === '1P') return [faseDoModulo(m)];
  if (tipo === '1P_N') return [faseDoModulo(m), 'N'];
  if (tipo === 'DR2P') return [faseDoModulo(m), 'N'];
  if (tipo === 'DR4P') return ['R', 'S', 'T', 'N'];
  if (tipo === 'MEDIDOR' && polos === 4) return ['R', 'S', 'T', 'N'];
  if (tipo === 'MEDIDOR' && polos === 6) return ['R', 'S', 'T', 'R', 'S', 'T'];
  if (polos === 1) return [faseDoModulo(m)];
  if (polos === 2) return [faseDoModulo(m), proximaFase(faseDoModulo(m), 1)];
  const base: FaseBorneQuadro[] = ['R', 'S', 'T', 'N'];
  if (polos <= base.length) return base.slice(0, polos);
  const out = [...base];
  for (let i = base.length; i < polos; i += 1) out.push(proximaFase('R', i % 3));
  return out;
}

function posicoesX(polos: number, larguraMm: number, tipo: string): number[] {
  const n = Math.max(1, polos);
  if (tipo === '1P_N' && n === 2) return [5, 13];
  const passo = larguraMm / n;
  return Array.from({ length: n }, (_, p) => (p + 0.5) * passo);
}

interface MedidasBornes {
  topoZ: number;
  baseZ: number;
  x: number[];
  xsContato?: number[];
}

function medidasDosBornes(m: ModuloQuadro, d: DisposicaoModuloQuadro, tipo: string): MedidasBornes {
  const H = d.alturaMm;
  const W = d.larguraMm;
  const polos = polosEfetivosParaBornes(m, tipo);
  if (tipo === 'CAIXA_MOLDADA') {
    const termZ = Math.max(10, Math.min(18, H * 0.09));
    return { topoZ: H - termZ, baseZ: termZ, x: posicoesX(polos, W, tipo) };
  }
  if (tipo === 'CONTATOR' || tipo === 'RELE' || tipo === 'RELE_IMPULSO' || tipo === 'RELE_DE_IMPULSO') {
    const xs = posicoesX(polos, W, tipo);
    return { topoZ: H - 7, baseZ: 7, x: xs, xsContato: xs };
  }
  if (tipo === 'VOLTIMETRO' || tipo === 'AMPERIMETRO') {
    const n = 2;
    const largura = Math.min(W, 36);
    const inicio = (W - largura) / 2;
    return {
      topoZ: H - 7,
      baseZ: 7,
      x: Array.from({ length: n }, (_, p) => inicio + (p + 0.5) * (largura / n)),
    };
  }
  if (tipo === 'BORNE_PASSAGEM' || tipo === 'SINALIZADOR') {
    return { topoZ: H - 7, baseZ: 7, x: [W / 2] };
  }
  if (tipo === 'DR2P' || tipo === 'DR4P') {
    return { topoZ: H - 8, baseZ: 8, x: posicoesX(polos, W, tipo) };
  }
  if (tipo === 'DPS') {
    return { topoZ: H - 8, baseZ: 8, x: posicoesX(polos, W, tipo) };
  }
  if (tipo === 'GERAL' || tipo === 'SECCIONADOR' || tipo === 'SECCIONADORA') {
    return { topoZ: H - 9, baseZ: 9, x: posicoesX(polos, W, tipo) };
  }
  if (tipo === 'DIN_ALTO') {
    return { topoZ: H - 9, baseZ: 9, x: posicoesX(polos, W, tipo) };
  }
  if (tipo === '4P') {
    return { topoZ: H - 7, baseZ: 7, x: posicoesX(polos, W, tipo) };
  }
  if (tipo === 'FUSIVEL' || tipo === 'MEDIDOR') {
    return { topoZ: H - 7, baseZ: 7, x: posicoesX(polos, W, tipo) };
  }
  return { topoZ: H - 7, baseZ: 7, x: posicoesX(polos, W, tipo) };
}

function rotuloFase(fase: FaseBorneQuadro, indiceFase: number, lado: 'entrada' | 'saida'): string {
  if (fase === 'N') return 'N';
  return lado === 'entrada' ? `L${indiceFase + 1}` : `T${indiceFase + 1}`;
}

/** Bornes reais de um módulo DIN, em coordenadas locais da família (mm). */
export function bornesDoModuloQuadro(m: ModuloQuadro, d: DisposicaoModuloQuadro): BorneModuloQuadro[] {
  const tipo = normalizarTipo(m.tipo);
  if (ehModuloPassivoQuadro(tipo)) return [];
  const yCentro = d.yFrontalMm + d.profundidadeMm / 2;
  const zBaseModulo = d.zCentroMm - d.alturaMm / 2;
  const xInicio = d.xInicioMm;
  const diametro = d.borneEntrada.diametroCaboMm ?? 8;
  const out: BorneModuloQuadro[] = [];
  const circuitoId = m.circuitoId;

  const add = (
    id: string,
    rotulo: string,
    nome: string,
    funcaoBorne: FuncaoBorneQuadro,
    funcao: FuncaoFioQuadro,
    papel: PapelBorneQuadro,
    polo: number,
    lado: LadoBorneQuadro,
    xLocalMm: number,
    zLocalMm: number,
    fase?: FaseBorneQuadro,
  ): void => {
    const direcao: [number, number, number] = lado === 'superior' ? [0, 0, 1] : [0, 0, -1];
    // O ponto de ligação fica na face superior/inferior do módulo (aresta do corpo); o parafuso do borne
    // fica recuado alguns milímetros no 3D (a geometria declara esse recuo por tipo).
    const zFaceLocal = lado === 'superior' ? Math.max(zLocalMm, d.alturaMm) : Math.min(zLocalMm, 0);
    out.push({
      id,
      moduloId: m.id,
      rotulo,
      nome,
      funcaoBorne,
      funcao,
      papel,
      polo,
      ...(fase !== undefined ? { fase } : {}),
      lado,
      posicao: [xInicio + xLocalMm, yCentro, zBaseModulo + zFaceLocal],
      direcao,
      fuga: { dx: 0, dz: lado === 'superior' ? 12 : -12 },
      xLocalMm,
      zLocalMm: zFaceLocal,
      ...(circuitoId !== undefined ? { circuitoId } : {}),
      diametroCaboMm: diametro,
    });
  };

  if (ehContatorOuReleQuadro(tipo)) {
    const med = medidasDosBornes(m, d, tipo);
    const polos = med.x.length;
    const largura = d.larguraMm;
    const xA1 = Math.max(2, Math.min(largura / 2, Math.min(4.5, largura * 0.25)));
    const xA2 = Math.max(largura - xA1, largura - 2);
    add(`borne_comando_${m.id}_A1`, 'A1', `Borne A1 (bobina) do módulo ${m.id}`, 'comando', 'comando', 'fase', 0, 'superior', xA1, med.topoZ);
    add(`borne_comando_${m.id}_A2`, 'A2', `Borne A2 (bobina) do módulo ${m.id}`, 'comando', 'comando', 'fase', 0, 'superior', xA2, med.topoZ);
    for (let p = 0; p < polos; p += 1) {
      const x = med.x[p]!;
      const rotEntrada = String(2 * p + 1);
      const rotSaida = String(2 * p + 2);
      const idEntrada = p === 0 ? `borne_entrada_${m.id}` : `borne_entrada_${m.id}_p${p + 1}`;
      const idSaida = p === 0 ? `borne_saida_${m.id}` : `borne_saida_${m.id}_p${p + 1}`;
      const fase = p < 3 ? ORDEM_FASES[p]! : proximaFase('R', p % 3);
      const funcao = funcaoDaFase(fase);
      add(idEntrada, rotEntrada, `Borne ${rotEntrada} (entrada) do módulo ${m.id}`, 'entrada', funcao, 'fase', p + 1, 'superior', x, med.topoZ, fase);
      add(idSaida, rotSaida, `Borne ${rotSaida} (saída) do módulo ${m.id}`, 'saida', funcao, 'fase', p + 1, 'inferior', x, med.baseZ, fase);
    }
    return out;
  }

  if (ehDpsQuadro(tipo)) {
    const med = medidasDosBornes(m, d, tipo);
    const fases = fasesDosPolosDoModulo(m);
    const polos = med.x.length;
    for (let p = 0; p < polos; p += 1) {
      const x = med.x[p] ?? (p + 0.5) * (d.larguraMm / polos);
      const fase = fases[p] ?? faseDoModulo(m);
      const indiceFase = fase === 'N' ? 0 : Math.max(0, fases.slice(0, p).filter((f) => f !== 'N').length);
      const rotTopo = rotuloFase(fase, indiceFase, 'entrada');
      const idTopo = fase === 'N' ? `borne_neutro_${m.id}` : p === 0 ? `borne_entrada_${m.id}` : `borne_entrada_${m.id}_p${p + 1}`;
      const funcao = funcaoDaFase(fase);
      add(idTopo, rotTopo, `Borne ${rotTopo} (entrada fase) do DPS ${m.id}`, 'entrada', funcao, papelDaFase(fase), p + 1, 'superior', x, med.topoZ, fase);
      const rotTerra = polos === 1 ? 'PE' : `PE${p + 1}`;
      const idTerra = p === 0 ? `borne_terra_${m.id}` : `borne_terra_${m.id}_p${p + 1}`;
      add(idTerra, rotTerra, `Borne ${rotTerra} (terra) do DPS ${m.id}`, 'terra', 'terra', 'terra', p + 1, 'inferior', x, med.baseZ);
    }
    return out;
  }

  const med = medidasDosBornes(m, d, tipo);
  const fases = fasesDosPolosDoModulo(m);
  const polos = Math.max(med.x.length, tipo === '1P_N' ? 2 : 0);
  const temPoloNeutro = fases.some((f) => f === 'N') || tipo === '1P_N';
  const ehMedidor = tipo === 'MEDIDOR';
  const ehInstrumento = tipo === 'VOLTIMETRO' || tipo === 'AMPERIMETRO';

  for (let p = 0; p < polos; p += 1) {
    const x = med.x[p] ?? (p + 0.5) * (d.larguraMm / polos);
    let fase: FaseBorneQuadro;
    if (ehInstrumento) fase = p === 0 ? 'R' : 'S';
    else fase = fases[p] ?? (p === polos - 1 && temPoloNeutro ? 'N' : proximaFaseSegura(m, p));
    const funcao = funcaoDaFase(fase);
    const indiceFase = fase === 'N' ? 0 : fases.slice(0, p).filter((f) => f !== 'N').length;
    const rotEntrada = tipo === 'BORNE_PASSAGEM' ? 'L1' : rotuloFase(fase, ehInstrumento || ehMedidor ? p : indiceFase, 'entrada');
    const rotSaida = tipo === 'BORNE_PASSAGEM' ? 'T1' : rotuloFase(fase, ehInstrumento || ehMedidor ? p : indiceFase, 'saida');
    const idEntrada = fase === 'N' ? `borne_neutro_${m.id}` : p === 0 ? `borne_entrada_${m.id}` : `borne_entrada_${m.id}_p${p + 1}`;
    const idSaida = fase === 'N' ? `borne_neutro_saida_${m.id}` : p === 0 ? `borne_saida_${m.id}` : `borne_saida_${m.id}_p${p + 1}`;
    const papel = papelDaFase(fase);
    if (tipo === 'BORNE_PASSAGEM') {
      const cor = typeof m.cor === 'string' ? m.cor : 'fase';
      const f: FuncaoFioQuadro = cor === 'neutro' ? 'neutro' : cor === 'terra' ? 'terra' : 'faseR';
      add(idEntrada, rotEntrada, `Borne L1 (entrada) do borne de passagem ${m.id}`, 'entrada', f, f === 'neutro' ? 'neutro' : f === 'terra' ? 'terra' : 'fase', p + 1, 'superior', x, med.topoZ);
      add(idSaida, rotSaida, `Borne T1 (saída) do borne de passagem ${m.id}`, 'saida', f, f === 'neutro' ? 'neutro' : f === 'terra' ? 'terra' : 'fase', p + 1, 'inferior', x, med.baseZ);
      continue;
    }
    add(idEntrada, rotEntrada, `Borne ${rotEntrada} (entrada) do módulo ${m.id}`, 'entrada', funcao, papel, p + 1, 'superior', x, med.topoZ, fase);
    add(idSaida, rotSaida, `Borne ${rotSaida} (saída) do módulo ${m.id}`, 'saida', funcao, papel, p + 1, 'inferior', x, med.baseZ, fase);
  }

  // Pontos auxiliares de derivação de neutro/terra do circuito (mantidos para a fiação automática existente):
  // módulos com polo neutro já têm o borne real N; os demais recebem a derivação neutro/terra junto à base.
  const centroLocal = d.larguraMm / 2;
  const desvio = Math.min(4, Math.max(1, d.larguraMm / 4));
  const tiposSemAuxiliar = new Set([
    'DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'SECCIONADORA', 'DPS', 'CONTATOR', 'RELE', 'RELE_IMPULSO', 'RELE_DE_IMPULSO',
  ]);
  if (!tiposSemAuxiliar.has(tipo)) {
    if (!temPoloNeutro) {
      add(`borne_neutro_${m.id}`, 'N', `Borne N (neutro do circuito) do módulo ${m.id}`, 'neutro', 'neutro', 'neutro', 0, 'inferior', centroLocal - desvio, med.baseZ);
    }
    const xPE = tipo === '1P_N' ? centroLocal : centroLocal + desvio;
    add(`borne_terra_${m.id}`, 'PE', `Borne PE (terra do circuito) do módulo ${m.id}`, 'terra', 'terra', 'terra', 0, 'inferior', xPE, med.baseZ);
  }
  return out;
}

function proximaFaseSegura(m: Pick<ModuloQuadro, 'fase'>, p: number): 'R' | 'S' | 'T' {
  const inicio = faseDoModulo(m);
  if (p === 0) return inicio;
  return proximaFase(inicio, p);
}

/** Tabela achatada de bornes de todos os módulos dispostos, indexada por id do módulo. */
export function bornesDosModulosDoQuadro(disposicao: readonly DisposicaoModuloQuadro[], modulos: readonly ModuloQuadro[]): Map<Id, BorneModuloQuadro[]> {
  const porId = new Map(modulos.map((m) => [m.id, m] as const));
  const out = new Map<Id, BorneModuloQuadro[]>();
  for (const d of disposicao) {
    const m = porId.get(d.moduloId);
    if (!m) continue;
    out.set(m.id, bornesDoModuloQuadro(m, d));
  }
  return out;
}

/** Posições de saída dos circuitos no perímetro do espelho (topo, base e laterais), em mm locais. */
export function posicoesDeSaidaDeCircuito(dim: { L: number; A: number }, quantidade: number): Array<{ posicao: [number, number]; lado: LadoBorneQuadro; direcao: [number, number, number] }> {
  const { L, A } = dim;
  const base: Array<{ posicao: [number, number]; lado: LadoBorneQuadro; direcao: [number, number, number] }> = [];
  const fracTopo = [0.1, 0.25, 0.38, 0.62, 0.75, 0.9];
  for (const f of fracTopo) base.push({ posicao: [L * f, A], lado: 'superior', direcao: [0, 0, 1] });
  for (const f of fracTopo) base.push({ posicao: [L * f, 0], lado: 'inferior', direcao: [0, 0, -1] });
  const fracLado = [0.75, 0.5, 0.25, 0.9, 0.1];
  for (const f of fracLado) base.push({ posicao: [0, A * f], lado: 'inferior', direcao: [-1, 0, 0] });
  for (const f of fracLado) base.push({ posicao: [L, A * f], lado: 'inferior', direcao: [1, 0, 0] });
  if (quantidade <= base.length) return base.slice(0, Math.max(0, quantidade));
  const out = [...base];
  let camada = 1;
  while (out.length < quantidade) {
    const recuo = Math.min(L, A) * 0.12 * camada;
    for (let k = 0; k < 6 && out.length < quantidade; k += 1) {
      const x = L * (0.1 + 0.8 * (k / 5));
      out.push({ posicao: [x, Math.min(A - 2, A - recuo)], lado: 'superior', direcao: [0, 0, 1] });
    }
    for (let k = 0; k < 6 && out.length < quantidade; k += 1) {
      const x = L * (0.1 + 0.8 * (k / 5));
      out.push({ posicao: [x, Math.max(2, recuo)], lado: 'inferior', direcao: [0, 0, -1] });
    }
    camada += 1;
  }
  return out;
}
