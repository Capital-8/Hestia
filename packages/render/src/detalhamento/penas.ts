import { defaultPenTable, type PenKey, type PenTable } from '@hestia/model';
import type { PapelTraco, PerfilCor } from './estilo.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

/** Ajuste de uma pena do detalhamento: espessura (mm de papel) e cor (só no perfil colorido). */
export interface AjustePena {
  mm?: number;
  cor?: string;
}
export type AjustesPenas = Partial<Record<PapelTraco, AjustePena>>;

/** Pena (linha da tabela de penas do projeto) de cada papel de traço do detalhamento. */
export const PENA_DO_PAPEL: Partial<Record<PapelTraco, PenKey>> = {
  'contorno-concreto': 'det.concreto',
  estribo: 'det.estribo',
  'estribo-corte': 'det.estribo',
  barra: 'det.barra',
  'barra-interna': 'det.barra',
  'barra-pele': 'det.barra',
  'barra-arranque': 'det.arranque',
  'barra-negativa': 'det.barra',
  'barra-tirante': 'det.barra',
  'barra-desdobrada': 'det.barra',
  forma: 'det.forma',
  cota: 'det.cota',
  lider: 'det.cota',
  eixo: 'det.cota',
  tabela: 'det.tabela',
};

/**
 * Ajustes que a tabela de penas do projeto pede para o detalhamento. Só entra o que o usuário mudou em relação ao
 * padrão (espessura diferente do valor inicial; cor definida): projeto sem tabela ou com a tabela padrão não muda nada.
 */
export function ajustesDePenas(tabela: PenTable | undefined, perfil: PerfilCor): AjustesPenas {
  if (!tabela) return {};
  const base = defaultPenTable().rows;
  const out: AjustesPenas = {};
  for (const [papel, chave] of Object.entries(PENA_DO_PAPEL) as [PapelTraco, PenKey][]) {
    const e = tabela.rows[chave];
    if (!e) continue;
    const aj: AjustePena = {};
    if (Math.abs(e.mm - base[chave].mm) > 1e-9) aj.mm = e.mm;
    if (perfil === 'cor' && e.color) aj.cor = e.color;
    if (aj.mm !== undefined || aj.cor !== undefined) out[papel] = aj;
  }
  return out;
}

/** Cores efetivas das penas ajustadas (para a legenda reconhecer famílias que ficaram da mesma cor). */
export function coresDasPenas(a: AjustesPenas): Partial<Record<PapelTraco, string>> {
  const out: Partial<Record<PapelTraco, string>> = {};
  for (const [papel, ajuste] of Object.entries(a) as [PapelTraco, AjustePena][]) if (ajuste.cor !== undefined) out[papel] = ajuste.cor;
  return out;
}

const vazio = (a: AjustesPenas): boolean => Object.keys(a).length === 0;

/** Aplica os ajustes de pena aos traços do detalhe (cópia; os desenhos do cache do gerador não mudam). */
export function aplicarPenas(d: DetalheElemento, aj: AjustesPenas): DetalheElemento {
  if (vazio(aj)) return d;
  const desenhos: DesenhoDetalhe[] = d.desenhos.map((des) => ({
    ...des,
    lista: {
      ...des.lista,
      strokes: des.lista.strokes.map((s) => {
        const a = s.role ? aj[s.role as PapelTraco] : undefined;
        if (!a) return s;
        return { ...s, ...(a.mm !== undefined && s.papel ? { papel: { ...s.papel, mm: a.mm } } : {}), ...(a.cor !== undefined ? { color: a.cor } : {}) };
      }),
    },
  }));
  return { ...d, desenhos };
}
