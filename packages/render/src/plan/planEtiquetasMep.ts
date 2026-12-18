import { familiaDaBiblioteca, notaDe, varianteDeAlturaLegenda, type Component, type EtiquetasMep, type Familia, type Lang, type Project } from '@hestia/model';
import type { NoSemPeca } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { fmtNumLang } from '../i18n.ts';
import type { LabelOp } from './types.ts';
import { caixasSobrepostas, desviarRotulo, mmNoModelo, type CaixaRotulo } from './roofsRotulos.ts';

/*
 * Etiquetas MEP na planta (ficha F8). Texto e posição puros: o desenho (planTubo, planComponents) só junta as peças. Cada
 * etiqueta usa `papel` (mm de papel), então o tamanho acompanha a escala como as cotas e os rótulos de ambiente.
 */

/** Uma etiqueta candidata: a de maior prioridade fica; a que colide com uma já aceita some (ordem estável). */
export interface EtiquetaMep {
  label: LabelOp;
  prioridade: number;
}

/** Prioridades: conexão faltante > quadro > circuito > tubo > conexão. Empate mantém a ordem de criação. */
export const PRIORIDADE_ETIQUETA = { faltante: 5, quadro: 4, circuito: 3, tubo: 2, conexao: 1, potencia: 3, letraComando: 3, altura: 2 } as const;

/** Altura do texto de etiqueta em mm de papel, e folga entre a etiqueta e a linha (mm de papel). */
export const FONTE_ETIQUETA_MM = 2.5;
export const FOLGA_ETIQUETA_MM = 1.5;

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
  if (ang > 90) ang -= 180;
  if (ang <= -90) ang += 180;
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

/** Altura padrão (mm) da variante baixa/média/alta do símbolo, lida das notas editáveis do projeto. */
function alturaPadraoDaVariante(p: Project, c: Component, familia: Familia, hInst: number): number | undefined {
  const variante = varianteDeAlturaLegenda(c.familyId, hInst);
  if (!variante) return undefined;
  const tipoId = c.typeId ?? familia.tipoPadrao;
  if (c.familyId === 'fam_tomada_especifica' && tipoId === 'ar_condicionado') return notaDe(p, 'altura.tomadaArCondicionado');
  return notaDe(p, variante === 'baixa' ? 'altura.tomadaBaixa' : variante === 'media' ? 'altura.tomadaMedia' : 'altura.tomadaAlta');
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
    const hInst = hInstDoComponente(e, familia);
    if (hInst === undefined) continue;
    const padrao = alturaPadraoDaVariante(p, e, familia, hInst);
    if (padrao === undefined || !Number.isFinite(padrao) || Math.abs(hInst - padrao) <= 1e-6) continue;
    const label: LabelOp = {
      at: { x: e.x, y: e.y },
      text: textoEtiquetaAltura(hInst, lang),
      tone: 'soft',
      center: true,
      papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: -0.7, uy: 0.7 } },
    };
    out.push({ label, prioridade: PRIORIDADE_ETIQUETA.altura });
  }
  return out;
}

/**
 * Âncora de uma etiqueta de tubo: no meio do trecho, deslocada perpendicular ao eixo pelo raio do tubo mais a folga, para não
 * cobrir a linha. Prumada (`b` ausente): ao lado do círculo, à direita. `raioM` e coordenadas em metros do modelo.
 */
export function ancoraEtiquetaTubo(a: Vec2, b: Vec2 | undefined, raioM: number, escala: number): Pick<LabelOp, 'at' | 'rotation' | 'papel'> {
  const desvioMm = raioM * (1000 / escala) + FOLGA_ETIQUETA_MM;
  if (!b) {
    return { at: { x: a.x, y: a.y }, rotation: 0, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: desvioMm, ux: 1, uy: 0 } } };
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Normal ao eixo no modelo (y para cima) convertida para a tela (y para baixo), que é a convenção do `desvio`.
  const nx = -dy / len;
  const ny = dx / len;
  return {
    at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    rotation: -anguloLegivel(dx, dy),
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

/** Linha de chamada de uma etiqueta deslocada: do ponto original até o centro da etiqueta, no modelo. */
export interface LinhaDeChamada {
  from: Vec2;
  to: Vec2;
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

/**
 * Posiciona as etiquetas MEP sem sobreposição: por prioridade, a que caberia no lugar fica nele; a que colidir é
 * deslocada em passos de papel (direita, cima, esquerda, baixo e diagonais) até achar um lugar livre e ganha uma linha
 * de chamada do ponto de origem até o texto. Sem lugar livre depois dos passos, a etiqueta sai (a mais prioritária fica).
 * Determinístico e na ordem original do desenho.
 */
export function posicionarEtiquetasMep(itens: readonly EtiquetaMep[], passos: readonly (readonly [number, number])[] = PASSOS_ETIQUETA_MM): EtiquetasPosicionadas {
  const ordem = itens.map((it, i) => ({ it, i })).sort((a, b) => b.it.prioridade - a.it.prioridade || a.i - b.i);
  const aceitas: { idx: number; label: LabelOp; caixa: CaixaRotulo | null }[] = [];
  const leaders: LinhaDeChamada[] = [];
  for (const { it, i } of ordem) {
    const base = cloneComDesvio(it.label);
    let escolhida: LabelOp | null = null;
    let caixa: CaixaRotulo | null = caixaDaEtiqueta(base);
    if (caixa === null || !aceitas.some((a) => a.caixa !== null && caixasSobrepostas(a.caixa, caixa!))) {
      escolhida = base;
    } else {
      for (const [dx, dy] of passos) {
        const tentativa = cloneComDesvio(base);
        desviarRotulo(tentativa, dx, dy);
        const tentativaCaixa = caixaDaEtiqueta(tentativa);
        if (tentativaCaixa === null) continue;
        if (!aceitas.some((a) => a.caixa !== null && caixasSobrepostas(a.caixa, tentativaCaixa))) {
          escolhida = tentativa;
          caixa = tentativaCaixa;
          break;
        }
      }
    }
    if (!escolhida) continue;
    if (escolhida !== base) leaders.push({ from: base.at, to: centroDoTexto(escolhida) });
    aceitas.push({ idx: i, label: escolhida, caixa });
  }
  // Devolve na ordem original (a do desenho não muda com o deslocamento).
  aceitas.sort((a, b) => a.idx - b.idx);
  return { labels: aceitas.map((a) => a.label), leaders };
}
