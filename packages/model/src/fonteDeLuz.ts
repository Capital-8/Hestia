/*
 * Fonte de luz artificial da família (`LUMINARIA §2`). Bloco OPCIONAL `Familia.luz`: família sem ele (todas as que já
 * existem) continua idêntica ao abrir e salvar — nada é gravado, nada é validado.
 *
 * Unidades na família, como o usuário lê no catálogo: fluxo em lúmens (lm), temperatura de cor em kelvin (K), ângulos do
 * units-ok: comentario tecnico sobre unidade de catalogo e contrato de cena
 * cone em graus (°) e tamanhos em milímetros (mm). A conversão para o contrato de cena (`cd`, `cd/m²`) é da exportação
 * (`LUMINARIA §3`), não daqui.
 *
 * Parâmetros por instância: `Component.values` pode trazer as chaves reservadas `luz.*` (qualquer valor fora da faixa é
 * ignorado e vale o da família). Funções puras: nunca alteram a família nem os valores recebidos.
 */

import { ehObjeto } from './familia/validarComum.ts';
import { PERFIS_DE_LUZ, parsearIes, type PerfilDeLuz } from './iesParser.ts';

export type TipoFonteDeLuz = 'pontual' | 'spot' | 'hemisferica' | 'area';
export type FormaFonteDeLuz = 'retangulo' | 'linha' | 'disco' | 'esfera';
export type ModoCorFonteDeLuz = 'kelvin' | 'rgb';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Bloco `luz` da família, exatamente como em `LUMINARIA §2`. */
export interface FonteDeLuz {
  tipo: TipoFonteDeLuz;
  /** Só em `area` (esfera também vale para `pontual`, com `tamanhoMm.raio`). */
  forma?: FormaFonteDeLuz;
  /** Kelvin de 1000 a 12000; rgb no formato `#rrggbb`. */
  cor: { modo: ModoCorFonteDeLuz; kelvin?: number; rgb?: string };
  /** Lúmens (padrão da família; a instância pode sobrescrever). */
  fluxoLm: number;
  /** Raio de influência (m); ausente = derivado. */
  alcanceM?: number;
  /** Spot: feixe interno e externo em graus. */
  conesGraus?: { interno: number; externo: number };
  /** Área/esfera: medidas em mm. */
  tamanhoMm?: { largura: number; altura?: number; raio?: number };
  projetaSombra: boolean;
  /** LM-63: caminho relativo + hash (como o HDRI). */
  ies?: { caminho: string; hash: string };
  /** Perfil fotométrico embutido (`G-luminarias`); ausente = distribuição padrão por tipo/cone. */
  perfil?: PerfilDeLuz;
  /** Conteúdo textual `.ies` importado pelo usuário (sobrepõe o perfil embutido quando válido). */
  iesTexto?: string;
  /** Mostra a lâmpada/difusor iluminado em HDR quando acesa (`true` = entra no bloom e reflexo). */
  lampadaVisivel?: boolean;
  /** Cor sRGB `#rrggbb` do difusor aceso quando diferente da temperatura da luz. */
  corDifusor?: string;
  /** Origem da luz dentro da família. */
  posicaoLocalMm?: { x: number; y: number; z: number };
  /** Eixo do feixe (padrão −Z: para baixo). */
  direcaoLocal?: { x: number; y: number; z: number };
}

/** Limites ratificados em `LUMINARIA §2`. */
export const LUZ_LIMITES = {
  fluxoLmMax: 1_000_000,
  kelvinMin: 1000,
  kelvinMax: 12000,
  conesGrausMax: 180,
} as const;

/** Chaves reservadas de `Component.values` que sobrescrevem a fonte de luz da família. */
export const CHAVES_LUZ = {
  fluxoLm: 'luz.fluxoLm',
  kelvin: 'luz.kelvin',
  coneInterno: 'luz.coneInterno',
  coneExterno: 'luz.coneExterno',
  largura: 'luz.largura',
  altura: 'luz.altura',
  raio: 'luz.raio',
  /** Liga/desliga a sombra da instância (painel Fotometria, L4); só booleano vale. */
  sombra: 'luz.sombra',
  /** Perfil fotométrico embutido (`downlight_aberto` | `spot_fechado` | `wall_washer` | `difuso`). */
  perfil: 'luz.perfil',
  /** Nome de exibição do arquivo `.ies` importado. */
  iesNome: 'luz.iesNome',
  /** Texto `.ies` importado (LM-63). */
  iesTexto: 'luz.iesTexto',
  /** Liga/desliga o brilho visível da lâmpada/difusor (`true` = entra no bloom e reflexo). */
  lampadaVisivel: 'luz.lampadaVisivel',
  /** Cor `#rrggbb` do difusor visível. */
  corDifusor: 'luz.corDifusor',
} as const;

export type ValoresDaInstancia = Record<string, number | string | boolean>;

const TIPOS: readonly string[] = ['pontual', 'spot', 'hemisferica', 'area'];
const FORMAS: readonly string[] = ['retangulo', 'linha', 'disco', 'esfera'];

const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const positivo = (n: unknown): n is number => finito(n) && n > 0;

/** Erros da fonte de luz, em pt-BR; lista vazia = válida. `undefined` (família sem luz) é válido. */
export function validarFonteDeLuz(luz: FonteDeLuz | undefined): string[] {
  if (luz === undefined || luz === null) return [];
  if (!ehObjeto(luz)) return ['A fonte de luz precisa ser um objeto.'];
  const l = luz as unknown as Record<string, unknown>;
  const erros: string[] = [];

  const tipo = l.tipo;
  if (typeof tipo !== 'string' || !TIPOS.includes(tipo)) {
    erros.push(`Tipo de fonte de luz inválido (${String(tipo)}): use pontual, spot, hemisferica ou area.`);
  }

  const forma = l.forma;
  if (forma !== undefined) {
    if (tipo === 'area') {
      if (typeof forma !== 'string' || !FORMAS.includes(forma)) {
        erros.push(`Forma de fonte de luz de área inválida (${String(forma)}): use retangulo, linha, disco ou esfera.`);
      }
    } else if (tipo === 'pontual') {
      if (forma !== 'esfera') erros.push('A fonte de luz pontual só aceita a forma esfera (com raio); as demais formas são de área.');
    } else {
      erros.push('A forma da fonte de luz só vale para o tipo area (esfera também em pontual).');
    }
  }

  const cor = l.cor;
  if (!ehObjeto(cor)) {
    erros.push('A cor da fonte de luz precisa informar o modo kelvin ou rgb.');
  } else if (cor.modo === 'kelvin') {
    if (!finito(cor.kelvin) || cor.kelvin < LUZ_LIMITES.kelvinMin || cor.kelvin > LUZ_LIMITES.kelvinMax) {
      erros.push(`Temperatura de cor inválida: use kelvin entre ${LUZ_LIMITES.kelvinMin} e ${LUZ_LIMITES.kelvinMax}.`);
    }
  } else if (cor.modo === 'rgb') {
    if (typeof cor.rgb !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(cor.rgb)) {
      erros.push(`Cor rgb inválida (${String(cor.rgb)}): use o formato #rrggbb.`);
    }
  } else {
    erros.push('Modo de cor inválido: use kelvin ou rgb.');
  }

  if (!finito(l.fluxoLm) || l.fluxoLm <= 0 || l.fluxoLm > LUZ_LIMITES.fluxoLmMax) {
    erros.push(`Fluxo luminoso inválido: use um valor maior que 0 lm e no máximo ${LUZ_LIMITES.fluxoLmMax} lm.`);
  }

  const cones = l.conesGraus;
  if (cones !== undefined) {
    if (tipo !== 'spot') {
      erros.push('Os ângulos do cone só valem para fonte de luz do tipo spot.');
    } else if (
      !ehObjeto(cones) ||
      !finito(cones.interno) ||
      !finito(cones.externo) ||
      !(cones.interno > 0) ||
      !(cones.interno < cones.externo) ||
      !(cones.externo <= LUZ_LIMITES.conesGrausMax)
    ) {
      erros.push(
        `Ângulos do cone inválidos: o interno precisa ser maior que 0° e menor que o externo, e o externo no máximo ${LUZ_LIMITES.conesGrausMax}°.`,
      );
    }
  }

  const tamanho = l.tamanhoMm;
  if (tipo === 'area') {
    if (!ehObjeto(tamanho)) {
      erros.push('A fonte de luz de área precisa do tamanho em mm (largura e, conforme a forma, altura ou raio).');
    } else {
      if (!positivo(tamanho.largura)) erros.push('A largura da fonte de luz de área precisa ser maior que 0 mm.');
      const formaArea = forma === undefined ? 'retangulo' : forma;
      if ((formaArea === 'retangulo' || formaArea === 'disco') && !positivo(tamanho.altura)) {
        erros.push('A altura da fonte de luz de área precisa ser maior que 0 mm para retangulo ou disco.');
      }
      if (formaArea === 'esfera' && !positivo(tamanho.raio)) {
        erros.push('O raio da fonte de luz de área precisa ser maior que 0 mm para esfera.');
      }
    }
  } else if (tipo === 'pontual' && forma === 'esfera') {
    if (!ehObjeto(tamanho) || !positivo(tamanho.raio)) {
      erros.push('A fonte de luz pontual com forma esfera precisa do raio em mm maior que 0.');
    }
  }

  if (l.alcanceM !== undefined && !positivo(l.alcanceM)) {
    erros.push('O alcance da luz precisa ser maior que 0 m quando informado.');
  }

  const ies = l.ies;
  if (ies !== undefined) {
    if (!ehObjeto(ies) || typeof ies.hash !== 'string' || ies.hash.trim() === '') {
      erros.push('O arquivo IES precisa de um hash não vazio.');
    }
  }
  if (l.perfil !== undefined && (typeof l.perfil !== 'string' || !(PERFIS_DE_LUZ as readonly string[]).includes(l.perfil))) {
    erros.push(`Perfil de luz inválido (${String(l.perfil)}).`);
  }
  if (l.iesTexto !== undefined) {
    if (typeof l.iesTexto !== 'string') {
      erros.push('O conteúdo IES precisa ser texto.');
    } else {
      try {
        parsearIes(l.iesTexto);
      } catch (e) {
        erros.push(`Conteúdo IES inválido: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  if (l.lampadaVisivel !== undefined && typeof l.lampadaVisivel !== 'boolean') {
    erros.push('lampadaVisivel precisa ser booleano.');
  }
  if (l.corDifusor !== undefined && (typeof l.corDifusor !== 'string' || !HEX_COLOR.test(l.corDifusor))) {
    erros.push(`Cor do difusor inválida (${String(l.corDifusor)}): use o formato #rrggbb.`);
  }

  return erros;
}

/** Cópia profunda dos níveis que a resolução pode alterar. */
function copiarFonteDeLuz(luz: FonteDeLuz): FonteDeLuz {
  const copia: FonteDeLuz = { ...luz, cor: { ...luz.cor } };
  if (luz.conesGraus) copia.conesGraus = { ...luz.conesGraus };
  if (luz.tamanhoMm) copia.tamanhoMm = { ...luz.tamanhoMm };
  if (luz.ies) copia.ies = { ...luz.ies };
  if (luz.posicaoLocalMm) copia.posicaoLocalMm = { ...luz.posicaoLocalMm };
  if (luz.direcaoLocal) copia.direcaoLocal = { ...luz.direcaoLocal };
  return copia;
}

/** Valor numérico da instância para a chave, se existir e for finito. */
function numeroDosValores(valores: ValoresDaInstancia | undefined, chave: string): number | undefined {
  const v = valores?.[chave];
  return finito(v) ? v : undefined;
}

/**
 * Fonte de luz da instância: o bloco da família com os `luz.*` de `Component.values` aplicados. Override fora da faixa
 * é ignorado (vale o da família). Não altera `familia` nem `valoresDaInstancia`.
 */
export function resolverFonteDeLuz(familia: { luz?: FonteDeLuz }, valoresDaInstancia?: ValoresDaInstancia): FonteDeLuz {
  const base = familia.luz;
  if (!base) throw new Error('A família não tem fonte de luz (bloco luz ausente).');
  const luz = copiarFonteDeLuz(base);

  const fluxo = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.fluxoLm);
  if (fluxo !== undefined && fluxo > 0 && fluxo <= LUZ_LIMITES.fluxoLmMax) luz.fluxoLm = fluxo;

  if (luz.cor.modo === 'kelvin') {
    const kelvin = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.kelvin);
    if (kelvin !== undefined && kelvin >= LUZ_LIMITES.kelvinMin && kelvin <= LUZ_LIMITES.kelvinMax) luz.cor.kelvin = kelvin;
  }

  if (luz.conesGraus) {
    const candInterno = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.coneInterno);
    const candExterno = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.coneExterno);
    const interno = candInterno !== undefined && candInterno > 0 && candInterno < LUZ_LIMITES.conesGrausMax ? candInterno : luz.conesGraus.interno;
    const externo = candExterno !== undefined && candExterno > 0 && candExterno <= LUZ_LIMITES.conesGrausMax ? candExterno : luz.conesGraus.externo;
    // O par só muda se continuar válido; senão os dois voltam ao da família.
    if (interno > 0 && interno < externo && externo <= LUZ_LIMITES.conesGrausMax) luz.conesGraus = { interno, externo };
  }

  if (luz.tamanhoMm) {
    const largura = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.largura);
    const altura = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.altura);
    const raio = numeroDosValores(valoresDaInstancia, CHAVES_LUZ.raio);
    if (largura !== undefined && largura > 0) luz.tamanhoMm.largura = largura;
    if (altura !== undefined && altura > 0) luz.tamanhoMm.altura = altura;
    if (raio !== undefined && raio > 0) luz.tamanhoMm.raio = raio;
  }

  const sombra = valoresDaInstancia?.[CHAVES_LUZ.sombra];
  if (typeof sombra === 'boolean') luz.projetaSombra = sombra;

  const perfil = valoresDaInstancia?.[CHAVES_LUZ.perfil];
  if (typeof perfil === 'string' && (PERFIS_DE_LUZ as readonly string[]).includes(perfil)) {
    luz.perfil = perfil as PerfilDeLuz;
  }

  const iesTexto = valoresDaInstancia?.[CHAVES_LUZ.iesTexto];
  if (typeof iesTexto === 'string' && iesTexto.trim() !== '') {
    try {
      parsearIes(iesTexto);
      luz.iesTexto = iesTexto;
      const iesNome = valoresDaInstancia?.[CHAVES_LUZ.iesNome];
      if (typeof iesNome === 'string' && iesNome.trim() !== '') {
        luz.ies = { caminho: iesNome.trim(), hash: luz.ies?.hash ?? 'inline' };
      }
    } catch {
      // IES inválido na instância é ignorado; vale o da família.
    }
  }

  const lampadaVisivel = valoresDaInstancia?.[CHAVES_LUZ.lampadaVisivel];
  if (typeof lampadaVisivel === 'boolean') luz.lampadaVisivel = lampadaVisivel;

  const corDifusor = valoresDaInstancia?.[CHAVES_LUZ.corDifusor];
  if (typeof corDifusor === 'string' && HEX_COLOR.test(corDifusor)) luz.corDifusor = corDifusor;

  return luz;
}
