import {
  CENTRO_PRIMEIRO_TRILHO_MM,
  ESPACAMENTO_TRILHOS_MM,
  posicoesPorTrilhoDe,
  trilhosPorModulosDin,
} from './quadroModulos.ts';
import {
  ALTURA_TIPICA_POR_FILEIRAS_QUADRO_MM,
  LARGURA_MODULO_DIN_MM,
  PASSO_TIPICO_TRILHOS_QUADRO_MM,
  passoMinimoEntreFileiras,
} from './quadroCapacidade.ts';
import {
  ALTURA_TRILHO_POR_TIPO_MM,
  ESPACAMENTO_MIN_TRILHOS_QUADRO_MM,
  MARGEM_CAIXA_QUADRO_MM,
  type TrilhoQuadro,
} from './quadroTipos.ts';

/*
 * Distribuição vertical dos trilhos do quadro (ficha elet-quadro-trilhos2): margem de topo, faixa de base reservada a
 * barramentos/bornes e altura útil distribuída por igual entre as fileiras. Funções puras usadas na leitura de quadros
 * antigos, no quadro novo e nos limites de arrasto/edição do painel. Valores típicos de mercado (conferir), em mm.
 */

/** Margem do topo da caixa até a envoltória dos módulos da primeira fileira, em mm (CONFERIR). */
export const MARGEM_TOPO_TRILHO_MM = 30;
/** Faixa da base reservada a barramentos, bornes e fiação, em mm (CONFERIR). */
export const FAIXA_BASE_BARRAMENTOS_QUADRO_MM = 80;
/** Altura mínima abaixo da última fileira quando as fileiras descem para abrir a margem de topo. */
export const FAIXA_BASE_MINIMA_FIACAO_MM = 40;
/** Altura máxima instalada de um módulo DIN sobre o trilho, em mm (módulo geral). */
export const ALTURA_MODULO_MAXIMO_TRILHO_MM = 100;
/** Folga mínima da borda da caixa para o perfil do trilho, em mm (CONFERIR). */
export const FOLGA_BORDA_TRILHO_QUADRO_MM = MARGEM_CAIXA_QUADRO_MM;

export interface DimensoesParaTrilhos {
  L: number;
  A: number;
  modulosDIN?: number;
  /** Número de fileiras configurado/derivado; ausente = tabela típica. */
  trilhos?: number;
  /** Posições por fileira configuradas/derivadas; ausente = tabela típica. */
  posicoesPorTrilho?: number;
}

/**
 * Alturas dos eixos dos trilhos (mm a partir da base da caixa), do mais alto para o mais baixo. Mantém o layout
 * tradicional quando o passo entre eixos já respeita o passo mínimo entre fileiras; quando fica apertado, distribui
 * com o passo mínimo dentro dos limites da caixa (nunca deixa duas fileiras abaixo do mínimo).
 */
export function distribuirAlturasDosTrilhos(A: number, quantidade: number): number[] {
  const n = Math.max(1, Math.round(Number.isFinite(quantidade) ? quantidade : 1));
  if (!(Number.isFinite(A) && A > 0)) return Array.from({ length: n }, () => 0);
  const meia = ALTURA_MODULO_MAXIMO_TRILHO_MM / 2;
  let base = FAIXA_BASE_BARRAMENTOS_QUADRO_MM + meia;
  let topo = A - MARGEM_TOPO_TRILHO_MM - meia;
  if (topo < base) {
    const minimo = MARGEM_CAIXA_QUADRO_MM + meia;
    const maximo = A - MARGEM_CAIXA_QUADRO_MM - meia;
    if (maximo >= minimo) {
      base = minimo;
      topo = maximo;
    } else {
      base = topo = A / 2;
    }
  }
  // Medida típica: duas fileiras ou mais ficam centradas a 150 mm, com folga igual em cima e embaixo.
  if (n > 1 && A === ALTURA_TIPICA_POR_FILEIRAS_QUADRO_MM[n]) {
    const primeiro = A / 2 + ((n - 1) * PASSO_TIPICO_TRILHOS_QUADRO_MM) / 2;
    return Array.from({ length: n }, (_, i) => primeiro - i * PASSO_TIPICO_TRILHOS_QUADRO_MM);
  }
  if (n === 1) {
    const z = (base + topo) / 2;
    return [Math.round(z * 1000) / 1000];
  }
  const minimoEntreEixos = passoMinimoEntreFileiras();
  const passoAtual = (topo - base) / (n - 1);
  if (passoAtual + 1e-6 < minimoEntreEixos) {
    const spanNecessario = (n - 1) * minimoEntreEixos;
    const centro = (base + topo) / 2;
    const minimoCentro = MARGEM_CAIXA_QUADRO_MM + meia;
    const maximoCentro = A - MARGEM_CAIXA_QUADRO_MM - meia;
    let novoBase = centro - spanNecessario / 2;
    let novoTopo = centro + spanNecessario / 2;
    // A fiação da primeira fileira precisa de altura acima dela: mantém a margem de topo quando sobra base.
    if (novoTopo > topo && topo - spanNecessario >= FAIXA_BASE_MINIMA_FIACAO_MM + meia) {
      novoTopo = topo;
      novoBase = topo - spanNecessario;
    }
    if (novoBase < minimoCentro) {
      novoBase = minimoCentro;
      novoTopo = Math.min(maximoCentro, novoBase + spanNecessario);
    }
    if (novoTopo > maximoCentro) {
      novoTopo = maximoCentro;
      novoBase = Math.max(minimoCentro, novoTopo - spanNecessario);
    }
    if (novoTopo >= novoBase) {
      const topoArredondado = Math.round(novoTopo * 1000) / 1000;
      return Array.from({ length: n }, (_, i) => {
        const z = topoArredondado - i * minimoEntreEixos;
        return Math.round(z * 1000) / 1000;
      });
    }
  }
  return Array.from({ length: n }, (_, i) => {
    const z = topo - ((topo - base) * i) / (n - 1);
    return Math.round(z * 1000) / 1000;
  });
}

/** Trilhos padrão distribuídos na altura útil da caixa (mesmos ids t1..tn e comprimento útil da tabela típica/configurado). */
export function trilhosDistribuidosDoQuadro(dim: DimensoesParaTrilhos): TrilhoQuadro[] {
  const modulosDIN = dim.modulosDIN ?? 12;
  const n = Math.max(1, Math.round(Number.isFinite(dim.trilhos) ? (dim.trilhos as number) : trilhosPorModulosDin(modulosDIN)));
  const porTrilho = Math.max(1, Math.round(Number.isFinite(dim.posicoesPorTrilho) ? (dim.posicoesPorTrilho as number) : posicoesPorTrilhoDe(modulosDIN)));
  const recuo = Math.max(0, (dim.L - porTrilho * LARGURA_MODULO_DIN_MM) / 2);
  const alturas = distribuirAlturasDosTrilhos(dim.A, n);
  return alturas.map((z, i) => ({
    id: `t${i + 1}`,
    z,
    recuoEsquerdo: recuo,
    recuoDireito: recuo,
    comprimentoModulos: porTrilho,
    tipo: 'din35' as const,
    rotulo: '',
  }));
}

/** Largura útil do trilho em mm (comprimento em módulos × 18 mm). */
export function larguraUtilDoTrilhoMm(t: Pick<TrilhoQuadro, 'comprimentoModulos'>): number {
  return Math.max(0, Math.round(t.comprimentoModulos)) * LARGURA_MODULO_DIN_MM;
}

/** Início útil do trilho na caixa, em mm: recuo esquerdo (a caixa tem origem em x = 0). */
export function xInicioDoTrilhoMm(t: Pick<TrilhoQuadro, 'recuoEsquerdo'>): number {
  return t.recuoEsquerdo;
}

/** Posição idêntica à disposição antiga para os trilhos padrão (x centralizado). */
export function recuoCentralDoTrilhoMm(L: number, comprimentoModulos: number): number {
  return Math.max(0, (L - comprimentoModulos * LARGURA_MODULO_DIN_MM) / 2);
}

/** Layout antigo dos trilhos (primeiro em A − 70, segundo em A − 190…), usado só para reconhecer quadros antigos na leitura. */
export function trilhosNoLayoutLegado(dim: DimensoesParaTrilhos): TrilhoQuadro[] {
  const modulosDIN = dim.modulosDIN ?? 12;
  const n = Math.max(1, Math.round(Number.isFinite(dim.trilhos) ? (dim.trilhos as number) : trilhosPorModulosDin(modulosDIN)));
  const porTrilho = Math.max(1, Math.round(Number.isFinite(dim.posicoesPorTrilho) ? (dim.posicoesPorTrilho as number) : posicoesPorTrilhoDe(modulosDIN)));
  const recuo = Math.max(0, (dim.L - porTrilho * LARGURA_MODULO_DIN_MM) / 2);
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i + 1}`,
    z: dim.A - CENTRO_PRIMEIRO_TRILHO_MM - i * ESPACAMENTO_TRILHOS_MM,
    recuoEsquerdo: recuo,
    recuoDireito: recuo,
    comprimentoModulos: porTrilho,
    tipo: 'din35' as const,
    rotulo: '',
  }));
}

function mesmoNumero(a: number, b: number): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6;
}

/** Os trilhos gravados são exatamente o layout padrão antigo (sem personalização do usuário)? */
export function trilhosSaoLayoutLegado(trilhos: readonly TrilhoQuadro[], dim: DimensoesParaTrilhos): boolean {
  const legado = trilhosNoLayoutLegado(dim);
  if (trilhos.length !== legado.length) return false;
  return trilhos.every((t, i) => {
    const l = legado[i]!;
    return t.id === l.id && t.tipo === l.tipo && mesmoNumero(t.z, l.z) && mesmoNumero(t.recuoEsquerdo, l.recuoEsquerdo) &&
      mesmoNumero(t.recuoDireito, l.recuoDireito) && t.comprimentoModulos === l.comprimentoModulos && (t.rotulo ?? '') === l.rotulo;
  });
}

export interface LimitesVerticaisTrilho {
  min: number;
  max: number;
  minimoEntreEixos: number;
}

/** Limite de centro do trilho para o módulo caber na caixa (altura máxima + margem da caixa). */
export function limitesDaCaixaParaTrilho(A: number, tipo?: TrilhoQuadro['tipo']): { min: number; max: number } {
  const meiaCaixa = Math.max(ALTURA_MODULO_MAXIMO_TRILHO_MM / 2, (ALTURA_TRILHO_POR_TIPO_MM[tipo ?? 'din35'] ?? 35) / 2);
  const min = MARGEM_CAIXA_QUADRO_MM + meiaCaixa;
  const max = A - MARGEM_CAIXA_QUADRO_MM - meiaCaixa;
  return max >= min ? { min, max } : { min: A / 2, max: A / 2 };
}

/**
 * Limites verticais do eixo do trilho `trilhoId`: não sai da caixa (deixa a altura do módulo e a folga dos bornes)
 * e não encosta nos trilhos vizinhos (distância mínima de 100 mm entre eixos). Devolve também o intervalo total.
 */
export function limitesVerticaisDoTrilho(
  trilhos: readonly TrilhoQuadro[],
  trilhoId: string,
  dim: Pick<DimensoesParaTrilhos, 'A'>,
): LimitesVerticaisTrilho {
  const atual = trilhos.find((t) => t.id === trilhoId);
  const caixa = limitesDaCaixaParaTrilho(dim.A, atual?.tipo);
  let min = caixa.min;
  let max = caixa.max;
  if (!atual || !Number.isFinite(atual.z)) return { min, max, minimoEntreEixos: ESPACAMENTO_MIN_TRILHOS_QUADRO_MM };
  const zAtual = atual.z;
  let abaixo = -Infinity;
  let acima = Infinity;
  for (const t of trilhos) {
    if (t.id === trilhoId || !Number.isFinite(t.z)) continue;
    if (t.z < zAtual && t.z > abaixo) abaixo = t.z;
    if (t.z > zAtual && t.z < acima) acima = t.z;
  }
  if (Number.isFinite(abaixo)) min = Math.max(min, abaixo + ESPACAMENTO_MIN_TRILHOS_QUADRO_MM);
  if (Number.isFinite(acima)) max = Math.min(max, acima - ESPACAMENTO_MIN_TRILHOS_QUADRO_MM);
  return { min, max, minimoEntreEixos: ESPACAMENTO_MIN_TRILHOS_QUADRO_MM };
}

export type ResultadoPosicaoVerticalTrilho =
  | { ok: true; min: number; max: number }
  | { ok: false; codigo: string; mensagem: string; min: number; max: number };

/** Valida a nova altura (mm a partir da base da caixa) de um trilho antes de arrastar ou editar. */
export function validarPosicaoVerticalDoTrilho(
  trilhos: readonly TrilhoQuadro[],
  trilhoId: string,
  z: number,
  dim: Pick<DimensoesParaTrilhos, 'A'>,
): ResultadoPosicaoVerticalTrilho {
  const atual = trilhos.find((t) => t.id === trilhoId);
  if (!atual) {
    const caixa = limitesDaCaixaParaTrilho(dim.A);
    return { ok: false, codigo: 'trilho-inexistente', mensagem: `Trilho inexistente: ${trilhoId}`, min: caixa.min, max: caixa.max };
  }
  const caixa = limitesDaCaixaParaTrilho(dim.A, atual.tipo);
  if (!Number.isFinite(z)) {
    return { ok: false, codigo: 'quadro-trilho-limites', mensagem: 'A altura do trilho precisa ser um número em mm.', min: caixa.min, max: caixa.max };
  }
  if (z < caixa.min - 1e-6 || z > caixa.max + 1e-6) {
    return {
      ok: false,
      codigo: 'quadro-trilho-fora-espelho',
      mensagem: `O trilho não pode sair da caixa: a altura precisa ficar entre ${Math.round(caixa.min * 10) / 10} e ${Math.round(caixa.max * 10) / 10} mm (altura do módulo e folga dos bornes).`,
      min: caixa.min,
      max: caixa.max,
    };
  }
  for (const outro of trilhos) {
    if (outro.id === trilhoId || !Number.isFinite(outro.z)) continue;
    const dist = Math.abs(z - outro.z);
    if (dist < ESPACAMENTO_MIN_TRILHOS_QUADRO_MM - 1e-6) {
      const limites = limitesVerticaisDoTrilho(trilhos, trilhoId, dim);
      return {
        ok: false,
        codigo: 'quadro-trilhos-proximos',
        mensagem: `Os trilhos ficam a ${Math.round(dist * 10) / 10} mm entre eixos; o mínimo é ${ESPACAMENTO_MIN_TRILHOS_QUADRO_MM} mm para a altura dos módulos e dos bornes.`,
        min: limites.min,
        max: limites.max,
      };
    }
  }
  const limites = limitesVerticaisDoTrilho(trilhos, trilhoId, dim);
  return { ok: true, min: limites.min, max: limites.max };
}
