import { configDePes, faixaDaMedida, quantidadeDePes, type Catalogo, type FerragemCatalogo, type Familia } from '@hestia/model';

/*
 * Apoio puro do painel "Base do módulo" (pés do rodapé, sapata e roldana da caixaria): aviso da altura, contagem de pés pela
 * medida padrão, comprimento da sapata e itens do catálogo de pés.
 */

/** Faixa regulável dos pés (mm): fora dela o aviso aparece, sem bloquear a edição. */
const ALTURA_MIN_PES = 100;
const ALTURA_MAX_PES = 150;

/** Aviso não bloqueante quando a altura dos pés sai de 100 a 150 mm; `null` dentro da faixa. */
export function avisoAlturaPes(mm: number): string | null {
  return mm >= ALTURA_MIN_PES && mm <= ALTURA_MAX_PES ? null : `fora da faixa regulável de ${ALTURA_MIN_PES} a ${ALTURA_MAX_PES} mm`;
}

/** Número de pés do módulo pela medida padrão de L e P (0 sem rodapé `pes` ou `roldana`, ou sem medidas). */
export function contagemDePes(f: Familia): number {
  const cx = f.caixaria;
  if (cx === undefined || (cx.rodape.tipo !== 'pes' && cx.rodape.tipo !== 'roldana')) return 0;
  const L = faixaDaMedida(f, 'L')?.padrao;
  const P = faixaDaMedida(f, 'P')?.padrao;
  if (L === undefined || P === undefined) return 0;
  return quantidadeDePes(L, P, configDePes(cx.rodape));
}

/** Comprimento (mm) da sapata pela medida padrão: L no sentido largura; P − recuo no sentido profundidade. `null` fora de sapata ou sem medidas. */
export function comprimentoDaSapata(f: Familia): number | null {
  const cx = f.caixaria;
  if (cx === undefined || cx.rodape.tipo !== 'sapata') return null;
  if (cx.rodape.sapataSentido === 'profundidade') {
    const P = faixaDaMedida(f, 'P')?.padrao;
    return P === undefined ? null : P - cx.rodape.recuo;
  }
  return faixaDaMedida(f, 'L')?.padrao ?? null;
}

/** Itens do catálogo de pés para o tipo: ids `pe_…`; a roldana só com `roldana` no id, o pé comum com os demais. Ordem do catálogo. */
export function itensDePesDoCatalogo(catalogo: Catalogo, tipo: 'pes' | 'roldana'): FerragemCatalogo[] {
  return catalogo.ferragens.filter((it) => it.id.startsWith('pe_') && it.id.includes('roldana') === (tipo === 'roldana'));
}

/**
 * Linha de faixa de altura e carga por pé (`Altura: 100–150 mm · Carga: 50 kg por pé`), só com os campos que o item tem; `null` sem nenhum.
 * `_quantidade` vem da assinatura do painel: a carga total sai de `cargaTotalKg` na própria tela.
 */
export function resumoDoPe(item: Pick<FerragemCatalogo, 'alturaMin' | 'alturaMax' | 'cargaKg'>, _quantidade: number): string | null {
  const partes: string[] = [];
  if (item.alturaMin !== undefined && item.alturaMax !== undefined) partes.push(`Altura: ${item.alturaMin}–${item.alturaMax} mm`);
  if (item.cargaKg !== undefined) partes.push(`Carga: ${item.cargaKg} kg por pé`);
  return partes.length > 0 ? partes.join(' · ') : null;
}
