/* eslint-disable max-lines -- etiquetas MEP com colisão contra obstáculos, traços e chamadas no mesmo módulo. */
import { familiaDaBiblioteca, notaDe, varianteDeAlturaLegenda, type Component, type EtiquetasMep, type Familia, type Lang, type Project } from '@hestia/model';
import { hInstDoCentro, valorDaFamilia, type NoSemPeca } from '@hestia/engine';
import { pointInPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { fmtNumLang } from '../i18n.ts';
import type { LabelOp, StrokeOp } from './types.ts';
import { caixasSobrepostas, desviarRotulo, mmNoModelo, type CaixaRotulo } from './roofsRotulos.ts';

/*
 * Etiquetas MEP na planta (ficha F8). Texto e posição puros: o desenho (planTubo, planComponents) só junta as peças. Cada
 * etiqueta usa `papel` (mm de papel), então o tamanho acompanha a escala como as cotas e os rótulos de ambiente.
 */

/** Campo de origem de uma etiqueta de ponto elétrico (usado para fundir potência e altura do mesmo ponto). */
export type CampoEtiquetaMep = 'circuito' | 'potencia' | 'altura' | 'letraComando' | 'quadro';

/** Posicionamento próprio de uma etiqueta de ponto (polígono do ambiente e passos locais em mm de papel). */
export interface PosicionamentoEtiqueta {
  poligono?: Polygon;
  passos?: readonly (readonly [number, number])[];
  /** Ocupado só para esta etiqueta (paredes e tubos, no caso das etiquetas de tubo). */
  obstaculos?: readonly CaixaRotulo[];
  /** O texto não fica sobre linha de chamada, e a chamada dele não atravessa outro texto. */
  semCruzar?: boolean;
}

/** Uma etiqueta candidata: a de maior prioridade fica; a que colide com uma já aceita some (ordem estável). */
export interface EtiquetaMep {
  label: LabelOp;
  prioridade: number;
  /** Ponto elétrico de origem (permite posicionar a etiqueta do lado do ambiente). */
  componenteId?: string;
  campo?: CampoEtiquetaMep;
  /** Restrições calculadas pelo compositor da planta; ausentes nas demais etiquetas. */
  posicionamento?: PosicionamentoEtiqueta;
}

/** Prioridades: conexão faltante > quadro > circuito > tubo > conexão. Empate mantém a ordem de criação. */
export const PRIORIDADE_ETIQUETA = { faltante: 5, quadro: 4, circuito: 3, tubo: 2, conexao: 1, potencia: 3, letraComando: 3, altura: 2 } as const;

/** Altura do texto de etiqueta em mm de papel, e folga entre a etiqueta e a linha (mm de papel). */
export const FONTE_ETIQUETA_MM = 2.5;
export const FOLGA_ETIQUETA_MM = 1.5;
const FOLGA_DO_TRECHO_MM = 0.7;

/** Vermelho da etiqueta de conexão faltante (a peça que a série não vende). */
export const COR_ETIQUETA_FALTANTE = '#c62828';

const com1 = (n: number): string => n.toFixed(1).replace('.', ','); // units-ok: texto de etiqueta (declividade em %)
const com2 = (n: number): string => n.toFixed(2).replace('.', ','); // units-ok: texto de etiqueta (cota em m)

/** Dados de um tubo para o texto: DN, z do eixo (início e fim), e o nome do sistema, se houver. */
export interface DadosEtiquetaTubo {
  dn?: number;
  zInicio: number;
  zFim: number;
  /** Tubo vertical (prumada): sem declividade; a cota vira 'sobe/desce a z'. */
  vertical: boolean;
  /** Inclinação do tubo (|Δz| / comprimento), 0 se horizontal. */
  declividade: number;
  sistema?: string;
}

/** Texto do tubo conforme as categorias ligadas; vazio = nada a escrever. */
export function textoEtiquetaTubo(d: DadosEtiquetaTubo, e: EtiquetasMep): string {
  const partes: string[] = [];
  if (e.tuboDn && typeof d.dn === 'number' && Number.isFinite(d.dn)) partes.push(`DN ${Math.round(d.dn)}`);
  if (e.tuboCota) {
    if (d.vertical) partes.push(`${d.zFim > d.zInicio ? 'sobe' : 'desce'} a z ${com2(d.zFim)} m`);
    else partes.push(`z ${com2((d.zInicio + d.zFim) / 2)} m`);
  }
  if (e.tuboDeclividade && !d.vertical && d.declividade > 1e-4) partes.push(`${com1(d.declividade * 100)}%`);
  if (e.tuboSistema && d.sistema) partes.push(d.sistema);
  return partes.join('  ');
}

/**
 * Etiqueta (opcional) de conexão faltante na planta (ficha catálogo): no ponto do encontro, em vermelho, com o nome da peça que
 * a série não vende. O texto é o nome de catálogo (dado), não uma frase de interface.
 */
export function etiquetaConexaoFaltante(no: NoSemPeca, escala: number): EtiquetaMep {
  return {
    label: {
      at: { x: no.posicao[0], y: no.posicao[1] },
      text: `! ${no.nomePeca}`,
      color: COR_ETIQUETA_FALTANTE,
      tone: 'soft',
      center: true,
      papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: 0, uy: -1 } },
    },
    prioridade: PRIORIDADE_ETIQUETA.faltante,
  };
}

/** Ângulo do texto em graus, normalizado para (-90, 90]: o texto fica sempre para cima, em qualquer rotação. */
export function anguloLegivel(dxModelo: number, dyModelo: number): number {
  let ang = (Math.atan2(dyModelo, dxModelo) * 180) / Math.PI;
  // Folga de arredondamento: um trecho vertical com desvio ínfimo em x não pode virar o texto de cabeça para baixo.
  if (ang > 90 + 1e-6) ang -= 180;
  if (ang <= -90 + 1e-6) ang += 180;
  return ang;
}

/** Altura de instalação efetiva (mm) do componente: instância → tipo → parâmetro padrão da família (o mesmo caminho da legenda). */
function hInstDoComponente(c: Component, familia: Familia): number | undefined {
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  const bruto = c.values?.hInst ?? tipo?.valores?.hInst ?? familia.parametros.find((q) => q.id === 'hInst')?.padrao;
  return typeof bruto === 'number' && Number.isFinite(bruto) ? bruto : undefined;
}

/** Separador decimal do idioma (mesma regra das demais anotações do programa: inglês usa ponto; os demais, vírgula). */
export const separadorDecimalDoIdioma = (lang: Lang): ',' | '.' => (lang === 'en' ? '.' : ',');

/** Texto da altura instalada em metros, com duas casas e o separador decimal do idioma. */
export function textoEtiquetaAltura(hInstMm: number, lang: Lang): string {
  return `h=${fmtNumLang(hInstMm / 1000, 2, separadorDecimalDoIdioma(lang))}`;
}

/**
 * Alturas padrão (mm) da variante baixa/média/alta do símbolo, lidas das notas editáveis do projeto. A nota é a cota do
 * CENTRO do ponto (M51), enquanto a família guarda `hInst` na base: o padrão instalado é a nota menos meia altura `A/2`.
 * O valor da nota também é aceito como padrão de instalações antigas (e dos testes) que guardam `hInst` igual à nota.
 */
function alturasPadraoDaVariante(p: Project, c: Component, familia: Familia, hInst: number): [number, number] | undefined {
  const variante = varianteDeAlturaLegenda(c.familyId, hInst);
  if (!variante) return undefined;
  const tipoId = c.typeId ?? familia.tipoPadrao;
  const nota =
    c.familyId === 'fam_tomada_especifica' && tipoId === 'ar_condicionado'
      ? notaDe(p, 'altura.tomadaArCondicionado')
      : notaDe(p, variante === 'baixa' ? 'altura.tomadaBaixa' : variante === 'media' ? 'altura.tomadaMedia' : 'altura.tomadaAlta');
  if (!Number.isFinite(nota)) return undefined;
  const A = valorDaFamilia(familia, c.typeId, 'A', 80);
  return [nota, hInstDoCentro(nota, A)];
}

/** Cache da decisão de altura por instância: mover ou inserir outro ponto reaproveita a decisão dos demais. */
const CACHE_ALTURA = new WeakMap<Component, { notas: unknown; familia: Familia; lang: Lang; texto: string | null }>();
const estatisticasAltura = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: decisões de etiqueta de altura calculadas e reaproveitadas do cache. */
export function estatisticasEtiquetasAltura(): { calculos: number; acertos: number } {
  return { ...estatisticasAltura };
}

export function zerarEstatisticasEtiquetasAltura(): void {
  estatisticasAltura.calculos = 0;
  estatisticasAltura.acertos = 0;
}

function textoDaAltura(e: Component, familia: Familia, p: Project, lang: Lang): string | null {
  const guardado = CACHE_ALTURA.get(e);
  if (guardado && guardado.notas === p.notasProjeto && guardado.familia === familia && guardado.lang === lang) {
    estatisticasAltura.acertos += 1;
    return guardado.texto;
  }
  estatisticasAltura.calculos += 1;
  const hInst = hInstDoComponente(e, familia);
  let texto: string | null = null;
  if (hInst !== undefined) {
    const padroes = alturasPadraoDaVariante(p, e, familia, hInst);
    if (padroes && padroes.every((v) => Number.isFinite(v)) && padroes.every((v) => Math.abs(hInst - v) > 1e-6)) {
      texto = textoEtiquetaAltura(hInst, lang);
    }
  }
  CACHE_ALTURA.set(e, { notas: p.notasProjeto, familia, lang, texto });
  return texto;
}

/**
 * Etiquetas de altura dos pontos de parede do nível: só nas tomadas cuja altura instalada difere da altura padrão da
 * variante do símbolo (baixa, média ou alta). Ponto oculto não etiqueta; o texto usa mm de papel e a colisão das demais.
 */
export function etiquetasDeAltura(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined, escala: number, lang: Lang): EtiquetaMep[] {
  const out: EtiquetaMep[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || e.levelId !== levelId || hidden?.has(e.id) || !/^fam_tomada/.test(e.familyId)) continue;
    const familia = p.componentFamilies?.[e.familyId] ?? familiaDaBiblioteca(e.familyId);
    if (!familia || familia.hospedagem !== 'parede') continue;
    const texto = textoDaAltura(e, familia, p, lang);
    if (texto === null) continue;
    const label: LabelOp = {
      at: { x: e.x, y: e.y },
      text: texto,
      tone: 'soft',
      center: true,
      papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: -0.7, uy: 0.7 } },
    };
    out.push({ label, prioridade: PRIORIDADE_ETIQUETA.altura, componenteId: e.id, campo: 'altura' });
  }
  return out;
}

/** Junta potência e altura de um mesmo ponto numa linha só ("100 VA · h=1,20") quando as duas existirem. */
export function mesclarEtiquetasMep(itens: readonly EtiquetaMep[]): EtiquetaMep[] {
  const alturaPorPonto = new Map<string, EtiquetaMep>();
  const potenciaPorPonto = new Map<string, EtiquetaMep>();
  for (const it of itens) {
    if (!it.componenteId) continue;
    if (it.campo === 'altura' && !alturaPorPonto.has(it.componenteId)) alturaPorPonto.set(it.componenteId, it);
    if (it.campo === 'potencia' && !potenciaPorPonto.has(it.componenteId)) potenciaPorPonto.set(it.componenteId, it);
  }
  if (alturaPorPonto.size === 0 || potenciaPorPonto.size === 0) return [...itens];
  const out: EtiquetaMep[] = [];
  for (const it of itens) {
    const id = it.componenteId;
    if (it.campo === 'altura' && id && potenciaPorPonto.has(id)) continue;
    if (it.campo === 'potencia' && id && alturaPorPonto.has(id)) {
      const alt = alturaPorPonto.get(id)!;
      const label: LabelOp = { ...it.label, text: `${it.label.text} · ${alt.label.text}` };
      out.push({ ...it, label });
      continue;
    }
    out.push(it);
  }
  return out;
}

/**
 * Âncora de uma etiqueta de tubo: no meio do trecho, deslocada perpendicular ao eixo pelo raio do tubo mais a folga, para não
 * cobrir a linha. Prumada (`b` ausente): ao lado do círculo, à direita. `raioM` e coordenadas em metros do modelo.
 */
export function ancoraEtiquetaTubo(a: Vec2, b: Vec2 | undefined, raioM: number, escala: number): Pick<LabelOp, 'at' | 'rotation' | 'papel'> {
  // Raio desenhado + meia altura do texto + respiro: o texto não encosta na linha em nenhuma escala.
  const desvioMm = raioM * (1000 / escala) + FOLGA_ETIQUETA_MM + (b ? FOLGA_DO_TRECHO_MM : 0);
  if (!b) {
    return { at: { x: a.x, y: a.y }, rotation: 0, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: desvioMm, ux: 1, uy: 0 } } };
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Normal ao eixo no modelo (y para cima) convertida para a tela (y para baixo), que é a convenção do `desvio`.
  // Sempre do lado de cima do texto: a folha apoia a linha de base na âncora, e de baixo o texto subiria sobre o tubo.
  const lado = Math.abs(anguloLegivel(dx, dy) - (Math.atan2(dy, dx) * 180) / Math.PI) < 1 ? 1 : -1;
  const nx = (-dy / len) * lado;
  const ny = (dx / len) * lado;
  return {
    at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    rotation: anguloLegivel(dx, dy),
    papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: desvioMm, ux: nx, uy: -ny } },
  };
}

/**
 * Caixa ocupada pela etiqueta em metros do modelo (centrada, com a rotação): o retângulo envolvente do texto girado.
 * Sem medidas em papel a etiqueta não colide (fica de fora do teste).
 */
export function caixaDaEtiqueta(l: LabelOp): CaixaRotulo | null {
  const pp = l.papel;
  if (!pp || pp.fontMm === undefined) return null;
  const d = pp.desvio;
  const m = d ? mmNoModelo(d.mm, pp.escala) : 0;
  const cx = l.at.x + (d?.ux ?? 0) * m;
  const cy = l.at.y - (d?.uy ?? 0) * m;
  const w = mmNoModelo(l.text.length * pp.fontMm * 0.6, pp.escala);
  const h = mmNoModelo(pp.fontMm * 1.2, pp.escala);
  const t = ((l.rotation ?? 0) * Math.PI) / 180;
  const hx = (Math.abs(w * Math.cos(t)) + Math.abs(h * Math.sin(t))) / 2;
  const hy = (Math.abs(w * Math.sin(t)) + Math.abs(h * Math.cos(t))) / 2;
  return { minX: cx - hx, minY: cy - hy, maxX: cx + hx, maxY: cy + hy };
}

/** Caixa do texto como é desenhado (linha de base em `at`, texto subindo pela normal), para evitar paredes/tubos. */
function caixaParaLinha(l: LabelOp): CaixaRotulo | null {
  const pp = l.papel;
  if (!pp || pp.fontMm === undefined) return null;
  const d = pp.desvio;
  const m = d ? mmNoModelo(d.mm, pp.escala) : 0;
  const bx = l.at.x + (d?.ux ?? 0) * m;
  const by = l.at.y - (d?.uy ?? 0) * m;
  const hM = mmNoModelo(pp.fontMm * 1.2, pp.escala);
  const wM = mmNoModelo(l.text.length * pp.fontMm * 0.6, pp.escala);
  const th = ((l.rotation ?? 0) * Math.PI) / 180;
  const cx = bx + (-Math.sin(th)) * hM / 2;
  const cy = by + Math.cos(th) * hM / 2;
  const hx = (Math.abs(wM * Math.cos(th)) + Math.abs(hM * Math.sin(th))) / 2;
  const hy = (Math.abs(wM * Math.sin(th)) + Math.abs(hM * Math.cos(th))) / 2;
  return { minX: cx - hx, minY: cy - hy, maxX: cx + hx, maxY: cy + hy };
}

/**
 * Regra de colisão, determinística: por prioridade (maior primeiro; empate pela ordem de criação), cada etiqueta fica se
 * não cobre uma já aceita; senão some. Etiqueta sem medidas em papel passa sem teste.
 */
export function resolverColisoesEtiquetas(itens: readonly EtiquetaMep[]): LabelOp[] {
  const ordem = itens.map((it, i) => ({ it, i })).sort((a, b) => b.it.prioridade - a.it.prioridade || a.i - b.i);
  const aceitas: { label: LabelOp; caixa: CaixaRotulo | null }[] = [];
  for (const { it } of ordem) {
    const caixa = caixaDaEtiqueta(it.label);
    const colide = caixa !== null && aceitas.some((a) => a.caixa !== null && caixasSobrepostas(a.caixa, caixa));
    if (!colide) aceitas.push({ label: it.label, caixa });
  }
  // Devolve na ordem original (a do desenho não muda com a colisão).
  const aceitos = new Set(aceitas.map((a) => a.label));
  return itens.filter((it) => aceitos.has(it.label)).map((it) => it.label);
}

/** Linha de chamada de uma etiqueta deslocada: do ponto original até a borda do texto (ponto mais próximo), no modelo. */
export interface LinhaDeChamada {
  from: Vec2;
  to: Vec2;
  /** Etiqueta deslocada (para desenhar a linha até a borda visível do texto). */
  label?: LabelOp;
}

/** Resultado do posicionamento: as etiquetas que ficaram e as linhas de chamada das que se deslocaram. */
export interface EtiquetasPosicionadas {
  labels: LabelOp[];
  leaders: LinhaDeChamada[];
}

/** Passos do deslocamento automático, em mm de papel (direita, cima, esquerda, baixo e diagonais). */
export const PASSOS_ETIQUETA_MM: readonly (readonly [number, number])[] = [
  [3, 0], [0, 3], [-3, 0], [0, -3],
  [3, 3], [-3, 3], [3, -3], [-3, -3],
  [6, 0], [0, 6], [-6, 0], [0, -6],
  [6, 6], [-6, 6], [6, -6], [-6, -6],
];

/** Cópia rasa da etiqueta com o desvio de papel próprio (a original nunca é alterada). */
function cloneComDesvio(l: LabelOp): LabelOp {
  return { ...l, papel: l.papel ? { ...l.papel, ...(l.papel.desvio ? { desvio: { ...l.papel.desvio } } : {}) } : undefined };
}

/** Centro do texto no modelo, depois do desvio de papel (a mesma conta de `caixaDaEtiqueta`). */
function centroDoTexto(l: LabelOp): Vec2 {
  const pp = l.papel;
  if (!pp) return l.at;
  const d = pp.desvio;
  const m = d ? mmNoModelo(d.mm, pp.escala) : 0;
  return { x: l.at.x + (d?.ux ?? 0) * m, y: l.at.y - (d?.uy ?? 0) * m };
}

/** Largura e altura (m do modelo) da caixa do texto centrado, com a mesma estimativa de `caixaDaEtiqueta`. */
function dimensoesDoTexto(l: LabelOp): { w: number; h: number } | null {
  const pp = l.papel;
  if (!pp || pp.fontMm === undefined) return null;
  return {
    w: mmNoModelo(l.text.length * pp.fontMm * 0.6, pp.escala),
    h: mmNoModelo(pp.fontMm * 1.2, pp.escala),
  };
}

/** Ponto da origem no referencial do texto (centro em 0, eixos acompanhando `rotation`). */
function origemNoTexto(l: LabelOp, origem: Vec2): { lx: number; ly: number; cos: number; sin: number; centro: Vec2 } | null {
  const dims = dimensoesDoTexto(l);
  if (!dims) return null;
  const centro = centroDoTexto(l);
  const t = ((l.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const dx = origem.x - centro.x;
  const dy = origem.y - centro.y;
  return { lx: cos * dx + sin * dy, ly: -sin * dx + cos * dy, cos, sin, centro };
}

/** A origem está estritamente dentro do retângulo girado do texto? */
function origemDentroDoTexto(l: LabelOp, origem: Vec2): boolean {
  const dims = dimensoesDoTexto(l);
  const local = origemNoTexto(l, origem);
  if (!dims || !local) return false;
  const eps = 1e-9;
  return Math.abs(local.lx) <= dims.w / 2 + eps && Math.abs(local.ly) <= dims.h / 2 + eps;
}

/** Fração da caixa de colisão que as letras ocupam na largura. */
const LARGURA_DAS_LETRAS = 0.76;

/** O segmento `a`–`b` passa por dentro da caixa? */
export function segmentoCruzaCaixa(a: Vec2, b: Vec2, c: CaixaRotulo): boolean {
  let [t0, t1] = [0, 1];
  for (const [o, d, min, max] of [[a.x, b.x - a.x, c.minX, c.maxX], [a.y, b.y - a.y, c.minY, c.maxY]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (o <= min || o >= max) return false;
      continue;
    }
    const [u, v] = [(min - o) / d, (max - o) / d];
    [t0, t1] = [Math.max(t0, Math.min(u, v)), Math.min(t1, Math.max(u, v))];
  }
  return t1 - t0 > 1e-9;
}

/**
 * Ponto da BORDA do texto mais próximo da origem: a linha de chamada termina aí e nunca atravessa o retângulo do próprio
 * texto. Com a origem fora dele, é o ponto da borda mais perto (projeção na aresta ou canto); girado junto com o texto.
 */
export function pontoNaBordaDoTexto(l: LabelOp, origem: Vec2, naLetra = false): Vec2 {
  const dims = dimensoesDoTexto(l);
  const local = origemNoTexto(l, origem);
  if (!dims || !local) return centroDoTexto(l);
  // `naLetra`: a chamada encosta nas letras, mais estreitas que a caixa de colisão e apoiadas na linha de base (a âncora).
  const hw = (dims.w / 2) * (naLetra ? LARGURA_DAS_LETRAS : 1);
  const baixo = -dims.h * (naLetra ? 0.375 : 0.5);
  const alto = dims.h * (naLetra ? 0.8 : 0.5);
  const { lx, ly, cos, sin, centro } = local;
  let qx = Math.max(-hw, Math.min(hw, lx));
  let qy = Math.max(baixo, Math.min(alto, ly));
  if (qx === lx && qy === ly) {
    // Origem dentro das letras (não deveria ocorrer nas etiquetas deslocadas): a borda mais próxima.
    if (hw - Math.abs(lx) <= Math.min(ly - baixo, alto - ly)) qx = (lx < 0 ? -1 : 1) * hw;
    else qy = ly - baixo < alto - ly ? baixo : alto;
  }
  return { x: centro.x + cos * qx - sin * qy, y: centro.y + sin * qx + cos * qy };
}

/** Ponto da borda do texto na posição em que é desenhado (linha de base em `at`), para a linha de chamada. */
export function pontoNaBordaVisivelDoTexto(l: LabelOp, origem: Vec2): Vec2 {
  const dims = dimensoesDoTexto(l);
  if (!dims) return centroDoTexto(l);
  const th = ((l.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const base = centroDoTexto(l);
  const centro = { x: base.x + (-sin) * dims.h / 2, y: base.y + cos * dims.h / 2 };
  const dx = origem.x - centro.x;
  const dy = origem.y - centro.y;
  const lx = cos * dx + sin * dy;
  const ly = -sin * dx + cos * dy;
  const hw = dims.w / 2;
  const hh = dims.h / 2;
  let qx: number;
  let qy: number;
  if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
    const folgaX = hw - Math.abs(lx);
    const folgaY = hh - Math.abs(ly);
    if (folgaX <= folgaY) {
      qx = (lx < 0 ? -1 : 1) * hw;
      qy = ly;
    } else {
      qx = lx;
      qy = (ly < 0 ? -1 : 1) * hh;
    }
  } else {
    qx = Math.max(-hw, Math.min(hw, lx));
    qy = Math.max(-hh, Math.min(hh, ly));
  }
  return { x: centro.x + cos * qx - sin * qy, y: centro.y + sin * qx + cos * qy };
}

/** Caixa inteiramente dentro do polígono do ambiente (quatro cantos e centro). */
export function caixaDentroDoPoligono(c: CaixaRotulo, poligono: Polygon): boolean {
  const pts: Vec2[] = [
    { x: c.minX, y: c.minY },
    { x: c.maxX, y: c.minY },
    { x: c.maxX, y: c.maxY },
    { x: c.minX, y: c.maxY },
    { x: (c.minX + c.maxX) / 2, y: (c.minY + c.maxY) / 2 },
  ];
  return pts.every((q) => pointInPolygon(q, poligono));
}

/** Opções de posicionamento: obstáculos físicos (símbolos), traços (paredes/tubos) e passos próprios das etiquetas. */
export interface OpcoesPosicionamentoMep {
  obstaculos?: readonly CaixaRotulo[];
  /** Textos e chamadas já postos por quem chamou (só para as etiquetas `semCruzar`). */
  textos?: readonly CaixaRotulo[];
  linhas?: readonly LinhaDeChamada[];
  segmentos?: readonly Pick<StrokeOp, 'pts' | 'closed'>[];
}

/** Retângulo (m) do texto contra um segmento/polilinha (Liang-Barsky), inclusive polígono fechado. */
function caixaCruzaSegmentos(caixa: CaixaRotulo, segmentos: readonly Pick<StrokeOp, 'pts' | 'closed'>[]): boolean {
  const eps = 0.0002;
  const x0 = caixa.minX - eps;
  const x1 = caixa.maxX + eps;
  const y0 = caixa.minY - eps;
  const y1 = caixa.maxY + eps;
  for (const s of segmentos) {
    const pts = s.pts;
    if (pts.length < 2) continue;
    const n = s.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) {
        if (a.x >= x0 && a.x <= x1 && a.y >= y0 && a.y <= y1) return true;
        continue;
      }
      let tMin = 0;
      let tMax = 1;
      let corta = true;
      for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
        if (Math.abs(p) < 1e-12) {
          if (q < 0) { corta = false; break; }
        } else {
          const r = q / p;
          if (p < 0) { if (r > tMax) { corta = false; break; } if (r > tMin) tMin = r; }
          else { if (r < tMin) { corta = false; break; } if (r < tMax) tMax = r; }
        }
      }
      if (corta && tMin < tMax - 1e-9) return true;
      if (corta && tMin <= tMax + 1e-9 && (tMin > 0 || tMax < 1)) return true;
    }
  }
  return false;
}

interface SegmentoComCaixa {
  s: Pick<StrokeOp, 'pts' | 'closed'>;
  minX: number; minY: number; maxX: number; maxY: number;
}

function prepararSegmentos(segmentos: readonly Pick<StrokeOp, 'pts' | 'closed'>[] | undefined): SegmentoComCaixa[] {
  if (!segmentos || segmentos.length === 0) return [];
  const out: SegmentoComCaixa[] = [];
  for (const s of segmentos) {
    if (s.pts.length < 2) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const q of s.pts) {
      if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
    }
    out.push({ s, minX, minY, maxX, maxY });
  }
  return out;
}

/**
 * Posiciona as etiquetas MEP sem sobreposição: por prioridade, a que caberia no lugar fica nele; a que colidir é
 * deslocada em passos de papel (direita, cima, esquerda, baixo e diagonais) até achar um lugar livre e ganha uma linha
 * de chamada do ponto de origem até o texto. Sem lugar livre depois dos passos, a etiqueta sai (a mais prioritária fica).
 * Etiqueta com `posicionamento.poligono` só é aceita se a caixa inteira couber no ambiente; `passos` do item valem no
 * lugar dos passos padrão. Determinístico e na ordem original do desenho.
 */
export function posicionarEtiquetasMep(
  itens: readonly EtiquetaMep[],
  passos: readonly (readonly [number, number])[] = PASSOS_ETIQUETA_MM,
  opcoes: OpcoesPosicionamentoMep = {},
): EtiquetasPosicionadas {
  const obstaculos = opcoes.obstaculos ?? [];
  const segmentosPreparados = prepararSegmentos(opcoes.segmentos);
  const ordem = itens.map((it, i) => ({ it, i })).sort((a, b) => b.it.prioridade - a.it.prioridade || a.i - b.i);
  const aceitas: { idx: number; label: LabelOp; caixa: CaixaRotulo | null }[] = [];
  const leaders: LinhaDeChamada[] = [];
  const cabe = (it: EtiquetaMep, label: LabelOp, caixa: CaixaRotulo, perto: readonly SegmentoComCaixa[], semSegmentos = false): boolean => {
    const p = it.posicionamento?.poligono;
    if (p && !caixaDentroDoPoligono(caixa, p)) return false;
    if (!semSegmentos) {
      const caixaLinha = caixaParaLinha(label) ?? caixa;
      if (perto.some((q) => !(q.maxX < caixaLinha.minX || q.minX > caixaLinha.maxX || q.maxY < caixaLinha.minY || q.minY > caixaLinha.maxY) && caixaCruzaSegmentos(caixaLinha, [q.s]))) return false;
    }
    const ocupam = (o: CaixaRotulo): boolean => caixasSobrepostas(o, caixa);
    return !obstaculos.some(ocupam) && !it.posicionamento?.obstaculos?.some(ocupam) && !aceitas.some((a) => a.caixa !== null && ocupam(a.caixa));
  };
  // Chamadas e textos: nem o texto novo sobre uma chamada, nem a chamada nova por cima de um texto.
  const cruza = (label: LabelOp, caixa: CaixaRotulo, origem: Vec2): boolean => {
    if ([...(opcoes.linhas ?? []), ...leaders].some((l) => segmentoCruzaCaixa(l.from, l.to, caixa))) return true;
    const fim = pontoNaBordaDoTexto(label, origem, true);
    return [...(opcoes.textos ?? []), ...aceitas.map((a) => a.caixa)].some((c) => c !== null && segmentoCruzaCaixa(origem, fim, c));
  };
  for (const { it, i } of ordem) {
    const base = cloneComDesvio(it.label);
    const caixaBase = caixaDaEtiqueta(base);
    const caixaLinhaBase = caixaParaLinha(base) ?? caixaBase;
    const passosDoItem = it.posicionamento?.passos ?? passos;
    const maxPassoMm = passosDoItem.reduce((m, [dx, dy]) => Math.max(m, Math.abs(dx), Math.abs(dy)), 0);
    const margem = (maxPassoMm + 1) * ((base.papel?.escala ?? 100) / 1000);
    const perto = segmentosPreparados.length === 0 || caixaLinhaBase === null
      ? []
      : segmentosPreparados.filter((q) => !(q.maxX < caixaLinhaBase.minX - margem || q.minX > caixaLinhaBase.maxX + margem || q.maxY < caixaLinhaBase.minY - margem || q.minY > caixaLinhaBase.maxY + margem));
    let escolhida: LabelOp | null = null;
    let caixa: CaixaRotulo | null = null;
    // Quem não pode cruzar tenta assim primeiro; sem lugar, vale o lugar livre mesmo cruzando (a informação não se perde).
    for (const semCruzar of it.posicionamento?.semCruzar ? [true, false] : [false]) {
      caixa = caixaBase;
      const sobChamada = semCruzar && caixa !== null && [...(opcoes.linhas ?? []), ...leaders].some((l) => segmentoCruzaCaixa(l.from, l.to, caixa!));
      if (caixa === null || (cabe(it, base, caixa, perto) && !sobChamada)) {
        escolhida = base;
        break;
      }
      // Primeiro fora dos traços (paredes e tubos); sem lugar, o próprio ponto ou qualquer lugar livre.
      const tentarPassos = (semSegmentos: boolean): boolean => {
        for (const [dx, dy] of passosDoItem) {
          const tentativa = cloneComDesvio(base);
          desviarRotulo(tentativa, dx, dy);
          const tentativaCaixa = caixaDaEtiqueta(tentativa);
          if (tentativaCaixa === null) continue;
          // A linha de chamada sai do ponto de origem até a borda do texto: a origem não pode ficar sob o próprio texto.
          if (origemDentroDoTexto(tentativa, base.at)) continue;
          if (cabe(it, tentativa, tentativaCaixa, perto, semSegmentos) && !(semCruzar && cruza(tentativa, tentativaCaixa, base.at))) {
            escolhida = tentativa;
            caixa = tentativaCaixa;
            return true;
          }
        }
        return false;
      };
      if (!tentarPassos(false) && perto.length > 0) {
        if (caixaBase === null || (cabe(it, base, caixaBase, perto, true) && !sobChamada)) {
          escolhida = base;
          caixa = caixaBase;
        } else {
          tentarPassos(true);
        }
      }
      if (escolhida) break;
    }
    if (!escolhida) continue;
    if (escolhida !== base) {
      // A chamada vai até o texto como é desenhado (nas que não cruzam, até as letras).
      const to = it.posicionamento?.semCruzar === true ? pontoNaBordaDoTexto(escolhida, base.at, true) : pontoNaBordaVisivelDoTexto(escolhida, base.at);
      leaders.push({ from: base.at, to, label: escolhida });
    }
    aceitas.push({ idx: i, label: escolhida, caixa });
  }
  // Devolve na ordem original (a do desenho não muda com o deslocamento).
  aceitas.sort((a, b) => a.idx - b.idx);
  return { labels: aceitas.map((a) => a.label), leaders };
}
