/*
 * Etiquetas dos elementos MEP na planta (ficha F8). Cada categoria liga e desliga sozinha, por `settings.etiquetasMep` do projeto.
 * Campo opcional e aditivo: sem ele (ou com `false`) a planta fica idêntica à de antes. Sem bump de `SCHEMA_VERSION`.
 */

export interface EtiquetasMep {
  /** Tubo: diâmetro nominal ('DN 100'). */
  tuboDn: boolean;
  /** Tubo: cota (z do eixo, em m, relativa ao nível) ou 'sobe/desce a z' na prumada. */
  tuboCota: boolean;
  /** Tubo inclinado: declividade em %. */
  tuboDeclividade: boolean;
  /** Tubo com sistema (árvore de sistemas): nome do sistema. */
  tuboSistema: boolean;
  /** Conexão e aparelho: nome curto (tipo e DN, ex.: 'Joelho 90° DN 100'). */
  conexao: boolean;
  /** Ponto de circuito: nome do circuito ('C1'), na cor do circuito. */
  circuito: boolean;
  /** Quadro: nome e quantidade de circuitos. */
  quadro: boolean;
}

export const CHAVES_ETIQUETAS_MEP: readonly (keyof EtiquetasMep)[] = ['tuboDn', 'tuboCota', 'tuboDeclividade', 'tuboSistema', 'conexao', 'circuito', 'quadro'];

/** Padrão: tudo desligado, para não mudar nenhuma planta existente. */
export const ETIQUETAS_MEP_PADRAO: Readonly<EtiquetasMep> = Object.freeze({
  tuboDn: false,
  tuboCota: false,
  tuboDeclividade: false,
  tuboSistema: false,
  conexao: false,
  circuito: false,
  quadro: false,
});

/** Lê a configuração do projeto de forma defensiva: ausente, inválida ou campo que não é `true` = desligado. */
export function etiquetasMepDe(settings: { etiquetasMep?: Partial<EtiquetasMep> } | null | undefined): EtiquetasMep {
  const src: Partial<EtiquetasMep> = settings?.etiquetasMep && typeof settings.etiquetasMep === 'object' ? settings.etiquetasMep : {};
  const out = { ...ETIQUETAS_MEP_PADRAO } as EtiquetasMep;
  for (const k of CHAVES_ETIQUETAS_MEP) out[k] = src[k] === true;
  return out;
}

/** Alguma etiqueta ligada? (sem nenhuma, a planta não gasta trabalho extra). */
export const algumaEtiquetaLigada = (e: EtiquetasMep): boolean => CHAVES_ETIQUETAS_MEP.some((k) => e[k]);
