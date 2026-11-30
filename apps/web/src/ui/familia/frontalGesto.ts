import type { PecaResolvida } from '@hestia/engine';
import {
  cortesDaFachada,
  dividirVaoEmIguais,
  dividirVaoNaCota,
  encontrarVao,
  parteNaPosicao,
  type CorteDaFachada,
  type Familia,
  type RetanguloMm,
  type VaoResolvido,
} from '@hestia/model';
import type { AlvoSelecao3D, ModoInteracao3DFamilia } from '@hestia/render';
import type { CamadaFamilia } from './camadas.ts';
import { foiClique, pontoComSnap, posicaoDoCorte, retanguloDoArrasto, type PontoMm } from './fachadaDesenho.ts';
import {
  contextoDaFachada,
  corteSobPonto,
  eixoDoCorteNovo,
  opcoesDaGaveta,
  opcoesDaPorta,
  opcoesDoGesto,
  receitaCriarCorte,
  receitaDesenharGavetas,
  receitaDesenharPorta,
  receitaMoverCorte,
  receitaRemoverCorte,
  retanguloDaGavetaNoGesto,
  retanguloDaPortaNoGesto,
  textoCotaCorte,
  textoCotaGavetas,
  textoCotaPorta,
  type EstadoDaPorta,
  type Tradutor,
} from './fachadaGestoNucleo.ts';
import { frontalClassesDaCamada, sondaDoFrontal } from './frontalSelecao.ts';
import { pecasSobOPonto, retanguloDoVao, vaoFolhaNoPonto, type PecaFrontal } from './frontalVista.ts';
import { alvosDeSnap, calcularMover, ehDivisaoMovel, GRADE_MM, pecaPodeSerArrastada, type AlvoSnap, type EixoPeca3, type ResultadoMover } from './pecaArrasto.ts';
import { contextoDaDivisao, limitarEspacoDoContexto, type ContextoDivisao } from './pecaArrastoGravar.ts';
import type { PecaClicada } from './selecaoAplicar.ts';
import { decidirSelecao, type DecisaoSelecao } from './selecaoClique.ts';

/*
 * Gestos da VISTA FRONTAL 2D editável, sem tela e sem estado do React: o componente entrega o ponto em mm (já convertido
 * pelo quadro) e as teclas; o controle devolve o que desenhar (fantasma, guia, prévia) e, ao soltar, o EFEITO a gravar
 * (um passo de desfazer). A regra de desenhar porta, dividir a frente e mover prateleira vem das mesmas funções do 3D
 * (`fachadaGestoNucleo.ts`, `pecaArrasto.ts`): o mesmo arraste dá o mesmo resultado nas duas vistas.
 */

export type FerramentaFrontal = 'selecionar' | 'porta' | 'gaveta' | 'dividir' | 'prateleira' | 'divisoria' | 'so3d';

/** Que gesto a vista frontal faz para o modo da ferramenta ativa (as ferramentas só do 3D viram `so3d`). */
export function ferramentaDoModo(modo: ModoInteracao3DFamilia): FerramentaFrontal {
  switch (modo) {
    case 'selecionar': return 'selecionar';
    case 'fachada_porta': return 'porta';
    case 'fachada_gaveta': return 'gaveta';
    case 'fachada_dividir': return 'dividir';
    case 'prateleira': return 'prateleira';
    case 'divisoria': return 'divisoria';
    default: return 'so3d';
  }
}

/** Chave do texto de ajuda de cada ferramenta na vista frontal. */
export function chaveDaDicaFrontal(f: FerramentaFrontal, camada: CamadaFamilia): 'famv_dica_selecionar' | 'famv_dica_selecionar_interior' | 'famv_dica_porta' | 'famg_dica_frontal' | 'famv_dica_dividir' | 'famv_dica_prateleira' | 'famv_dica_divisoria' | 'famv_dica_so_3d' {
  switch (f) {
    case 'selecionar': return camada === 'interior' ? 'famv_dica_selecionar_interior' : 'famv_dica_selecionar';
    case 'porta': return 'famv_dica_porta';
    case 'gaveta': return 'famg_dica_frontal';
    case 'dividir': return 'famv_dica_dividir';
    case 'prateleira': return 'famv_dica_prateleira';
    case 'divisoria': return 'famv_dica_divisoria';
    default: return 'famv_dica_so_3d';
  }
}

export interface TeclasFrontal {
  altKey?: boolean;
  shiftKey?: boolean;
}

const teclas = (t: TeclasFrontal): { altKey: boolean; shiftKey: boolean } => ({ altKey: t.altKey === true, shiftKey: t.shiftKey === true });

export interface EntradaFrontal {
  familia: Familia;
  env: Record<string, unknown>;
  /** Peças resolvidas (metros): o snap das prateleiras e o contexto de mover usam estas. */
  pecas: readonly PecaResolvida[];
  /** As mesmas peças em mm no plano da frente. */
  pecasF: readonly PecaFrontal[];
  vaos: readonly VaoResolvido[];
  modo: ModoInteracao3DFamilia;
  camada: CamadaFamilia;
  alvoSelecao: AlvoSelecao3D;
  vaoSel: string | null;
  porta: EstadoDaPorta;
  eixoCorte: 'x' | 'z';
  partesDivisao: number;
  recuoFrente: number;
  /** Distância (mm) equivalente a poucos pixels: tolerância para pegar linhas e peças finas. */
  tolMm: number;
  tt: Tradutor;
}

export interface VisualFrontal {
  /** Retângulo da porta em desenho; verde se vale, vermelho se não. */
  fantasma: { ret: RetanguloMm; valido: boolean } | null;
  /** Parte da frente (ou outro retângulo) realçada sob o mouse. */
  destaque: RetanguloMm | null;
  /** Guia do corte: linha vertical (`x`) ou horizontal (`z`). */
  guia: { eixo: 'x' | 'z'; posMm: number; existente: boolean } | null;
  /** Prateleira ou divisória sendo movida: a peça na posição nova e a linha do encaixe. */
  movendo: { pecaId: string; ret: RetanguloMm; encaixe: { eixo: 'x' | 'z'; posMm: number } | null } | null;
  /** Prévia da chapa que Prateleira ou Divisória vai pôr. */
  insercao: { eixo: 'x' | 'z'; ret: RetanguloMm } | null;
  texto: string | null;
  invalido: boolean;
  cursor: string;
}

export const VISUAL_VAZIO: VisualFrontal = { fantasma: null, destaque: null, guia: null, movendo: null, insercao: null, texto: null, invalido: false, cursor: '' };

export type EfeitoFrontal =
  | { tipo: 'receita'; rotulo: string; receita: (f: Familia) => string | null; parteCriada?: () => string | undefined }
  | { tipo: 'mover'; pecaId: string; ctx: ContextoDivisao; espacoMm: number; deltaMm: number }
  | { tipo: 'selecionar'; decisao: DecisaoSelecao; peca: PecaClicada | undefined; somar: boolean; vaoDoClique: string | null };

// ---------------------------------------------------------------------------------------------------------------------
// Funções puras de apoio (testadas)

const r1 = (v: number): number => Math.round(v * 10) / 10;
const ESP_PADRAO_MM = 18;
/** Distância (fração do vão) em que a chapa gruda no meio do espaço: a mesma do 3D. */
const IMA_MEIO = 0.03;
/** Passo (mm) da cota da prateleira ou divisória nova: o mesmo do 3D. */
export const PASSO_INSERCAO_MM = 10;

/** Espessura padrão da chapa (mm) do ambiente, como o 3D usa. */
export function espessuraDoAmbiente(env: Record<string, unknown>): number {
  const v = env['esp'];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : ESP_PADRAO_MM;
}

export interface PosicaoNoVao {
  /** Espaço (mm) entre o início do espaço e a face de baixo (ou da esquerda) da chapa. */
  medidaInicioMm: number;
  /** Espaço (mm) entre a face de cima (ou da direita) da chapa e o fim do espaço. */
  medidaFimMm: number;
}

/**
 * Onde a chapa nova cai no espaço para o ponteiro em `coordMm`: a MESMA regra do 3D (`calcularPosicaoNoVao`): o imã do
 * meio (0,5 ± 3%) vence; fora dele a cota do início arredonda ao passo (10 mm). Início + chapa + fim = extensão do espaço.
 */
export function posicaoDaChapaNoVao(iniMm: number, fimMm: number, coordMm: number, espMm: number, passoMm: number = PASSO_INSERCAO_MM): PosicaoNoVao {
  const extensaoMm = Math.max(0, fimMm - iniMm);
  const bruto = extensaoMm > 1e-6 ? Math.max(0, Math.min(1, (coordMm - iniMm) / extensaoMm)) : 0.5;
  const esp = Math.min(Math.max(0, espMm), extensaoMm);
  const meia = esp / 2;
  if (Math.abs(bruto - 0.5) <= IMA_MEIO || extensaoMm <= 1e-6) {
    const ini = Math.round(Math.max(0, extensaoMm / 2 - meia));
    return { medidaInicioMm: ini, medidaFimMm: Math.max(0, Math.round(extensaoMm - esp) - ini) };
  }
  const maximo = Math.max(0, extensaoMm - esp);
  const passo = passoMm > 0 ? passoMm : 1;
  const arredondado = Math.round((bruto * extensaoMm - meia) / passo) * passo;
  const ini = Math.min(maximo, Math.max(0, arredondado));
  return { medidaInicioMm: ini, medidaFimMm: Math.max(0, Math.round(maximo - ini)) };
}

export interface InsercaoNoVao {
  vaoId: string;
  eixo: 'x' | 'z';
  /** Extensão do espaço no eixo (mm). */
  spanMm: number;
  posicao: PosicaoNoVao;
  /** A chapa nova, em mm no plano da frente. */
  ret: RetanguloMm;
}

/** Prévia da prateleira (`z`) ou divisória (`x`) no espaço folha sob o ponto; `null` fora de qualquer espaço. */
export function previaDaInsercao(vaos: readonly VaoResolvido[], eixo: 'x' | 'z', p: PontoMm, espMm: number, passoMm: number = PASSO_INSERCAO_MM): InsercaoNoVao | null {
  const vao = vaoFolhaNoPonto(vaos, p.xMm, p.zMm);
  if (vao === null) return null;
  const r = retanguloDoVao(vao);
  const ini = eixo === 'x' ? r.x0 : r.z0;
  const fim = eixo === 'x' ? r.x1 : r.z1;
  const posicao = posicaoDaChapaNoVao(ini, fim, eixo === 'x' ? p.xMm : p.zMm, espMm, passoMm);
  const a = ini + posicao.medidaInicioMm;
  const esp = Math.min(espMm, Math.max(0, fim - ini));
  const ret: RetanguloMm = eixo === 'x' ? { x0: a, x1: a + esp, z0: r.z0, z1: r.z1 } : { x0: r.x0, x1: r.x1, z0: a, z1: a + esp };
  return { vaoId: vao.id, eixo, spanMm: Math.round((fim - ini) * 1e3) / 1e3, posicao, ret };
}

/** Receita que grava a chapa: em N partes iguais (`partes` ≥ 2) ou na cota da prévia, como o clique no 3D. */
export function receitaDaInsercao(i: InsercaoNoVao, espMm: number, partes: number, recuo: number): (f: Familia) => string | null {
  return (f) => (partes >= 2
    ? dividirVaoEmIguais(f, i.vaoId, i.eixo, partes, recuo)
    : dividirVaoNaCota(f, i.vaoId, i.eixo, i.posicao.medidaInicioMm, i.spanMm, espMm, recuo));
}

/** Prateleira ou divisória movível sob o ponto, na camada Interior; `null` se a peça não aceita o arraste. */
export function divisaoMovelNoPonto(e: Pick<EntradaFrontal, 'familia' | 'pecas' | 'pecasF' | 'vaos' | 'tolMm'>, p: PontoMm): { peca: PecaFrontal; ctx: ContextoDivisao } | null {
  const candidatas = pecasSobOPonto(e.pecasF, ['interior'], p.xMm, p.zMm, e.tolMm);
  for (const c of candidatas) {
    const resolvida = e.pecas.find((x) => x.id === c.id);
    if (resolvida === undefined || !ehDivisaoMovel(resolvida)) continue;
    if (!pecaPodeSerArrastada(c.id, e.pecas, e.familia.caixaria?.pecasDesvinculadas)) continue;
    const ctx = contextoDaDivisao(e.familia, c.id, resolvida, e.vaos);
    if (ctx !== null) return { peca: c, ctx };
  }
  return null;
}

/** Resultado de mover a divisão do contexto até o ponto `p` (mm), com a mesma regra do arraste no 3D. */
export function moverDivisaoAte(
  ctx: ContextoDivisao,
  alvos: readonly AlvoSnap[],
  p0Mm: number,
  p: PontoMm,
  tec: TeclasFrontal,
): ResultadoMover {
  const coord = ctx.eixo === 'z' ? p.zMm : p.xMm;
  return calcularMover({
    inicioMm: ctx.inicioMm,
    espacoMm: ctx.espacoMm,
    espessuraMm: ctx.espessuraMm,
    brutoMm: coord - p0Mm,
    alvos,
    limitar: (v) => limitarEspacoDoContexto(ctx, v),
    grade: tec.shiftKey ? 1 : GRADE_MM,
    snapAtivo: !tec.altKey,
  });
}

/** A peça (retângulo em mm) deslocada `deltaMm` no eixo da divisão. */
export function retanguloDeslocado(r: RetanguloMm, eixo: 'x' | 'z', deltaMm: number): RetanguloMm {
  return eixo === 'z' ? { ...r, z0: r.z0 + deltaMm, z1: r.z1 + deltaMm } : { ...r, x0: r.x0 + deltaMm, x1: r.x1 + deltaMm };
}

/**
 * O que um clique seleciona na vista frontal: a MESMA decisão do 3D (`decidirSelecao`), com a "sonda" montada do plano da
 * frente. Peças e espaços só valem na camada ativa (o que se vê é o que se seleciona).
 */
export function decidirCliqueFrontal(e: EntradaFrontal, p: PontoMm, teclasIn: TeclasFrontal): Extract<EfeitoFrontal, { tipo: 'selecionar' }> {
  const tec = teclas(teclasIn);
  const sonda = sondaDoFrontal({ pecasF: e.pecasF, vaos: e.vaos, classes: frontalClassesDaCamada(e.camada), p, tolMm: e.tolMm });
  const cx = e.familia.caixaria;
  const c = contextoDaFachada(e.familia, e.env);
  const decisao = decidirSelecao({
    alvo: e.alvoSelecao,
    peca: sonda.peca,
    espaco: sonda.espaco,
    fachada: p,
    alt: tec.altKey,
    vaoSelecionado: e.vaoSel,
    paiDoEspaco: (id) => (cx === undefined ? null : encontrarVao(cx.raiz, id)?.pai?.id ?? null),
    parteNoPonto: (x, z) => {
      if (cx === undefined || c === null) return null;
      const parte = parteNaPosicao(cx, x, z, c.medidas);
      return parte === null ? null : (parte.frente?.id ?? parte.area.id);
    },
  });
  const pecaF = sonda.peca === null ? undefined : e.pecasF.find((x) => x.id === sonda.peca!.id);
  return {
    tipo: 'selecionar',
    decisao,
    peca: pecaF === undefined ? undefined : { id: pecaF.id, deAninhado: pecaF.deAninhado },
    somar: false,
    vaoDoClique: sonda.espaco?.vaoId ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Controle do gesto

type Gesto =
  | { tipo: 'porta'; inicio: PontoMm; tela: { x: number; y: number } }
  | { tipo: 'criar'; eixo: 'x' | 'z'; tela: { x: number; y: number } }
  | { tipo: 'mover_corte'; eixo: 'x' | 'z'; corte: CorteDaFachada; tela: { x: number; y: number } }
  | { tipo: 'divisao'; peca: PecaFrontal; ctx: ContextoDivisao; p0Mm: number; alvos: AlvoSnap[]; ultimo: ResultadoMover | null; tela: { x: number; y: number } }
  | { tipo: 'clique'; tela: { x: number; y: number } }
  | { tipo: 'inserir'; tela: { x: number; y: number } };

const tela = (x: number, y: number): { x: number; y: number } => ({ x, y });

export class ControleFrontal {
  private gesto: Gesto | null = null;
  private corteSob: CorteDaFachada | null = null;

  /** Há um gesto em andamento (o ponteiro está pressionado)? */
  get emGesto(): boolean {
    return this.gesto !== null;
  }

  /** Pressionar o botão. Devolve o visual inicial do gesto. */
  descer(e: EntradaFrontal, p: PontoMm, x: number, y: number, tecIn: TeclasFrontal): VisualFrontal {
    const tec = teclas(tecIn);
    const ferr = ferramentaDoModo(e.modo);
    const t = tela(x, y);
    if (ferr === 'so3d') return { ...VISUAL_VAZIO, cursor: 'not-allowed' };
    if (ferr === 'selecionar') {
      const mov = e.camada === 'interior' ? divisaoMovelNoPonto(e, p) : null;
      if (mov !== null) {
        const idx: EixoPeca3 = mov.ctx.eixo === 'z' ? 2 : 0;
        this.gesto = {
          tipo: 'divisao', peca: mov.peca, ctx: mov.ctx, ultimo: null, tela: t,
          p0Mm: mov.ctx.eixo === 'z' ? p.zMm : p.xMm,
          alvos: alvosDeSnap(e.pecas, e.vaos, idx, mov.peca.id),
        };
        return { ...VISUAL_VAZIO, cursor: 'grabbing' };
      }
      this.gesto = { tipo: 'clique', tela: t };
      return VISUAL_VAZIO;
    }
    if (ferr === 'prateleira' || ferr === 'divisoria') {
      this.gesto = { tipo: 'inserir', tela: t };
      return this.mover(e, p, x, y, tec);
    }
    const c = contextoDaFachada(e.familia, e.env);
    if (c === null) return VISUAL_VAZIO;
    if (ferr === 'porta' || ferr === 'gaveta') {
      const sn = pontoComSnap(p, c.grade, opcoesDoGesto(tec, 'fachada_porta'));
      this.gesto = { tipo: 'porta', inicio: { xMm: sn.xMm, zMm: sn.zMm }, tela: t };
      return this.mover(e, p, x, y, tec);
    }
    // Dividir frente: pegar um corte existente o move; senão cria um novo.
    const sob = corteSobPonto(cortesDaFachada(c.cx, c.medidas), p, Math.max(3, e.tolMm));
    if (sob !== null) this.gesto = { tipo: 'mover_corte', eixo: sob.eixo, corte: sob, tela: t };
    else this.gesto = { tipo: 'criar', eixo: eixoDoCorteNovo(e.eixoCorte, tec.shiftKey), tela: t };
    return this.mover(e, p, x, y, tec);
  }

  /** Mover o ponteiro (com ou sem botão pressionado). */
  mover(e: EntradaFrontal, p: PontoMm, x: number, y: number, tecIn: TeclasFrontal): VisualFrontal {
    const tec = teclas(tecIn);
    const ferr = ferramentaDoModo(e.modo);
    const g = this.gesto;
    if (ferr === 'so3d') return { ...VISUAL_VAZIO, cursor: 'not-allowed' };
    if (ferr === 'selecionar') {
      if (g !== null && g.tipo === 'divisao') return this.visualDaDivisao(g, p, x, y, tec, e);
      if (g === null && e.camada === 'interior') {
        const mov = divisaoMovelNoPonto(e, p);
        return { ...VISUAL_VAZIO, destaque: mov?.peca.ret ?? null, cursor: mov === null ? '' : (mov.ctx.eixo === 'z' ? 'ns-resize' : 'ew-resize') };
      }
      return VISUAL_VAZIO;
    }
    if (ferr === 'prateleira' || ferr === 'divisoria') {
      const eixo = ferr === 'divisoria' ? 'x' : 'z';
      const ins = previaDaInsercao(e.vaos, eixo, p, espessuraDoAmbiente(e.env));
      if (ins === null) return { ...VISUAL_VAZIO, cursor: 'not-allowed' };
      const texto = e.tt(eixo === 'z' ? 'famv_ins_cota_z' : 'famv_ins_cota_x', { a: ins.posicao.medidaInicioMm, b: ins.posicao.medidaFimMm });
      return { ...VISUAL_VAZIO, insercao: { eixo, ret: ins.ret }, texto, cursor: 'crosshair' };
    }
    const c = contextoDaFachada(e.familia, e.env);
    if (c === null) return VISUAL_VAZIO;
    if (ferr === 'porta' || ferr === 'gaveta') {
      const gaveta = ferr === 'gaveta';
      if (g !== null && g.tipo === 'porta') {
        const ogav = opcoesDaGaveta(e.porta);
        const r = gaveta
          ? retanguloDaGavetaNoGesto(c, g.inicio, p, tec, ogav)
          : retanguloDaPortaNoGesto(c, g.inicio, p, tec, opcoesDaPorta(e.porta));
        if (foiClique(g.tela, tela(x, y))) {
          const parte = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas);
          return { ...VISUAL_VAZIO, destaque: parte?.retangulo ?? null, texto: e.tt(gaveta ? 'famg_clique_parte' : 'famf_fach_clique_parte'), cursor: 'crosshair' };
        }
        return {
          ...VISUAL_VAZIO,
          fantasma: { ret: r.ret, valido: r.erro === null },
          texto: r.erro ?? (gaveta ? textoCotaGavetas(e.tt, r.ret, c.grade, ogav.quantidade ?? 1) : textoCotaPorta(e.tt, r.ret, c.grade)),
          invalido: r.erro !== null,
          cursor: 'crosshair',
        };
      }
      const parte = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas);
      return { ...VISUAL_VAZIO, destaque: parte?.retangulo ?? null, texto: e.tt(gaveta ? 'famg_dica_desenhar' : 'famf_fach_dica_porta'), cursor: 'crosshair' };
    }
    // Dividir frente.
    if (g !== null && (g.tipo === 'criar' || g.tipo === 'mover_corte')) {
      const pos = posicaoDoCorte(g.eixo, p, c.grade, opcoesDoGesto(tec, 'fachada_dividir'));
      const existente = g.tipo === 'mover_corte';
      return { ...VISUAL_VAZIO, guia: { eixo: g.eixo, posMm: pos, existente }, texto: textoCotaCorte(e.tt, g.eixo, pos, c.grade, existente), cursor: existente ? 'grabbing' : 'crosshair' };
    }
    const sob = corteSobPonto(cortesDaFachada(c.cx, c.medidas), p, Math.max(3, e.tolMm));
    this.corteSob = sob;
    if (sob !== null) {
      return { ...VISUAL_VAZIO, guia: { eixo: sob.eixo, posMm: sob.posMm, existente: true }, texto: textoCotaCorte(e.tt, sob.eixo, sob.posMm, c.grade, true), cursor: 'grab' };
    }
    const eixo = eixoDoCorteNovo(e.eixoCorte, tec.shiftKey);
    const pos = posicaoDoCorte(eixo, p, c.grade, opcoesDoGesto(tec, 'fachada_dividir'));
    return { ...VISUAL_VAZIO, guia: { eixo, posMm: pos, existente: false }, texto: textoCotaCorte(e.tt, eixo, pos, c.grade, false), cursor: 'crosshair' };
  }

  private visualDaDivisao(g: Extract<Gesto, { tipo: 'divisao' }>, p: PontoMm, x: number, y: number, tec: TeclasFrontal, e: EntradaFrontal): VisualFrontal {
    if (foiClique(g.tela, tela(x, y)) && g.ultimo === null) return { ...VISUAL_VAZIO, cursor: 'grabbing' };
    const r = moverDivisaoAte(g.ctx, g.alvos, g.p0Mm, p, tec);
    g.ultimo = r;
    const eixo = g.ctx.eixo;
    const sinal = r.deltaMm > 0 ? '+' : '';
    const texto = e.tt(eixo === 'z' ? 'famf_mover_cota_z' : 'famf_mover_cota_x', { mm: r1(r.espacoMm), delta: `${sinal}${r1(r.deltaMm)}` });
    const encaixe = r.alvo === null ? null : { eixo, posMm: g.ctx.inicioMm + r.espacoMm + (r.faceDoAlvo === 'max' ? g.ctx.espessuraMm : 0) };
    return { ...VISUAL_VAZIO, movendo: { pecaId: g.peca.id, ret: retanguloDeslocado(g.peca.ret, eixo, r.deltaMm), encaixe }, texto, cursor: 'grabbing' };
  }

  /** Soltar o botão: devolve o visual limpo e o efeito a gravar (ou `null`). */
  soltar(e: EntradaFrontal, p: PontoMm, x: number, y: number, tecIn: TeclasFrontal): { visual: VisualFrontal; efeito: EfeitoFrontal | null } {
    const tec = teclas(tecIn);
    const g = this.gesto;
    this.gesto = null;
    const vazio = { visual: VISUAL_VAZIO, efeito: null };
    if (g === null) return vazio;
    const clique = foiClique(g.tela, tela(x, y));
    if (g.tipo === 'clique') {
      return { visual: VISUAL_VAZIO, efeito: clique ? { ...decidirCliqueFrontal(e, p, tec), somar: tec.shiftKey } : null };
    }
    if (g.tipo === 'divisao') {
      if (clique && g.ultimo === null) {
        return { visual: VISUAL_VAZIO, efeito: { ...decidirCliqueFrontal(e, p, tec), somar: tec.shiftKey } };
      }
      const r = moverDivisaoAte(g.ctx, g.alvos, g.p0Mm, p, tec);
      if (r.deltaMm === 0) return vazio;
      return { visual: VISUAL_VAZIO, efeito: { tipo: 'mover', pecaId: g.peca.id, ctx: g.ctx, espacoMm: r.espacoMm, deltaMm: r.deltaMm } };
    }
    if (g.tipo === 'inserir') {
      const eixo = e.modo === 'divisoria' ? 'x' : 'z';
      const esp = espessuraDoAmbiente(e.env);
      const ins = previaDaInsercao(e.vaos, eixo, p, esp);
      if (ins === null) return vazio;
      const rotulo = e.partesDivisao >= 2 ? `Dividir vão em ${e.partesDivisao} partes` : (eixo === 'x' ? 'Inserir divisória' : 'Inserir prateleira');
      return { visual: VISUAL_VAZIO, efeito: { tipo: 'receita', rotulo, receita: receitaDaInsercao(ins, esp, e.partesDivisao, e.recuoFrente) } };
    }
    const c = contextoDaFachada(e.familia, e.env);
    if (c === null) return vazio;
    if (g.tipo === 'porta') {
      const ret = clique
        ? parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas)?.retangulo ?? null
        : retanguloDoArrasto(g.inicio, p, c.grade, opcoesDoGesto(tec, 'fachada_porta'));
      if (ret === null) return vazio;
      let criada: string | undefined;
      const gaveta = ferramentaDoModo(e.modo) === 'gaveta';
      return {
        visual: VISUAL_VAZIO,
        efeito: {
          tipo: 'receita',
          rotulo: e.tt(gaveta ? 'famg_acao_gavetas' : 'famf_fach_acao_porta'),
          receita: gaveta
            ? receitaDesenharGavetas(ret, opcoesDaGaveta(e.porta), c.medidas, (id) => { criada = id; })
            : receitaDesenharPorta(ret, opcoesDaPorta(e.porta), c.medidas, (id) => { criada = id; }),
          parteCriada: () => criada,
        },
      };
    }
    const pos = posicaoDoCorte(g.eixo, p, c.grade, opcoesDoGesto(tec, 'fachada_dividir'));
    if (g.tipo === 'mover_corte') {
      if (Math.abs(pos - g.corte.posMm) < 0.05) return vazio;
      return { visual: VISUAL_VAZIO, efeito: { tipo: 'receita', rotulo: e.tt('famf_fach_acao_mover'), receita: receitaMoverCorte(g.corte.id, pos, c.medidas) } };
    }
    return { visual: VISUAL_VAZIO, efeito: { tipo: 'receita', rotulo: e.tt('famf_fach_acao_dividir'), receita: receitaCriarCorte(g.eixo, pos, c.medidas) } };
  }

  /** Esc ou cancelamento do ponteiro: descarta o gesto sem gravar. */
  cancelar(): VisualFrontal {
    this.gesto = null;
    return VISUAL_VAZIO;
  }

  /** O ponteiro saiu da vista sem gesto: limpa o que era só prévia. */
  sair(): VisualFrontal {
    if (this.gesto === null) this.corteSob = null;
    return VISUAL_VAZIO;
  }

  /** Delete na ferramenta Dividir frente: apaga o corte sob o mouse (o último achado ao passar por cima). */
  apagarCorteSob(e: EntradaFrontal): EfeitoFrontal | null {
    if (ferramentaDoModo(e.modo) !== 'dividir' || this.gesto !== null || this.corteSob === null) return null;
    const c = contextoDaFachada(e.familia, e.env);
    if (c === null) return null;
    const corte = this.corteSob;
    this.corteSob = null;
    return { tipo: 'receita', rotulo: e.tt('famf_fach_acao_remover_corte'), receita: receitaRemoverCorte(corte.id, c.medidas) };
  }
}
