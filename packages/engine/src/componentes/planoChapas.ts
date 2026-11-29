import { chapaPorId, isComponent, type Catalogo, type Chapa, type Project } from '@hestia/model';
import { listaDePecas, type LinhaLista } from './listaPecas.ts';
import { numeroSemZeros } from './listaPecasNumero.ts';
import { resolverComponente } from './instancia.ts';
import {
  pecasParaCorte,
  planoDeCorte,
  type ChapaParaCorte,
  type DivisaoDeCorte,
  type OrdemDeCorte,
  type PecaParaCorte,
  type PlanoCorte,
  type VarianteCorte,
} from './planoCorte.ts';

/*
 * Plano de chapa (etapa E12): a lista de corte de um móvel ou do projeto inteiro vira, por tipo de chapa, um plano de
 * corte com tamanho, refilo, serra (kerf) e veio configuráveis. Puro e determinístico: a mesma lista e a mesma
 * configuração dão sempre o mesmo plano. O algoritmo é a guilhotina de `planoCorte.ts` (melhor lado curto) rodada em 16
 * variantes (4 ordens de entrada × 4 jeitos de dividir a sobra); vence a variante com menos chapas e, no empate, a que
 * deixa a última chapa menos usada (sobra mais aproveitável). A primeira variante é o método original, que ganha o
 * empate final. Medidas em milímetros; áreas de resumo em m2.
 */

/** Espessura de serra padrão (mm). */
export const KERF_PADRAO_MM = 4;

/** Tamanhos de chapa comuns, para o botão de atalho da interface. */
export interface PresetChapa {
  id: string;
  /** Texto do atalho (medida em mm). */
  nome: string;
  largura: number;
  altura: number;
}

export const PRESETS_CHAPA: readonly PresetChapa[] = [
  { id: 'mdf', nome: 'MDF 2750 × 1850', largura: 2750, altura: 1850 },
  { id: 'compensado', nome: 'Compensado 2440 × 1220', largura: 2440, altura: 1220 },
];

/** O que o usuário pode mudar por chapa; campo ausente = valor da chapa do catálogo (kerf: o padrão). */
export interface AjusteChapa {
  largura?: number;
  altura?: number;
  refilo?: number;
  kerf?: number;
  veio?: boolean;
}

export type ErroConfigChapa = 'tamanho' | 'refilo' | 'serra';

/** Configuração de corte de uma chapa do catálogo com os ajustes aplicados. */
export function configDaChapa(chapa: Chapa, ajuste: AjusteChapa = {}, kerfPadrao: number = KERF_PADRAO_MM): ChapaParaCorte {
  return {
    largura: ajuste.largura ?? chapa.largura,
    altura: ajuste.altura ?? chapa.altura,
    refilo: ajuste.refilo ?? chapa.refilo,
    veio: ajuste.veio ?? chapa.veio,
    kerf: ajuste.kerf ?? kerfPadrao,
  };
}

function positivo(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/** `null` quando a configuração serve para cortar; senão o campo que está errado. */
export function erroDaConfig(config: ChapaParaCorte): ErroConfigChapa | null {
  if (!positivo(config.largura) || !positivo(config.altura)) return 'tamanho';
  if (!Number.isFinite(config.refilo) || config.refilo < 0) return 'refilo';
  if (2 * config.refilo >= Math.min(config.largura, config.altura)) return 'refilo';
  if (!Number.isFinite(config.kerf) || config.kerf < 0) return 'serra';
  return null;
}

const ORDENS: readonly OrdemDeCorte[] = ['area', 'comprimento', 'largura', 'perimetro'];
const DIVISOES: readonly DivisaoDeCorte[] = ['direita', 'acima', 'curta', 'longa'];

/** As 16 variantes, a original (`area` + `direita`) primeiro. */
export const VARIANTES_DE_CORTE: readonly VarianteCorte[] = ORDENS.flatMap((ordem) => DIVISOES.map((divisao) => ({ ordem, divisao })));

const TOL_AREA = 1e-6;

function areaDaUltima(plano: PlanoCorte): number {
  const ultima = plano.chapas[plano.chapas.length - 1];
  return ultima === undefined ? 0 : ultima.areaUsada;
}

/** `true` quando `a` é estritamente melhor que `b`: menos chapas, depois última chapa menos usada. */
function planoMelhor(a: PlanoCorte, b: PlanoCorte): boolean {
  if (a.chapas.length !== b.chapas.length) return a.chapas.length < b.chapas.length;
  const ua = areaDaUltima(a);
  const ub = areaDaUltima(b);
  if (Math.abs(ua - ub) > TOL_AREA) return ua < ub;
  return false;
}

/** Melhor plano entre as 16 variantes da guilhotina; as peças que não cabem são as mesmas em todas. */
export function melhorPlanoDeCorte(pecas: readonly PecaParaCorte[], chapa: ChapaParaCorte): PlanoCorte {
  let melhor: PlanoCorte | null = null;
  for (const variante of VARIANTES_DE_CORTE) {
    const plano = planoDeCorte(pecas, chapa, variante);
    if (melhor === null || planoMelhor(plano, melhor)) melhor = plano;
  }
  return melhor ?? planoDeCorte(pecas, chapa);
}

/** Plano de um tipo de chapa do catálogo. */
export interface PlanoDaChapa {
  chapaId: string;
  nome: string;
  material: string;
  espessura: number;
  config: ChapaParaCorte;
  /** `null` quando a configuração é válida. Com erro, `plano` fica vazio e todas as peças em `naoCouberam`. */
  erro: ErroConfigChapa | null;
  /** Uma entrada por unidade (`<nome> #<k>`), na ordem das linhas; os índices de `plano` apontam para cá. */
  pecas: PecaParaCorte[];
  plano: PlanoCorte;
  /** `areaPecas / (n × largura × altura)`, contando o refilo como perda. */
  aproveitamentoBruto: number;
}

export interface PlanoDeChapas {
  porChapa: PlanoDaChapa[];
  totalChapas: number;
  /** Peças (unidades) colocadas e peças que não couberam, somadas de todas as chapas. */
  pecasColocadas: number;
  pecasForaDoPlano: number;
  /** m2 de peças colocadas e m2 de área útil das chapas usadas. */
  areaPecasM2: number;
  areaChapasM2: number;
  /** Aproveitamento geral sobre a área útil (0..1); 0 sem chapa. */
  aproveitamento: number;
  /** Linhas sem chapa do catálogo (só material, ou id que o catálogo não tem): não entram no plano. */
  semChapa: LinhaLista[];
}

function planoVazio(quantas: number): PlanoCorte {
  return { chapas: [], naoCouberam: Array.from({ length: quantas }, (_, i) => i), areaPecas: 0, areaChapas: 0, aproveitamento: 0 };
}

/**
 * Plano de chapa de uma lista de corte. Uma entrada por chapa do catálogo usada, na ordem do catálogo. `ajustes` é por
 * id de chapa. Linhas sem chapa do catálogo vão para `semChapa`.
 */
export function planoDeChapas(
  linhas: readonly LinhaLista[],
  catalogo: Catalogo,
  ajustes: Readonly<Record<string, AjusteChapa>> = {},
  kerfPadrao: number = KERF_PADRAO_MM,
): PlanoDeChapas {
  const porId = new Map<string, LinhaLista[]>();
  const semChapa: LinhaLista[] = [];
  for (const linha of linhas) {
    if (linha.chapa === null || chapaPorId(catalogo, linha.chapa) === undefined) {
      semChapa.push(linha);
      continue;
    }
    const lista = porId.get(linha.chapa);
    if (lista === undefined) porId.set(linha.chapa, [linha]);
    else lista.push(linha);
  }

  const porChapa: PlanoDaChapa[] = [];
  for (const entrada of catalogo.chapas) {
    const doPlano = porId.get(entrada.id);
    if (doPlano === undefined) continue;
    const chapa = chapaPorId(catalogo, entrada.id) ?? entrada;
    const config = configDaChapa(chapa, ajustes[chapa.id], kerfPadrao);
    const erro = erroDaConfig(config);
    const pecas = pecasParaCorte(doPlano);
    const plano = erro === null ? melhorPlanoDeCorte(pecas, config) : planoVazio(pecas.length);
    const areaBruta = plano.chapas.length * config.largura * config.altura;
    porChapa.push({
      chapaId: chapa.id,
      nome: chapa.nome,
      material: chapa.material,
      espessura: chapa.espessura,
      config,
      erro,
      pecas,
      plano,
      aproveitamentoBruto: areaBruta > 0 ? plano.areaPecas / areaBruta : 0,
    });
  }

  let totalChapas = 0;
  let pecasColocadas = 0;
  let pecasForaDoPlano = 0;
  let areaPecas = 0;
  let areaChapas = 0;
  for (const item of porChapa) {
    totalChapas += item.plano.chapas.length;
    for (const cortada of item.plano.chapas) pecasColocadas += cortada.posicoes.length;
    pecasForaDoPlano += item.plano.naoCouberam.length;
    areaPecas += item.plano.areaPecas;
    areaChapas += item.plano.areaChapas;
  }
  return {
    porChapa,
    totalChapas,
    pecasColocadas,
    pecasForaDoPlano,
    areaPecasM2: areaPecas / 1e6,
    areaChapasM2: areaChapas / 1e6,
    aproveitamento: areaChapas > 0 ? areaPecas / areaChapas : 0,
    semChapa,
  };
}

/* ---------------------------------------------------------------- lista por móvel */

/** Multiplica as quantidades (e repete os ids) de uma lista: `n` unidades do mesmo móvel. */
export function multiplicarLinhas(linhas: readonly LinhaLista[], n: number): LinhaLista[] {
  const vezes = Math.max(0, Math.floor(n));
  if (vezes === 0) return [];
  return linhas.map((linha) => ({
    ...linha,
    nomes: [...linha.nomes],
    fita: { ...linha.fita },
    quantidade: linha.quantidade * vezes,
    ids: Array.from({ length: vezes }, () => linha.ids).flat(),
  }));
}

/**
 * Lista de corte de UMA unidade de um móvel colocado no projeto (o componente `id`), sem as laterais compartilhadas.
 * Componente inexistente, que não é móvel ou que não resolve: lista vazia.
 */
export function listaDoComponente(p: Project, id: string): LinhaLista[] {
  const elemento = p.elements[id];
  if (elemento === undefined || !isComponent(elemento)) return [];
  const resolucao = resolverComponente(p, elemento);
  if (resolucao.erros.length > 0) return [];
  return listaDePecas(resolucao.pecas);
}

/* ---------------------------------------------------------------- exportação */

function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

/** Textos fixos do CSV da lista de corte (cabeçalho e palavras do veio), para a interface traduzir. */
export interface RotulosListaCorte {
  cabecalho: readonly string[];
  veio: Readonly<Record<'comprimento' | 'largura' | 'livre', string>>;
}

export const ROTULOS_LISTA_CORTE_PT: RotulosListaCorte = {
  cabecalho: ['Chapa', 'Material', 'Qtd', 'Peça', 'Comprimento', 'Largura', 'Espessura', 'Veio', 'Fita C1', 'Fita C2', 'Fita L1', 'Fita L2'],
  veio: { comprimento: 'comprimento', largura: 'largura', livre: 'livre' },
};

/**
 * CSV da lista de corte para a oficina: separador `;`, decimal com vírgula. Uma linha por grupo de peças iguais,
 * ordenado como a lista (chapa, espessura, comprimento, largura). Colunas: chapa (nome no catálogo ou id), material, qtd,
 * peça, comprimento, largura, espessura, veio, fita C1, C2, L1, L2. Sem nada de usinagem (essa fica no CSV da lista de peças).
 */
export function listaCorteCsv(
  linhas: readonly LinhaLista[],
  catalogo: Catalogo,
  rotulos: RotulosListaCorte = ROTULOS_LISTA_CORTE_PT,
): string {
  const corpo = linhas.map((l) => {
    const chapa = l.chapa === null ? undefined : chapaPorId(catalogo, l.chapa);
    const campos = [
      chapa?.nome ?? l.chapa ?? '',
      chapa?.material ?? l.material ?? '',
      String(l.quantidade),
      l.nomes.join(' / '),
      numeroSemZeros(l.comprimento, 3),
      numeroSemZeros(l.largura, 3),
      numeroSemZeros(l.espessura, 3),
      l.veio === null ? '' : rotulos.veio[l.veio],
      l.fita.c1 ?? '',
      l.fita.c2 ?? '',
      l.fita.l1 ?? '',
      l.fita.l2 ?? '',
    ];
    return campos.map(campoCsv).join(';');
  });
  return [rotulos.cabecalho.map(campoCsv).join(';'), ...corpo].join('\n');
}

export const CABECALHO_PLANO_CSV_PT: readonly string[] = ['Chapa', 'Nº da chapa', 'Peça', 'X', 'Y', 'Comprimento', 'Largura', 'Girada'];

/**
 * CSV do plano: uma linha por peça colocada (`Chapa;Nº da chapa;Peça;X;Y;Comprimento;Largura;Girada`). X e Y são o canto
 * superior esquerdo da peça na chapa vista de cima (mm, origem no canto superior esquerdo da chapa bruta); comprimento e
 * largura são os lados ao longo de X e de Y. `Girada` = `1` ou `0`. Peças que não couberam vão ao fim com o número de chapa vazio.
 */
export function planoChapasCsv(plano: PlanoDeChapas, cabecalho: readonly string[] = CABECALHO_PLANO_CSV_PT): string {
  const linhas: string[] = [cabecalho.map(campoCsv).join(';')];
  for (const item of plano.porChapa) {
    item.plano.chapas.forEach((cortada, indice) => {
      for (const posicao of cortada.posicoes) {
        const peca = item.pecas[posicao.peca];
        linhas.push([
          item.nome,
          String(indice + 1),
          peca?.id ?? '',
          numeroSemZeros(posicao.x, 3),
          numeroSemZeros(item.config.altura - posicao.y - posicao.h, 3),
          numeroSemZeros(posicao.w, 3),
          numeroSemZeros(posicao.h, 3),
          posicao.girada ? '1' : '0',
        ].map(campoCsv).join(';'));
      }
    });
    for (const indice of item.plano.naoCouberam) {
      const peca = item.pecas[indice];
      linhas.push([item.nome, '', peca?.id ?? '', '', '', numeroSemZeros(peca?.comprimento ?? 0, 3), numeroSemZeros(peca?.largura ?? 0, 3), ''].map(campoCsv).join(';'));
    }
  }
  return linhas.join('\n');
}

/** Textos do SVG (traduzidos pela interface). */
export interface RotulosSvgChapa {
  /** `{n}` → número da chapa, `{nome}` → nome da chapa. Ex.: "{nome} — chapa {n}". */
  titulo: string;
  /** `{aprov}` → aproveitamento, `{pecas}` → peças na chapa. */
  rodape: string;
}

export const ROTULOS_SVG_CHAPA_PT: RotulosSvgChapa = {
  titulo: '{nome} — chapa {n}',
  rodape: 'Aproveitamento {aprov} · {pecas} peça(s)',
};

function escaparXml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function preencher(modelo: string, valores: Record<string, string>): string {
  return modelo.replace(/\{(\w+)\}/g, (inteiro, chave: string) => valores[chave] ?? inteiro);
}

function numeroSvg(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

function porCento(fracao: number): string {
  return `${(Math.round(fracao * 1000) / 10).toString().replace('.', ',')}%`;
}

const FAIXA_TITULO = 90;
const FAIXA_RODAPE = 70;

/** Corpo do `<svg>` de uma chapa (grupo `<g>`), deslocado em `dy` e já com título e rodapé. Devolve também a altura total. */
function corpoDaChapa(
  item: PlanoDaChapa,
  indice: number,
  rotulos: RotulosSvgChapa,
  dy: number,
): { corpo: string; altura: number } {
  const { largura, altura } = item.config;
  const cortada = item.plano.chapas[indice]!;
  const areaUtil = (largura - 2 * item.config.refilo) * (altura - 2 * item.config.refilo);
  const aproveitamento = areaUtil > 0 ? cortada.areaUsada / areaUtil : 0;
  const titulo = preencher(rotulos.titulo, { n: String(indice + 1), nome: item.nome });
  const rodape = preencher(rotulos.rodape, { aprov: porCento(aproveitamento), pecas: String(cortada.posicoes.length) });
  const partes: string[] = [];
  partes.push(`<g transform="translate(0 ${numeroSvg(dy)})">`);
  partes.push(`<text x="0" y="${FAIXA_TITULO - 30}" font-size="52" font-family="sans-serif" font-weight="700" fill="#111">${escaparXml(titulo)}</text>`);
  partes.push(`<g transform="translate(0 ${FAIXA_TITULO})">`);
  partes.push(`<rect x="0" y="0" width="${numeroSvg(largura)}" height="${numeroSvg(altura)}" fill="#f4efe6" stroke="#444" stroke-width="3"/>`);
  partes.push(`<rect x="${numeroSvg(item.config.refilo)}" y="${numeroSvg(item.config.refilo)}" width="${numeroSvg(largura - 2 * item.config.refilo)}" height="${numeroSvg(altura - 2 * item.config.refilo)}" fill="none" stroke="#999" stroke-width="2" stroke-dasharray="14 10"/>`);
  for (const posicao of cortada.posicoes) {
    const peca = item.pecas[posicao.peca];
    const x = posicao.x;
    const y = altura - posicao.y - posicao.h;
    const nome = peca?.id ?? String(posicao.peca + 1);
    const medida = `${numeroSvg(peca?.comprimento ?? posicao.w)} × ${numeroSvg(peca?.largura ?? posicao.h)}`;
    partes.push(`<g><title>${escaparXml(`${nome} — ${medida} mm`)}</title>`);
    partes.push(`<rect x="${numeroSvg(x)}" y="${numeroSvg(y)}" width="${numeroSvg(posicao.w)}" height="${numeroSvg(posicao.h)}" fill="#cfe3d4" stroke="#2f5d3a" stroke-width="2"/>`);
    partes.push(...rotuloDaPeca(nome, medida, posicao.girada, x, y, posicao.w, posicao.h));
    partes.push('</g>');
  }
  partes.push('</g>');
  partes.push(`<text x="0" y="${FAIXA_TITULO + altura + 50}" font-size="38" font-family="sans-serif" fill="#333">${escaparXml(rodape)}</text>`);
  partes.push('</g>');
  return { corpo: partes.join(''), altura: FAIXA_TITULO + altura + FAIXA_RODAPE };
}

/** Tamanho de fonte (mm no desenho) que cabe na peça, entre 14 e 44. */
export function tamanhoDaFonte(w: number, h: number): number {
  return Math.max(14, Math.min(44, Math.floor(Math.min(w, h) / 4)));
}

/** Corta o texto com reticências para caber em `largura` mm com a fonte dada (cerca de 0,55 × fonte por letra). */
export function textoQueCabe(texto: string, largura: number, fonte: number): string {
  const maximo = Math.floor(largura / (fonte * 0.55));
  if (maximo < 3) return '';
  return texto.length <= maximo ? texto : `${texto.slice(0, maximo - 1)}…`;
}

function rotuloDaPeca(nome: string, medida: string, girada: boolean, x: number, y: number, w: number, h: number): string[] {
  const fonte = tamanhoDaFonte(w, h);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const saida: string[] = [];
  const linhaNome = textoQueCabe(nome, w - 8, fonte);
  const linhaMedida = textoQueCabe(`${medida}${girada ? ' ↻' : ''}`, w - 8, fonte);
  const duas = linhaNome !== '' && linhaMedida !== '' && h >= fonte * 2.6;
  if (duas) {
    saida.push(`<text x="${numeroSvg(cx)}" y="${numeroSvg(cy - fonte * 0.15)}" font-size="${fonte}" font-family="sans-serif" text-anchor="middle" fill="#111">${escaparXml(linhaNome)}</text>`);
    saida.push(`<text x="${numeroSvg(cx)}" y="${numeroSvg(cy + fonte * 1.05)}" font-size="${fonte}" font-family="sans-serif" text-anchor="middle" fill="#333">${escaparXml(linhaMedida)}</text>`);
  } else if (linhaNome !== '' && h >= fonte * 1.4) {
    saida.push(`<text x="${numeroSvg(cx)}" y="${numeroSvg(cy + fonte * 0.35)}" font-size="${fonte}" font-family="sans-serif" text-anchor="middle" fill="#111">${escaparXml(linhaNome)}</text>`);
  }
  return saida;
}

function cabecalhoSvg(largura: number, altura: number, corpo: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${numeroSvg(largura)} ${numeroSvg(altura)}" width="${numeroSvg(largura)}mm" height="${numeroSvg(altura)}mm">${corpo}</svg>`;
}

/** Uma chapa cortada em SVG (mm, Y para baixo), com título, peças rotuladas (nome e medida) e rodapé. Índice fora do plano: `''`. */
export function svgDaChapa(item: PlanoDaChapa, indice: number, rotulos: RotulosSvgChapa = ROTULOS_SVG_CHAPA_PT): string {
  if (item.plano.chapas[indice] === undefined) return '';
  const { corpo, altura } = corpoDaChapa(item, indice, rotulos, 0);
  return cabecalhoSvg(item.config.largura, altura, corpo);
}

/** Uma entrada por chapa cortada do plano inteiro, com o nome sugerido (sem extensão) e o SVG. */
export interface SvgNomeado {
  nome: string;
  svg: string;
}

function sanear(texto: string): string {
  const limpo = texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return limpo === '' ? 'chapa' : limpo;
}

/** Um SVG por chapa cortada; nomes `<chapaId>-<n>` com `n` de dois dígitos. */
export function svgsDoPlano(plano: PlanoDeChapas, rotulos: RotulosSvgChapa = ROTULOS_SVG_CHAPA_PT): SvgNomeado[] {
  const saida: SvgNomeado[] = [];
  for (const item of plano.porChapa) {
    item.plano.chapas.forEach((_, indice) => {
      saida.push({ nome: `${sanear(item.chapaId)}-${String(indice + 1).padStart(2, '0')}`, svg: svgDaChapa(item, indice, rotulos) });
    });
  }
  return saida;
}

/** Todas as chapas do plano empilhadas num único SVG, na ordem do plano, com 100 mm entre elas. Sem chapa: `''`. */
export function svgDoPlanoCompleto(plano: PlanoDeChapas, rotulos: RotulosSvgChapa = ROTULOS_SVG_CHAPA_PT): string {
  const partes: string[] = [];
  let dy = 0;
  let larguraMax = 0;
  for (const item of plano.porChapa) {
    for (let indice = 0; indice < item.plano.chapas.length; indice++) {
      const { corpo, altura } = corpoDaChapa(item, indice, rotulos, dy);
      partes.push(corpo);
      dy += altura + 100;
      larguraMax = Math.max(larguraMax, item.config.largura);
    }
  }
  if (partes.length === 0) return '';
  return cabecalhoSvg(larguraMax, dy - 100, partes.join(''));
}
