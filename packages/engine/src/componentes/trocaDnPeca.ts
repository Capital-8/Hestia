/* eslint-disable max-lines -- troca de DN da peça em linha: planejamento puro (reduções encadeadas, trechos curtos e rede) num só lugar; dividir perderia o ensaio único. */
import {
  familiaDaBiblioteca,
  isComponent,
  projetoParaEnsaio,
  ProjectStore,
  type Command,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { categoriaDaFamilia } from './categoriaPeca.ts';
import { catalogoDaSerie } from './catalogoConexoes.ts';
import { CONEXOES_POR_DOMINIO } from './conexoesAutomaticas.ts';
import { trechoMinimoDe } from './conformidadeConexoes.ts';
import { diagnosticarRede, type CodigoDiagnostico } from './diagnosticoRede.ts';
import { resolverComponente } from './instancia.ts';
import { dnNominalDaPorta, ligacoesDoComponenteNoMundo, posicaoDaPontaNaBolsa, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import { centroDaPeca } from './movimentoLigadoRede.ts';
import { comprimentoDoSegmento, trechoDeTubo } from './orientarSegmento.ts';
import { posicionarConexao, TOLERANCIA_ANGULO, type ConexaoEncontro, type TipoConexao } from './posicaoConexao.ts';
import { resolverFamilia } from './resolver.ts';
import { bitolaPermitida, regrasDoTubo as regrasDoTuboPublicas, type TipoTubulacao } from './tiposTubulacao.ts';
import { geracaoDasEdicoes } from './tiposTubulacaoEdicao.ts';
import { dnDaInstancia, dot, lerTubo, norma, semErrosNovos, subtrai, tipoComDn, unitario } from './trocaBitolaGeometria.ts';
import { pernasDaPeca, tipoEfetivoDoTubo, type PernaPeca } from './trocaPecaNo.ts';
import type { Tubo, V3 } from './trocaBitolaTipos.ts';

/*
 * Troca de bitola de PEÇAS e ENCAIXE em PORTAS de ligação. O tubo mantém o DN dele; a peça/porta muda e entram as reduções/ampliações
 * necessárias (encadeadas quando o catálogo não tem o par direto), com trechos curtos de tubo para ligar as bolsas. Os planejadores
 * são PUROS: leem o projeto e devolvem comandos; quem aplica roda tudo numa única transação. Unidades: pontos em metros, DN em mm.
 *
 * `planejarTrocaDeDnDaPeca` troca o DN de uma peça em linha (registro, tê, joelho) ou de um aparelho/ralo/caixa com `DN` próprio.
 * `planejarEncaixeDoTuboNaPorta` é o primitivo POR PORTA (componente + id do conector): encaixa um tubo já lançado em qualquer
 * conector de qualquer família. `planejarTrocaDeDnDaPorta` leva a troca de DN à porta pedida.
 */

export type RecusaTrocaDnPeca = 'inexistente' | 'nao_eh_peca' | 'dn_incompativel' | 'sem_reducao' | 'tubo_curto' | 'incompativel' | 'sem_porta';

export interface PlanoTrocaDnPeca {
  ok: boolean;
  recusa?: RecusaTrocaDnPeca;
  motivo?: string;
  sugestao?: string;
  comandos: Command[];
  alertas: string[];
  /** Reduções efetivamente inseridas (as duas pontas de uma peça em linha dão 2). */
  reducoes: number;
}

/** Porta de ligação (conector) de um componente: o dono e o id/id do conector dentro dele. */
export interface PortaConector {
  componenteId: Id;
  ligacaoId: string;
}

/**
 * Plano de encaixe de bitola numa PORTA de ligação (qualquer família com conector): o tubo mantém o DN e entram reduções/ampliações
 * junto da porta, encadeadas quando o catálogo não tem o par direto. Mesma forma do plano de troca de DN da peça.
 */
export interface PlanoEncaixePorta {
  ok: boolean;
  recusa?: RecusaTrocaDnPeca;
  motivo?: string;
  sugestao?: string;
  comandos: Command[];
  alertas: string[];
  reducoes: number;
}

const TOLERANCIA_DN = 0.5;
/** Trecho mínimo de tubo entre a peça e a redução quando o tipo não declara um (m). */
const TRECHO_MINIMO_FALLBACK = 0.02;
/**
 * Folga (m) do tubo curto entre a peça e a redução. O motor de peça em linha usa o mesmo critério (2,5 × o maior DN, mínimo 80 mm):
 * dá espaço para as duas bolsas sem forçar o tubo a ficar colado na peça.
 */
const FOLGA_REDUCAO_FATOR = 2.5;
const FOLGA_REDUCAO_MINIMA = 0.08;

const iguaisDn = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCIA_DN;
const nega = (u: V3): V3 => [-u[0], -u[1], -u[2]];
const angulo = (u: V3, v: V3): number => (Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180) / Math.PI;
const somar = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const ehTubo = (f: Familia): boolean => f.categoria === 'tubulacao' || f.categoria === 'eletroduto';
const familiaDe = (p: Project, id: Id): Familia | undefined => p.componentFamilies?.[id] ?? familiaDaBiblioteca(id) ?? undefined;

const recusa = (codigo: RecusaTrocaDnPeca, motivo: string, sugestao?: string): PlanoTrocaDnPeca => ({
  ok: false,
  recusa: codigo,
  motivo,
  ...(sugestao ? { sugestao } : {}),
  comandos: [],
  alertas: [],
  reducoes: 0,
});

const vazio = (): Omit<PlanoTrocaDnPeca, 'ok'> => ({ comandos: [], alertas: [], reducoes: 0 });

/** Id novo e determinístico: `base`, ou `base_2`, `base_3`... se já existe no projeto ou no plano. */
function idNovo(p: Project, usados: Set<Id>, base: Id): Id {
  let id = base;
  for (let i = 2; p.elements[id] !== undefined || usados.has(id); i++) id = `${base}_${i}`;
  usados.add(id);
  return id;
}

/** DN (mm) que a família declara nas opções de `DN` e nos tipos. */
function dnsDaFamilia(fam: Familia): number[] {
  const s = new Set<number>();
  for (const t of fam.tipos) if (typeof t.valores.DN === 'number') s.add(t.valores.DN);
  for (const op of fam.parametros.find((q) => q.id === 'DN')?.opcoes ?? []) {
    const n = Number(op.valor);
    if (Number.isFinite(n)) s.add(n);
  }
  return [...s].sort((a, b) => a - b);
}

/** Tipo de conexão que melhor descreve a peça pelas pernas atuais (mesma heurística de `trocaPecaNo`). */
function tipoDaPeca(pernas: readonly PernaPeca[]): TipoConexao | null {
  if (pernas.length === 0) return null;
  if (pernas.length === 1) return 'luva';
  if (pernas.length === 2) {
    const a = pernas[0];
    const b = pernas[1];
    if (!a || !b) return 'luva';
    const ang = angulo(a.dir, b.dir);
    if (ang >= 180 - TOLERANCIA_ANGULO) return 'luva';
    return ang < 112.5 ? 'curva90' : 'curva45';
  }
  if (pernas.length !== 3) return null;
  const d0 = pernas[0]?.dir;
  const d1 = pernas[1]?.dir;
  const d2 = pernas[2]?.dir;
  if (!d0 || !d1 || !d2) return 'te';
  const minAng = Math.min(angulo(d0, d2), angulo(d1, d2));
  return Math.abs(minAng - 45) < 10 ? 'juncao45' : 'te';
}

/** Ponto do eixo do tubo ligado à porta: o fundo da bolsa, ou a própria boca quando a porta é ponta/sem encaixe. */
function pontoDoTubo(porta: LigacaoNoMundo): V3 {
  return porta.encaixe?.tipo === 'bolsa' && porta.encaixe.profundidade > 0
    ? posicaoDaPontaNaBolsa(porta)
    : [porta.posicaoMundo[0], porta.posicaoMundo[1], porta.posicaoMundo[2]];
}

/** Regras do tipo do tubo (com as edições do projeto); sem tipo, as regras fixas do domínio. */
function regrasDoTubo(p: Project, tubo: Tubo, dominio: string): { regras: { reducao?: Id } | null; tipo: TipoTubulacao | null } {
  const info = tipoEfetivoDoTubo(p, tubo.comp.familyId);
  const regras = info ? regrasDoTuboPublicas(tubo.comp.familyId, dominio, p) : CONEXOES_POR_DOMINIO[dominio] ?? null;
  return { regras, tipo: info?.tipo ?? null };
}

/** O DN é aceito pela família do tubo (opções de `DN`, tipos ou bitolas do tipo)? */
function tuboAceitaDn(p: Project, tubo: Tubo, tipo: TipoTubulacao | null, dn: number): boolean {
  const op = tubo.familia.parametros.find((q) => q.id === 'DN')?.opcoes;
  if (op && op.length > 0) return op.some((o) => iguaisDn(Number(o.valor), dn));
  const dnsTipos = tubo.familia.tipos.map((t) => t.valores.DN).filter((d): d is number => typeof d === 'number');
  if (dnsTipos.length > 0) return dnsTipos.some((d) => iguaisDn(d, dn));
  if (tipo) return bitolaPermitida(tubo.comp.familyId, dn, p).ok;
  return true;
}

/** Existe redução para o par de DN nesta família? (a ordem não importa). */
function haReducao(fam: Familia, a: number, b: number): boolean {
  const maior = Math.max(a, b);
  const menor = Math.min(a, b);
  const perto = (x: number, y: number): boolean => Math.abs(x - y) <= 0.5;
  const tipoDoPar = fam.tipos.some((t) => {
    const dn = Number(t.valores.DN);
    const dn2 = Number(t.valores.DN2);
    if (Number.isFinite(dn) && Number.isFinite(dn2)) return perto(dn, maior) && perto(dn2, menor);
    const m = /(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)/i.exec(t.nome);
    if (!m) return false;
    const p1 = Number(m[1]!.replace(',', '.'));
    const p2 = Number(m[2]!.replace(',', '.'));
    return perto(p1, maior) && perto(p2, menor);
  });
  if (fam.tipos.length > 0 && !tipoDoPar) return false;
  return posicionarConexao(fam, [0, 0, 0], {
    tipo: 'reducao',
    familiaId: fam.id,
    direcoes: [[-1, 0, 0], [1, 0, 0]],
    diametros: [a, b],
  }) !== null;
}

/** Família da redução para o par `a`×`b`: a família padrão do tipo ou a especial da série (ex.: bucha longa 50×40). */
function familiaDaReducaoDoPar(p: Project, tuboId: Id, famPadrao: Familia, a: number, b: number): Familia | undefined {
  const maior = Math.max(a, b);
  const menor = Math.min(a, b);
  const especial = catalogoDaSerie(tuboId)?.reducaoPorPar?.[`${maior}x${menor}`];
  return especial !== undefined ? familiaDe(p, especial) : famPadrao;
}

/** O par tem redução vendida (na família padrão ou numa especial da série)? */
function haReducaoNoPar(p: Project, tuboId: Id, famPadrao: Familia, a: number, b: number): boolean {
  const fam = familiaDaReducaoDoPar(p, tuboId, famPadrao, a, b);
  return fam !== undefined && haReducao(fam, a, b);
}

/** DNs candidatos a intermediários do encadeamento (bitolas do tubo, do tipo, da redução e os extremos). */
function dnsCandidatos(tubo: Tubo, tipo: TipoTubulacao | null, famRed: Familia, novoDn: number): number[] {
  const s = new Set<number>([novoDn, tubo.dn]);
  for (const d of tipo?.bitolas ?? []) s.add(d);
  for (const op of tubo.familia.parametros.find((q) => q.id === 'DN')?.opcoes ?? []) {
    const n = Number(op.valor);
    if (Number.isFinite(n)) s.add(n);
  }
  for (const t of famRed.tipos) {
    for (const m of t.nome.match(/\d+(?:[.,]\d+)?/g) ?? []) {
      const n = Number(m.replace(',', '.'));
      if (Number.isFinite(n) && n > 0) s.add(n);
    }
  }
  return [...s].sort((a, b) => a - b);
}

/**
 * Caminho mais curto de reduções do DN da peça até o DN do tubo. Cada passo é um par que a família de redução tem. Só usa DNs que a
 * família do tubo oferece (os trechos curtos entre reduções também são de tubo). `null` quando não há caminho.
 */
function caminhoDeReducoes(p: Project, tubo: Tubo, tipo: TipoTubulacao | null, famRed: Familia, de: number, para: number): number[] | null {
  if (iguaisDn(de, para)) return [de];
  // As PONTAS do caminho são as duas bocas ligadas (porta do componente e tubo): não precisam ser bitolas do tubo. Só os trechos
  // curtos INTERMEDIÁRIOS (entre reduções encadeadas) são de tubo, esses sim têm de existir na família do tubo.
  const candidatos = dnsCandidatos(tubo, tipo, famRed, de).filter((d) => iguaisDn(d, de) || iguaisDn(d, para) || tuboAceitaDn(p, tubo, tipo, d));
  if (!candidatos.some((d) => iguaisDn(d, de)) || !candidatos.some((d) => iguaisDn(d, para))) return null;
  const pai = new Map<number, number | null>([[de, null]]);
  const fila = [de];
  for (let i = 0; i < fila.length; i++) {
    const atual = fila[i] as number;
    if (iguaisDn(atual, para)) {
      const caminho: number[] = [];
      for (let n: number | null = atual; n !== null; n = pai.get(n) ?? null) caminho.unshift(n);
      return caminho;
    }
    for (const viz of candidatos) {
      if (viz === atual || pai.has(viz) || !haReducaoNoPar(p, tubo.comp.familyId, famRed, atual, viz)) continue;
      pai.set(viz, atual);
      fila.push(viz);
    }
  }
  return null;
}

interface AtualizacaoTubo {
  type: 'updateComponent';
  id: Id;
  patch: Partial<Omit<Component, 'id' | 'kind' | 'order'>>;
}

/** `updateComponent` do tubo vizinho com a nova ponta (o extremo oposto não se move); `null` se ficaria curto demais. */
function atualizarTubo(viz: Tubo, vizLig: string, novaPonta: V3, trechoMin: number): AtualizacaoTubo | { erro: string } {
  const ehA = vizLig === viz.idA;
  const a = ehA ? novaPonta : viz.a;
  const b = ehA ? viz.b : novaPonta;
  const comp = comprimentoDoSegmento(a, b);
  if (!(comp >= trechoMin - 1e-6)) return { erro: 'Um trecho ligado ficaria curto demais após a troca do DN da peça.' };
  const t = trechoDeTubo(a, b, { id: viz.comp.familyId }, viz.dn, { id: viz.comp.id, levelId: viz.comp.levelId, giroAtual: viz.comp.inclinacao?.[1] });
  if (!t) return { erro: 'Não foi possível ajustar o trecho ligado à peça.' };
  return {
    type: 'updateComponent',
    id: viz.comp.id,
    patch: {
      x: t.x,
      y: t.y,
      z: t.z,
      rotation: t.rotation,
      inclinacao: t.inclinacao,
      values: { ...(viz.comp.values ?? {}), ...(t.values ?? {}), DN: viz.dn },
    },
  };
}

interface ConexaoNova {
  a: Id;
  la: string;
  b: Id;
  lb: string;
  sistemaId?: Id;
}

interface Acumulado {
  upserts: Map<Id, Familia>;
  adicionar: Component[];
  atualizar: AtualizacaoTubo[];
  conectar: ConexaoNova[];
  alertas: string[];
  reducoes: number;
  usados: Set<Id>;
}

/** Planeja um lado da peça (tubo vizinho em DN igual ou com reduções) e acumula comandos. */
function planejarLado(
  p: Project,
  el: Component,
  perna: PernaPeca,
  novaPorta: LigacaoNoMundo,
  novoDn: number,
  sistemaApagado: Id | undefined,
  catDaPeca: string | null,
  acc: Acumulado,
): { ok: true } | { ok: false; recusa: RecusaTrocaDnPeca; motivo: string; sugestao?: string } {
  const pontaPeca = pontoDoTubo(novaPorta);
  const bocaPeca = novaPorta.posicaoMundo;
  const u = unitario(novaPorta.direcaoMundo);
  if (norma(u) < 0.5) return { ok: false, recusa: 'incompativel', motivo: 'A ligação da peça não tem direção definida.' };

  if (!perna.viz) return { ok: true };

  const conecta = (b: Id, lb: string, sistemaId?: Id) => acc.conectar.push({ a: el.id, la: novaPorta.id, b, lb, ...(sistemaId ? { sistemaId } : {}) });

  if (!perna.vizTubo) {
    // Peça vizinha fixa: só cabe ligar direto quando o DN coincide e as bocas continuam a se tocar.
    const dnViz = dnDaInstancia(p, perna.viz) ?? perna.dn;
    if (!iguaisDn(dnViz, novoDn)) {
      return {
        ok: false,
        recusa: 'dn_incompativel',
        motivo: `A peça vizinha está em DN ${dnViz} mm e não pode ser reduzida junto: troque-a também para DN ${novoDn} mm.`,
      };
    }
    const portaViz = ligacoesDoComponenteNoMundo(resolverComponente(p, perna.viz), perna.viz).find((l) => l.id === perna.vizLig);
    if (!portaViz) return { ok: false, recusa: 'incompativel', motivo: 'A ligação da peça vizinha não foi encontrada.' };
    if (norma(subtrai(pontaPeca, portaViz.posicaoMundo)) > 0.005) {
      return {
        ok: false,
        recusa: 'incompativel',
        motivo: 'A peça vizinha ficaria afastada com o novo DN; troque as duas peças juntas ou desconecte uma delas antes.',
      };
    }
    conecta(perna.viz.id, perna.vizLig, sistemaApagado);
    return { ok: true };
  }

  const viz = perna.vizTubo;
  const dominio = novaPorta.dominio;
  const { regras, tipo } = regrasDoTubo(p, viz, dominio);
  const trechoMin = Math.max(TRECHO_MINIMO_FALLBACK, (tipo ? trechoMinimoDe(tipo) : 20) / 1000);

  if (iguaisDn(viz.dn, novoDn)) {
    const cmd = atualizarTubo(viz, perna.vizLig, pontaPeca, trechoMin);
    if ('erro' in cmd) return { ok: false, recusa: 'tubo_curto', motivo: cmd.erro, sugestao: 'Aproxime a peça da outra extremidade do trecho.' };
    acc.atualizar.push(cmd);
    conecta(viz.comp.id, perna.vizLig, sistemaApagado);
    return { ok: true };
  }

  const famRed = regras?.reducao ? familiaDe(p, regras.reducao) : undefined;
  if (!famRed) {
    return {
      ok: false,
      recusa: 'sem_reducao',
      motivo: `Este tipo de tubulação não oferece redução para ligar a peça DN ${novoDn} ao tubo DN ${viz.dn}.`,
      sugestao: 'Troque a peça para o DN do tubo ou escolha outro tipo de tubulação com redução.',
    };
  }
  const caminho = caminhoDeReducoes(p, viz, tipo, famRed, novoDn, viz.dn);
  if (!caminho || caminho.length < 2) {
    return {
      ok: false,
      recusa: 'sem_reducao',
      motivo: `Não existe redução direta nem encadeada de DN ${novoDn} para DN ${viz.dn} neste tipo de tubulação.`,
      sugestao: 'Escolha um DN com redução disponível ou troque a peça para o DN do tubo.',
    };
  }
  const alinhamento = tipo?.alinhamentoExcentrica ? { alinhamento: tipo.alinhamentoExcentrica } : {};

  let atual = pontaPeca;
  let dnAtual = novoDn;
  let anteriorId = el.id;
  let anteriorLig = novaPorta.id;
  for (let i = 0; i < caminho.length - 1; i++) {
    const dnProximo = caminho[i + 1] as number;
    const famPasso = familiaDaReducaoDoPar(p, viz.comp.familyId, famRed, dnAtual, dnProximo);
    if (!famPasso) {
      return { ok: false, recusa: 'sem_reducao', motivo: `Não há redução DN ${dnAtual} x ${dnProximo} neste tipo de tubulação.` };
    }
    if (!p.componentFamilies?.[famPasso.id]) acc.upserts.set(famPasso.id, structuredClone(famPasso));
    const conexao: ConexaoEncontro = {
      tipo: 'reducao',
      familiaId: famPasso.id,
      direcoes: [nega(u), u],
      diametros: [dnAtual, dnProximo],
      ...alinhamento,
    };
    const base = posicionarConexao(famPasso, [0, 0, 0], conexao);
    if (!base) {
      return { ok: false, recusa: 'sem_reducao', motivo: `A redução de DN ${dnAtual} para DN ${dnProximo} não pôde ser posicionada.` };
    }
    const temp: Component = {
      id: 'tmp',
      kind: 'component',
      familyId: famPasso.id,
      typeId: base.typeId ?? null,
      levelId: el.levelId,
      order: 0,
      x: base.x,
      y: base.y,
      z: base.z,
      rotation: base.rotation,
      inclinacao: base.inclinacao,
      mirrored: false,
      values: base.values,
      mark: '',
    };
    const portasBase = ligacoesDoComponenteNoMundo(
      resolverFamilia(famPasso, { ...(base.typeId ? { tipoId: base.typeId } : {}), valores: { ...base.values, L: 1000 } }),
      temp,
    );
    const pertoBase = portasBase.find((l) => l.id === base.ligacoes[0]);
    const longeBase = portasBase.find((l) => l.id === base.ligacoes[1]);
    if (!pertoBase || !longeBase) {
      return { ok: false, recusa: 'sem_reducao', motivo: `A redução de DN ${dnAtual} para DN ${dnProximo} não tem as duas bocas.` };
    }
    // Primeira redução de uma peça de ponta lisa (sem bolsa e fora das regras do tipo): encosta na boca da peça. Nas demais,
    // um trecho curto de tubo entra entre as duas conexões (bolsa × bolsa não encaixa e o diagnóstico acusaria conexões coladas).
    const encaixePeca = novaPorta.encaixe?.tipo;
    const semTubo = i === 0 && encaixePeca !== 'bolsa' && catDaPeca === null;
    const folga = Math.max(FOLGA_REDUCAO_MINIMA, (Math.max(dnAtual, dnProximo) * FOLGA_REDUCAO_FATOR) / 1000);
    const alvoPerto = semTubo ? bocaPeca : somar(atual, [u[0] * folga, u[1] * folga, u[2] * folga]);
    const ancoraPerto = semTubo && encaixePeca !== 'ponta' ? pertoBase.posicaoMundo : pontoDoTubo(pertoBase);
    const deslocamento = subtrai(alvoPerto, ancoraPerto);
    const origem = somar([base.x, base.y, base.z], deslocamento);
    const pos = posicionarConexao(famPasso, origem, conexao);
    if (!pos) {
      return { ok: false, recusa: 'sem_reducao', motivo: `A redução de DN ${dnAtual} para DN ${dnProximo} não pôde ser posicionada.` };
    }
    const tempFinal: Component = {
      id: 'tmp2',
      kind: 'component',
      familyId: famPasso.id,
      typeId: pos.typeId ?? null,
      levelId: el.levelId,
      order: 0,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      values: pos.values,
      mark: '',
    };
    const portasFinal = ligacoesDoComponenteNoMundo(
      resolverFamilia(famPasso, { ...(pos.typeId ? { tipoId: pos.typeId } : {}), valores: { ...pos.values, L: 1000 } }),
      tempFinal,
    );
    const longeFinal = portasFinal.find((l) => l.id === pos.ligacoes[1]);
    if (!longeFinal) return { ok: false, recusa: 'sem_reducao', motivo: 'A redução não tem a boca do lado do tubo.' };

    const idRed = idNovo(p, acc.usados, `${el.id}_red_${perna.idx}_${i}`);
    acc.adicionar.push({
      id: idRed,
      kind: 'component',
      familyId: famPasso.id,
      typeId: pos.typeId ?? null,
      levelId: el.levelId,
      order: 0,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      values: pos.values,
      mark: '',
    });

    if (semTubo) {
      acc.conectar.push({ a: anteriorId, la: anteriorLig, b: idRed, lb: pos.ligacoes[0] ?? '', ...(i === 0 && sistemaApagado ? { sistemaId: sistemaApagado } : {}) });
    } else {
      if (!tuboAceitaDn(p, viz, tipo, dnAtual)) {
        return {
          ok: false,
          recusa: 'dn_incompativel',
          motivo: `O tubo ${viz.familia.nome} não oferece DN ${dnAtual} mm para o trecho entre a peça e a redução.`,
        };
      }
      const idTubo = idNovo(p, acc.usados, `${el.id}_tub_${perna.idx}_${i}`);
      const stub = trechoDeTubo(atual, alvoPerto, { id: viz.comp.familyId }, dnAtual, { id: idTubo, levelId: el.levelId });
      if (!stub) return { ok: false, recusa: 'tubo_curto', motivo: 'O trecho curto entre a peça e a redução não pôde ser criado.' };
      acc.adicionar.push({
        ...stub,
        typeId: tipoComDn(viz.familia, dnAtual) ?? viz.comp.typeId ?? null,
        values: { ...(viz.comp.values ?? {}), ...(stub.values ?? {}), DN: dnAtual },
      });
      acc.conectar.push(
        { a: anteriorId, la: anteriorLig, b: idTubo, lb: 'a', ...(i === 0 && sistemaApagado ? { sistemaId: sistemaApagado } : {}) },
        { a: idTubo, la: 'b', b: idRed, lb: pos.ligacoes[0] ?? '' },
      );
    }

    anteriorId = idRed;
    anteriorLig = pos.ligacoes[1] ?? '';
    atual = pontoDoTubo(longeFinal);
    dnAtual = dnProximo;
    acc.reducoes++;
  }

  const cmd = atualizarTubo(viz, perna.vizLig, atual, trechoMin);
  if ('erro' in cmd) {
    return {
      ok: false,
      recusa: 'tubo_curto',
      motivo: cmd.erro,
      sugestao: 'Aproxime a peça da outra extremidade do trecho ou troque-a para um DN menor.',
    };
  }
  acc.atualizar.push(cmd);
  acc.conectar.push({ a: anteriorId, la: anteriorLig, b: viz.comp.id, lb: perna.vizLig });
  return { ok: true };
}

/** Chaves de diagnóstico que dizem que a rede ficou pior. */
const CODIGOS_ESTRUTURAIS = new Set<CodigoDiagnostico>([
  'ligacao_aberta',
  'conexao_invalida',
  'conexao_afastada',
  'incompativel',
  'conexoes_coladas',
]);

function chaveDiagnostico(d: { codigo: string; elementId: Id; ligacaoId?: string }): string {
  return `${d.codigo}|${d.elementId}|${d.ligacaoId ?? ''}`;
}

/** Confere a rede resultante no rascunho: nenhum problema estrutural novo. */
function verificarRascunho(p: Project, comandos: readonly Command[]): { ok: true } | { ok: false; motivo: string } {
  const rascunho = new ProjectStore(projetoParaEnsaio(p));
  try {
    for (const c of comandos) rascunho.exec(c);
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? e.message : String(e) };
  }
  const antes = new Set(diagnosticarRede(p).map(chaveDiagnostico));
  const novos = diagnosticarRede(rascunho.project).filter((d) => CODIGOS_ESTRUTURAIS.has(d.codigo) && !antes.has(chaveDiagnostico(d)));
  if (novos.length > 0) {
    const d = novos[0]!;
    return { ok: false, motivo: d.motivo ? `${d.codigo}: ${d.motivo}` : `A rede ficaria com ${d.codigo}.` };
  }
  return { ok: true };
}

/**
 * Portas (conectores) do componente já no mundo. Funciona para qualquer família com `ligacoes`, não só peças em linha.
 */
function portasNoMundo(p: Project, comp: Component): LigacaoNoMundo[] {
  return ligacoesDoComponenteNoMundo(resolverComponente(p, comp), comp);
}

/**
 * DN (mm) que a porta expõe: o DN declarado na própria instância, senão o DN nominal resolvido da porta (inclusive o lado de uma peça
 * de duas bitolas; a caixa de parede tem porta medida pelo `De` do tipo, mas a entrada é o `DN` da instância) e, por último, o
 * diâmetro resolvido do conector (porta com medida própria, como o `dEntrada` da caixa de passagem).
 */
function dnDaPorta(p: Project, comp: Component, porta: LigacaoNoMundo): number {
  // Porta com diâmetro próprio literal (entrada de ralo/caixa, saída de aparelho): vale a medida da própria porta, não o DN da instância.
  const def = p.componentFamilies?.[comp.familyId]?.ligacoes?.find((l) => l.id === porta.id);
  const literal = typeof def?.diametro === 'string' && /^\s*\d+(?:[.,]\d+)?\s*$/.test(def.diametro) ? Number(def.diametro.replace(',', '.')) : null;
  if (literal !== null && Number.isFinite(literal) && literal > 0) return literal;
  const proprio = comp.values?.DN;
  if (typeof proprio === 'number' && Number.isFinite(proprio) && proprio > 0) return proprio;
  const daPorta = dnNominalDaPorta(resolverComponente(p, comp), porta);
  if (typeof daPorta === 'number' && Number.isFinite(daPorta) && daPorta > 0) return daPorta;
  return Math.round(porta.diametro * 1000);
}

const vazioPorta = (): PlanoEncaixePorta => ({ ok: true, comandos: [], alertas: [], reducoes: 0 });

const recusaPorta = (codigo: RecusaTrocaDnPeca, motivo: string, sugestao?: string): PlanoEncaixePorta => ({
  ok: false,
  recusa: codigo,
  motivo,
  ...(sugestao ? { sugestao } : {}),
  comandos: [],
  alertas: [],
  reducoes: 0,
});

/** Aparelhos/equipamentos com bitola própria: a família declara `DN` e a porta (com sorte) o usa na fórmula do diâmetro. */
const CATEGORIAS_DE_APARELHO = new Set(['loucas', 'reservatorio', 'equipamento']);
function ehAparelhoComDn(fam: Familia): boolean {
  if (!CATEGORIAS_DE_APARELHO.has(fam.categoria)) return false;
  return fam.parametros.some((q) => q.id === 'DN');
}

/**
 * Monta a lista de comandos a partir do acumulador do plano de um lado (upserts primeiro, depois peças, tubos e conexões).
 */
function comandosDoAcumulado(acc: Acumulado): Command[] {
  const comandos: Command[] = [];
  for (const family of acc.upserts.values()) comandos.push({ type: 'upsertFamily', family });
  for (const component of acc.adicionar) comandos.push({ type: 'addComponent', component });
  for (const u of acc.atualizar) comandos.push(u);
  for (const c of acc.conectar) {
    comandos.push({ type: 'connectComponents', a: c.a, ligacaoA: c.la, b: c.b, ligacaoB: c.lb, ...(c.sistemaId ? { sistemaId: c.sistemaId } : {}) });
  }
  return comandos;
}

/**
 * Planeja o encaixe de um TUBO já lançado numa PORTA de qualquer componente: se o DN da porta difere do DN do tubo, o tubo mantém o
 * DN dele e entram reduções/ampliações (encadeadas quando falta o par direto) junto da porta, com o trecho encurtado para caber. O
 * tubo precisa estar no projeto (a ferramenta o cria antes de ligar). Porta de mesmo DN devolve plano vazio (ligação direta).
 * PURO: lê o projeto e devolve comandos.
 */
export function planejarEncaixeDoTuboNaPorta(p: Project, porta: PortaConector, tuboId: Id, tuboLigacaoId: string): PlanoEncaixePorta {
  const el = p.elements[porta.componenteId];
  if (!isComponent(el)) return recusaPorta('inexistente', 'O componente da porta não foi encontrado.');
  const fam = familiaDe(p, el.familyId);
  if (!fam) return recusaPorta('inexistente', 'A família da porta não foi encontrada.');
  const tuboComp = p.elements[tuboId];
  const tubo = isComponent(tuboComp) ? lerTubo(p, tuboComp) : null;
  if (!tubo) return recusaPorta('inexistente', 'O tubo da ligação não foi encontrado.');
  const portas = portasNoMundo(p, el);
  const idx = portas.findIndex((l) => l.id === porta.ligacaoId);
  const novaPorta = idx >= 0 ? portas[idx] : undefined;
  if (!novaPorta) return recusaPorta('sem_porta', 'A porta indicada não existe neste componente.');
  // DN efetivo da porta: o do tipo/instância resolvidos (`DN` da caixa, por exemplo), não só o `values.DN` cru; sem ele, a medida.
  const dnPorta = dnDaPorta(p, el, novaPorta);
  if (iguaisDn(dnPorta, tubo.dn)) return vazioPorta();

  const perna: PernaPeca = {
    idx,
    lig: novaPorta,
    viz: tubo.comp,
    vizLig: tuboLigacaoId,
    vizTubo: tubo,
    dir: unitario(novaPorta.direcaoMundo),
    dn: tubo.dn,
  };
  const catDaPeca = categoriaDaFamilia(fam.id)?.categoria ?? null;
  const acc: Acumulado = { upserts: new Map(), adicionar: [], atualizar: [], conectar: [], alertas: [], reducoes: 0, usados: new Set() };
  const lado = planejarLado(p, el, perna, novaPorta, dnPorta, undefined, catDaPeca, acc);
  if (!lado.ok) return recusaPorta(lado.recusa, lado.motivo, lado.sugestao);

  const comandos: Command[] = [];
  if (el.ligacoes?.[porta.ligacaoId]?.componenteId === tuboId) {
    comandos.push({ type: 'disconnectComponents', a: el.id, ligacaoA: porta.ligacaoId });
  }
  comandos.push(...comandosDoAcumulado(acc));
  const conf = verificarRascunho(p, comandos);
  if (!conf.ok) return recusaPorta('incompativel', `O encaixe deixaria a rede inconsistente: ${conf.motivo}`);
  return { ok: true, comandos, alertas: acc.alertas, reducoes: acc.reducoes };
}

/**
 * Deslocamento (m, mundo) da ponta do TUBO em relação ao ponto da PORTA quando o encaixe automático precisa de redução/ampliação
 * (ex.: tubo DN 50 chegando numa saída de vaso DN 100): o tubo mantém o DN e o eixo dele fica deslocado pela redução (inclusive a
 * excentricidade). Zero quando o DN coincide. Usado pelo planejamento da rota para abrir a prumada já no eixo real do tubo.
 */
const DESLOCAMENTO_ENCAIXE = new WeakMap<Component, Map<string, { familias: unknown; geracao: string; d: [number, number, number] | null }>>();
export function deslocamentoDoEncaixeNaPorta(
  p: Project,
  porta: PortaConector,
  familiaTuboId: Id,
  dominio: string,
  dnTubo: number,
): [number, number, number] | null {
  const el = p.elements[porta.componenteId];
  if (!isComponent(el)) return null;
  const famTubo = familiaDe(p, familiaTuboId);
  if (!famTubo) return null;
  const portas = portasNoMundo(p, el);
  const idx = portas.findIndex((l) => l.id === porta.ligacaoId);
  const novaPorta = idx >= 0 ? portas[idx] : undefined;
  if (!novaPorta) return null;
  const dnPorta = dnDaPorta(p, el, novaPorta);
  if (iguaisDn(dnPorta, dnTubo)) return [0, 0, 0];
  const geracao = geracaoDasEdicoes(p);
  let mapa = DESLOCAMENTO_ENCAIXE.get(el);
  if (!mapa) {
    mapa = new Map();
    DESLOCAMENTO_ENCAIXE.set(el, mapa);
  }
  const chave = `${porta.ligacaoId}|${familiaTuboId}|${dnTubo}|${dnPorta}|${dominio}`;
  const guardado = mapa.get(chave);
  if (guardado && guardado.familias === p.componentFamilies && guardado.geracao === geracao) return guardado.d;

  const u = unitario(novaPorta.direcaoMundo);
  if (norma(u) < 0.5) return null;
  const boca = novaPorta.posicaoMundo;
  const longe: V3 = [boca[0] + u[0] * 2, boca[1] + u[1] * 2, boca[2] + u[2] * 2];
  const temp = trechoDeTubo(longe, boca, { id: familiaTuboId }, dnTubo, { id: '__tmp_desloc_porta', levelId: el.levelId });
  if (!temp) return null;
  const p2: Project = p.componentFamilies?.[familiaTuboId] === famTubo
    ? p
    : { ...p, componentFamilies: { ...(p.componentFamilies ?? {}), [familiaTuboId]: famTubo } };
  const viz = lerTubo(p2, temp);
  if (!viz) return null;
  const perna: PernaPeca = { idx, lig: novaPorta, viz: temp, vizLig: 'b', vizTubo: viz, dir: u, dn: dnTubo };
  const acc: Acumulado = { upserts: new Map(), adicionar: [], atualizar: [], conectar: [], alertas: [], reducoes: 0, usados: new Set() };
  const catDaPeca = categoriaDaFamilia(el.familyId)?.categoria ?? null;
  const res = planejarLado(p2, el, perna, novaPorta, dnPorta, undefined, catDaPeca, acc);
  let d: [number, number, number] | null = null;
  if (res.ok) {
    const upd = acc.atualizar.find((x) => x.id === temp.id);
    if (upd) {
      const atualizado: Component = { ...temp, ...upd.patch };
      const portasFinais = ligacoesDoComponenteNoMundo(resolverComponente(p2, atualizado), atualizado);
      const ponta = portasFinais.find((l) => l.id === 'b');
      if (ponta) d = [ponta.posicaoMundo[0] - boca[0], ponta.posicaoMundo[1] - boca[1], ponta.posicaoMundo[2] - boca[2]];
    }
  }
  mapa.set(chave, { familias: p.componentFamilies, geracao, d });
  return d;
}

/**
 * Planeja a troca do DN de um APARELHO com conectores (categoria de louça/reservatório/equipamento com parâmetro `DN`): a instância
 * recebe o novo DN e cada tubo ligado às suas portas mantém o DN, ganhando reduções/ampliações junto da porta. Tudo num plano só.
 */
function planejarTrocaDeDnDoAparelho(p: Project, el: Component, fam: Familia, novoDn: number): PlanoEncaixePorta {
  if (!Number.isFinite(novoDn) || novoDn <= 0) return recusaPorta('dn_incompativel', `DN ${novoDn} inválido.`);
  const dns = dnsDaFamilia(fam);
  if (dns.length > 0 && !dns.some((d) => iguaisDn(d, novoDn))) {
    return recusaPorta('dn_incompativel', `O aparelho ${fam.nome} não possui DN ${novoDn} mm. Bitolas: ${dns.join(', ')}.`);
  }
  const atual = dnDaInstancia(p, el);
  if (atual !== null && iguaisDn(atual, novoDn)) return vazioPorta();

  const typeId = tipoComDn(fam, novoDn) ?? el.typeId ?? null;
  const values = { ...(el.values ?? {}), DN: novoDn };
  if (!semErrosNovos(fam, typeId, el.values, values)) {
    return recusaPorta('dn_incompativel', `O aparelho ${fam.nome} não aceita DN ${novoDn} mm com os valores atuais.`);
  }
  const novaInst: Component = { ...el, typeId, values };
  const portasAntigas = portasNoMundo(p, el);
  const portasNovas = portasNoMundo(p, novaInst);
  const novasPorId = new Map(portasNovas.map((l) => [l.id, l]));

  const sistemas = new Map<Id, string>();
  for (const cx of Object.values(el.ligacoes ?? {})) {
    if (cx.sistemaId && p.sistemasMep?.[cx.sistemaId]) sistemas.set(cx.sistemaId, p.sistemasMep[cx.sistemaId]!.nome);
  }
  const iniciais: Command[] = [];
  if (!p.componentFamilies?.[fam.id]) iniciais.push({ type: 'upsertFamily', family: structuredClone(fam) });
  for (const porta of portasAntigas) {
    if (el.ligacoes?.[porta.id]) iniciais.push({ type: 'disconnectComponents', a: el.id, ligacaoA: porta.id });
  }
  iniciais.push({ type: 'updateComponent', id: el.id, patch: { typeId, values } });
  const rascunhoDescon = new ProjectStore(projetoParaEnsaio(p));
  try {
    for (const c of iniciais) rascunhoDescon.exec(c);
  } catch (e) {
    return recusaPorta('incompativel', e instanceof Error ? e.message : String(e));
  }
  const apagados = new Map<Id, string>();
  for (const [sid, nome] of sistemas) if (!rascunhoDescon.project.sistemasMep?.[sid]) apagados.set(sid, nome);

  const acc: Acumulado = { upserts: new Map(), adicionar: [], atualizar: [], conectar: [], alertas: [], reducoes: 0, usados: new Set() };
  const catDaPeca = categoriaDaFamilia(fam.id)?.categoria ?? null;
  const restaurados = new Set<Id>();
  for (const [portaId, cx] of Object.entries(el.ligacoes ?? {})) {
    const novaPorta = novasPorId.get(portaId);
    if (!novaPorta) return recusaPorta('incompativel', 'A porta do aparelho sumiu com o novo DN.', 'Confira os parâmetros da família.');
    const viz = p.elements[cx.componenteId];
    if (!isComponent(viz)) continue;
    const vizTubo = lerTubo(p, viz);
    const sid = cx.sistemaId && apagados.has(cx.sistemaId) && !restaurados.has(cx.sistemaId) ? cx.sistemaId : undefined;
    if (sid) restaurados.add(sid);
    if (vizTubo) {
      const perna: PernaPeca = {
        idx: portasNovas.indexOf(novaPorta),
        lig: novaPorta,
        viz,
        vizLig: cx.ligacaoId,
        vizTubo,
        dir: unitario(novaPorta.direcaoMundo),
        dn: vizTubo.dn,
        ...(cx.sistemaId ? { sistemaId: cx.sistemaId } : {}),
      };
      const lado = planejarLado(p, el, perna, novaPorta, dnDaPorta(p, novaInst, novaPorta), sid, catDaPeca, acc);
      if (!lado.ok) return recusaPorta(lado.recusa, lado.motivo, lado.sugestao);
      continue;
    }
    // Peça/aparelho vizinho rígido: só continua ligado se aceita o novo DN e as bocas seguem se tocando.
    const dnViz = dnDaInstancia(p, viz);
    const dnDaPortaNova = dnDaPorta(p, novaInst, novaPorta);
    if (dnViz !== null && !iguaisDn(dnViz, dnDaPortaNova)) {
      return recusaPorta(
        'dn_incompativel',
        `O componente vizinho está em DN ${dnViz} mm e não acompanha o novo DN ${dnDaPortaNova} mm do aparelho.`,
        'Desconecte o vizinho ou troque as duas peças juntas.',
      );
    }
    const portaViz = portasNoMundo(p, viz).find((l) => l.id === cx.ligacaoId);
    if (portaViz && norma(subtrai(novaPorta.posicaoMundo, portaViz.posicaoMundo)) > 0.005) {
      return recusaPorta('incompativel', 'O componente vizinho ficaria afastado com o novo DN do aparelho.', 'Desconecte o vizinho antes de trocar o DN.');
    }
    acc.conectar.push({ a: el.id, la: portaId, b: viz.id, lb: cx.ligacaoId, ...(sid ? { sistemaId: sid } : {}) });
  }

  const comandos = [...iniciais, ...comandosDoAcumulado(acc)];
  for (const [sid, nome] of apagados) if (restaurados.has(sid)) comandos.push({ type: 'renameMepSystem', id: sid, nome });
  const conf = verificarRascunho(p, comandos);
  if (!conf.ok) return recusaPorta('incompativel', `A troca deixaria a rede inconsistente: ${conf.motivo}`);
  return { ok: true, comandos, alertas: acc.alertas, reducoes: acc.reducoes };
}

/**
 * Planeja a troca de DN por PORTA (componente + id do conector). Peças em linha (registro, tê, joelho, válvula) seguem o motor da
 * peça, que reposiciona a geometria e trata todas as pontas; aparelhos/ralos/caixas com `DN` próprio atualizam a instância e encaixam
 * as reduções nos tubos ligados.
 */
export function planejarTrocaDeDnDaPorta(p: Project, componenteId: Id, ligacaoId: string, novoDn: number): PlanoEncaixePorta {
  const el = p.elements[componenteId];
  if (!isComponent(el)) return recusaPorta('inexistente', 'Componente não encontrado.');
  const fam = familiaDe(p, el.familyId);
  if (!fam) return recusaPorta('inexistente', 'Família do componente não encontrada.');
  if (!portasNoMundo(p, el).some((l) => l.id === ligacaoId)) return recusaPorta('sem_porta', 'A porta indicada não existe neste componente.');
  const plano = planejarTrocaDeDnDaPeca(p, componenteId, novoDn);
  return {
    ok: plano.ok,
    ...(plano.recusa ? { recusa: plano.recusa } : {}),
    ...(plano.motivo ? { motivo: plano.motivo } : {}),
    ...(plano.sugestao ? { sugestao: plano.sugestao } : {}),
    comandos: plano.comandos,
    alertas: plano.alertas,
    reducoes: plano.reducoes,
  };
}

/**
 * Existe caminho de reduções/ampliações entre o DN de uma porta (`dnPorta`) e o DN do tubo (`dnTubo`) para a família de tubo e o
 * domínio? Usado pelas ferramentas antes de aceitar a ligação (mantendo o bloqueio com motivo quando não há peça possível).
 */
export function podeEncaixarDnDiferente(p: Project, familiaTuboId: Id, dominio: string, dnPorta: number, dnTubo: number): boolean {
  if (iguaisDn(dnPorta, dnTubo)) return true;
  const familia = familiaDe(p, familiaTuboId);
  if (!familia) return false;
  const pseudo: Tubo = {
    comp: { id: '__porta__', familyId: familiaTuboId, values: { DN: dnTubo } } as unknown as Component,
    familia,
    a: [0, 0, 0],
    b: [0, 0, 1],
    idA: 'a',
    idB: 'b',
    dn: dnTubo,
  };
  const { regras, tipo } = regrasDoTubo(p, pseudo, dominio);
  const famRed = regras?.reducao ? familiaDe(p, regras.reducao) : undefined;
  if (!famRed) return false;
  return caminhoDeReducoes(p, pseudo, tipo, famRed, dnPorta, dnTubo) !== null;
}

/**
 * Planeja a troca do DN da peça `componenteId` para `novoDn` (mm). O tubo vizinho NÃO muda de DN: entram reduções (uma por lado; em
 * cadeia se o catálogo não tiver o par direto) e os trechos de tubo são encurtados para caber as peças. `ok: false` = recusa e nada
 * muda. Pureza: o projeto `p` não é alterado.
 */
export function planejarTrocaDeDnDaPeca(p: Project, componenteId: Id, novoDn: number): PlanoTrocaDnPeca {
  const el = p.elements[componenteId];
  if (!isComponent(el)) return recusa('inexistente', 'Componente não encontrado.');
  const fam = familiaDe(p, el.familyId);
  if (!fam || ehTubo(fam) || (fam.ligacoes?.length ?? 0) === 0) {
    return recusa('nao_eh_peca', 'O elemento selecionado não é uma peça de conexão trocável.');
  }
  // Aparelho sanitário, ralo, caixa, válvula, equipamento: a bitola vem do parâmetro `DN` da instância (não há geometria de peça a
  // reposicionar). O tubo ligado mantém o DN e as reduções entram junto da porta, como nas peças em linha.
  if (ehAparelhoComDn(fam)) return planejarTrocaDeDnDoAparelho(p, el, fam, novoDn);
  if (!Number.isFinite(novoDn) || novoDn <= 0) return recusa('dn_incompativel', `DN ${novoDn} inválido.`);
  const cat = categoriaDaFamilia(fam.id)?.categoria;
  if (cat === 'reducao') {
    return recusa('dn_incompativel', 'Para mudar a bitola de uma redução, troque a peça pelo par de DN desejado.');
  }
  if (fam.parametros.some((q) => q.id === 'DN2')) {
    return recusa(
      'dn_incompativel',
      'Esta peça tem duas bitolas (DN e DN2); escolha o tipo de redução equivalente em vez de editar só o DN.',
      'Troque a peça pelo tipo com o par de bitolas desejado.',
    );
  }
  const dns = dnsDaFamilia(fam);
  if (dns.length > 0 && !dns.some((d) => iguaisDn(d, novoDn))) {
    return {
      ok: false,
      recusa: 'dn_incompativel',
      motivo: `A peça ${fam.nome} não possui DN ${novoDn} mm. Bitolas: ${dns.join(', ')}.`,
      comandos: [],
      alertas: [],
      reducoes: 0,
    };
  }
  const atual = dnDaInstancia(p, el);
  if (atual !== null && iguaisDn(atual, novoDn)) return { ok: true, ...vazio() };

  const pernas = pernasDaPeca(p, el);
  if (pernas.length === 0) return recusa('nao_eh_peca', 'A peça não tem ligações para reposicionar.');
  const tipo = tipoDaPeca(pernas);
  if (!tipo) return recusa('incompativel', 'Não foi possível identificar a geometria da peça.');
  const centro = centroDaPeca(p, el);
  const pos = posicionarConexao(fam, centro, { tipo, familiaId: fam.id, direcoes: pernas.map((q) => q.dir), diametros: pernas.map(() => novoDn) });
  if (!pos) {
    return recusa('dn_incompativel', `A peça ${fam.nome} não tem a configuração geométrica necessária para DN ${novoDn} mm.`);
  }
  const typeId = tipoComDn(fam, novoDn) ?? el.typeId ?? null;
  const values = { ...(el.values ?? {}), ...pos.values };
  if (!semErrosNovos(fam, typeId, el.values, values)) {
    return recusa('dn_incompativel', `A peça ${fam.nome} não aceita DN ${novoDn} mm com os valores atuais.`);
  }
  const novaInst: Component = {
    ...el,
    typeId,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    rotation: pos.rotation,
    inclinacao: pos.inclinacao,
    mirrored: false,
    values,
  };
  const portasNovas = ligacoesDoComponenteNoMundo(
    resolverFamilia(fam, { ...(typeId ? { tipoId: typeId } : {}), valores: { ...values, L: 1000 } }),
    novaInst,
  );
  const mapaPortas = new Map(portasNovas.map((l) => [l.id, l]));

  // Sistemas originais: as conexões da peça são desfeitas; os que sumirem são recriados e renomeados no fim (um Ctrl+Z desfaz tudo).
  const sistemas = new Map<Id, string>();
  for (const perna of pernas) {
    if (perna.sistemaId && p.sistemasMep?.[perna.sistemaId]) sistemas.set(perna.sistemaId, p.sistemasMep[perna.sistemaId]!.nome);
  }
  const comandos: Command[] = [];
  if (!p.componentFamilies?.[fam.id]) comandos.push({ type: 'upsertFamily', family: structuredClone(fam) });
  for (const perna of pernas) {
    if (perna.viz) comandos.push({ type: 'disconnectComponents', a: el.id, ligacaoA: perna.lig.id });
  }
  const rascunhoDescon = new ProjectStore(projetoParaEnsaio(p));
  try {
    for (const c of comandos) rascunhoDescon.exec(c);
  } catch (e) {
    return recusa('incompativel', e instanceof Error ? e.message : String(e));
  }
  const apagados = new Map<Id, string>();
  for (const [sid, nome] of sistemas) if (!rascunhoDescon.project.sistemasMep?.[sid]) apagados.set(sid, nome);

  comandos.push({
    type: 'updateComponent',
    id: el.id,
    patch: { familyId: fam.id, typeId, x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values },
  });

  const acc: Acumulado = { upserts: new Map(), adicionar: [], atualizar: [], conectar: [], alertas: [], reducoes: 0, usados: new Set() };
  const restaurados = new Set<Id>();
  for (const perna of pernas) {
    const novaPorta = mapaPortas.get(pos.ligacoes[perna.idx] ?? perna.lig.id);
    if (!novaPorta) return recusa('incompativel', 'Falha ao mapear as ligações da peça com o novo DN.', 'Confira a família da peça.');
    const sid = perna.sistemaId && apagados.has(perna.sistemaId) && !restaurados.has(perna.sistemaId) ? perna.sistemaId : undefined;
    if (sid) restaurados.add(sid);
    const r = planejarLado(p, el, perna, novaPorta, novoDn, sid, cat ?? null, acc);
    if (!r.ok) return recusa(r.recusa, r.motivo, r.sugestao);
  }

  for (const family of acc.upserts.values()) comandos.push({ type: 'upsertFamily', family });
  for (const component of acc.adicionar) comandos.push({ type: 'addComponent', component });
  for (const u of acc.atualizar) comandos.push(u);
  for (const c of acc.conectar) comandos.push({ type: 'connectComponents', a: c.a, ligacaoA: c.la, b: c.b, ligacaoB: c.lb, ...(c.sistemaId ? { sistemaId: c.sistemaId } : {}) });
  for (const [sid, nome] of apagados) {
    if (restaurados.has(sid)) comandos.push({ type: 'renameMepSystem', id: sid, nome });
  }

  const conf = verificarRascunho(p, comandos);
  if (!conf.ok) return recusa('incompativel', `A troca deixaria a rede inconsistente: ${conf.motivo}`);
  return { ok: true, comandos, alertas: acc.alertas, reducoes: acc.reducoes };
}
