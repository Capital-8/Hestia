import { TIPOS_TUBULACAO, type TipoTubulacao } from '@hestia/engine';
import type { DominioLigacao } from '@hestia/model';
import type { Dict } from '../editor/i18n.ts';

/*
 * Seletor "Sistema" do painel do Tubo (ficha M31), parte pura: quais sistemas existem, qual o tipo padrão de cada um e o DN com que o
 * traçado começa. Só entram sistemas que têm tipo de tubulação (eletroduto e eletrocalha têm ferramenta própria).
 */

export interface SistemaDoTubo {
  dominio: DominioLigacao;
  rotulo: keyof Dict;
}

/** Ordem do seletor. */
export const SISTEMAS_DO_TUBO: readonly SistemaDoTubo[] = [
  { dominio: 'esgoto', rotulo: 'm31_sis_esgoto' },
  { dominio: 'agua_fria', rotulo: 'm31_sis_agua_fria' },
  { dominio: 'agua_quente', rotulo: 'm31_sis_agua_quente' },
  { dominio: 'ventilacao', rotulo: 'm31_sis_ventilacao' },
  { dominio: 'pluvial', rotulo: 'm31_sis_pluvial' },
  { dominio: 'gas', rotulo: 'm31_sis_gas' },
  { dominio: 'incendio', rotulo: 'm31_sis_incendio' },
  { dominio: 'ar_insuflamento', rotulo: 'm31_sis_ar' },
];

/**
 * DN (mm) com que cada sistema começa. CONFERIR: valor típico de mercado; se o DN não existe nas bitolas do tipo, vale a primeira
 * bitola. O usuário troca o DN no painel quando quiser.
 */
export const DN_INICIAL_POR_SISTEMA: Readonly<Partial<Record<DominioLigacao, number>>> = {
  esgoto: 100, agua_fria: 25, agua_quente: 22, ventilacao: 50, pluvial: 100, gas: 20, incendio: 50, ar_insuflamento: 200,
};

/** Tipos de tubulação do sistema, na ordem da tabela do motor. */
export const tiposDoSistema = (dominio: DominioLigacao): TipoTubulacao[] => TIPOS_TUBULACAO.filter((t) => t.dominio === dominio);

/** Sistemas que têm ao menos um tipo (os do seletor). */
export const sistemasComTipo = (): SistemaDoTubo[] => SISTEMAS_DO_TUBO.filter((s) => tiposDoSistema(s.dominio).length > 0);

/** O sistema a que a família de tubo `tuboId` pertence (o esgoto se a família não tem tipo). */
export function sistemaDoTubo(tuboId: string | undefined): DominioLigacao {
  const dominio = TIPOS_TUBULACAO.find((t) => t.regras.tubo === tuboId)?.dominio;
  return dominio !== undefined && SISTEMAS_DO_TUBO.some((s) => s.dominio === dominio) ? dominio : 'esgoto';
}

/** Família de tubo do tipo padrão do sistema (o primeiro tipo dele); `undefined` se o sistema não tem tipo. */
export const tuboPadraoDoSistema = (dominio: DominioLigacao): string | undefined => tiposDoSistema(dominio)[0]?.regras.tubo;

/** DN inicial do sistema no tipo `tipo`: o da tabela se o tipo o oferece, senão a primeira bitola do tipo, senão o `atual`. */
export function dnInicialDoSistema(dominio: DominioLigacao, tipo: TipoTubulacao | undefined, atual: number): number {
  const desejado = DN_INICIAL_POR_SISTEMA[dominio];
  const bitolas = tipo?.bitolas;
  if (!bitolas) return desejado ?? atual;
  if (desejado !== undefined && bitolas.includes(desejado)) return desejado;
  return bitolas[0] ?? atual;
}
