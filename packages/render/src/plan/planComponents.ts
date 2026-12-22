import type { MultiPolygon, Ring } from '@hestia/geom';
import { caixaDoComponente, componenteAtravessaCota, montarArvoreSistemas, nosSemPeca, pecaNaPlanta, pegadaDoComponente, resolverComponente, secoesDoComponenteNoZ, type DetalhePlanta, type NoArvore, type PecaResolvida } from '@hestia/engine';
import { algumaEtiquetaLigada, disciplineOfElement, ehEletrodutoEletrico, familiaDoComponente, levelElevation, type Component, type Lang, type Project } from '@hestia/model';
import { mix } from './color.ts'; import { recortarFillsDoTubo, recortarTuboSobreConexoes } from './planComponentsRecorte.ts';
import { aneisDosCorpos, anelDaPecaEmPlanta, anelRetangulo, corDoPapel, corDosCorpos, pontoNoMundo } from './planComponentsGeo.ts';
import { aneisDasPecas, desenharPecasEmPlanta } from './planComponentsPecas.ts';
import { simboloLuminariaEmPlanta } from './planLuminaria.ts';
import { destaquesDeCircuitos, etiquetasDeCircuitos } from './planCircuitos.ts';
import { etiquetasDeComando, linhasDeComandoNaPlanta } from './planComandos.ts';
import { marcasDeCondutoresNaPlanta } from './planFiacao.ts';
import { etiquetaConexaoFaltante, etiquetasDeAltura, FONTE_ETIQUETA_MM, mesclarEtiquetasMep, posicionarEtiquetasMep, PRIORIDADE_ETIQUETA, type EtiquetaMep } from './planEtiquetasMep.ts';
import { ajustarEtiquetasAoAmbiente, caixaDasOpsDoComponente } from './planEtiquetasAmbiente.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { tuboNaPlanta, type OpcoesTubo } from './planTubo.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { dadosPlacaDoComponente, ehFamiliaPlacaDePlanta, vaoDaPortaDaPlaca } from '@hestia/model';
import { dadosAnotacaoEmergencia, desenharChamadaPreventivo, ehFamiliaPreventivoComChamada, numerosChamadaPreventivo, textoAnotacaoEmergencia } from '@hestia/model';
import { desenhoPlacaEmPlanta, limiarZoomPlacaSimplificada } from './planPlacas.ts';
import { chamadaPreventivoEmPlanta, colecaoDeBaloes, posicionarBaloesDasChamadas, registrarBalaoDePlaca, registrarBalaoPreventivo } from './planChamadasPreventivo.ts';

/** Cota mínima (m) relativa ao pavimento a partir da qual o móvel é considerado aéreo (projeção tracejada). */
const COTA_AEREO_M = 1.1;

/** Cota mínima e máxima aproximada dos recortes de tampo quando há peça tampo explícita. */
const RECORTE_REGEX = /cuba|cooktop|recorte/i;

function desenharRecorte(
  c: Component,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  strokes: StrokeOp[],
): void {
  if (x1 - x0 <= 1e-4 || y1 - y0 <= 1e-4) return;
  strokes.push({ pts: anelRetangulo(c, x0, y0, x1, y1), closed: true, widthPx: 1, color, alpha: 0.85 });
  const margem = Math.min(0.02, Math.min(x1 - x0, y1 - y0) * 0.15);
  if (x1 - x0 > 2 * margem + 0.04 && y1 - y0 > 2 * margem + 0.04) {
    strokes.push({
      pts: anelRetangulo(c, x0 + margem, y0 + margem, x1 - margem, y1 - margem),
      closed: true,
      widthPx: 0.8,
      color,
      alpha: 0.55,
    });
  }
}

function desenharTamposERecortes(
  c: Component,
  pecas: readonly PecaResolvida[],
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  soRecortes = false,
): void {
  const tampos = pecas.filter((q) => !q.vazio && q.papel === 'tampo');
  const tampoPolys: MultiPolygon = [];
  for (const t of tampos) {
    if (!soRecortes) {
      const ring = anelDaPecaEmPlanta(c, t);
      tampoPolys.push([ring]);
      strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.9 });
    }
    if (t.eixo === 'z') {
      const [ox, oy] = t.origem;
      for (const u of t.usinagens) {
        if (u.tipo !== 'recorte') continue;
        desenharRecorte(c, ox + u.u, oy + u.v, ox + u.u + u.comprimento, oy + u.v + u.largura, theme.inkSoft, strokes);
      }
    }
  }
  if (tampoPolys.length > 0) {
    // Sombreado: cor do acabamento do tampo (da primeira peça tampo); senão o tom fixo de antes.
    const corTampo = sombreado ? corDoPapel(c, 'tampo', tampos[0]!.material ?? undefined) : undefined;
    fills.push({ polygons: tampoPolys, color: corTampo ?? mix(theme.bg, '#8c6a4a', 0.14), alpha: corTampo ? 1 : 0.85 });
  }

  // Peças explícitas de recorte/cuba/cooktop ou genéricas sobre o tampo (inclusive peças vazias `vazio: true`).
  const tampoZMin = tampos.length > 0 ? Math.min(...tampos.map((t) => t.origem[2])) - 0.05 : -Infinity;
  for (const q of pecas) {
    const nomeado = RECORTE_REGEX.test(q.id) || RECORTE_REGEX.test(q.nome);
    // Na projeção real a peça genérica é sólida e já foi desenhada; só vazios e peças de recorte seguem como recorte.
    const ehRecorte = q.vazio || nomeado || (q.papel === 'generica' && !soRecortes);
    if (!ehRecorte) continue;
    if (tampos.length > 0 && q.origem[2] + q.extensao[2] < tampoZMin) continue;
    const [ox, oy] = q.origem;
    const [ex, ey] = q.extensao;
    desenharRecorte(c, ox, oy, ox + ex, oy + ey, theme.inkSoft, strokes);
  }
}

function desenharFrentes(c: Component, pecas: readonly PecaResolvida[], color: string, fills: FillOp[], strokes: StrokeOp[], sombreado: boolean, soPuxador = false): void {
  const vistas = new Set<string>();
  for (const q of pecas) {
    if (q.vazio || (q.papel !== 'porta' && q.papel !== 'frente_gaveta')) continue;
    const [ox, oy] = q.origem;
    const [ex, ey] = q.extensao;
    if (ex <= 1e-4 || ey <= 1e-4) continue;
    const chave = `${Math.round(ox * 1e4)}:${Math.round(oy * 1e4)}:${Math.round(ex * 1e4)}:${Math.round(ey * 1e4)}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);

    if (!soPuxador) {
      const anel = anelRetangulo(c, ox, oy, ox + ex, oy + ey);
      const corFrente = sombreado ? corDoPapel(c, q.papel, q.material ?? undefined) : undefined;
      if (corFrente) fills.push({ polygons: [[anel]], color: corFrente, alpha: 1 });
      strokes.push({ pts: anel, closed: true, widthPx: 0.9, color, alpha: 0.75 });
    }
    const largPux = Math.min(0.12, ex * 0.35);
    if (largPux >= 0.03) {
      const cx = ox + ex / 2;
      const yf = oy - 0.014;
      strokes.push({
        pts: [pontoNoMundo(c, cx - largPux / 2, yf), pontoNoMundo(c, cx + largPux / 2, yf)],
        closed: false,
        widthPx: 0.9,
        color,
        alpha: 0.75,
      });
    }
  }
}

/** Silhueta dos corpos (ficha B3): fill no estilo das peças + contorno; as peças da família, se houver, são desenhadas por cima. */
function desenharSilhuetaDosCorpos(p: Project, res: ReturnType<typeof resolverComponente>, c: Component, aneis: Ring[], theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[], sombreado: boolean): void {
  if (aneis.length === 0) return;
  const cor = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
  fills.push({ polygons: aneis.map((r) => [r]), color: cor ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: cor ? 1 : 0.85 });
  for (const ring of aneis) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
}

/**
 * Geometria automática do componente na planta (projeção das peças e silhueta dos corpos), sem os símbolos.
 * - Aéreo elevado (`zMin >= 1,1 m`): contornos tracejados (`dash: [4, 3]`), sem fill opaco sobre os balcões abaixo.
 * - Piso/torre: contorno sólido + fill sutil, destaque de tampo (`papel === 'tampo'`), recortes/cubas/cooktops e
 *   marcação frontal de portas/gavetas (`papel === 'porta' | 'frente_gaveta'`).
 * Famílias com bloco `luz` recebem, por cima, o símbolo 2D de luminária (círculo com raios) — só no editor/planta.
 */
function desenharGeometriaDoComponente(
  p: Project,
  c: Component,
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  fillsAereos: FillOp[],
  detalhe: DetalhePlanta,
  aramado: boolean,
  labels: LabelOp[],
  tubo: OpcoesTubo,
): void {
  const res = resolverComponente(p, c);
  desenharCorpoDoComponente(p, c, res, theme, fills, strokes, sombreado, fillsAereos, detalhe, aramado, labels, tubo);
  const luz = p.componentFamilies?.[c.familyId]?.luz;
  if (luz !== undefined) strokes.push(...simboloLuminariaEmPlanta(c, luz, res.pecas, theme));
}

function desenharCorpoDoComponente(
  p: Project,
  c: Component,
  res: ReturnType<typeof resolverComponente>,
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  fillsAereos: FillOp[],
  detalhe: DetalhePlanta,
  aramado: boolean,
  labels: LabelOp[],
  tubo: OpcoesTubo,
): void {
  // Tubo e conexão MEP (ficha D1): contorno técnico pelos corpos; `null` = não é tubo, segue o desenho de antes.
  const familia = p.componentFamilies?.[c.familyId];
  const eletrodutoEletrico = tubo.eletrodutoEletrico ?? (familia ? ehEletrodutoEletrico(familia) : res.categoria === 'eletroduto');
  const tec = tuboNaPlanta(c, res, theme, detalhe, sombreado, aramado, { ...tubo, eletrodutoEletrico, projeto: p });
  if (tec) {
    fills.push(...recortarFillsDoTubo(p, c, tec.fills));
    strokes.push(...recortarTuboSobreConexoes(p, c, res, tec.strokes));
    labels.push(...tec.labels);
    // Conexão com etiqueta ligada (ficha F8): nome da família e DN, no ponto do componente.
    if (tubo.etiquetas?.conexao && tubo.escala !== undefined && res.corpos?.some((q) => q.papel === 'conexao')) {
      const et = etiquetaDaConexao(p, c, tubo.escala);
      if (et && tubo.sink) tubo.sink.push({ label: et, prioridade: PRIORIDADE_ETIQUETA.conexao });
      else if (et) labels.push(et);
    }
    return;
  }
  const silhuetas = aneisDosCorpos(c, res, detalhe);
  desenharSilhuetaDosCorpos(p, res, c, silhuetas, theme, fills, strokes, sombreado);
  if (res.pecas.length === 0) return;
  const caixa = caixaDoComponente(p, c, res);
  if (!caixa) return;
  const pegada = pegadaDoComponente(p, c, res);
  if (pegada.length === 0) return;

  const visiveis = res.pecas.filter((q) => pecaNaPlanta(q, detalhe));
  const zMinNoNivel = caixa.min[2] - levelElevation(p, c.levelId);
  if (zMinNoNivel >= COTA_AEREO_M) {
    // Aéreo sombreado: véu leve na cor do corpo (alpha 0,25), emitido ANTES dos móveis de piso para nunca cobri-los.
    const corAereo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
    if (corAereo) fillsAereos.push({ polygons: pegada, color: corAereo, alpha: 0.25 });
    // Silhueta real tracejada (as peças); no grosseiro ou sem peças visíveis, a pegada.
    const aneis = visiveis.length > 0 ? aneisDasPecas(c, visiveis) : pegada.flat();
    for (const ring of aneis) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.9, dash: [4, 3] });
    return;
  }

  if (visiveis.length > 0) {
    // Projeção real: a pegada só forra o fundo quando há caixa fechada (base, topo ou fundo); mesa, banco e estrutura aberta não.
    if (!aramado && res.pecas.some((q) => !q.vazio && (q.papel === 'base' || q.papel === 'topo' || q.papel === 'fundo'))) {
      const corCorpo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
      fills.push({ polygons: pegada, color: corCorpo ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: corCorpo ? 1 : 0.85 });
    }
    desenharPecasEmPlanta(c, visiveis, theme, fills, strokes, sombreado, aramado, detalhe === 'fine');
    desenharFrentes(c, res.pecas, theme.inkSoft, fills, strokes, sombreado, true);
    desenharTamposERecortes(c, res.pecas, theme, fills, strokes, sombreado, true);
    return;
  }

  const corCorpo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
  fills.push({ polygons: pegada, color: corCorpo ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: corCorpo ? 1 : 0.85 });
  for (const poly of pegada) {
    for (const ring of poly) {
      strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
    }
  }
  desenharFrentes(c, res.pecas, theme.inkSoft, fills, strokes, sombreado);
  desenharTamposERecortes(c, res.pecas, theme, fills, strokes, sombreado);
}

/**
 * Desenha um componente na planta: a geometria automática (ver `desenharGeometriaDoComponente`) e os símbolos 2D da família
 * (ficha D2). Um símbolo com `substituiGeometria` que vale na planta tira a geometria automática; os símbolos entram por
 * cima. Os textos dos símbolos vão para `labels`.
 */
export function desenharComponenteEmPlanta(
  p: Project,
  c: Component,
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado = false,
  fillsAereos: FillOp[] = fills,
  detalhe: DetalhePlanta = 'medium',
  aramado = false,
  labels: LabelOp[] = [],
  tubo: OpcoesTubo = {},
): void {
  const simb = simbolosDePlanta(p, c, theme.inkSoft, detalhe, theme.bg, tubo.escala, tubo.conjuntoSimbolos, theme.ink);
  labels.push(...simb.labels);
  if (!simb.substituiGeometria) desenharGeometriaDoComponente(p, c, theme, fills, strokes, sombreado, fillsAereos, detalhe, aramado, labels, tubo);
  fills.push(...simb.fills);
  strokes.push(...simb.strokes);
}

/**
 * Contorno real da família para a prévia de colocação: o símbolo 2D de planta e, quando ele não substitui a geometria, a
 * projeção das peças/corpos (tudo em traços). O fantasma da inserção ao vivo usa isto no lugar do retângulo da pegada,
 * para o usuário ver a frente, as costas e os detalhes do aparelho antes de confirmar.
 */
export function contornoDaPreviaEmPlanta(p: Project, c: Component, theme: PlanTheme): StrokeOp[] {
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const simb = simbolosDePlanta(p, c, theme.inkSoft, 'medium', theme.bg);
  if (!simb.substituiGeometria) {
    desenharGeometriaDoComponente(p, c, theme, [], strokes, false, [], 'medium', false, labels, {});
  }
  // Máscaras do símbolo entram como contorno fechado: algumas famílias (louças) desenham só o preenchimento, sem borda.
  for (const f of simb.fills) {
    for (const poly of f.polygons) {
      for (const ring of poly) {
        if (ring.length >= 3) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
      }
    }
  }
  strokes.push(...simb.strokes);
  return strokes;
}

/** Nome curto da conexão ou do aparelho: família e DN (ex.: 'Joelho 90° DN 100'); vazio = sem etiqueta. */
function etiquetaDaConexao(p: Project, c: Component, escala: number): LabelOp | null {
  const nome = familiaDoComponente(p, c)?.nome?.trim() ?? '';
  const dn = c.values?.DN;
  const texto = [nome, typeof dn === 'number' ? `DN ${Math.round(dn)}` : ''].filter((t) => t !== '').join(' ');
  if (texto === '') return null;
  return { at: { x: c.x, y: c.y }, text: texto, tone: 'soft', center: true, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: 0, uy: -1 } } };
}

/** Nome do sistema de cada elemento (árvore de sistemas, F7); o primeiro sistema que o contém vale. */
function sistemaPorElemento(p: Project): Map<string, string> {
  const out = new Map<string, string>();
  const percorre = (no: NoArvore): void => {
    if (no.tipo === 'sistema') for (const id of no.ids) if (!out.has(id)) out.set(id, no.rotulo);
    for (const f of no.filhos) percorre(f);
  };
  for (const raiz of montarArvoreSistemas(p).raizes) percorre(raiz);
  return out;
}

/** Projeção tracejada de um componente de outro pavimento que atravessa a cota deste (ex.: chaminé na planta de cima). */
function desenharProjecaoDoComponente(p: Project, c: Component, zNivel: number, theme: PlanTheme, strokes: StrokeOp[]): void {
  for (const ring of secoesDoComponenteNoZ(p, c, zNivel, 0)) {
    if (ring.length >= 3) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.75, dash: [4, 3] });
  }
}

interface ResultadoChamadaPlanta {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/** Cache por instância e opções: mover/redesenhar outro item reaproveita a chamada já montada. */
const CACHE_CHAMADA_PLANTA = new WeakMap<Component, { familias: unknown; cota: number; porChave: Map<string, ResultadoChamadaPlanta> }>();
const TETO_CACHE_CHAMADA_PLANTA = 8;
const estatisticasChamada = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: chamadas numeradas efetivamente montadas na planta. */
export function estatisticasChamadaPreventivaPlanta(): { calculos: number; acertos: number } {
  return { ...estatisticasChamada };
}

export function zerarEstatisticasChamadaPreventivaPlanta(): void {
  estatisticasChamada.calculos = 0;
  estatisticasChamada.acertos = 0;
}

function chamadaPreventivaEmCache(
  p: Project,
  e: Component,
  lang: Lang,
  escala: number,
  numero: number,
  theme: PlanTheme,
): ResultadoChamadaPlanta {
  const familias = p.componentFamilies;
  const cota = levelElevation(p, e.levelId);
  const chave = `${lang}|${escala}|${numero}|${theme.ink}`;
  const guardado = CACHE_CHAMADA_PLANTA.get(e);
  if (guardado && guardado.familias === familias && guardado.cota === cota) {
    const entrada = guardado.porChave.get(chave);
    if (entrada) {
      estatisticasChamada.acertos += 1;
      return entrada;
    }
  }
  estatisticasChamada.calculos += 1;
  const res = resolverComponente(p, e);
  const caixa = caixaDoComponente(p, e, res);
  const ancora: [number, number] = caixa
    ? [(caixa.min[0] + caixa.max[0]) / 2, (caixa.min[1] + caixa.max[1]) / 2]
    : [e.x, e.y];
  const familia = familias?.[e.familyId];
  const dadosEmerg = familia ? dadosAnotacaoEmergencia(familia, res.env, lang) : null;
  const anotacao = dadosEmerg && dadosEmerg.mostrar ? textoAnotacaoEmergencia(dadosEmerg, lang) : null;
  const chamada = desenharChamadaPreventivo(e, {
    ancora,
    escala,
    numero,
    lang,
    corTinta: theme.ink,
    anotacao,
  });
  const resultado = chamadaPreventivoEmPlanta(chamada, { escala, theme });
  const porChave = guardado && guardado.familias === familias && guardado.cota === cota ? guardado.porChave : new Map<string, ResultadoChamadaPlanta>();
  if (!guardado || guardado.familias !== familias || guardado.cota !== cota) {
    CACHE_CHAMADA_PLANTA.set(e, { familias, cota, porChave });
  }
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_CHAMADA_PLANTA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return resultado;
}

/** Tema das redes: o traço sai na tinta cheia, e não no cinza dos móveis, para não sumir na folha impressa. */
const TEMA_DAS_REDES = new WeakMap<PlanTheme, PlanTheme>();
function temaDasRedes(theme: PlanTheme): PlanTheme {
  let t = TEMA_DAS_REDES.get(theme);
  if (!t) {
    t = { ...theme, inkSoft: theme.ink };
    TEMA_DAS_REDES.set(theme, t);
  }
  return t;
}

/** Peça de instalação (tubo, duto, eletroduto, conexão, aparelho de rede). A louça segue como mobiliário, em cinza. */
function ehDeInstalacao(p: Project, c: Component): boolean {
  if (p.componentFamilies?.[c.familyId]?.categoria === 'loucas') return false;
  const d = disciplineOfElement(c, p);
  return d === 'hidrossanitario' || d === 'eletrico' || d === 'hvac';
}

/** Gera fills, strokes e textos (símbolos) de todos os componentes visíveis do nível para `build.ts`. */
export function componentsPlanOps(
  p: Project,
  levelId: string,
  theme: PlanTheme,
  hidden: ReadonlySet<string> | undefined,
  sombreado = false,
  detalhe: DetalhePlanta = 'medium',
  aramado = false,
  tubo: OpcoesTubo = {},
): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] } {
  const fills: FillOp[] = [];
  const aereos: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  // Etiquetas MEP (ficha F8): ligadas, vão para `etq` e a colisão as resolve no fim. Desligadas, o caminho é o de sempre.
  const ligadas = tubo.etiquetas !== undefined && algumaEtiquetaLigada(tubo.etiquetas) && tubo.escala !== undefined;
  const etq: EtiquetaMep[] = [];
  const obstaculos: CaixaRotulo[] = [];
  const sistemas = ligadas && tubo.etiquetas?.tuboSistema ? sistemaPorElemento(p) : undefined;
  const zNivel = levelElevation(p, levelId);
  // Legenda numerada única: o mesmo número vale para a chamada na planta, a legenda e o quantitativo (placas inclusas).
  const lang = tubo.lang ?? p.lang ?? 'pt';
  const escala = tubo.escala !== undefined && tubo.escala > 0 ? tubo.escala : 100;
  const numeros = numerosChamadaPreventivo(p, { levelId, ...(tubo.planId === undefined ? {} : { planId: tubo.planId }), lang });
  // Base das chamadas numeradas e caixas dos símbolos: os balões são afastados dos símbolos depois de desenhar todos.
  const baloes = colecaoDeBaloes(p, levelId, hidden);
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || hidden?.has(e.id)) continue;
    if (e.levelId === levelId) {
      const familia = p.componentFamilies?.[e.familyId];
      if (ehFamiliaPlacaDePlanta(familia)) {
        const dados = dadosPlacaDoComponente(p, e, lang);
        if (dados) {
          const limiarSimplificada = limiarZoomPlacaSimplificada(dados, escala);
          if (tubo.zoom !== undefined && tubo.placaCompleta !== true) tubo.limiar?.(limiarSimplificada);
          const simplificada = tubo.placaCompleta !== true && tubo.zoom !== undefined && tubo.zoom < limiarSimplificada;
          const vaoPorta = vaoDaPortaDaPlaca(p, e);
          const des = desenhoPlacaEmPlanta(e, dados, {
            escala,
            ...(tubo.modoPlaca === undefined ? {} : { modo: tubo.modoPlaca }),
            numero: numeros.get(e.id) ?? 1,
            ...(vaoPorta === undefined ? {} : { vaoPortaM: vaoPorta }),
            theme,
            lang,
            ...(simplificada ? { simplificada: true } : {}),
          });
          const iFills = fills.length, iStrokes = strokes.length, iLabels = labels.length;
          fills.push(...des.fills); strokes.push(...des.strokes); labels.push(...des.labels);
          registrarBalaoDePlaca(baloes, des.desenho, simplificada, iFills, iStrokes, iLabels, e.chamadaPlaca !== undefined);
          continue;
        }
      }
      const opc = ligadas ? { ...tubo, sink: etq, sistema: sistemas?.get(e.id) } : tubo;
      const inicioFills = fills.length;
      const inicioAereos = aereos.length;
      const inicioStrokes = strokes.length;
      const daRede = ehDeInstalacao(p, e);
      desenharComponenteEmPlanta(p, e, daRede ? temaDasRedes(theme) : theme, fills, strokes, sombreado, aereos, detalhe, aramado, labels, opc);
      // Linha própria das instalações na tabela de penas (espessura e cor); símbolo com peso definido na família mantém o dele.
      if (daRede && tubo.penaRede) {
        for (let i = inicioStrokes; i < strokes.length; i++) {
          const s = strokes[i]!;
          if (!s.papel && s.widthPx <= 1.2) strokes[i] = { ...s, ...tubo.penaRede };
        }
      }
      if (baloes.tem) {
        const caixaSimbolo = caixaDasOpsDoComponente(fills, strokes, inicioFills, inicioAereos, aereos, inicioStrokes);
        if (caixaSimbolo) baloes.caixas.push(caixaSimbolo);
      }
      if (ehFamiliaPreventivoComChamada(e.familyId)) {
        const ops = chamadaPreventivaEmCache(p, e, lang, escala, numeros.get(e.id) ?? 1, theme);
        const inicioLabels = labels.length, iFills = fills.length, iStrokes = strokes.length;
        fills.push(...ops.fills); strokes.push(...ops.strokes); labels.push(...ops.labels);
        registrarBalaoPreventivo(baloes, ops, iFills, iStrokes, inicioLabels, e.chamadaPlaca !== undefined);
      }
      if (ligadas) {
        const caixa = caixaDasOpsDoComponente(fills, strokes, inicioFills, inicioAereos, aereos, inicioStrokes);
        if (caixa) obstaculos.push(caixa);
      }
    } else if (p.componentFamilies?.[e.familyId]?.aberturaVertical !== undefined && componenteAtravessaCota(p, e, zNivel)) {
      desenharProjecaoDoComponente(p, e, zNivel, theme, strokes);
    }
  }
  posicionarBaloesDasChamadas(fills, strokes, labels, baloes.pendentes, baloes.caixas, escala, tubo.quadro);
  if (ligadas) {
    etq.push(...etiquetasDeCircuitos(p, levelId, hidden, tubo.escala!, tubo.etiquetas!, lang));
    if (tubo.etiquetas?.altura === true) etq.push(...etiquetasDeAltura(p, levelId, hidden, tubo.escala!, lang));
    if (tubo.etiquetas?.letraComando === true) etq.push(...etiquetasDeComando(p, levelId, hidden, tubo.escala!));
    // Conexão faltante (ficha catálogo): o encontro de tubos que a série não resolve ganha o nome do que faltou, em vermelho.
    if (tubo.etiquetas?.conexaoFaltante === true) {
      for (const no of nosSemPeca(p)) {
        const visivel = no.elementos.some((id) => {
          const e = p.elements[id];
          return e?.kind === 'component' && e.levelId === levelId && !hidden?.has(id);
        });
        if (visivel) etq.push(etiquetaConexaoFaltante(no, tubo.escala!));
      }
    }
    const lista = ajustarEtiquetasAoAmbiente(p, levelId, mesclarEtiquetasMep(etq));
    const posicionadas = posicionarEtiquetasMep(lista, undefined, { obstaculos });
    labels.push(...posicionadas.labels);
    // Linha de chamada das etiquetas que precisaram sair do lugar para não cobrir outra.
    for (const linha of posicionadas.leaders) {
      strokes.push({ pts: [linha.from, linha.to], closed: false, widthPx: 1, color: theme.inkSoft, alpha: 0.75 });
    }
  }
  // Comandos de iluminação (ficha M56): a linha interruptor → luminária é camada fixa da planta, na cor do circuito da
  // luminária. `hidden` já traz a disciplina, o Hide in View e o filtro de sistemas, então a linha segue a mesma visibilidade.
  strokes.push(...linhasDeComandoNaPlanta(p, levelId, hidden, theme.inkSoft));
  // Fiação (0.2.9): traços convencionais de condutores nos eletrodutos, em mm de papel pela escala da vista.
  if (tubo.escala !== undefined) strokes.push(...marcasDeCondutoresNaPlanta(p, levelId, hidden, tubo.escala, theme));
  const circuitos = destaquesDeCircuitos(p, levelId, hidden);
  return { fills: [...aereos, ...fills, ...circuitos.fills], strokes: [...strokes, ...circuitos.strokes], labels };
}
