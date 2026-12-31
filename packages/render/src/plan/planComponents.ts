/* eslint-disable max-lines -- planta completa: componentes, tubos e etiquetas MEP no mesmo módulo. */
import type { MultiPolygon } from '@hestia/geom';
import { caixaDoComponente, componenteAtravessaCota, nosSemPeca, pecaNaPlanta, pegadaDoComponente, resolverComponente, type DetalhePlanta, type PecaResolvida } from '@hestia/engine';
import { algumaEtiquetaLigada, ehEletrodutoEletrico, dnPredominanteDoEletroduto, levelElevation, type Component, type Project } from '@hestia/model';
import { mix } from './color.ts';
import { recortarFillsDoTubo, recortarTuboSobreConexoes } from './planComponentsRecorte.ts';
import { poligonosDosCorpos, anelRetangulo, corDoPapel, corDosCorpos, pontoNoMundo } from './planComponentsGeo.ts';
import { aneisDasPecas, desenharPecasEmPlanta } from './planComponentsPecas.ts';
import { simboloLuminariaEmPlanta } from './planLuminaria.ts';
import { destaquesDeCircuitos, etiquetasDeCircuitos } from './planCircuitos.ts';
import { etiquetasDeComando, linhasDeComandoNaPlanta } from './planComandos.ts';
import { etiquetaConexaoFaltante, etiquetasDeAltura, mesclarEtiquetasMep, posicionarEtiquetasMep, caixaDaEtiqueta, PRIORIDADE_ETIQUETA, type EtiquetaMep, type LinhaDeChamada } from './planEtiquetasMep.ts';
import { comoEtiquetasDeTubo } from './planEtiquetasTubo.ts';
import { desenharProjecaoDoComponente, ehPrumadaDoComponente, posicionarRotulosDePrumada, prumadaAtravessaNivel, rotuloDaPrumada } from './planPrumada.ts';
import { prumadaLevaRotulo } from './prumadaEletroduto.ts';
import { categoriasDoPonto } from './planFiacaoPontos.ts';
import { layoutEletrico, type DeslocamentoDoAmbiente } from './planFiacao.ts';
import { apararEletrodutos } from './planEletrodutoUnifilar.ts';
import { encostosDosLigadosAoQuadro } from './planEncostoQuadro.ts';
import { ajustarEtiquetasAoAmbiente, caixaDasOpsDoComponente } from './planEtiquetasAmbiente.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { tuboNaPlanta, type OpcoesTubo } from './planTubo.ts';
import { dominioDoComponente, desenharSimboloPrumada, etiquetaDaConexao, SIGLA_DO_DOMINIO } from './planComponentesMep031.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { dadosPlacaDoComponente, ehFamiliaPlacaDePlanta, vaoDaPortaDaPlaca } from '@hestia/model';
import { ehFamiliaPreventivoComChamada, numerosChamadaPreventivo } from '@hestia/model';
import { desenhoPlacaEmPlanta, limiarZoomPlacaSimplificada } from './planPlacas.ts';
import { colecaoDeBaloes, contornoDoSimboloDasOps, posicionarBaloesDasChamadas, registrarBalaoDePlaca, registrarBalaoPreventivo } from './planChamadasPreventivo.ts';
import { ambientesDoNivel } from './resolucao.ts';
import { aplicarPenaDasRedes, ehDeInstalacao, sistemaPorElemento, temaDasRedes } from './planComponentsRedes.ts';
import { trechosSemRotuloDoPercurso } from './planTubosPercursos.ts';
import { chamadaPreventivaEmCache } from './planComponentsChamadaCache.ts';

export { estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from './planComponentsChamadaCache.ts';
import { desenharTamposERecortes } from './planTampos.ts';

/** Cota mínima (m) relativa ao pavimento a partir da qual o móvel é considerado aéreo (projeção tracejada). */
const COTA_AEREO_M = 1.1;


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
function desenharSilhuetaDosCorpos(p: Project, res: ReturnType<typeof resolverComponente>, c: Component, poligonos: MultiPolygon, theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[], sombreado: boolean): void {
  if (poligonos.length === 0) return;
  const cor = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
  fills.push({ polygons: poligonos, color: cor ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: cor ? 1 : 0.85 });
  for (const poly of poligonos) for (const ring of poly) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 1 });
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
    strokes.push(...(tubo.eletricaLegivel === true && eletrodutoEletrico ? tec.strokes : recortarTuboSobreConexoes(p, c, res, tec.strokes)));
    labels.push(...tec.labels);
    // Conexão com etiqueta ligada (ficha F8): nome da família e DN, no ponto do componente.
    if (tubo.etiquetas?.conexao && tubo.escala !== undefined && res.corpos?.some((q) => q.papel === 'conexao')) {
      const et = etiquetaDaConexao(p, c, tubo.escala);
      if (et && tubo.sink) tubo.sink.push({ label: et, prioridade: PRIORIDADE_ETIQUETA.conexao });
      else if (et) labels.push(et);
    }
    return;
  }
  const silhuetas = poligonosDosCorpos(c, res, detalhe, tubo.escala);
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
      fills.push({ polygons: pegada, color: corCorpo ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: 1 });
    }
    desenharPecasEmPlanta(c, visiveis, theme, fills, strokes, sombreado, aramado, detalhe === 'fine');
    desenharFrentes(c, res.pecas, theme.inkSoft, fills, strokes, sombreado, true);
    desenharTamposERecortes(c, res.pecas, theme, fills, strokes, sombreado, true);
    return;
  }

  const corCorpo = sombreado ? (corDosCorpos(p, res) ?? corDoPapel(c, 'lateral')) : undefined;
  fills.push({ polygons: pegada, color: corCorpo ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: 1 });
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
  // Móvel com símbolo próprio guarda a cor do acabamento na planta sombreada, como a projeção das peças.
  const movel = sombreado && p.componentFamilies?.[c.familyId]?.categoria === 'mobiliario';
  const fundo = (movel ? corDosCorpos(p, resolverComponente(p, c)) : undefined) ?? theme.bg;
  const simb = simbolosDePlanta(p, c, theme.inkSoft, detalhe, fundo, tubo.escala, tubo.conjuntoSimbolos, theme.ink);
  labels.push(...simb.labels);
  if (!simb.substituiGeometria) desenharGeometriaDoComponente(p, c, theme, fills, strokes, sombreado, fillsAereos, detalhe, aramado, labels, tubo);
  fills.push(...simb.fills);
  strokes.push(...simb.strokes);
  desenharSimboloPrumada(p, c, theme, strokes, labels);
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



/** Gera fills, strokes e textos (símbolos) de todos os componentes visíveis do nível para `build.ts`. */
export function componentsPlanOps(
  p: Project,
  levelId: string,
  theme: PlanTheme,
  hidden: ReadonlySet<string> | undefined,
  sombreado = false,
  detalhe: DetalhePlanta = 'medium',
  aramado = false,
  tubo: OpcoesTubo & { segmentosArquitetura?: ReadonlyArray<{ a: { x: number; y: number }; b: { x: number; y: number } }> } = {},
  obstaculosExternos: readonly CaixaRotulo[] = [],
  segmentosExternos: readonly Pick<StrokeOp, 'pts' | 'closed'>[] = [],
): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[]; ambientes?: ReadonlyMap<string, DeslocamentoDoAmbiente> } {
  const fills: FillOp[] = [];
  const aereos: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  // Etiquetas MEP (ficha F8): ligadas, vão para `etq` e a colisão as resolve no fim. Desligadas, o caminho é o de sempre.
  const ligadas = tubo.etiquetas !== undefined && algumaEtiquetaLigada(tubo.etiquetas) && tubo.escala !== undefined;
  const etq: EtiquetaMep[] = [];
  const obstaculos: CaixaRotulo[] = [...obstaculosExternos];
  const sistemas = ligadas && tubo.etiquetas?.tuboSistema ? sistemaPorElemento(p) : undefined;
  const zNivel = levelElevation(p, levelId);
  // Legenda numerada única: o mesmo número vale para a chamada na planta, a legenda e o quantitativo (placas inclusas).
  const lang = tubo.lang ?? p.lang ?? 'pt';
  const escala = tubo.escala !== undefined && tubo.escala > 0 ? tubo.escala : 100;
  const numeros = numerosChamadaPreventivo(p, { levelId, ...(tubo.planId === undefined ? {} : { planId: tubo.planId }), lang });
  // Base das chamadas numeradas e caixas dos símbolos: os balões são afastados dos símbolos depois de desenhar todos.
  const baloes = colecaoDeBaloes(p, levelId, hidden);
  // Rótulos de prumada: posicionados no fim, fora das peças, das paredes e das demais etiquetas.
  const rotulosDePrumada: EtiquetaMep[] = [], chamadas: LinhaDeChamada[] = [];
  // Sem etiquetas ligadas as peças só precisam de caixa quando há prumada a rotular.
  const medirPecas = ligadas || Object.values(p.elements).some((e) => e.kind === 'component' && e.levelId === levelId && ehPrumadaDoComponente(p, e));
  const semRotuloDoPercurso = trechosSemRotuloDoPercurso(p, levelId, hidden);
  // Uma etiqueta por prumada de eletroduto; e o diâmetro predominante vai na legenda, não em cada trecho.
  const prumadasEletricas = new Set<string>();
  const dnPredominante = dnPredominanteDoEletroduto(p);
  // Planta elétrica legível: textos dos pontos e diâmetro saem na busca de espaço livre das chamadas, não nas etiquetas soltas.
  const legivel = tubo.eletricaLegivel === true && !!p.circuitosEletricos && Object.keys(p.circuitosEletricos).length > 0;
  const fiacao = tubo.escala === undefined && !legivel ? undefined : layoutEletrico(p, levelId, hidden, escala, theme, { pontos: legivel, ...(tubo.lang === undefined ? {} : { lang: tubo.lang }), ...(tubo.conjuntoSimbolos === undefined ? {} : { conjunto: tubo.conjuntoSimbolos }) });
  if (fiacao) for (const t of fiacao.textos) obstaculos.push({ minX: (t.caixa.x0 * escala) / 1000, minY: (t.caixa.y0 * escala) / 1000, maxX: (t.caixa.x1 * escala) / 1000, maxY: (t.caixa.y1 * escala) / 1000 });
  // Etiquetas de tubo ligadas pelo usuário nas configurações do projeto são escolha dele: não ficam escondidas pelo
  // resumo por percurso.
  const etiquetasEscolhidas = p.settings?.etiquetasMep !== undefined && (p.settings.etiquetasMep.tuboDn || p.settings.etiquetasMep.tuboCota || p.settings.etiquetasMep.tuboDeclividade || p.settings.etiquetasMep.tuboSistema);
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || hidden?.has(e.id)) continue;
    const familia = p.componentFamilies?.[e.familyId];
    const noNivel = e.levelId === levelId;
    const prumada = ehPrumadaDoComponente(p, e);
    const prumadaForaDoNivel = !noNivel && prumada && prumadaAtravessaNivel(p, e, zNivel);
    if (noNivel || prumadaForaDoNivel) {
      if (noNivel && ehFamiliaPlacaDePlanta(familia)) {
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
          registrarBalaoDePlaca(baloes, des.desenho, simplificada, iFills, iStrokes, iLabels, e.chamadaPlaca !== undefined, { x: e.x, y: e.y });
          continue;
        }
      }
      const dominioEl = dominioDoComponente(p, e);
      const sistemaEl = sistemas?.get(e.id) ?? (dominioEl ? SIGLA_DO_DOMINIO[dominioEl] ?? dominioEl : undefined);
      const semEtiquetaTubo = semRotuloDoPercurso.has(e.id) && !etiquetasEscolhidas;
      const eletroduto = familia?.categoria === 'eletroduto';
      const semDn = legivel && tubo.etiquetas && familia && ehEletrodutoEletrico(familia);
      const base: OpcoesTubo = semDn ? { ...tubo, etiquetas: { ...tubo.etiquetas!, tuboDn: false } } : tubo;
      const opc: OpcoesTubo = ligadas
        ? { ...base, ...(eletroduto && !etiquetasEscolhidas && dnPredominante !== null ? { dnOmitido: dnPredominante } : {}), sink: etq, sistema: sistemaEl, prumadaRotulada: prumada, ...(semEtiquetaTubo ? { semEtiquetaTubo } : {}) }
        : semEtiquetaTubo ? { ...base, semEtiquetaTubo } : base;
      const inicioFills = fills.length;
      const inicioAereos = aereos.length;
      const inicioStrokes = strokes.length;
      const daRede = ehDeInstalacao(p, e);
      desenharComponenteEmPlanta(p, e, daRede ? temaDasRedes(theme) : theme, fills, strokes, sombreado, aereos, detalhe, aramado, labels, opc);
      // Linha própria das instalações na tabela de penas (espessura e cor); símbolo com peso definido na família mantém o dele.
      if (daRede && tubo.penaRede) aplicarPenaDasRedes(strokes, inicioStrokes, tubo.penaRede);
      if (baloes.tem) {
        const caixaSimbolo = caixaDasOpsDoComponente(fills, strokes, inicioFills, inicioAereos, aereos, inicioStrokes);
        if (caixaSimbolo) (familia?.categoria === 'mobiliario' ? baloes.caixasMoveis : baloes.caixas).push(caixaSimbolo);
      }
      if (ehFamiliaPreventivoComChamada(e.familyId)) {
        const simbolo = contornoDoSimboloDasOps(fills, strokes, inicioFills, inicioStrokes);
        const ops = chamadaPreventivaEmCache(p, e, lang, escala, numeros.get(e.id) ?? 1, theme);
        const inicioLabels = labels.length, iFills = fills.length, iStrokes = strokes.length;
        fills.push(...ops.fills); strokes.push(...ops.strokes); labels.push(...ops.labels);
        registrarBalaoPreventivo(baloes, ops, iFills, iStrokes, inicioLabels, e.chamadaPlaca !== undefined, simbolo, { x: e.x, y: e.y });
      }
      if (medirPecas) {
        const caixa = caixaDasOpsDoComponente(fills, strokes, inicioFills, inicioAereos, aereos, inicioStrokes);
        if (caixa) obstaculos.push(caixa);
      }
      const chaveVertical = `${e.x.toFixed(2)}|${e.y.toFixed(2)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
      const rotula = prumada && prumadaLevaRotulo(p, e, familia, (v) => ehPrumadaDoComponente(p, v)) && !(eletroduto && prumadasEletricas.has(chaveVertical));
      if (rotula && eletroduto) prumadasEletricas.add(chaveVertical);
      const rotulo = rotula ? rotuloDaPrumada(p, e, familia, escala, ligadas ? tubo.etiquetas : undefined, sistemas?.get(e.id)) : null;
      if (rotulo) rotulosDePrumada.push({ label: rotulo, prioridade: 0 });
      // Na planta elétrica o furo de laje de uma caixa ou tubo do teto de baixo só polui o desenho.
    } else if (familia?.aberturaVertical !== undefined && !(legivel && familia.disciplina === 'eletrico') && componenteAtravessaCota(p, e, zNivel)) {
      desenharProjecaoDoComponente(p, e, zNivel, theme, strokes);
    }
  }
  const ambientes = baloes.tem && baloes.pendentes.length > 0 ? ambientesDoNivel(p, levelId).flatMap((r) => (r.polygon ? [r.polygon] : [])) : [];
  posicionarBaloesDasChamadas(fills, strokes, labels, baloes.pendentes, baloes.caixas, escala, tubo.quadro, tubo.segmentosArquitetura, {
    caixasExternas: obstaculosExternos, caixasPlacas: baloes.caixasPlacas, caixasMoveis: baloes.caixasMoveis, ambientes,
  });
  if (ligadas) {
    if (!legivel) etq.push(...etiquetasDeCircuitos(p, levelId, hidden, tubo.escala!, tubo.etiquetas!, lang));
    if (tubo.etiquetas?.altura === true) etq.push(...etiquetasDeAltura(p, levelId, hidden, tubo.escala!, lang));
    if (tubo.etiquetas?.letraComando === true && !legivel) etq.push(...etiquetasDeComando(p, levelId, hidden, tubo.escala!));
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
    const lista = comoEtiquetasDeTubo(p, levelId, escala, ajustarEtiquetasAoAmbiente(p, levelId, mesclarEtiquetasMep(etq)), !etiquetasEscolhidas);
    const posicionadas = posicionarEtiquetasMep(lista, undefined, {
      obstaculos,
      segmentos: segmentosExternos.length === 0 && strokes.length === 0 ? undefined : [...segmentosExternos, ...strokes],
    });
    labels.push(...posicionadas.labels);
    for (const l of posicionadas.labels) { const c = caixaDaEtiqueta(l); if (c) obstaculos.push(c); }
    // Linha de chamada das etiquetas que precisaram sair do lugar para não cobrir outra.
    for (const linha of posicionadas.leaders) {
      chamadas.push(linha);
      strokes.push({ pts: [linha.from, linha.to], closed: false, widthPx: 1, color: theme.inkSoft, alpha: 0.75 });
    }
  }
  posicionarRotulosDePrumada(p, levelId, escala, rotulosDePrumada, obstaculos, { labels, strokes }, theme.inkSoft, chamadas);
  // Comandos de iluminação (ficha M56): a linha interruptor → luminária é camada fixa da planta, na cor do circuito da
  // luminária. `hidden` já traz a disciplina, o Hide in View e o filtro de sistemas, então a linha segue a mesma visibilidade.
  // Na planta elétrica a letra já identifica o comando: as linhas tracejadas só entram se o projeto pedir.
  const letraBasta = legivel && categoriasDoPonto(p).letra && p.dimensionamentoEletrico?.fiacao?.linhasDeComandoNaFolha !== true;
  if (!letraBasta) strokes.push(...linhasDeComandoNaPlanta(p, levelId, hidden, theme.inkSoft));
  // O eletroduto chega contínuo até a borda da luminária, sem atravessar o símbolo.
  const fios = legivel && fiacao ? apararEletrodutos(strokes, fiacao.bordas, fiacao.quadros, fiacao.strokes) : (fiacao?.strokes ?? []);
  // Fiação: chamadas fora do eletroduto, em mm de papel pela escala da vista.
  if (fiacao) { strokes.push(...fios, ...encostosDosLigadosAoQuadro(p, levelId, hidden, fiacao.quadros, theme)); labels.push(...fiacao.labels); }
  // O véu na cor do circuito cobre o símbolo: a planta elétrica identifica o circuito pelo número.
  const circuitos = legivel ? { fills: [], strokes: [] } : destaquesDeCircuitos(p, levelId, hidden);
  return { fills: [...aereos, ...fills, ...circuitos.fills], strokes: [...strokes, ...circuitos.strokes], labels, ...(legivel && fiacao ? { ambientes: fiacao.ambientes } : {}) };
}
