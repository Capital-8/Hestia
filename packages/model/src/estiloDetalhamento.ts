import type { ArmaduraPapel } from './armadura.ts';
import { decimalSymbolFor, type Lang } from './i18n.ts';
import type { Sheet, SheetViewport } from './sheet.ts';
import type { SectionView } from './types.ts';

/**
 * Estilo único de detalhamento de armaduras (só apresentação, sem cálculo nem verificação). Reúne num lugar só os
 * corpos de texto, espessuras de papel, cores por papel, convenção decimal, títulos e símbolos que as fichas de
 * detalhamento consultam. Campos opcionais no projeto/vista/prancha; ausentes = padrão, sem bump de `SCHEMA_VERSION`.
 */
export type PaletaArmaduraDetalhamento = 'detalhamento' | 'modelo';

/** Configuração salva na vista/prancha (opcional, aditiva). Ausente = padrão do contexto. */
export interface EstiloDetalhamentoConfig {
  /** Perfil de detalhamento ligado; ausente = ligado em vista de armadura e quando a configuração existe. */
  ativo?: boolean;
  /** Paleta monocromática (preto) para prancha/PDF. */
  monocromatico?: boolean;
  /** Paleta de cores: `detalhamento` (uma cor por papel) ou `modelo` (cores do 3D). */
  paleta?: PaletaArmaduraDetalhamento;
}

/** Configuração já resolvida com os padrões. */
export interface EstiloDetalhamentoResolvido {
  ativo: boolean;
  monocromatico: boolean;
  paleta: PaletaArmaduraDetalhamento;
}

/** Cores do perfil Detalhamento: uma cor por papel (sem separar longitudinal de pilar e de viga). */
export const CORES_PAPEL_ARMADURA_DETALHAMENTO: Record<ArmaduraPapel, string> = {
  longitudinal: '#111827',
  estribo: '#b45309',
  malha: '#047857',
  conector: '#6d28d9',
  borda: '#1d4ed8',
  arranque: '#0e7490',
  abertura: '#be185d',
  pele: '#4d7c0f',
  estriboVertical: '#c2410c',
  diagonalX: '#a21caf',
};

/** Preto monocromático da opção de prancha/PDF. */
export const COR_ARMADURA_MONOCROMATICA = '#000000';

/**
 * Constantes únicas do estilo de detalhamento. Medidas em mm de papel; `texto.corpoMm` vale para chamadas e cotas e
 * `texto.tituloFator` multiplica esse corpo nos títulos (nome sublinhado + escala).
 */
export const ESTILO_DETALHAMENTO = {
  versao: 1,
  texto: {
    familia: 'sans-serif',
    corpoMm: 2.0,
    tituloFator: 1.6,
    tituloMm: 3.2,
    sublinhado: true,
    unidadeCota: 'cm',
    mostrarUnidadeCota: false,
    notaCotasChave: 'rn_cotas_em_cm',
  },
  linhas: {
    contornoConcretoMm: 0.25,
    estriboMm: 0.35,
    barraPrincipalMm: 0.6,
    linhaFormaMm: 0.18,
    cotaEixoMm: 0.13,
    chamadaLiderMm: 0.13,
    eixo: 'dash-dot',
  },
  cores: {
    perfil: 'detalhamento',
    monocromatico: COR_ARMADURA_MONOCROMATICA,
    porPapel: CORES_PAPEL_ARMADURA_DETALHAMENTO,
  },
  decimais: {
    casasBitola: 1,
    comprimentoCmInteiro: true,
    casasTotalM: 2,
    casasPesoKg: 2,
  },
  titulo: {
    separador: ' / ',
    prefixoEscala: 'ESC',
    sublinhado: true,
  },
  simbolos: {
    marcaCorte: 'seta-letra',
    indicacaoNivel: 'triangulo-valor',
    ruptura: 'zigzag',
    chamadaPernaHorizontal: true,
  },
  posicao: {
    prefixo: 'N',
    camadas: ['(1c)', '(2c)'],
    variavel: 'VAR',
  },
} as const;

/** Resolve uma configuração do perfil com um padrão de atividade (padrão: ligado). */
export function resolverEstiloDetalhamento(
  cfg: EstiloDetalhamentoConfig | null | undefined,
  padraoAtivo = true,
): EstiloDetalhamentoResolvido {
  const ativo = cfg ? cfg.ativo !== false : padraoAtivo;
  return {
    ativo,
    monocromatico: cfg?.monocromatico === true,
    paleta: cfg?.paleta === 'modelo' ? 'modelo' : 'detalhamento',
  };
}

/** Perfil efetivo de uma vista: ligado por padrão em vista de armadura; configuração presente liga (salvo `ativo:false`). */
export function estiloDetalhamentoDaVista(
  view?: Pick<SectionView, 'estiloDetalhamento'> | null,
  opts: { armadura?: boolean } = {},
): EstiloDetalhamentoResolvido {
  const cfg = view?.estiloDetalhamento;
  const padrao = opts.armadura === true || cfg !== undefined;
  return resolverEstiloDetalhamento(cfg, padrao);
}

/** Perfil efetivo de uma prancha/vista da prancha (configuração da vista vence a da prancha). */
export function estiloDetalhamentoDaPrancha(
  sheet?: Pick<Sheet, 'estiloDetalhamento'> | null,
  vp?: Pick<SheetViewport, 'estiloDetalhamento'> | null,
  opts: { armadura?: boolean } = {},
): EstiloDetalhamentoResolvido {
  const base = sheet?.estiloDetalhamento;
  const local = vp?.estiloDetalhamento;
  const cfg: EstiloDetalhamentoConfig | undefined =
    base || local
      ? {
          ...(base?.ativo !== undefined || local?.ativo !== undefined ? { ativo: local?.ativo ?? base?.ativo } : {}),
          ...(base?.monocromatico !== undefined || local?.monocromatico !== undefined
            ? { monocromatico: local?.monocromatico ?? base?.monocromatico }
            : {}),
          ...(base?.paleta !== undefined || local?.paleta !== undefined ? { paleta: local?.paleta ?? base?.paleta } : {}),
        }
      : undefined;
  const padrao = opts.armadura === true || cfg !== undefined;
  return resolverEstiloDetalhamento(cfg, padrao);
}

/** Símbolo decimal único do detalhamento no idioma (o mesmo das chamadas, cotas, tabela e CSV). */
export function separadorDecimalDetalhamento(lang: Lang = 'pt'): ',' | '.' {
  return decimalSymbolFor(lang);
}

/** Número decimal do detalhamento com o separador único do idioma. */
export function formatarDecimalDetalhamento(valor: number, casas: number, lang: Lang = 'pt'): string {
  const n = Number.isFinite(valor) ? valor : 0;
  const fator = 10 ** Math.max(0, Math.floor(casas));
  const arredondado = Math.round(n * fator) / fator;
  const base = String(arredondado);
  if (separadorDecimalDetalhamento(lang) === '.') return base;
  return base.replace('.', ','); // units-ok: número puro do detalhamento (e escala 1:n); separador do idioma, sem unidade
}

/** Texto da escala do título: `ESC 1:25` (inteiro sem casas; fracionário curto). */
export function textoEscalaDetalhamento(escala: number): string {
  const n = Number.isFinite(escala) && escala > 0 ? escala : 1;
  const limpo = Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(Math.round(n * 100) / 100).replace('.', ','); // units-ok: número puro do detalhamento (e escala 1:n); separador do idioma, sem unidade
  return `${ESTILO_DETALHAMENTO.titulo.prefixoEscala} 1:${limpo}`;
}

/** Partes do título de detalhamento: nome do desenho e escala. */
export function tituloDetalhamento(nome: string, escala: number): { nome: string; escala: string; texto: string } {
  const nomeLimpo = nome.trim();
  const escalaTexto = textoEscalaDetalhamento(escala);
  return {
    nome: nomeLimpo,
    escala: escalaTexto,
    texto: `${nomeLimpo}${ESTILO_DETALHAMENTO.titulo.separador}${escalaTexto}`,
  };
}
