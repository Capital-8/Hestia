import { categoriaDaFamilia, ligacoesDoComponenteNoMundo, resolverComponente, extensaoVerticalDoComponente, secoesDoComponenteNoZ, valorDaFamilia } from '@hestia/engine';
import { ETIQUETAS_MEP_PADRAO, levelElevation, matrizDoComponente, type Component, type EtiquetasMep, type Familia, type Project } from '@hestia/model';
import { ancoraEtiquetaTubo, caixaDaEtiqueta, posicionarEtiquetasMep, textoEtiquetaTubo, type EtiquetaMep, type EtiquetasPosicionadas, type LinhaDeChamada } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import { caixasDeParedesETubos } from './planEtiquetasTubo.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';

/** Marcador de prumada (marcadores de água, esgoto, gás, incêndio...): aparece em todos os pavimentos que atravessa. */
export const ehFamiliaPrumada = (familiaId: string): boolean => familiaId.startsWith('fam_prumada_');

/**
 * Prumada em planta: o marcador de família (`fam_prumada_*`) e o trecho RETO de tubo/eletroduto traçado na vertical
 * (ferramenta Tubo entre cotas diferentes), que também atravessa os pavimentos como prumada. Curva, tê e luva não são.
 */
export function ehPrumadaDoComponente(p: Project, c: Component): boolean {
  if (ehFamiliaPrumada(c.familyId)) return true;
  if (categoriaDaFamilia(c.familyId) !== null) return false;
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

/**
 * Cotas de toda a subida: o trecho, as peças nas pontas (a curva leva a cota até o eixo do trecho deitado) e os trechos de pé
 * seguintes no mesmo ponto. Para no primeiro trecho deitado ou aparelho.
 */
function cotasDaSubida(p: Project, c: Component): number[] {
  const z: number[] = [];
  const vistos = new Set<string>([c.id]);
  const fila: Component[] = [c];
  for (let i = 0; i < fila.length; i++) {
    const e = fila[i]!;
    for (const l of ligacoesDoComponenteNoMundo(resolverComponente(p, e), e)) z.push(l.posicaoMundo[2]);
    for (const { componenteId } of Object.values(e.ligacoes ?? {})) {
      const v = p.elements[componenteId];
      if (v?.kind !== 'component' || vistos.has(v.id)) continue;
      vistos.add(v.id);
      const peca = categoriaDaFamilia(v.familyId) !== null;
      if (peca || (ehPrumadaDoComponente(p, v) && Math.hypot(v.x - c.x, v.y - c.y) < 0.01)) fila.push(v);
    }
  }
  return z;
}

/** "sobe a z 2,00 m": a cota é a do fim do caminho (a mais alta se sobe, a mais baixa se desce). */
function sentidoComCota(p: Project, c: Component, sentido: 'sobe' | 'desce'): string {
  const z = cotasDaSubida(p, c);
  if (z.length < 2) return sentido;
  const [baixo, alto] = [Math.min(...z), Math.max(...z)];
  const [zInicio, zFim] = sentido === 'sobe' ? [baixo, alto] : [alto, baixo];
  return textoEtiquetaTubo({ zInicio, zFim, vertical: true, declividade: 0 }, { ...ETIQUETAS_MEP_PADRAO, tuboCota: true });
}

/**
 * Rótulo único da prumada na planta: nome do sistema, DN e sentido (sobe/desce), ao lado do anel. Com a etiqueta de cota ligada
 * o sentido ganha a cota de chegada; com a de sistema, ganha o nome dado pelo usuário.
 */
export function rotuloDaPrumada(p: Project, c: Component, familia: Familia | undefined, escala: number, etiquetas?: EtiquetasMep, sistema?: string): LabelOp | null {
  const dominio = familia?.ligacoes?.find((l) => typeof l.dominio === 'string')?.dominio;
  const nome = NOME_PRUMADA[c.familyId] ?? (dominio ? NOME_DOMINIO[dominio] : undefined) ?? (c.mark?.trim() || familia?.nome?.trim() || 'Prumada');
  const dn = typeof c.values?.DN === 'number' && Number.isFinite(c.values.DN)
    ? c.values.DN
    : familia
      ? valorDaFamilia(familia, c.typeId, 'DN', 0)
      : 0;
  const sentido = sentidoDaPrumada(p, c);
  const partes = [nome, ...(dn > 0 ? [`DN ${Math.round(dn)}`] : []), etiquetas?.tuboCota ? sentidoComCota(p, c, sentido) : sentido];
  if (etiquetas?.tuboSistema && sistema && sistema !== nome) partes.push(sistema);
  const ancora = ancoraEtiquetaTubo({ x: c.x, y: c.y }, undefined, Math.max(dn, 0) / 2000, escala);
  return { at: ancora.at, text: partes.join(' · '), rotation: ancora.rotation, tone: 'soft', center: true, papel: ancora.papel };
}

/** Passos (mm de papel) do rótulo de prumada: anéis cada vez maiores até achar lugar; os últimos valem para várias prumadas juntas. */
const aneis = (raios: readonly number[]): (readonly [number, number])[] => raios.flatMap((r) =>
  ([[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([x, y]) => [x * r, y * r] as const),
);
/** Ao lado, um pouco acima ou abaixo: a saída de uma pilha de rótulos sem a chamada atravessar o de baixo. */
const AO_LADO_MM: (readonly [number, number])[] = [24, 30].flatMap((x) => [-7, 7, -13, 13].flatMap((y) => [[x, y], [-x, y]] as const));
const PASSOS_PRUMADA_MM: readonly (readonly [number, number])[] = [...aneis([4, 8, 12, 17, 23]), ...AO_LADO_MM, ...aneis([30, 38, 47, 57, 68, 80])];

const ULTIMO_POSTO = new WeakMap<Project, EtiquetasPosicionadas & { chave: string }>();

/** Põe os rótulos de prumada nos primeiros lugares livres de peças, paredes, tubos e demais etiquetas, com a linha de chamada. */
export function posicionarRotulosDePrumada(p: Project, levelId: string, escala: number, rotulos: EtiquetaMep[], obstaculos: readonly CaixaRotulo[], saida: { labels: LabelOp[]; strokes: StrokeOp[] }, cor: string, linhas: readonly LinhaDeChamada[] = []): void {
  if (rotulos.length === 0) return;
  // Dois tubos no mesmo ponto não repetem o mesmo texto.
  const unicos = [...new Map(rotulos.map((r) => [`${r.label.text}|${r.label.at.x.toFixed(2)}|${r.label.at.y.toFixed(2)}`, r])).values()]; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  // Folga de 2 mm de papel: o texto não encosta no traço.
  const folga = (2 * escala) / 1000;
  const ocupado = [...obstaculos, ...caixasDeParedesETubos(p, levelId)].map((c) => ({ minX: c.minX - folga, minY: c.minY - folga, maxX: c.maxX + folga, maxY: c.maxY + folga }));
  const textos = saida.labels.map(caixaDaEtiqueta).filter((c): c is CaixaRotulo => c !== null);
  // Quadro a quadro nada muda: a procura de lugar só se repete quando alguma entrada muda.
  const chave = JSON.stringify([escala, unicos.map((r) => [r.label.text, r.label.at]), ocupado, textos, linhas]);
  let posto = ULTIMO_POSTO.get(p);
  if (posto?.chave !== chave) {
    posto = { chave, ...posicionarEtiquetasMep(unicos.map((r) => ({ ...r, posicionamento: { semCruzar: true } })), PASSOS_PRUMADA_MM, { obstaculos: ocupado, textos, linhas }) };
    ULTIMO_POSTO.set(p, posto);
  }
  const { labels, leaders } = posto;
  saida.labels.push(...labels);
  for (const linha of leaders) saida.strokes.push({ pts: [linha.from, linha.to], closed: false, widthPx: 1, color: cor, alpha: 0.75 });
}
