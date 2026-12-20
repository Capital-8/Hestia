import { LARGURA_MODULO_DIN_MM } from './quadroCapacidade.ts';
import { dimensoesModuloQuadro, type ModuloQuadro } from './quadroModulos.ts';
import { PASSO_TERMINAL_BARRAMENTO_MM, type BarramentoQuadro } from './quadroTipos.ts';

/*
 * Realocação dos módulos e barramentos clipados ao remover um trilho do quadro: ocupa os slots livres do trilho
 * de destino, preservando os itens que já estão nele e sem sobrepor. Funções puras, sem alterar o projeto.
 */

function polosOcupadosDoModulo(m: Pick<ModuloQuadro, 'tipo' | 'polos'>): number {
  return Math.max(1, Math.ceil(dimensoesModuloQuadro(m.tipo, m.polos).larguraMm / LARGURA_MODULO_DIN_MM));
}

/** Posições ocupadas por um barramento clipado no trilho (mesma regra do posicionamento). */
export function modulosDoBarramentoNoTrilhoQuadro(terminais: number): number {
  const n = Math.max(0, Math.round(Number.isFinite(terminais) ? terminais : 0));
  return Math.max(1, Math.ceil((n * PASSO_TERMINAL_BARRAMENTO_MM) / LARGURA_MODULO_DIN_MM));
}

export type ResultadoAlocacaoNoTrilhoDestino =
  | { ok: true; slotModulo: Map<number, number>; slotBarra: Map<number, number> }
  | { ok: false; codigo: string; mensagem: string };

export function alocarItensNoTrilhoDestino(
  origem: number,
  destinoAntigo: number,
  destinoNovo: number,
  capacidade: number,
  modulos: readonly ModuloQuadro[],
  barramentos: readonly BarramentoQuadro[],
): ResultadoAlocacaoNoTrilhoDestino {
  const ocupado = new Array<boolean>(capacidade).fill(false);
  const marcar = (inicio: number, largura: number): void => {
    for (let s = inicio; s < inicio + largura; s++) {
      if (s >= 0 && s < capacidade) ocupado[s] = true;
    }
  };
  for (const m of modulos) {
    if (m.trilho === destinoAntigo) marcar(m.slot ?? 0, polosOcupadosDoModulo(m));
  }
  for (const b of barramentos) {
    if (b.montagem === 'trilho' && b.trilho === destinoAntigo) marcar(b.slot ?? 0, modulosDoBarramentoNoTrilhoQuadro(b.terminais));
  }
  const alocar = (largura: number): number | null => {
    for (let inicio = 0; inicio + largura <= capacidade; inicio++) {
      let livre = true;
      for (let k = 0; k < largura; k++) {
        if (ocupado[inicio + k]) {
          livre = false;
          break;
        }
      }
      if (!livre) continue;
      for (let k = 0; k < largura; k++) ocupado[inicio + k] = true;
      return inicio;
    }
    return null;
  };
  const slotModulo = new Map<number, number>();
  const slotBarra = new Map<number, number>();
  for (let i = 0; i < modulos.length; i++) {
    const m = modulos[i]!;
    if (m.trilho !== origem) continue;
    const slot = alocar(polosOcupadosDoModulo(m));
    if (slot === null) {
      return {
        ok: false,
        codigo: 'trilho-sem-espaco',
        mensagem: `O trilho ${destinoNovo} não tem espaço livre para receber os módulos do trilho ${origem}.`,
      };
    }
    slotModulo.set(i, slot);
  }
  for (let i = 0; i < barramentos.length; i++) {
    const b = barramentos[i]!;
    if (b.montagem !== 'trilho' || b.trilho !== origem) continue;
    const slot = alocar(modulosDoBarramentoNoTrilhoQuadro(b.terminais));
    if (slot === null) {
      return {
        ok: false,
        codigo: 'trilho-sem-espaco',
        mensagem: `O trilho ${destinoNovo} não tem espaço livre para receber os barramentos do trilho ${origem}.`,
      };
    }
    slotBarra.set(i, slot);
  }
  return { ok: true, slotModulo, slotBarra };
}
