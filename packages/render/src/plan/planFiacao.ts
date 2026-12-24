import { eixoDoTrecho, fiacaoDoProjeto, tipoDoNoEletrico, configDaFiacao, type CondutorNoTrecho } from '@hestia/engine';
import { isComponent, isRoom, isWall, type Component, type ConjuntoSimbolos, type Id, type Lang, type PapelCondutor, type Project } from '@hestia/model';
import { pointInMulti, type MultiPolygon } from '@hestia/geom';
import { nomesDeAmbiente } from './planFiacaoAmbientes.ts';
import { letrasPorComando } from './planComandos.ts';
import { chaveDosGrupos, desenharGrupos, gruposDosCondutores, larguraDoTexto, TEXTO_FIO_MM, type DesenhoFios, type GrupoDeFios } from './planFiacaoGrupos.ts';
import { comprimentoDoPercurso, percursosDoNivel, pontoNoPercurso, type Percurso } from './planFiacaoPercursos.ts';
import { ehEletrico, pontosDoNivel, type PontoEletrico } from './planFiacaoPontos.ts';
import { Ocupacao, type CaixaMm, type SegmentoMm } from './planFiacaoPosicao.ts';
import { dnDoComponente } from './planTubosPercursos.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';

/*
 * Fiação e textos da planta elétrica: os fios saem FORA do eletroduto, numa chamada com traço horizontal (uma por percurso),
 * agrupados por circuito; percurso cheio ou sem espaço leva um número no círculo, listado na tabela "Legenda de fiação".
 * Os textos dos pontos e o diâmetro diferente do usual entram na mesma busca de espaço livre. Tudo em mm de papel; o
 * resultado fica em cache e só é refeito quando a parte elétrica ou a escala muda (tela e folha usam o mesmo desenho).
 */

/** Acima disto o grupo desenhado vira número no círculo. */
export const MAX_CIRCUITOS_NA_CHAMADA = 4;
export const RAIO_NUMERO_MM = 2.4;
const TEXTO_PONTO_MM = 2.1;
const LINHA_TEXTO_MM = 2.6;
const TRACO_FIO_MM = 0.22;
const TRACO_CHAMADA_MM = 0.13;

export interface ChamadaDeFiacao {
  trechoIds: Id[];
  modo: 'grupo' | 'numero';
  numero?: number;
  grupos: GrupoDeFios[];
}

export interface LinhaDaTabela {
  numero: number;
  grupos: GrupoDeFios[];
}

/** Texto colocado, com a caixa que ocupa (mm de papel); `conjunto` identifica as peças de um mesmo bloco. */
export interface TextoColocado {
  caixa: CaixaMm;
  tipo: 'ambiente' | 'ponto' | 'dn' | 'chamada' | 'numero';
  texto: string;
}

export interface LayoutEletrico {
  strokes: StrokeOp[];
  labels: LabelOp[];
  chamadas: ChamadaDeFiacao[];
  tabela: LinhaDaTabela[];
  secaoUsual: number;
  dnUsual: string | null;
  textos: TextoColocado[];
  simbolos: CaixaMm[];
  linhas: SegmentoMm[];
  /** Deslocamento (m) do nome de cada ambiente que saiu do lugar, pelo nome; só com `pontos`. */
  ambientes: Map<string, DeslocamentoDoAmbiente>;
}

export interface DeslocamentoDoAmbiente {
  x: number;
  y: number;
}

/** Move os rótulos de ambiente da planta para o lugar livre que o cálculo elétrico escolheu (cópias, na própria lista). */
export function reposicionarAmbientes(labels: LabelOp[], deAmbiente: ReadonlySet<LabelOp>, deslocamentos: ReadonlyMap<string, DeslocamentoDoAmbiente>): void {
  const porPonto = new Map<string, DeslocamentoDoAmbiente>();
  const chave = (l: LabelOp): string => `${l.at.x},${l.at.y}`;
  for (const l of deAmbiente) {
    const d = deslocamentos.get(l.text);
    if (d) porPonto.set(chave(l), d);
  }
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i]!;
    const d = deAmbiente.has(l) ? porPonto.get(chave(l)) : undefined;
    if (d) labels[i] = { ...l, at: { x: l.at.x + d.x, y: l.at.y + d.y } };
  }
}

export interface OpcoesDoLayout {
  /** Conjunto de símbolos da vista (muda o tamanho das caixas). */
  conjunto?: ConjuntoSimbolos;
  /** Escreve circuito, letra, potência nos pontos e o diâmetro diferente do usual (planta elétrica). */
  pontos?: boolean;
  lang?: Lang;
}

const vazio = (): LayoutEletrico => ({ strokes: [], labels: [], chamadas: [], tabela: [], secaoUsual: 2.5, dnUsual: null, textos: [], simbolos: [], linhas: [], ambientes: new Map() });

const moda = <T>(valores: Iterable<T>, padrao: T): T => {
  const n = new Map<T, number>();
  for (const v of valores) n.set(v, (n.get(v) ?? 0) + 1);
  let melhor = padrao;
  let max = 0;
  for (const [v, q] of n) if (q > max) [melhor, max] = [v, q];
  return melhor;
};

/** Seção e diâmetro mais comuns do projeto: não são escritos na planta, vão em nota. */
export function usuaisDoProjeto(p: Project): { secaoMm2: number; dn: string | null } {
  const fiacao = fiacaoDoProjeto(p);
  const secoes = Object.values(fiacao.trechos).flatMap((t) => t.condutores.map((c) => c.secaoMm2));
  const dns: string[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || !ehEletrico(p, e) || tipoDoNoEletrico(p, e) !== 'eletroduto') continue;
    const dn = dnDoComponente(e, p.componentFamilies?.[e.familyId]);
    if (dn !== '?') dns.push(dn);
  }
  return { secaoMm2: moda(secoes, 2.5), dn: moda<string | null>(dns, null) };
}

interface Contexto {
  oc: Ocupacao;
  k: number;
  escala: number;
  ink: string;
  out: LayoutEletrico;
}

const emModelo = (ctx: Contexto, x: number, y: number): { x: number; y: number } => ({ x: x / ctx.k, y: y / ctx.k });

function traco(ctx: Contexto, pts: readonly (readonly [number, number])[], mm: number, color: string, role: string, closed = false): void {
  ctx.out.strokes.push({ pts: pts.map(([x, y]) => emModelo(ctx, x, y)), closed, widthPx: 1, papel: { mm, escala: ctx.escala }, color, alpha: 1, role });
}

function rotulo(ctx: Contexto, x: number, y: number, text: string, mm: number): void {
  ctx.out.labels.push({ at: emModelo(ctx, x, y), text, color: ctx.ink, center: true, vcentro: true, papel: { escala: ctx.escala, fontMm: mm } });
}

function registrarTexto(ctx: Contexto, caixa: CaixaMm, tipo: TextoColocado['tipo'], texto: string): void {
  ctx.oc.texto(caixa);
  ctx.out.textos.push({ caixa, tipo, texto });
}

/** Nome do ambiente: no lugar de sempre se estiver livre; senão, o lugar livre mais perto dentro do ambiente. */
function colocarAmbiente(ctx: Contexto, nome: string, x: number, y: number, poligono: MultiPolygon, pode: boolean, graus: number): void {
  // O rótulo do ambiente começa no ponto e a linha de base passa por ele.
  const w = larguraDoTexto(nome, 2.6) + 1;
  // Nome em pé (ambiente estreito) lê de baixo para cima, ou ao contrário, a partir do mesmo ponto.
  const sen = Math.sin((graus * Math.PI) / 180);
  const em = (dx: number, dy: number): CaixaMm => {
    const [a, b] = [x + dx, y + dy];
    if (sen > 0.7) return { x0: a - 2.8, y0: b - 0.5, x1: a + 1.5, y1: b + w };
    if (sen < -0.7) return { x0: a - 1.5, y0: b - w, x1: a + 2.8, y1: b + 0.5 };
    return { x0: a - 0.5, y0: b - 1.5, x1: a + w, y1: b + 2.8 };
  };
  let escolhido: [number, number] = [0, 0];
  if (pode && ctx.oc.invasaoDaCaixa(em(0, 0)) > 0) {
    let melhor = Infinity;
    for (let i = -14; i <= 14; i++) {
      for (let j = -12; j <= 12; j++) {
        const dx = i * 2.5;
        const dy = j * 2.5;
        const c = em(dx, dy);
        const dentro = pointInMulti({ x: (c.x0 + c.x1) / 2 / ctx.k, y: (c.y0 + c.y1) / 2 / ctx.k }, poligono);
        const custo = (dentro ? 0 : 1000) + ctx.oc.invasaoDaCaixa(em(dx, dy)) * 300 + ctx.oc.paredesSob(em(dx, dy)) * 20 + Math.hypot(dx, dy);
        if (custo < melhor) [melhor, escolhido] = [custo, [dx, dy]];
      }
    }
    if (escolhido[0] !== 0 || escolhido[1] !== 0) ctx.out.ambientes.set(nome, { x: escolhido[0] / ctx.k, y: escolhido[1] / ctx.k });
  }
  registrarTexto(ctx, em(...escolhido), 'ambiente', nome);
}

/** Bloco de texto de um ponto: empilhado ou numa linha só, no primeiro lugar livre em volta do símbolo. */
function colocarPonto(ctx: Contexto, ponto: PontoEletrico): void {
  const s = { x0: ponto.caixa.minX * ctx.k, y0: ponto.caixa.minY * ctx.k, x1: ponto.caixa.maxX * ctx.k, y1: ponto.caixa.maxY * ctx.k };
  const cx = (s.x0 + s.x1) / 2;
  const cy = (s.y0 + s.y1) / 2;
  const formas = [ponto.linhas, ...(ponto.linhas.length > 1 ? [[ponto.linhas.join(' ')]] : [])];
  let melhor = null as { custo: number; caixa: CaixaMm; linhas: string[]; gap: number } | null;
  for (const gap of [0.4, 1.8, 3.5, 6, 9]) {
    for (const [f, linhas] of formas.entries()) {
      const w = Math.max(...linhas.map((l) => larguraDoTexto(l, TEXTO_PONTO_MM))) + 0.3;
      const h = linhas.length * LINHA_TEXTO_MM;
      const lugares: [number, number][] = [
        [s.x1 + gap, cy - h / 2], [s.x0 - gap - w, cy - h / 2], [cx - w / 2, s.y0 - gap - h], [cx - w / 2, s.y1 + gap],
        [s.x1 + gap * 0.5, s.y1 + gap * 0.5], [s.x1 + gap * 0.5, s.y0 - h - gap * 0.5], [s.x0 - w - gap * 0.5, s.y1 + gap * 0.5], [s.x0 - w - gap * 0.5, s.y0 - h - gap * 0.5],
      ];
      for (const [i, [x0, y0]] of lugares.entries()) {
        const caixa = { x0, y0, x1: x0 + w, y1: y0 + h };
        const custo = ctx.oc.invasaoDaCaixa(caixa) * 100 + gap * 2 + f * 2.5 + i * 0.2 + ctx.oc.paredesSob(caixa) * 3;
        if (!melhor || custo < melhor.custo) melhor = { custo, caixa, linhas, gap };
      }
    }
    if (melhor && melhor.custo < 100) break;
  }
  if (!melhor) return;
  const { caixa, linhas, gap } = melhor;
  const meio = (caixa.x0 + caixa.x1) / 2;
  linhas.forEach((l, i) => rotulo(ctx, meio, caixa.y1 - LINHA_TEXTO_MM * (i + 0.5), l, TEXTO_PONTO_MM));
  if (gap > 3) {
    const alvo: [number, number] = [Math.max(caixa.x0, Math.min(caixa.x1, cx)), Math.max(caixa.y0, Math.min(caixa.y1, cy))];
    traco(ctx, [[cx, cy], alvo], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
    ctx.oc.lider([cx, cy, alvo[0], alvo[1]]);
  }
  registrarTexto(ctx, caixa, 'ponto', linhas.join('\n'));
}

interface Lugar {
  custo: number;
  livre: boolean;
  ancora: [number, number];
  fim: [number, number];
  sx: number;
  caixa: CaixaMm;
}

const FRACOES = [0.5, 0.35, 0.65, 0.22, 0.78, 0.1, 0.9];

/** Melhor lugar de uma chamada ao longo do percurso: `caixaEm` diz o que ela ocupa a partir do fim da linha inclinada. */
function procurar(ctx: Contexto, percurso: Percurso, subidas: readonly number[], caixaEm: (x: number, y: number, sx: number, sy: number) => CaixaMm): Lugar {
  let melhor = null as Lugar | null;
  const comprimento = comprimentoDoPercurso(percurso);
  for (const d of subidas) {
    for (const t of comprimento > 0 ? FRACOES : [0.5]) {
      const [mx, my] = pontoNoPercurso(percurso, t);
      const a: [number, number] = [mx * ctx.k, my * ctx.k];
      const extra = Math.abs(t - 0.5) * 6 + (ctx.oc.dentroDeSimbolo(a[0], a[1]) ? 8 : 0);
      for (const sy of [1, -1]) {
        for (const sx of [1, -1]) {
          const fim: [number, number] = [a[0] + sx * d * 0.75, a[1] + sy * d];
          const caixa = caixaEm(fim[0], fim[1], sx, sy);
          const lider = ctx.oc.invasaoDoLider([a[0], a[1], fim[0], fim[1]]);
          const invasao = ctx.oc.invasaoDaCaixa(caixa);
          const livre = invasao === 0 && lider.proibido === 0;
          const custo = (livre ? 0 : 1000 + invasao * 50 + lider.proibido * 200) + d + extra + lider.peso + ctx.oc.paredesSob(caixa) * 2 + (sy < 0 ? 0.6 : 0) + (sx < 0 ? 0.3 : 0);
          if (!melhor || custo < melhor.custo) melhor = { custo, livre, ancora: a, fim, sx, caixa };
        }
      }
    }
    // Uma linha curta e livre já serve: subidas maiores só entram quando as menores não cabem.
    if (melhor && melhor.livre && melhor.custo < d + 5) break;
  }
  return melhor!;
}

function colocarGrupo(ctx: Contexto, percurso: Percurso, desenho: DesenhoFios): boolean {
  const largura = desenho.largura + 1;
  const lugar = procurar(ctx, percurso, [3.5, 5.5, 8, 11.5, 16, 22], (x, y, sx) => ({ x0: sx > 0 ? x : x - largura, x1: sx > 0 ? x + largura : x, y0: y + desenho.baixo, y1: y + desenho.alto }));
  if (!lugar.livre) return false;
  const [ex, ey] = lugar.fim;
  const x0 = lugar.caixa.x0 + 0.5;
  traco(ctx, [lugar.ancora, lugar.fim, [ex + lugar.sx * largura, ey]], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
  for (const t of desenho.tracos) traco(ctx, t.pts.map(([x, y]) => [x0 + x, ey + y] as const), TRACO_FIO_MM, t.cor, 'condutor');
  for (const t of desenho.textos) rotulo(ctx, x0 + t.x, ey + t.y, t.texto, t.mm);
  ctx.oc.lider([lugar.ancora[0], lugar.ancora[1], ex, ey]);
  registrarTexto(ctx, lugar.caixa, 'chamada', desenho.textos.map((t) => t.texto).join(' '));
  return true;
}

/** Círculo na ponta de uma linha inclinada; devolve o centro (o número é escrito depois). */
function colocarCirculo(ctx: Contexto, percurso: Percurso): [number, number] {
  const r = RAIO_NUMERO_MM;
  const centro = (x: number, y: number, sx: number, sy: number): [number, number] => [x + sx * r * 0.6, y + sy * r * 0.8];
  const lugar = procurar(ctx, percurso, [2.5, 4.5, 7, 10, 14, 19, 26], (x, y, sx, sy) => {
    const [cx, cy] = centro(x, y, sx, sy);
    return { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r };
  });
  const c: [number, number] = [(lugar.caixa.x0 + lugar.caixa.x1) / 2, (lugar.caixa.y0 + lugar.caixa.y1) / 2];
  const dist = Math.hypot(c[0] - lugar.ancora[0], c[1] - lugar.ancora[1]) || 1;
  const borda: [number, number] = [c[0] - ((c[0] - lugar.ancora[0]) * r) / dist, c[1] - ((c[1] - lugar.ancora[1]) * r) / dist];
  traco(ctx, [lugar.ancora, borda], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
  traco(ctx, Array.from({ length: 24 }, (_, i) => [c[0] + r * Math.cos((i * Math.PI) / 12), c[1] + r * Math.sin((i * Math.PI) / 12)] as const), TRACO_CHAMADA_MM, ctx.ink, 'chamada-circulo', true);
  ctx.oc.lider([lugar.ancora[0], lugar.ancora[1], borda[0], borda[1]]);
  return c;
}

/** Diâmetro diferente do usual: uma vez por percurso, afastado da linha. */
function colocarDn(ctx: Contexto, percurso: Percurso, texto: string): void {
  const w = larguraDoTexto(texto, TEXTO_PONTO_MM) + 0.4;
  const h = LINHA_TEXTO_MM;
  const lugar = procurar(ctx, percurso, [2.5, 4.5, 7, 10, 14], (x, y, sx, sy) => ({ x0: sx > 0 ? x : x - w, x1: sx > 0 ? x + w : x, y0: sy > 0 ? y : y - h, y1: sy > 0 ? y + h : y }));
  traco(ctx, [lugar.ancora, lugar.fim], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
  rotulo(ctx, (lugar.caixa.x0 + lugar.caixa.x1) / 2, (lugar.caixa.y0 + lugar.caixa.y1) / 2, texto, TEXTO_PONTO_MM);
  ctx.oc.lider([lugar.ancora[0], lugar.ancora[1], lugar.fim[0], lugar.fim[1]]);
  registrarTexto(ctx, lugar.caixa, 'dn', texto);
}

function calcular(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number, ink: string, opc: OpcoesDoLayout): LayoutEletrico {
  const out = vazio();
  const fiacao = fiacaoDoProjeto(p);
  const marcas = p.dimensionamentoEletrico?.fiacao?.marcasNaPlanta !== false;
  if (!marcas && !opc.pontos) return out;
  const k = 1000 / escala;
  const ctx: Contexto = { oc: new Ocupacao(), k, escala, ink, out };
  for (const e of Object.values(p.elements)) {
    if (isWall(e) && e.levelId === levelId) ctx.oc.parede([e.a.x * k, e.a.y * k, e.b.x * k, e.b.y * k]);
    if (!isComponent(e) || e.levelId !== levelId || hidden?.has(e.id) || !ehEletrico(p, e)) continue;
    const tipo = tipoDoNoEletrico(p, e);
    if (tipo !== 'eletroduto' && tipo !== 'eletrocalha') continue;
    const eixo = eixoDoTrecho(p, e);
    if (!eixo || Math.hypot(eixo[1][0] - eixo[0][0], eixo[1][1] - eixo[0][1]) < 1e-4) continue;
    const s: SegmentoMm = [eixo[0][0] * k, eixo[0][1] * k, eixo[1][0] * k, eixo[1][1] * k];
    ctx.oc.linha(s);
    out.linhas.push(s);
  }
  const pontos = pontosDoNivel(p, levelId, hidden, escala, opc.lang ?? 'pt', opc.conjunto);
  for (const q of pontos) {
    // Um símbolo fino (caixa vista de lado) ainda ocupa pelo menos um milímetro em cada direção.
    const [fx, fy] = [Math.max(0, 1 - (q.caixa.maxX - q.caixa.minX) * k) / 2, Math.max(0, 1 - (q.caixa.maxY - q.caixa.minY) * k) / 2];
    const c = { x0: q.caixa.minX * k - fx, y0: q.caixa.minY * k - fy, x1: q.caixa.maxX * k + fx, y1: q.caixa.maxY * k + fy };
    ctx.oc.simbolo(c);
    out.simbolos.push(c);
  }
  for (const a of nomesDeAmbiente(p, levelId, escala)) colocarAmbiente(ctx, a.nome, a.x * k, a.y * k, a.poligono, opc.pontos === true, a.graus);
  // Primeiro os pontos (ficam junto do símbolo), depois o diâmetro e por fim as chamadas, que podem ir mais longe.
  if (opc.pontos) for (const q of pontos) if (q.linhas.length > 0) colocarPonto(ctx, q);
  if (!marcas) return out;
  const usuais = usuaisDoProjeto(p);
  out.secaoUsual = usuais.secaoMm2;
  out.dnUsual = usuais.dn;
  const percursos = percursosDoNivel(p, levelId, hidden, fiacao);
  if (opc.pontos) {
    for (const r of percursos) {
      const dns = new Set(r.trechoIds.map((id) => p.elements[id] as Component).map((e) => dnDoComponente(e, p.componentFamilies?.[e.familyId])));
      for (const dn of dns) if (dn !== '?' && usuais.dn !== null && dn !== usuais.dn) colocarDn(ctx, r, `DN ${dn}`);
    }
  }
  const letras = new Map<Id, string>();
  for (const l of p.levels) for (const [id, letra] of letrasPorComando(p, l.id)) if (l.id === levelId || !letras.has(id)) letras.set(id, letra);
  const cores = configDaFiacao(p).cores;
  const proprias = p.dimensionamentoEletrico?.fiacao?.cores ?? {};
  // Preto para fase, retorno e viajante (a forma do traço os distingue); azul e verde para neutro e terra; a cor do projeto vale.
  const cor = (c: CondutorNoTrecho): string => proprias[c.papel as PapelCondutor] ?? (c.papel === 'neutro' || c.papel === 'terra' ? cores[c.papel] : ink);
  const itens = percursos.filter((r) => (fiacao.trechos[r.trechoIds[0]!]?.condutores.length ?? 0) > 0).map((r) => ({ r, grupos: gruposDosCondutores(fiacao.trechos[r.trechoIds[0]!]!.condutores, (id) => p.circuitosEletricos?.[id]?.nome ?? id, (id) => (id === undefined ? undefined : letras.get(id)), cor) }));
  // Os mais largos e, entre eles, os de percurso curto escolhem primeiro: são os que têm menos lugar.
  itens.sort((a, b) => b.grupos.length - a.grupos.length || comprimentoDoPercurso(a.r) - comprimentoDoPercurso(b.r) || a.r.trechoIds[0]!.localeCompare(b.r.trechoIds[0]!));
  const numerados: { chamada: ChamadaDeFiacao; centro: [number, number] }[] = [];
  for (const { r, grupos } of itens) {
    const cheio = grupos.length > MAX_CIRCUITOS_NA_CHAMADA;
    if (!cheio && colocarGrupo(ctx, r, desenharGrupos(grupos, usuais.secaoMm2))) {
      out.chamadas.push({ trechoIds: r.trechoIds, modo: 'grupo', grupos });
      continue;
    }
    const centro = colocarCirculo(ctx, r);
    const chamada: ChamadaDeFiacao = { trechoIds: r.trechoIds, modo: 'numero', grupos };
    out.chamadas.push(chamada);
    registrarTexto(ctx, { x0: centro[0] - RAIO_NUMERO_MM, y0: centro[1] - RAIO_NUMERO_MM, x1: centro[0] + RAIO_NUMERO_MM, y1: centro[1] + RAIO_NUMERO_MM }, 'numero', '');
    numerados.push({ chamada, centro });
  }
  // Números de cima para baixo e da esquerda para a direita; o mesmo conjunto de fios repete o número.
  numerados.sort((a, b) => Math.round(b.centro[1] / 12) - Math.round(a.centro[1] / 12) || a.centro[0] - b.centro[0]);
  const numeros = new Map<string, number>();
  for (const { chamada, centro } of numerados) {
    const chave = chaveDosGrupos(chamada.grupos);
    let n = numeros.get(chave);
    if (n === undefined) {
      n = numeros.size + 1;
      numeros.set(chave, n);
      out.tabela.push({ numero: n, grupos: chamada.grupos });
    }
    chamada.numero = n;
    rotulo(ctx, centro[0], centro[1], String(n), TEXTO_FIO_MM + 0.2);
  }
  return out;
}

const REFS = new WeakMap<object, number>();
let proxima = 1;
const ref = (o: object | undefined): number => {
  if (!o) return 0;
  let id = REFS.get(o);
  if (id === undefined) REFS.set(o, (id = proxima++));
  return id;
};

/** Só o que muda o desenho elétrico: mover um móvel, por exemplo, não refaz as chamadas. */
function assinatura(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined): string {
  const partes: (number | string)[] = [ref(p.circuitosEletricos), ref(p.comandosEletricos), ref(p.dimensionamentoEletrico), ref(p.quadrosEletricos), ref(p.componentFamilies), JSON.stringify(p.settings?.etiquetasMep ?? null)];
  for (const e of Object.values(p.elements)) {
    if (isRoom(e) && e.levelId === levelId) partes.push(ref(e));
    else if (isComponent(e) && ehEletrico(p, e)) partes.push(ref(e), hidden?.has(e.id) ? 'h' : '');
  }
  return partes.join(',');
}

const CACHE = new Map<string, { assinatura: string; layout: LayoutEletrico }>();
const TETO_CACHE = 16;
const estatisticas = { calculos: 0, acertos: 0 };

export function estatisticasLayoutEletrico(): { calculos: number; acertos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasLayoutEletrico(): void {
  estatisticas.calculos = 0;
  estatisticas.acertos = 0;
  CACHE.clear();
}

/** Chamadas de fiação (e, com `pontos`, os textos dos pontos) do pavimento na escala da vista. */
export function layoutEletrico(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number, theme: Pick<PlanTheme, 'ink'>, opc: OpcoesDoLayout = {}): LayoutEletrico {
  if (!p.circuitosEletricos || !(escala > 0)) return vazio();
  const chave = `${levelId}|${escala}|${theme.ink}|${opc.pontos === true}|${opc.lang ?? ''}|${ref(opc.conjunto)}`;
  const sig = assinatura(p, levelId, hidden);
  const guardado = CACHE.get(chave);
  if (guardado && guardado.assinatura === sig) {
    estatisticas.acertos += 1;
    return guardado.layout;
  }
  estatisticas.calculos += 1;
  const layout = calcular(p, levelId, hidden, escala, theme.ink, opc);
  CACHE.delete(chave);
  CACHE.set(chave, { assinatura: sig, layout });
  if (CACHE.size > TETO_CACHE) CACHE.delete(CACHE.keys().next().value!);
  return layout;
}
