import { formatQuantity } from '../../unitsFormat.ts';
import { defaultUnits, type ResolvedUnits } from '../../units.ts';
import type { Lang } from '../../i18n.ts';
import type { Familia, Valor } from '../tipos.ts';

/*
 * Anotação da iluminação de emergência (bloco de emergência): nível de iluminação (NI, lx), potência (P, W) e altura
 * de instalação (H, m). O nível é um campo editável da instância (valor típico de mercado, conferir); a potência e a
 * altura são os parâmetros já existentes da família. O bloco pode ligar/desligar a anotação na planta (`mostrarAnotacao`).
 */

export const FAMILIA_BLOCO_EMERGENCIA_ID = 'fam_inc_bloco_emergencia';
/** Nível de iluminação padrão (lx). CONFERIR: valor típico de mercado (conferir). */
export const NIVEL_ILUMINACAO_PADRAO_LX = 5;
/** Ids dos parâmetros de instância tratados pelo painel da anotação de emergência. */
export const PARAMETROS_ANOTACAO_EMERGENCIA: readonly string[] = ['nivelIluminacao', 'potencia', 'hInst', 'mostrarAnotacao'];

export function ehFamiliaBlocoEmergencia(familia: Pick<Familia, 'id'> | undefined): boolean {
  return familia?.id === FAMILIA_BLOCO_EMERGENCIA_ID;
}

export interface DadosAnotacaoEmergencia {
  nivelLx: number;
  potenciaW: number;
  alturaM: number;
  mostrar: boolean;
}

function numero(env: Record<string, Valor>, id: string, padrao: number): number {
  const v = env[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : padrao;
}

/** Dados normalizados da anotação do bloco de emergência; `null` quando a família não é o bloco. */
export function dadosAnotacaoEmergencia(familia: Pick<Familia, 'id' | 'parametros'> | undefined, env: Record<string, Valor>, _lang: Lang = 'pt'): DadosAnotacaoEmergencia | null {
  if (!ehFamiliaBlocoEmergencia(familia)) return null;
  const padraoDe = (id: string, reserva: number): number => {
    const p = familia?.parametros.find((x) => x.id === id);
    return typeof p?.padrao === 'number' && Number.isFinite(p.padrao) ? p.padrao : reserva;
  };
  const potenciaW = numero(env, 'potencia', padraoDe('potencia', 6));
  const alturaMm = numero(env, 'hInst', padraoDe('hInst', 2200));
  const mostrar = env.mostrarAnotacao !== false;
  return {
    nivelLx: Math.max(0, numero(env, 'nivelIluminacao', padraoDe('nivelIluminacao', NIVEL_ILUMINACAO_PADRAO_LX))),
    potenciaW: Math.max(0, potenciaW),
    alturaM: Math.max(0, alturaMm / 1000),
    mostrar,
  };
}

function fmtCurto(n: number, lang: Lang): string {
  const s = String(Number(n.toFixed(2))); // units-ok: nível de iluminação (lx) e potência (W): não são medidas do projeto
  return lang === 'en' ? s : s.replace('.', ','); // units-ok: nível de iluminação (lx) e potência (W): não são medidas do projeto
}

/** Texto da anotação editável: "NI: 5 lx · P: 6 W · H: 2,20 m". */
export function textoAnotacaoEmergencia(d: Pick<DadosAnotacaoEmergencia, 'nivelLx' | 'potenciaW' | 'alturaM'>, lang: Lang = 'pt', unidades: ResolvedUnits = defaultUnits(lang)): string {
  return `NI: ${fmtCurto(d.nivelLx, lang)} lx · P: ${fmtCurto(d.potenciaW, lang)} W · H: ${formatQuantity(unidades, 'length', d.alturaM, { decimals: 2 })}`;
}
