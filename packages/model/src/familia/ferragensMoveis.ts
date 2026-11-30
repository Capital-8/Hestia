import type { Catalogo, FerragemCatalogo } from './catalogo.ts';
import type { FerragensPadraoCaixaria } from './tiposCaixaria.ts';

/*
 * CATÁLOGO de ferragens de móveis (E10): puxadores, dobradiças e corrediças com forma, medida e miniatura.
 * Os itens entram no catálogo padrão (`CATALOGO_PADRAO.ferragens`) e são escolhidos POR IMAGEM no editor:
 * padrão do móvel (`Caixaria.ferragens`) com sobrescrita por porta/gaveta (preenchimento) ou por região
 * (`FrenteModulo`). Medidas em MILÍMETROS, ILUSTRATIVAS (não são de fabricante): validar com fornecedor.
 * Este arquivo é puro: a geometria 3D do puxador fica em `caixariaFerragensCompilar.ts`; a grade de miniaturas
 * na tela fica em `apps/web/src/ui/familia/FamiliaFerragens.tsx`.
 */

export type FamiliaFerragem = 'puxador' | 'dobradica' | 'corredica';
export type TipoPuxador = 'barra' | 'cava' | 'botao' | 'embutido' | 'nenhum';
export type SentidoPuxador = 'horizontal' | 'vertical';

export const FAMILIAS_FERRAGEM: readonly FamiliaFerragem[] = ['puxador', 'dobradica', 'corredica'];
export const SENTIDOS_PUXADOR: readonly SentidoPuxador[] = ['horizontal', 'vertical'];

/** Id de ferragem do catálogo: minúsculas, dígitos e `_` (mesma regra dos pés). */
export const ID_FERRAGEM_MOVEL = /^[a-z][a-z0-9_]{1,63}$/;

/** Escolhas padrão quando nem a frente nem o móvel dizem outra. */
export const PUXADOR_PADRAO = 'pux_barra_160';
export const DOBRADICA_PADRAO = 'dob_reta';
export const CORREDICA_PADRAO = 'cor_telescopica_450';
/** Distância (mm) do eixo do puxador até a borda de referência (porta: borda livre; gaveta: também, mas centrado). */
export const PUXADOR_DISTANCIA_PADRAO = 60;
export const PUXADOR_DISTANCIA_MAX = 400;

/** Prefixo de id por família (usado como reserva quando o item não tem o campo `familia`). */
export const PREFIXO_FERRAGEM: Readonly<Record<FamiliaFerragem, string>> = {
  puxador: 'pux_',
  dobradica: 'dob_',
  corredica: 'cor_',
};

/*
 * Catálogo inicial. Todos os itens são `ilustrativo: true` (medidas e custos a validar com fornecedor, como os pés).
 * Campos de forma: `comprimento` (mm), `secao` (mm: diâmetro da barra, lado do botão, altura do perfil),
 * `furos` (mm: distância entre furos), `saliencia` (mm: quanto o item avança para fora da face).
 */
export const FERRAGENS_MOVEIS: readonly FerragemCatalogo[] = Object.freeze([
  // Puxadores
  { id: 'pux_barra_160', nome: 'Puxador barra 160 mm', unidade: 'un', custo: 12, familia: 'puxador', tipo: 'barra', comprimento: 160, secao: 10, furos: 128, saliencia: 32, ilustrativo: true },
  { id: 'pux_barra_320', nome: 'Puxador barra 320 mm', unidade: 'un', custo: 18, familia: 'puxador', tipo: 'barra', comprimento: 320, secao: 10, furos: 288, saliencia: 32, ilustrativo: true },
  { id: 'pux_cava_perfil', nome: 'Puxador cava / perfil 156 mm', unidade: 'un', custo: 9, familia: 'puxador', tipo: 'cava', comprimento: 156, secao: 22, saliencia: 26, ilustrativo: true },
  { id: 'pux_botao_30', nome: 'Puxador botão 30 mm', unidade: 'un', custo: 5, familia: 'puxador', tipo: 'botao', comprimento: 30, secao: 30, saliencia: 28, ilustrativo: true },
  { id: 'pux_embutido_120', nome: 'Puxador embutido 120 × 42 mm', unidade: 'un', custo: 7, familia: 'puxador', tipo: 'embutido', comprimento: 120, secao: 42, saliencia: 4, ilustrativo: true },
  { id: 'pux_nenhum', nome: 'Sem puxador (frente lisa)', unidade: 'un', familia: 'puxador', tipo: 'nenhum', ilustrativo: true },
  // Dobradiças (capa 35 mm): reta, curva e supercurva, com e sem amortecedor
  { id: 'dob_reta', nome: 'Dobradiça reta 35 mm', unidade: 'un', custo: 6, familia: 'dobradica', tipo: 'reta', comprimento: 35, secao: 28, saliencia: 12, ilustrativo: true },
  { id: 'dob_curva', nome: 'Dobradiça curva 35 mm', unidade: 'un', custo: 7, familia: 'dobradica', tipo: 'curva', comprimento: 35, secao: 28, saliencia: 16, ilustrativo: true },
  { id: 'dob_supercurva', nome: 'Dobradiça supercurva 35 mm', unidade: 'un', custo: 9, familia: 'dobradica', tipo: 'supercurva', comprimento: 35, secao: 28, saliencia: 20, ilustrativo: true },
  { id: 'dob_reta_amort', nome: 'Dobradiça reta com amortecedor 35 mm', unidade: 'un', custo: 14, familia: 'dobradica', tipo: 'reta', amortecedor: true, comprimento: 35, secao: 28, saliencia: 12, ilustrativo: true },
  { id: 'dob_curva_amort', nome: 'Dobradiça curva com amortecedor 35 mm', unidade: 'un', custo: 15, familia: 'dobradica', tipo: 'curva', amortecedor: true, comprimento: 35, secao: 28, saliencia: 16, ilustrativo: true },
  { id: 'dob_supercurva_amort', nome: 'Dobradiça supercurva com amortecedor 35 mm', unidade: 'un', custo: 17, familia: 'dobradica', tipo: 'supercurva', amortecedor: true, comprimento: 35, secao: 28, saliencia: 20, ilustrativo: true },
  // Corrediças (par, 450 mm): telescópica e oculta, com e sem amortecedor
  { id: 'cor_telescopica_450', nome: 'Corrediça telescópica 450 mm', unidade: 'par', custo: 28, familia: 'corredica', tipo: 'telescopica', comprimento: 450, secao: 13, saliencia: 20, ilustrativo: true },
  { id: 'cor_telescopica_amort_450', nome: 'Corrediça telescópica com amortecedor 450 mm', unidade: 'par', custo: 42, familia: 'corredica', tipo: 'telescopica', amortecedor: true, comprimento: 450, secao: 13, saliencia: 20, ilustrativo: true },
  { id: 'cor_oculta_450', nome: 'Corrediça oculta 450 mm', unidade: 'par', custo: 55, familia: 'corredica', tipo: 'oculta', comprimento: 450, secao: 13, saliencia: 20, ilustrativo: true },
  { id: 'cor_oculta_amort_450', nome: 'Corrediça oculta com amortecedor 450 mm', unidade: 'par', custo: 65, familia: 'corredica', tipo: 'oculta', amortecedor: true, comprimento: 450, secao: 13, saliencia: 20, ilustrativo: true },
]);

/** O item do catálogo pelo id (busca no catálogo padrão embutido; não conhece o catálogo editado do projeto). */
export function ferragemMovelPorId(id: string): FerragemCatalogo | undefined {
  return FERRAGENS_MOVEIS.find((f) => f.id === id);
}

/** Pertence à família: campo `familia` quando tem; senão o prefixo do id (`pux_`, `dob_`, `cor_`). */
export function ferragemEhDaFamilia(item: FerragemCatalogo, familia: FamiliaFerragem): boolean {
  if (item.familia !== undefined) return item.familia === familia;
  return item.id.startsWith(PREFIXO_FERRAGEM[familia]);
}

/** Itens da família no catálogo, na ordem do catálogo. Sem duplicar quando o catálogo editado já embute os padrão. */
export function itensDaFamiliaFerragem(c: Catalogo, familia: FamiliaFerragem): FerragemCatalogo[] {
  return (Array.isArray(c.ferragens) ? c.ferragens : []).filter((it) => ferragemEhDaFamilia(it, familia));
}

/** Nome de tela do item; `id` desconhecido devolve o próprio id (a lista nunca fica sem rótulo). */
export function nomeDaFerragem(id: string): string {
  return ferragemMovelPorId(id)?.nome ?? id;
}

/** `true` quando a escolha é frente lisa: sem puxador no 3D e sem linha na lista de ferragens. */
export function puxadorEhNenhum(id: string): boolean {
  const tipo = ferragemMovelPorId(id)?.tipo;
  return id === 'pux_nenhum' || tipo === 'nenhum';
}

/**
 * Medidas da ferragem em uma linha (`160 mm · seção 10 mm · furos 128 mm · saliência 32 mm · com amortecedor`),
 * só com os campos que o item tem; `null` sem nenhum.
 */
export function resumoFerragem(item: Pick<FerragemCatalogo, 'comprimento' | 'secao' | 'furos' | 'saliencia' | 'amortecedor'>): string | null {
  const partes: string[] = [];
  if (item.comprimento !== undefined) partes.push(`${item.comprimento} mm`);
  if (item.secao !== undefined) partes.push(`seção ${item.secao} mm`);
  if (item.furos !== undefined) partes.push(`furos ${item.furos} mm`);
  if (item.saliencia !== undefined) partes.push(`saliência ${item.saliencia} mm`);
  if (item.amortecedor === true) partes.push('com amortecedor');
  return partes.length > 0 ? partes.join(' · ') : null;
}

/** Forma e medida do puxador para a geometria: o item do catálogo quando tem o campo; senão o padrão do tipo. */
export interface GeometriaPuxador {
  tipo: TipoPuxador;
  /** mm no sentido do puxador (barra: o comprimento; botão: o diâmetro). */
  comprimento: number;
  /** mm da seção visível (barra: diâmetro; cava/embutido: a altura da tira). */
  secao: number;
  /** mm que o puxador avança para fora da face da porta/gaveta. */
  saliencia: number;
}

const GEOMETRIA_POR_TIPO: Readonly<Record<TipoPuxador, GeometriaPuxador>> = {
  barra: { tipo: 'barra', comprimento: 160, secao: 10, saliencia: 32 },
  cava: { tipo: 'cava', comprimento: 156, secao: 22, saliencia: 26 },
  botao: { tipo: 'botao', comprimento: 30, secao: 30, saliencia: 28 },
  embutido: { tipo: 'embutido', comprimento: 120, secao: 42, saliencia: 4 },
  nenhum: { tipo: 'nenhum', comprimento: 0, secao: 0, saliencia: 0 },
};

const tipoDoId = (id: string): TipoPuxador => {
  for (const t of ['cava', 'botao', 'embutido', 'nenhum'] as const) if (id.includes(t)) return t;
  return 'barra';
};

/** Geometria do puxador escolhido: item do catálogo (campos `comprimento`/`secao`/`saliencia`) sobre o padrão do tipo. */
export function geometriaPuxador(id: string): GeometriaPuxador {
  const item = ferragemMovelPorId(id);
  const tipo = (item?.tipo ?? tipoDoId(id)) as TipoPuxador;
  const base = GEOMETRIA_POR_TIPO[tipo] ?? GEOMETRIA_POR_TIPO.barra;
  return {
    tipo,
    comprimento: item?.comprimento ?? base.comprimento,
    secao: item?.secao ?? base.secao,
    saliencia: item?.saliencia ?? base.saliencia,
  };
}

/*
 * ── escolha efetiva ──
 * A ordem é sempre: escolha da frente/espaço > padrão do móvel (`cx.ferragens`) > padrão embutido aqui.
 */

export interface EscolhaFerragensMoveis {
  puxador?: string;
  dobradica?: string;
  corredica?: string;
  puxadorSentido?: SentidoPuxador;
  puxadorDistancia?: number;
}

export interface FerragensDaPortaEfetivas {
  puxador: string;
  dobradica: string;
  sentido: SentidoPuxador;
  distancia: number;
}

export interface FerragensDaGavetaEfetivas {
  puxador: string;
  corredica: string;
  sentido: SentidoPuxador;
  distancia: number;
}

const primeiroDefinido = <T>(...valores: Array<T | undefined>): T | undefined => {
  for (const v of valores) if (v !== undefined) return v;
  return undefined;
};

const distanciaValida = (v: number | undefined): number | undefined =>
  v !== undefined && Number.isFinite(v) && v >= 0 && v <= PUXADOR_DISTANCIA_MAX ? v : undefined;

/** Sentido padrão: vertical na porta (barra junto à borda livre), horizontal na gaveta (barra centrada). */
export function ferragensDaPorta(escolha: EscolhaFerragensMoveis | undefined, padrao: FerragensPadraoCaixaria | undefined): FerragensDaPortaEfetivas {
  return {
    puxador: primeiroDefinido(escolha?.puxador, padrao?.puxadorPorta) ?? PUXADOR_PADRAO,
    dobradica: primeiroDefinido(escolha?.dobradica, padrao?.dobradica) ?? DOBRADICA_PADRAO,
    sentido: primeiroDefinido(escolha?.puxadorSentido, padrao?.puxadorSentidoPorta) ?? 'vertical',
    distancia: primeiroDefinido(distanciaValida(escolha?.puxadorDistancia), distanciaValida(padrao?.puxadorDistancia)) ?? PUXADOR_DISTANCIA_PADRAO,
  };
}

/** Gaveta: a corrediça escolhida vale para a caixa inteira; o puxador fica horizontal centrado por padrão. */
export function ferragensDaGaveta(escolha: EscolhaFerragensMoveis | undefined, padrao: FerragensPadraoCaixaria | undefined): FerragensDaGavetaEfetivas {
  return {
    puxador: primeiroDefinido(escolha?.puxador, padrao?.puxadorGaveta) ?? PUXADOR_PADRAO,
    corredica: primeiroDefinido(escolha?.corredica, padrao?.corredica) ?? CORREDICA_PADRAO,
    sentido: primeiroDefinido(escolha?.puxadorSentido, padrao?.puxadorSentidoGaveta) ?? 'horizontal',
    distancia: primeiroDefinido(distanciaValida(escolha?.puxadorDistancia), distanciaValida(padrao?.puxadorDistancia)) ?? PUXADOR_DISTANCIA_PADRAO,
  };
}

/**
 * Dobradiça do catálogo para o tipo calculado pela vizinhança (reta/curva/supercurva), mantendo o amortecedor
 * da escolha do usuário. Id fora do catálogo embutido passa sem troca (o usuário pode ter editado o catálogo).
 */
export function itemDobradicaEfetivo(tipo: 'reta' | 'curva' | 'supercurva', baseId: string): string {
  const base = ferragemMovelPorId(baseId);
  if (base === undefined) return baseId;
  const id = `${PREFIXO_FERRAGEM.dobradica}${tipo}${base.amortecedor === true ? '_amort' : ''}`;
  return ferragemMovelPorId(id) !== undefined ? id : baseId;
}

/*
 * ── validação (motivo de recusa em português; `null` quando vale) ──
 */

export function motivoIdFerragem(valor: unknown, rotulo: string): string | null {
  if (valor === undefined) return null;
  if (typeof valor !== 'string' || !ID_FERRAGEM_MOVEL.test(valor)) return `${rotulo} inválido`;
  return null;
}

export function motivoSentidoPuxador(valor: unknown): string | null {
  if (valor === undefined) return null;
  return SENTIDOS_PUXADOR.includes(valor as SentidoPuxador) ? null : 'sentido do puxador inválido';
}

export function motivoDistanciaPuxador(valor: unknown): string | null {
  if (valor === undefined) return null;
  return Number.isFinite(valor as number) && (valor as number) >= 0 && (valor as number) <= PUXADOR_DISTANCIA_MAX
    ? null
    : `distância do puxador de 0 a ${PUXADOR_DISTANCIA_MAX} mm`;
}

/*
 * ── miniatura (SVG gerado por código) ──
 * Um desenho simples e determinístico por tipo, em `64 × 48`, traçado com `currentColor` para a tela pintar do
 * jeito que quiser. `data-tipo` marca o desenho (a grade de escolha usa como chave).
 */

const SVG_ABRE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48" width="64" height="48" role="img" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"';
const RECT = (x: number, y: number, w: number, h: number, rx = 0): string => `<rect x="${x}" y="${y}" width="${w}" height="${h}"${rx > 0 ? ` rx="${rx}"` : ''}/>`;
const CIRC = (cx: number, cy: number, r: number): string => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;

/** Corpo do desenho por tipo; as marcações comuns (porta, amortecedor) são somadas por quem desenha. */
function tracoDoTipo(tipo: string, amortecedor: boolean): string {
  const partes: string[] = [];
  switch (tipo) {
    case 'barra':
      partes.push(RECT(10, 16, 44, 8, 4), RECT(14, 24, 4, 8), RECT(46, 24, 4, 8));
      break;
    case 'botao':
      partes.push(CIRC(32, 20, 10), RECT(30, 30, 4, 6), RECT(24, 36, 16, 4, 2));
      break;
    case 'cava':
      partes.push(RECT(8, 14, 48, 28, 2), RECT(16, 8, 32, 8, 3));
      break;
    case 'embutido':
      partes.push(RECT(8, 10, 48, 28, 2), RECT(18, 20, 28, 10, 5));
      break;
    case 'nenhum':
      partes.push(RECT(8, 8, 48, 32, 2), '<path d="M16 34 L48 14" stroke-dasharray="5 4"/>');
      break;
    case 'reta':
    case 'curva':
    case 'supercurva': {
      const salto = tipo === 'reta' ? 0 : tipo === 'curva' ? 5 : 10;
      partes.push(RECT(8, 22, 14, 12), CIRC(44, 28 - salto, 9), `<path d="M22 ${28} L30 ${28 - salto} L35 ${28 - salto}"/>`);
      break;
    }
    case 'telescopica':
      partes.push(RECT(6, 18, 52, 12), RECT(12, 21, 40, 6), RECT(20, 23, 24, 2));
      break;
    case 'oculta':
      partes.push(RECT(8, 24, 48, 6, 3), CIRC(16, 20, 4), CIRC(48, 20, 4), RECT(30, 14, 8, 6));
      break;
    default:
      partes.push(RECT(10, 18, 44, 12, 4));
      break;
  }
  if (amortecedor) partes.push(CIRC(54, 10, 5), '<path d="M51 10 L57 10" stroke-dasharray="2 2"/>');
  return partes.join('');
}

/**
 * Miniatura SVG do item (string única, determinística): `<svg … data-tipo="barra">traços</svg>`.
 * Tipo ausente cai no desenho por prefixo do id (`pux_`, `dob_`, `cor_`); item sem nada vira o traço genérico.
 */
export function miniaturaFerragem(item: FerragemCatalogo): string {
  const tipo = item.tipo
    ?? (item.id.startsWith('dob_') ? 'reta'
      : item.id.startsWith('cor_') ? 'telescopica'
        : item.id.startsWith('pux_') ? tipoDoId(item.id)
          : item.id.startsWith('pe') ? 'barra'
            : '');
  return `${SVG_ABRE} data-familia="${item.familia ?? 'ferragem'}" data-tipo="${tipo}">${tracoDoTipo(tipo, item.amortecedor === true)}</svg>`;
}
