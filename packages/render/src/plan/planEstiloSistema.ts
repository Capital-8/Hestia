import { COR_DOMINIO, corCssDoDominio } from '../familia/corDoDominio.ts';
import type { DominioLigacao } from '@hestia/model';

/** Cor e tipo de linha por sistema (água fria, quente, esgoto, gás, incêndio...). Sem domínio conhecido, o traço segue a tinta. */
export function estiloDoSistema(dominio: string | undefined): { color?: string; dash?: [number, number] } {
  if (!dominio || !(dominio in COR_DOMINIO)) return {};
  const color = corCssDoDominio(dominio as DominioLigacao);
  const dash: Partial<Record<string, [number, number]>> = {
    agua_quente: [8, 4],
    gas: [4, 3],
    ventilacao: [2, 3],
    incendio: [10, 4],
    pluvial: [10, 4],
    ar_insuflamento: [8, 4],
    ar_retorno: [2, 3],
  };
  const d = dash[dominio];
  return d ? { color, dash: d } : { color };
}

