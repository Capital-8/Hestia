/*
 * Barra com comprimento máximo e emenda automática (fase 4, ficha F6b). Funções PURAS: o dado editável fica em `tiposTubulacao.ts`
 * (`comprimentoBarra`, `emendaDeBarra`) e as ferramentas (`tuboBarras.ts`) usam estas contas. Unidades: metros nas contas, mm nos dados.
 *
 * Convenção de divisão (documentada, CONFERIR com o dono): o comprimento ÚTIL de tubo do trecho (eixo menos os recuos das pontas e
 * menos o que cada emenda consome) é repartido em `n = ceil(útil / capacidade)` barras; as `n - 1` primeiras saem com a capacidade
 * e a última recebe o resto. Resto menor que o mínimo útil (mínimo F1 + recuos) é redistribuído nas duas últimas barras, que ficam com
 * `(capacidade + resto) / 2` cada (13 m com barra de 6 m: 6 + 6 + 1 vira 6 + 3,5 + 3,5 se 1 m < mínimo; senão fica 6 + 6 + 1).
 */

/** Emenda entre barras: bolsa direta (a ponta entra na bolsa da outra, sem peça), luva ou união (peça). */
export type EmendaDeBarra = 'bolsa_direta' | 'luva' | 'uniao';

/** Comprimento da barra (mm) do tipo de tubulação: valor único e/ou por bitola (DN em mm). DADO EDITÁVEL, CONFERIR contra o fabricante. */
export interface ComprimentoBarra {
  padrao?: number;
  porBitola?: Readonly<Record<number, number>>;
}

/** Comprimento de barra (mm) quando o tipo não declara e a família do tubo não traz máximo de `L`. PROVISÓRIO, CONFERIR: não é dado de catálogo. */
export const COMPRIMENTO_BARRA_PROVISORIO = 6000;

/** Subconjunto de `TipoTubulacao` de que as contas de barra precisam. */
export interface TipoParaBarra {
  semConexoes?: boolean;
  comprimentoBarra?: ComprimentoBarra;
  emendaDeBarra?: EmendaDeBarra;
  regras: { luva: string };
}

/**
 * Comprimento da barra (mm) do tipo para a bitola `dn`: `porBitola[dn]`, depois `padrao`, depois o máximo do parâmetro `L` da família do
 * tubo (`maxFamilia`), depois o valor provisório. `null` = o tipo não tem barra (sem tipo, ou corrugado em rolo: sem emenda, sem limite).
 */
export function comprimentoBarraDoTipo(tipo: TipoParaBarra | undefined, dn: number, maxFamilia?: number): number | null {
  if (!tipo || tipo.semConexoes) return null;
  return tipo.comprimentoBarra?.porBitola?.[dn] ?? tipo.comprimentoBarra?.padrao ?? maxFamilia ?? COMPRIMENTO_BARRA_PROVISORIO;
}

export type EscolhaDeEmenda = { ok: true; emenda: 'bolsa_direta' | 'luva'; aviso?: string } | { ok: false; motivo: string };

/**
 * Emenda que vale para o tipo. `bolsaNumaPonta`: a família do tubo tem bolsa numa ponta e ponta lisa na outra (então o padrão é
 * 'bolsa_direta'; senão 'luva'). 'uniao' só existe se o tipo tem a peça (`temUniao`); sem ela cai em luva com aviso. Luva sem a peça no
 * tipo (eletroduto DN 32 da Krona) e sem bolsa: não há emenda possível.
 */
export function escolherEmenda(tipo: TipoParaBarra, bolsaNumaPonta: boolean, temUniao = false): EscolhaDeEmenda {
  const pedida: EmendaDeBarra = tipo.emendaDeBarra ?? (bolsaNumaPonta ? 'bolsa_direta' : 'luva');
  const luva = tipo.regras.luva !== '';
  if (pedida === 'bolsa_direta') return { ok: true, emenda: 'bolsa_direta' };
  if (pedida === 'uniao' && temUniao) return { ok: true, emenda: 'luva', aviso: 'União do tipo usada na emenda.' };
  if (!luva) return { ok: false, motivo: 'o tipo de tubulação não tem luva nem barra com bolsa: não há emenda possível entre as barras.' };
  return { ok: true, emenda: 'luva', ...(pedida === 'uniao' ? { aviso: 'O tipo não tem união no catálogo: a emenda entre barras usa luva.' } : {}) };
}

export interface EntradaBarras {
  /** Comprimento útil total de tubo (m) com `n - 1` emendas já descontadas pela função que chama (ver `dividirEmBarras`). */
  util: number;
  /** Quantas barras. */
  n: number;
  /** Capacidade de cada barra (m). */
  capacidade: number;
  /** Mínimo útil (m): resto menor que isto é redistribuído nas duas últimas barras. */
  minimo: number;
}

/** Comprimentos (m) das `n` barras (ver a convenção no topo do arquivo). */
export function dividirEmBarras(e: EntradaBarras): number[] {
  const { util, n, capacidade, minimo } = e;
  if (n <= 1) return [util];
  const barras = Array.from({ length: n - 1 }, () => capacidade);
  const resto = util - (n - 1) * capacidade;
  if (resto >= minimo) return [...barras, resto];
  const par = (capacidade + resto) / 2;
  return [...barras.slice(0, n - 2), par, par];
}

/**
 * Quantas barras e como cortar um trecho de eixo `eixo` (m): `consumo` = o que cada emenda tira do tubo (luva: recuos das duas bolsas;
 * bolsa direta: 0), `recuos` = soma dos recuos das duas pontas. Devolve `null` se cabe numa barra só. `capacidade` já desconta a
 * profundidade da bolsa na bolsa direta.
 */
export function cortesDoTrecho(eixo: number, recuos: number, consumo: number, capacidade: number, minimo: number): number[] | null {
  if (eixo - recuos <= capacidade + 1e-9) return null;
  let n = 2;
  while (eixo - recuos - (n - 1) * consumo > n * capacidade + 1e-9 && n < 10000) n++;
  return dividirEmBarras({ util: eixo - recuos - (n - 1) * consumo, n, capacidade, minimo });
}

/** Empacota os cortes (m) em barras de `barra` (m), do maior para o menor (first-fit decreasing). Corte maior que a barra ocupa uma barra sozinho. */
export function empacotarBarras(cortes: readonly number[], barra: number): { barras: number; sobra: number; livres: number[] } {
  const livres: number[] = [];
  for (const c of [...cortes].sort((a, b) => b - a)) {
    const i = livres.findIndex((l) => l >= c - 1e-9);
    if (i >= 0) livres[i] = (livres[i] as number) - c;
    else livres.push(Math.max(0, barra - c));
  }
  return { barras: livres.length, sobra: livres.reduce((s, v) => s + v, 0), livres };
}
