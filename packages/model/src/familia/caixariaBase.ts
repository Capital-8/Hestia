/*
 * Funções puras dos pés e da sapata (ficha M-C2b): limite de altura e carga do item de catálogo. Sem UI e sem preço.
 * Os campos vêm de `FerragemCatalogo` (`alturaMin`, `alturaMax`, `cargaKg`); ausente = sem limite (ou sem carga informada).
 */

/** Altura (mm) limitada ao intervalo `[alturaMin, alturaMax]` do item; sem os campos devolve `alturaDesejada`. */
export function alturaPermitidaDoPe(item: { alturaMin?: number; alturaMax?: number }, alturaDesejada: number): number {
  const minimo = item.alturaMin ?? -Infinity;
  const maximo = item.alturaMax ?? Infinity;
  return Math.min(maximo, Math.max(minimo, alturaDesejada));
}

/** Carga total (kg) = `cargaKg` × quantidade; `null` quando o item não informa `cargaKg`. */
export function cargaTotalKg(item: { cargaKg?: number }, quantidade: number): number | null {
  return typeof item.cargaKg === 'number' && Number.isFinite(item.cargaKg) ? item.cargaKg * quantidade : null;
}
