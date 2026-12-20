import { LARGURA_MODULO_DIN_MM } from './quadroCapacidade.ts';
import { dimensoesModuloQuadro, type ModuloQuadro } from './quadroModulos.ts';
import { PASSO_TERMINAL_BARRAMENTO_MM, type BarramentoQuadro, type PenteQuadro, type TrilhoQuadro } from './quadroTipos.ts';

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

export type ResultadoRemocaoTrilho = {
  ok: true;
  trilhos: TrilhoQuadro[];
  modulos: ModuloQuadro[];
  barramentos: BarramentoQuadro[];
  pentes: PenteQuadro[];
  aviso?: string;
} | { ok: false; codigo: string; mensagem: string };

/**
 * Remove um trilho (por id): só quando vazio, ou movendo todos os módulos/barras para outro trilho (número antigo
 * `moverPara`), realocando-os nos próximos slots livres do destino. Renumera referências numéricas (módulo.trilho,
 * barramento.trilho, pente.trilho) das fileiras seguintes; pentes do trilho removido saem da lista e o aviso informa
 * quantos. Devolve listas novas; a camada de comando grava em um só passo de desfazer.
 */
export function removerTrilhoQuadro(
  trilhos: readonly TrilhoQuadro[],
  id: string,
  dados: {
    modulos?: readonly ModuloQuadro[];
    barramentos?: readonly BarramentoQuadro[];
    pentes?: readonly PenteQuadro[];
  },
  moverPara?: number,
): ResultadoRemocaoTrilho {
  const idx = trilhos.findIndex((t) => t.id === id);
  if (idx < 0) return { ok: false, codigo: 'trilho-inexistente', mensagem: `Trilho inexistente: ${id}` };
  if (trilhos.length <= 1) return { ok: false, codigo: 'ultimo-trilho', mensagem: 'O quadro precisa de ao menos um trilho.' };
  const numero = idx + 1;
  const modulos = [...(dados.modulos ?? [])];
  const barramentos = [...(dados.barramentos ?? [])];
  const pentes = [...(dados.pentes ?? [])];
  const noTrilho = modulos.filter((m) => (m.trilho ?? 0) === numero);
  const barrasNoTrilho = barramentos.filter((b) => b.montagem === 'trilho' && b.trilho === numero);
  const temItensParaMover = noTrilho.length > 0 || barrasNoTrilho.length > 0;
  if (temItensParaMover) {
    if (moverPara === undefined) {
      if (noTrilho.length > 0) {
        return { ok: false, codigo: 'trilho-com-modulos', mensagem: `O trilho ${numero} tem ${noTrilho.length} módulo(s): mova os módulos para outro trilho antes de removê-lo.` };
      }
      return { ok: false, codigo: 'trilho-com-barramentos', mensagem: `O trilho ${numero} tem ${barrasNoTrilho.length} barramento(s) clipado(s): mova-os para outro trilho antes de removê-lo.` };
    }
    if (!Number.isInteger(moverPara) || moverPara < 1 || moverPara > trilhos.length || moverPara === numero) {
      return { ok: false, codigo: 'trilho-destino-invalido', mensagem: `Destino inválido para os itens do trilho ${numero}.` };
    }
  }
  const mapNum = (n: number): number => (n > numero ? n - 1 : n);
  const destinoNumero = moverPara !== undefined ? mapNum(moverPara) : undefined;
  const alocacao = moverPara !== undefined && destinoNumero !== undefined && temItensParaMover
    ? alocarItensNoTrilhoDestino(numero, moverPara, destinoNumero, Math.max(0, Math.round(trilhos[moverPara - 1]!.comprimentoModulos)), modulos, barramentos)
    : { ok: true as const, slotModulo: new Map<number, number>(), slotBarra: new Map<number, number>() };
  if (!alocacao.ok) return alocacao;
  const { slotModulo: slotModuloMovido, slotBarra: slotBarraMovido } = alocacao;
  const novosModulos = modulos.map((m, i) => {
    const slot = slotModuloMovido.get(i);
    if (slot !== undefined && m.trilho === numero && destinoNumero !== undefined) {
      return { ...m, trilho: destinoNumero, slot };
    }
    if (m.trilho === undefined || m.trilho === numero) return m;
    return { ...m, trilho: mapNum(m.trilho) };
  });
  const novosBarramentos = barramentos.map((b, i) => {
    const slot = slotBarraMovido.get(i);
    if (slot !== undefined && b.trilho === numero && destinoNumero !== undefined) {
      return { ...b, trilho: destinoNumero, slot };
    }
    if (b.trilho === undefined || b.montagem !== 'trilho' || b.trilho === numero) return b;
    return { ...b, trilho: mapNum(b.trilho) };
  });
  const pentesRemovidos = pentes.filter((p) => p.trilho === numero).length;
  const novosPentes = pentes
    .filter((p) => p.trilho !== numero)
    .map((p) => ({ ...p, trilho: p.trilho > numero ? p.trilho - 1 : p.trilho }));
  const novosTrilhos = trilhos.filter((_, i) => i !== idx);
  const partesAviso: string[] = [];
  if (noTrilho.length > 0 && destinoNumero !== undefined) {
    partesAviso.push(`Os ${noTrilho.length} módulo(s) do trilho ${numero} foram movidos para o trilho ${destinoNumero}.`);
  }
  if (barrasNoTrilho.length > 0 && destinoNumero !== undefined) {
    partesAviso.push(`Os ${barrasNoTrilho.length} barramento(s) do trilho ${numero} foram movidos para o trilho ${destinoNumero}.`);
  }
  if (pentesRemovidos > 0) {
    partesAviso.push(`${pentesRemovidos} pente(s) do trilho ${numero} foram removidos.`);
  }
  const aviso = partesAviso.length > 0 ? partesAviso.join(' ') : undefined;
  return {
    ok: true,
    trilhos: novosTrilhos,
    modulos: novosModulos,
    barramentos: novosBarramentos,
    pentes: novosPentes,
    ...(aviso ? { aviso } : {}),
  };
}
