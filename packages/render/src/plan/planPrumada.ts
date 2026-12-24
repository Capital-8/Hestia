import { ligacoesDoComponenteNoMundo, resolverComponente, extensaoVerticalDoComponente, secoesDoComponenteNoZ, valorDaFamilia } from '@hestia/engine';
import { levelElevation, matrizDoComponente, type Component, type Familia, type Project, wallThicknessOf } from '@hestia/model';
import { ancoraEtiquetaTubo, posicionarEtiquetasMep, type EtiquetaMep } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';

/** Marcador de prumada (marcadores de água, esgoto, gás, incêndio...): aparece em todos os pavimentos que atravessa. */
export const ehFamiliaPrumada = (familiaId: string): boolean => familiaId.startsWith('fam_prumada_');

/**
 * Prumada em planta: o marcador de família (`fam_prumada_*`) e o trecho de tubo/eletroduto traçado na vertical
 * (ferramenta Tubo entre cotas diferentes), que também atravessa os pavimentos como prumada.
 */
export function ehPrumadaDoComponente(p: Project, c: Component): boolean {
  if (ehFamiliaPrumada(c.familyId)) return true;
  const fam = p.componentFamilies?.[c.familyId];
  if (!fam || (fam.categoria !== 'tubulacao' && fam.categoria !== 'eletroduto')) return false;
  const inc = c.inclinacao?.[0];
  if (typeof inc === 'number' && Number.isFinite(inc)) return Math.abs(Math.sin(inc)) < 0.05;
  return Math.abs((matrizDoComponente(c)[10] ?? 0)) > 0.99;
}

/** Faixa vertical da prumada por instância (projeto imutável/famílias e nível): subir de pavimento não resolve de novo. */
const EXTENSAO_PRUMADA = new WeakMap<Component, { familias: unknown; elevacao: number; ext: { z0: number; z1: number } | null }>();

/** A prumada ocupa a cota do pavimento (do seu pé ao topo declarado), inclusive as pontas. */
export function prumadaAtravessaNivel(p: Project, c: Component, zNivel: number): boolean {
  const elevacao = levelElevation(p, c.levelId);
  const guardada = EXTENSAO_PRUMADA.get(c);
  let ext = guardada && guardada.familias === p.componentFamilies && guardada.elevacao === elevacao ? guardada.ext : undefined;
  if (ext === undefined) {
    ext = extensaoVerticalDoComponente(p, c);
    EXTENSAO_PRUMADA.set(c, { familias: p.componentFamilies, elevacao, ext });
  }
  return ext !== null && ext.z0 <= zNivel + 1e-6 && ext.z1 >= zNivel - 1e-6;
}

/** Projeção tracejada de um componente de outro pavimento que atravessa a cota deste (ex.: chaminé na planta de cima). */
export function desenharProjecaoDoComponente(p: Project, c: Component, zNivel: number, theme: PlanTheme, strokes: StrokeOp[]): void {
  for (const ring of secoesDoComponenteNoZ(p, c, zNivel, 0)) {
    if (ring.length >= 3) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.75, dash: [4, 3] });
  }
}

/** Nome curto do marcador de prumada por sistema. */
export const NOME_PRUMADA: Readonly<Record<string, string>> = {
  fam_prumada_af: 'Água fria', fam_prumada_aq: 'Água quente', fam_prumada_esgoto: 'Esgoto', fam_prumada_vent: 'Ventilação',
  fam_prumada_pluvial: 'Pluvial', fam_prumada_gas: 'Gás', fam_prumada_inc: 'Incêndio',
};

/** Nome curto do sistema de uma prumada feita por tubo (pelo domínio das portas da família). */
const NOME_DOMINIO: Readonly<Record<string, string>> = {
  agua_fria: 'Água fria', agua_quente: 'Água quente', esgoto: 'Esgoto', ventilacao: 'Ventilação', pluvial: 'Pluvial',
  gas: 'Gás', incendio: 'Incêndio', eletroduto: 'Eletroduto', eletrocalha: 'Eletrocalha',
};

const CATEGORIAS_DE_PECA = new Set(['loucas', 'equipamento', 'dispositivo_eletrico', 'luminaria']);

/**
 * O que há do lado de uma ponta do tubo: quantas peças são atendidas, se por ali chega a alimentação (ponta aberta, reservatório,
 * prumada ou peça que produz no sistema, como o aquecedor) e se a própria ponta está solta.
 */
function ladoDaPonta(p: Project, c: Component, portaId: string, dominio: string): { pecas: number; rede: boolean; solta: boolean } {
  const inicio = c.ligacoes?.[portaId]?.componenteId;
  const lado = { pecas: 0, rede: inicio === undefined, solta: inicio === undefined };
  if (inicio === undefined) return lado;
  const vistos = new Set<string>([c.id, inicio]);
  const fila = [inicio];
  for (let i = 0; i < fila.length; i++) {
    const e = p.elements[fila[i]!];
    if (e?.kind !== 'component') continue;
    const categoria = p.componentFamilies?.[e.familyId]?.categoria ?? '';
    const ligadas = Object.entries(e.ligacoes ?? {});
    // Só a peça precisa das portas resolvidas: tubo e conexão custam só a visita.
    const portas = CATEGORIAS_DE_PECA.has(categoria) ? ligacoesDoComponenteNoMundo(resolverComponente(p, e), e) : null;
    if (portas) {
      if (portas.some((q) => q.dominio === dominio && q.fluxo === 'saida')) lado.rede = true;
      else lado.pecas++;
    } else if (categoria === 'reservatorio' || ehFamiliaPrumada(e.familyId)) lado.rede = true;
    else if ((categoria === 'tubulacao' || categoria === 'eletroduto') && ligadas.length < 2) lado.rede = true;
    for (const [porta, l] of ligadas) {
      // Uma peça (ralo, caixa, aquecedor) só deixa passar pelas bocas do mesmo sistema.
      if (vistos.has(l.componenteId) || (portas && portas.find((q) => q.id === porta)?.dominio !== dominio)) continue;
      vistos.add(l.componenteId);
      fila.push(l.componenteId);
    }
  }
  return lado;
}

/**
 * Sentido escrito na prumada: o caminho do que corre no tubo, nunca o sentido em que ele foi desenhado. O marcador
 * `fam_prumada_*` vale pela pose (de pé sobe, invertido desce). No tubo ligado, esgoto e pluvial correm por gravidade (sempre
 * desce) e a ventilação sempre sobe. Nos demais sistemas vai da rede que alimenta até o ponto atendido (sobe quando o ponto está acima).
 */
export function sentidoDaPrumada(p: Project, c: Component): 'sobe' | 'desce' {
  const pelaPose = () => (matrizDoComponente(c)[10]! >= 0 ? 'sobe' : 'desce');
  if (ehFamiliaPrumada(c.familyId)) return pelaPose();
  const [a, b] = ligacoesDoComponenteNoMundo(resolverComponente(p, c), c);
  if (!a || !b) return pelaPose();
  // Trecho sem nenhuma ligação não diz de onde vem nem para onde vai: acima do piso do nível sobe.
  const peloPiso = () => ((a.posicaoMundo[2] + b.posicaoMundo[2]) / 2 >= levelElevation(p, c.levelId) ? 'sobe' : 'desce');
  if (Object.keys(c.ligacoes ?? {}).length === 0) return peloPiso();
  if (a.dominio === 'esgoto' || a.dominio === 'pluvial') return 'desce';
  if (a.dominio === 'ventilacao') return 'sobe';
  const la = ladoDaPonta(p, c, a.id, a.dominio);
  const lb = ladoDaPonta(p, c, b.id, b.dominio);
  // Negativo: o ponto atendido está do lado de `a`. Sem nenhuma peça, a ponta solta é o ponto à espera dela.
  const porRede = Number(la.rede) - Number(lb.rede);
  const ordem = la.pecas + lb.pecas === 0 ? Number(lb.solta) - Number(la.solta) || porRede : porRede || la.pecas - lb.pecas;
  if (ordem === 0) return peloPiso();
  const [ponto, rede] = ordem < 0 ? [a, b] : [b, a];
  return ponto.posicaoMundo[2] >= rede.posicaoMundo[2] ? 'sobe' : 'desce';
}

/** Rótulo curto da prumada na planta: nome do sistema, DN e sentido (sobe/desce), ao lado do anel. */
export function rotuloDaPrumada(p: Project, c: Component, familia: Familia | undefined, escala: number): LabelOp | null {
  const dominio = familia?.ligacoes?.find((l) => typeof l.dominio === 'string')?.dominio;
  const nome = NOME_PRUMADA[c.familyId] ?? (dominio ? NOME_DOMINIO[dominio] : undefined) ?? (c.mark?.trim() || familia?.nome?.trim() || 'Prumada');
  const dn = typeof c.values?.DN === 'number' && Number.isFinite(c.values.DN)
    ? c.values.DN
    : familia
      ? valorDaFamilia(familia, c.typeId, 'DN', 0)
      : 0;
  const sentido = sentidoDaPrumada(p, c);
  const partes = [nome, ...(dn > 0 ? [`DN ${Math.round(dn)}`] : []), sentido];
  const ancora = ancoraEtiquetaTubo({ x: c.x, y: c.y }, undefined, Math.max(dn, 0) / 2000, escala);
  return { at: ancora.at, text: partes.join(' · '), rotation: ancora.rotation, tone: 'soft', center: true, papel: ancora.papel };
}

/** Passos (mm de papel) do rótulo de prumada: anéis cada vez maiores até achar lugar fora de peças e paredes. */
const PASSOS_PRUMADA_MM: readonly (readonly [number, number])[] = [4, 8, 12, 17, 23, 30].flatMap((r) =>
  ([[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([x, y]) => [x * r, y * r] as const),
);

/** Segmento `a`–`b` como caixas curtas de meia largura `meia` (trecho inclinado não vira um bloco do tamanho do ambiente). */
function caixasAoLongo(a: readonly [number, number], b: readonly [number, number], meia: number, caixas: CaixaRotulo[]): void {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3));
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [a[0] + ((b[0] - a[0]) * i) / n, a[0] + ((b[0] - a[0]) * (i + 1)) / n];
    const [y0, y1] = [a[1] + ((b[1] - a[1]) * i) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n];
    caixas.push({ minX: Math.min(x0, x1) - meia, minY: Math.min(y0, y1) - meia, maxX: Math.max(x0, x1) + meia, maxY: Math.max(y0, y1) + meia });
  }
}

/** O que o rótulo de prumada não pode cobrir além das peças: paredes e o eixo de cada tubo do nível. */
function caixasDeParedesETubos(p: Project, levelId: string): CaixaRotulo[] {
  const caixas: CaixaRotulo[] = [];
  for (const e of Object.values(p.elements)) {
    if ((e.kind !== 'wall' && e.kind !== 'component') || e.levelId !== levelId) continue;
    if (e.kind === 'wall') {
      const tipo = p.wallTypes[e.typeId];
      caixasAoLongo([e.a.x, e.a.y], [e.b.x, e.b.y], (tipo ? wallThicknessOf(tipo) : 0.15) / 2, caixas);
      continue;
    }
    const categoria = p.componentFamilies?.[e.familyId]?.categoria;
    if (categoria !== 'tubulacao' && categoria !== 'eletroduto') continue;
    const [a, b] = ligacoesDoComponenteNoMundo(resolverComponente(p, e), e);
    if (!a || !b) continue;
    const dn = typeof e.values?.DN === 'number' ? e.values.DN : 50;
    caixasAoLongo([a.posicaoMundo[0], a.posicaoMundo[1]], [b.posicaoMundo[0], b.posicaoMundo[1]], dn / 2000, caixas);
  }
  return caixas;
}

/** Põe os rótulos de prumada nos primeiros lugares livres de peças, paredes, tubos e demais etiquetas, com a linha de chamada. */
export function posicionarRotulosDePrumada(p: Project, levelId: string, escala: number, rotulos: EtiquetaMep[], obstaculos: readonly CaixaRotulo[], saida: { labels: LabelOp[]; strokes: StrokeOp[] }, cor: string): void {
  if (rotulos.length === 0) return;
  // Folga de 2 mm de papel: o texto não encosta no traço.
  const folga = (2 * escala) / 1000;
  const ocupado = [...obstaculos, ...caixasDeParedesETubos(p, levelId)].map((c) => ({ minX: c.minX - folga, minY: c.minY - folga, maxX: c.maxX + folga, maxY: c.maxY + folga }));
  const { labels, leaders } = posicionarEtiquetasMep(rotulos, PASSOS_PRUMADA_MM, { obstaculos: ocupado });
  saida.labels.push(...labels);
  for (const linha of leaders) saida.strokes.push({ pts: [linha.from, linha.to], closed: false, widthPx: 1, color: cor, alpha: 0.75 });
}
