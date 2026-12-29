/**
 * Esperas (ms) entre as tentativas de um corte que falhou porque o kernel/geometria ainda não estavam prontos. O corte
 * roda no worker; a falha chega como erro e, sem nova tentativa, a vista de corte fica vazia até a próxima edição.
 */
export const ESPERAS_CORTE_MS: readonly number[] = [250, 500, 1000, 2000, 4000];

/**
 * Agenda a próxima tentativa de um corte que falhou: dispara na primeira destas condições: a espera da tentativa
 * (`ESPERAS_CORTE_MS`) ou o aviso de que o kernel ficou pronto (`ouvirKernel`). Sem tentativas restantes, não agenda.
 * Devolve a função que cancela o agendamento (ou um no-op se não há mais tentativas).
 */
export function agendarNovaTentativaDoCorte(
  tentativa: number,
  tentar: () => void,
  ouvirKernel: (f: () => void) => () => void,
  agendar: (f: () => void, ms: number) => unknown = (f, ms) => setTimeout(f, ms),
  cancelar: (h: unknown) => void = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
): () => void {
  const espera = ESPERAS_CORTE_MS[tentativa];
  if (espera === undefined) return () => undefined;
  let feito = false;
  let timer: unknown = null;
  let soltar: () => void = () => undefined;
  const disparar = (): void => {
    if (feito) return;
    feito = true;
    cancelar(timer);
    soltar();
    tentar();
  };
  timer = agendar(disparar, espera);
  soltar = ouvirKernel(disparar);
  return () => {
    if (feito) return;
    feito = true;
    cancelar(timer);
    soltar();
  };
}

/**
 * Um `SectionResult` sem nenhum desenho (só níveis/cotas): pode ser vista vazia legítima ou corte pendente do kernel.
 * Objeto sem a forma de `SectionResult` (ex.: um fragmento com `parts`) não é classificado aqui.
 */
export function resultadoDeCorteVazio(valor: unknown): boolean {
  if (!valor || typeof valor !== 'object') return true;
  const r = valor as { cut?: unknown; beyond?: unknown; openings?: unknown; silhouette?: unknown };
  if (!Array.isArray(r.cut)) return false;
  const semItens = (x: unknown): boolean => !Array.isArray(x) || x.length === 0;
  return semItens(r.cut) && semItens(r.beyond) && semItens(r.openings) && semItens(r.silhouette);
}

/**
 * Um resultado de corte da geração `tokenPedido` só vale se ainda for a geração atual: quando o kernel fica pronto a
 * geração muda, e o que foi calculado antes não entra no cache. O vazio só entra quando o kernel já estava pronto
 * (`kernelPronto`); antes disso ele é resultado pendente e deve ser recalculado. Devolve true se guardar.
 */
export function guardaResultadoDoCorte(valor: unknown, tokenPedido: number, tokenAtual: number, kernelPronto = false): boolean {
  if (valor === null || valor === undefined || tokenPedido !== tokenAtual) return false;
  if (!kernelPronto && resultadoDeCorteVazio(valor)) return false;
  return true;
}
