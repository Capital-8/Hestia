import { dimensionarCircuito, dimensionarProjeto, verificarEscolha } from '@hestia/engine';
import {
  arrumarTrilhosDoQuadro,
  barramentosDoQuadro,
  capacidadeDaSecaoA,
  ajustarFasesAChegada,
  chegadaDoQuadro,
  tabelasDoProjeto,
  totalDoCircuito,
  correntesDoTipoModulo,
  disjuntorParaCircuito,
  drDoModuloQuadro,
  compatibilidadeDePontos,
  contextoDeCapacidade,
  correntesPadraoDoTipo,
  desfazerAlimentacoes,
  ligacoesSemODente,
  barrasDeDistribuicao,
  barraLivreDasPecas,
  MOTIVOS_QUE_IMPEDEM,
  ligarOQueFaltaQuadro,
  itemCatalogoModulo,
  pontosDeConexaoDoQuadro,
  TERMINAIS_BARRAMENTO_MAX,
  secaoMaximaDoBorne,
  SECAO_DO_PROTETOR,
  dimensoesMontagemDoQuadro,
  secaoSugeridaPorCorrenteA,
  xDaBarraDeitadaDentroDaCaixa,
  type ChegadaQuadro,
  type Component,
  type DimensionamentoDoQuadro,
  type Id,
  type ModuloQuadro,
  type BarraPedida,
  type LigacaoInternaQuadro,
  type PontoLigacaoQuadro,
  type LadoBarramentoQuadro,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { executar, quadroDe, type ResultadoAcaoInterior } from '../quadroInteriorComum.ts';
import { ROTULO_DISTRIBUICAO } from './nomes.ts';
import { assentarNoVao } from './assentarBarra.ts';
import { adicionarBarramentoDoQuadro, atualizarBarramentoDoQuadro, ligarPontosDoQuadro, removerBarramentoDoQuadro } from '../quadroInteriorAcoes.ts';
import { apagarModuloDoQuadro, inserirModuloDoCatalogo, inserirModuloNoPrimeiroLivre } from '../quadroMontagemAcoes.ts';

/*
 * Ações da janela de montagem. Cada uma vale um passo de desfazer e nunca apaga fio que a pessoa fez, a não ser os
 * fios de uma peça que ela mesma removeu.
 */

/** Fração do disjuntor que a corrente da carga pode ocupar quando ele é escolhido sozinho. */
const FOLGA_DO_DISJUNTOR = 0.95;
const LADOS: readonly LadoBarramentoQuadro[] = ['base', 'topo', 'esquerda', 'direita'];

/**
 * Seção e disjuntor de cada circuito, pelo dimensionamento (com a escolha manual, quando há). Se a carga declarada no
 * circuito é maior que a que o dimensionamento encontrou (ponto sem peça no desenho), vale a declarada: nunca subdimensiona.
 */
export function dimensionamentoDoQuadro(p: Project): DimensionamentoDoQuadro {
  const tabelas = tabelasDoProjeto(p);
  return Object.fromEntries(Object.entries(dimensionarProjeto(p)).map(([id, d]) => {
    let final = d.final;
    const circuito = p.circuitosEletricos?.[id];
    const declarada = circuito ? totalDoCircuito(circuito) : 0;
    if (circuito && circuito.tensao > 0 && declarada > (final.correnteProjetoA ?? 0) * circuito.tensao + 0.5) {
      const entrada = { tipo: circuito.tipo, tensaoV: circuito.tensao, potenciaVA: declarada, comprimentoM: null, agrupados: 1 };
      const manual = p.dimensionamentoEletrico?.escolhas?.[id];
      final = manual ? verificarEscolha(entrada, tabelas, manual) : dimensionarCircuito(entrada, tabelas);
    }
    const cabo = final.secaoSugeridaMm2;
    let disjuntor = final.disjuntorSugeridoA;
    // Disjuntor sem folga nenhuma sobre a corrente da carga desarma em uso: passa para o seguinte.
    const carga = circuito && circuito.tensao > 0 ? Math.max(final.correnteProjetoA ?? 0, declarada / circuito.tensao) : 0;
    if (!p.dimensionamentoEletrico?.escolhas?.[id] && disjuntor != null && carga > disjuntor * FOLGA_DO_DISJUNTOR) {
      disjuntor = correntesPadraoDoTipo('1P').find((a) => a > disjuntor!) ?? disjuntor;
    }
    // O disjuntor nunca fica acima do que o cabo suporta.
    const secaoMm2 = cabo != null && disjuntor != null ? Math.max(cabo, secaoSugeridaPorCorrenteA(disjuntor)) : cabo;
    return [id, { secaoMm2, disjuntorA: disjuntor }];
  }));
}

export function ajustarFases(store: ProjectStore, quadroId: Id): void {
  const c = quadroDe(store, quadroId);
  store.exec({ type: 'setModulosQuadro', quadroId, modulos: ajustarFasesAChegada(store.project, c.modulos ?? [], chegadaDoQuadro(store.project, c).fases) });
}

/** Fios cujas pontas deixaram de existir (peça removida ou circuito trocado) saem junto. */
export function limparFiosSemPonta(store: ProjectStore, quadroId: Id): number {
  const c = quadroDe(store, quadroId);
  const atuais = c.ligacoesQuadro ?? [];
  if (atuais.length === 0) return 0;
  const ids = new Set(pontosDeConexaoDoQuadro(store.project, c).map((x) => x.id));
  const existe = (id: string): boolean => ids.has(id) || (id.startsWith('bar_') && ids.has(`bus_${id.slice(4)}`));
  const ficam = atuais.filter((l) => existe(l.origem) && existe(l.destino));
  if (ficam.length !== atuais.length) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: ficam });
  return atuais.length - ficam.length;
}

const mapaDePontos = (p: Project, c: Component) => new Map(pontosDeConexaoDoQuadro(p, c).map((x) => [x.id, x]));

export function removerPeca(store: ProjectStore, quadroId: Id, moduloId: Id): ResultadoAcaoInterior {
  return executar(() => {
    store.transaction('Remover peça do quadro', () => {
      // O pente continua nas peças que ficam.
      const c = quadroDe(store, quadroId);
      const ligacoes = ligacoesSemODente(c.ligacoesQuadro ?? [], mapaDePontos(store.project, c), moduloId);
      if (ligacoes.some((l, i) => l !== (c.ligacoesQuadro ?? [])[i]) || ligacoes.length !== (c.ligacoesQuadro ?? []).length) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes });
      const r = apagarModuloDoQuadro(store, quadroId, moduloId);
      if (!r.ok) throw new Error(r.mensagem);
      limparFiosSemPonta(store, quadroId);
    });
    return undefined;
  });
}

/** Circuitos de tomada ainda sem DR: são os que o DR novo já nasce protegendo. */
function tomadasSemDr(p: Project, c: Component): Id[] {
  const modulos = c.modulos ?? [];
  const cobertos = new Set<Id>();
  for (const m of modulos) {
    if (m.tipo === 'DR2P' || m.tipo === 'DR4P') {
      for (const id of [m.circuitoId, ...(m.circuitosIds ?? [])]) if (id) cobertos.add(id);
    } else if (m.circuitoId && drDoModuloQuadro(modulos, m)) cobertos.add(m.circuitoId);
  }
  return Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id && x.tipo.startsWith('tomadas') && !cobertos.has(x.id)).map((x) => x.id);
}

/** Barra de neutro própria do DR, criada quando ele passa a proteger algum circuito. */
export function garantirBarraDoDr(store: ProjectStore, quadroId: Id, dr: ModuloQuadro): void {
  const c = quadroDe(store, quadroId);
  if ((dr.circuitosIds ?? []).length === 0 && !dr.circuitoId) return;
  if (barramentosDoQuadro(c).some((b) => b.funcao === 'neutro' && b.origemDrId === dr.id)) return;
  // Sem espaço físico a conferência continua avisando que o DR está sem barra própria.
  // Um parafuso por circuito protegido.
  criarBarra(store, quadroId, 'neutro', { origemDrId: dr.id, rotulo: 'N DR' }, (dr.circuitosIds?.length ?? 1) + 1);
}

/** Barra nova no primeiro lado da caixa em que couber. Devolve o id. */
function criarBarra(store: ProjectStore, quadroId: Id, funcao: Parameters<typeof adicionarBarramentoDoQuadro>[2], dados: { origemDrId?: Id; rotulo?: string }, terminais: number): string | null {
  for (const lado of LADOS) {
    const r = adicionarBarramentoDoQuadro(store, quadroId, funcao, lado);
    if (!r.ok) continue;
    if (dados.origemDrId !== undefined || dados.rotulo !== undefined) atualizarBarramentoDoQuadro(store, quadroId, r.valor.id, dados);
    crescerBarra(store, quadroId, r.valor.id, terminais);
    // Depois de crescer: o lugar tem de caber a barra no comprimento final.
    if (dados.rotulo === ROTULO_DISTRIBUICAO) assentarNoVao(store, quadroId, r.valor.id);
    return r.valor.id;
  }
  return null;
}

/** Cresce ou cria as barras de distribuição que o plano pediu. Devolve se alguma coisa mudou. */
function abrirBarrasPedidas(store: ProjectStore, quadroId: Id, pedidas: readonly BarraPedida[]): boolean {
  let mudou = false;
  for (const { funcao, origemDrId, terminais } of pedidas) {
    const atuais = () => barrasDeDistribuicao(quadroDe(store, quadroId), funcao, origemDrId);
    const total = () => atuais().reduce((s, b) => s + b.terminais, 0);
    const antes = total();
    const primeira = atuais()[0];
    if (primeira) crescerBarra(store, quadroId, primeira.id, primeira.terminais + terminais - antes);
    if (total() < terminais) criarBarra(store, quadroId, funcao, { rotulo: ROTULO_DISTRIBUICAO, ...(origemDrId !== undefined ? { origemDrId } : {}) }, terminais - total());
    if (total() > antes) mudou = true;
  }
  return mudou;
}

/** Aumenta a barra até `terminais` (ou o maior que couber), centrando-a quando a posição atual não comporta. */
function crescerBarra(store: ProjectStore, quadroId: Id, barraId: string, terminais: number): boolean {
  const c = quadroDe(store, quadroId);
  const atual = barramentosDoQuadro(c).find((b) => b.id === barraId);
  if (!atual) return false;
  const meio = dimensoesMontagemDoQuadro(store.project, c).L / 2;
  const livre = (patch: { terminais: number; xMm?: number }): boolean => barraLivreDasPecas(store.project, quadroDe(store, quadroId), { ...atual, ...patch });
  for (let n = Math.min(TERMINAIS_BARRAMENTO_MAX, terminais); n > atual.terminais; n -= 1) {
    // A barra deitada cresce sem encostar na parede: o centro se ajusta ao novo comprimento.
    const dentro = atual.orientacao === 'horizontal' && atual.xMm !== undefined ? { terminais: n, xMm: xDaBarraDeitadaDentroDaCaixa(2 * meio, n, atual.xMm) } : { terminais: n };
    if (livre(dentro) && atualizarBarramentoDoQuadro(store, quadroId, barraId, dentro).ok) return true;
    if (livre({ terminais: n, xMm: meio }) && atualizarBarramentoDoQuadro(store, quadroId, barraId, { terminais: n, xMm: meio }).ok) return true;
  }
  return false;
}

/**
 * Cada parafuso leva um fio: quando os bornes de neutro ou terra não cabem, a barra cresce (até o maior tamanho) ou
 * entra outra. Devolve se alguma coisa mudou.
 */
function abrirVagasNasBarras(store: ProjectStore, quadroId: Id, semFio: readonly string[]): boolean {
  const c = quadroDe(store, quadroId);
  const pontos = new Map(pontosDeConexaoDoQuadro(store.project, c).map((x) => [x.id, x]));
  const modulos = c.modulos ?? [];
  const faltam = new Map<string, { papel: 'neutro' | 'terra'; dr: Id | undefined; n: number }>();
  const comFio = new Set((c.ligacoesQuadro ?? []).flatMap((l) => [l.origem, l.destino]));
  for (const id of semFio) {
    const pt = pontos.get(id);
    // Borne que já tem fio não pede parafuso novo.
    // A carcaça também pede um parafuso da barra de terra.
    if (!pt || comFio.has(id) || (pt.papel !== 'neutro' && pt.papel !== 'terra') || (pt.moduloId === undefined && id !== 'terra_carcaca')) continue;
    const m = modulos.find((q) => q.id === pt.moduloId);
    const dr = pt.papel === 'neutro' && m ? drDoModuloQuadro(modulos, m)?.id : undefined;
    const chave = `${pt.papel}|${dr ?? ''}`;
    const atual = faltam.get(chave) ?? { papel: pt.papel, dr, n: 0 };
    atual.n += 1;
    faltam.set(chave, atual);
  }
  let mudou = false;
  const barrasDo = (papel: 'neutro' | 'terra', dr: Id | undefined) => barramentosDoQuadro(quadroDe(store, quadroId)).filter((b) => b.funcao === papel && b.origemDrId === dr);
  for (const { papel, dr, n } of faltam.values()) {
    // Um parafuso a mais para a ponte entre barras.
    let resta = n + 1;
    const crescer = (id: string): void => {
      const antes = barramentosDoQuadro(quadroDe(store, quadroId)).find((b) => b.id === id)!.terminais;
      if (!crescerBarra(store, quadroId, id, antes + resta)) return;
      resta -= barramentosDoQuadro(quadroDe(store, quadroId)).find((b) => b.id === id)!.terminais - antes;
      mudou = true;
    };
    for (const b of barrasDo(papel, dr)) if (resta > 0) crescer(b.id);
    while (resta > 0) {
      const id = criarBarra(store, quadroId, papel, dr !== undefined ? { origemDrId: dr, rotulo: 'N DR' } : {}, resta);
      if (id === null) break;
      mudou = true;
      resta -= barramentosDoQuadro(quadroDe(store, quadroId)).find((b) => b.id === id)!.terminais;
    }
  }
  return mudou;
}

export interface LugarNoTrilho { trilho: number; slot: number }

/** Coloca uma peça do catálogo, já com os polos, a corrente e os circuitos que fazem sentido para este quadro. */
export function colocarPeca(store: ProjectStore, quadroId: Id, catalogoId: string, lugar?: LugarNoTrilho): ResultadoAcaoInterior<ModuloQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const item = itemCatalogoModulo(catalogoId);
    if (!item) throw new Error(`Item de catálogo desconhecido: ${catalogoId}`);
    const { fases } = chegadaDoQuadro(store.project, c);
    const extra: Partial<Omit<ModuloQuadro, 'id' | 'tipo' | 'polos' | 'trilho' | 'slot'>> & { polos?: number } = {};
    let id = catalogoId;
    if (catalogoId === 'geral') {
      extra.polos = fases;
      // O geral não passa do que o cabo de chegada suporta: é o que ele protege.
      const cabo = capacidadeDaSecaoA(chegadaDoQuadro(store.project, c).secaoFaseMm2);
      const cabem = correntesDoTipoModulo('GERAL').filter((a) => a <= cabo);
      if (cabem.length > 0) extra.corrente = Math.max(...cabem);
    }
    if (catalogoId.startsWith('dps-')) {
      id = `dps-${fases}p`;
      // Neutro e terra chegam separados: o neutro também precisa de proteção, com o polo dele.
      extra.poloNeutro = true;
      extra.polos = fases + 1;
    }
    if (catalogoId === 'dr-2p' || catalogoId === 'dr-4p') {
      id = fases > 1 ? 'dr-4p' : 'dr-2p';
      const circuitos = tomadasSemDr(store.project, c);
      if (circuitos.length > 0) extra.circuitosIds = circuitos;
      // O DR não pode ser menor que o geral que o alimenta.
      const geral = (c.modulos ?? []).find((m) => m.tipo === 'GERAL');
      if (geral) extra.corrente = correntesDoTipoModulo('DR4P').find((a) => a >= geral.corrente) ?? geral.corrente;
    }
    let novo: ModuloQuadro | undefined;
    store.transaction('Colocar peça no quadro', () => {
      const r = lugar
        ? inserirModuloDoCatalogo(store, quadroId, id, lugar.trilho, lugar.slot, extra)
        : inserirModuloNoPrimeiroLivre(store, quadroId, id, extra);
      if (!r.ok) throw new Error(r.erro);
      novo = r.valor;
      garantirBarraDoDr(store, quadroId, r.valor);
    });
    return novo!;
  });
}

/** Cria o disjuntor do circuito com corrente, polos, curva e fase sugeridos; o cabo vem do dimensionamento. */
export function colocarCircuito(store: ProjectStore, quadroId: Id, circuitoId: Id, lugar?: LugarNoTrilho): ResultadoAcaoInterior<ModuloQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const circuito = store.project.circuitosEletricos?.[circuitoId];
    if (!circuito) throw new Error(`Circuito inexistente: ${circuitoId}`);
    const existente = (c.modulos ?? []).find((m) => m.circuitoId === circuitoId && m.tipo !== 'DR2P' && m.tipo !== 'DR4P');
    if (existente) throw new Error(circuito.nome);
    const s = disjuntorParaCircuito(store.project, c, circuito, dimensionamentoDoQuadro(store.project)[circuitoId]?.disjuntorA);
    const extra = { corrente: s.corrente, curva: s.curva, fase: s.fase, circuitoId };
    const r = lugar
      ? inserirModuloDoCatalogo(store, quadroId, s.catalogoId, lugar.trilho, lugar.slot, extra)
      : inserirModuloNoPrimeiroLivre(store, quadroId, s.catalogoId, extra);
    if (!r.ok) throw new Error(r.erro);
    return r.valor;
  });
}

/**
 * Seção que o fio entre dois pontos precisa ter: o cabo calculado do circuito que passa por ele, ou a bitola que chega
 * do medidor. `undefined` quando nenhum dos dois manda.
 */
function secaoDoFio(p: Project, c: Component): (origem: string, destino: string) => number | undefined {
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c).map((x) => [x.id, x]));
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m]));
  const dimensionamento = dimensionamentoDoQuadro(p);
  const chegada = chegadaDoQuadro(p, c);
  const barras = new Map(barramentosDoQuadro(c).map((b) => [b.id, b]));
  const geral = (c.modulos ?? []).find((m) => m.tipo === 'GERAL' || m.tipo === 'CAIXA_MOLDADA' || m.tipo === 'SECCIONADOR');
  const cabo = (id: string): number | undefined => {
    const pt = pontos.get(id);
    const m = pt?.moduloId === undefined ? undefined : modulos.get(pt.moduloId);
    const circuitoId = pt?.circuitoId ?? (m && m.tipo !== 'DR2P' && m.tipo !== 'DR4P' ? m.circuitoId : undefined);
    return circuitoId ? dimensionamento[circuitoId]?.secaoMm2 ?? undefined : undefined;
  };
  return (origem, destino) => {
    const ends = [origem, destino].map((id) => pontos.get(id));
    // Fase, neutro e terra do protetor contra surto levam o mesmo condutor.
    if (!ends.some((x) => x?.categoria === 'entrada_geral') && ends.some((x) => modulos.get(x?.moduloId ?? '')?.tipo === 'DPS')) return SECAO_DO_PROTETOR;
    const daChegada = ends.find((x) => x?.categoria === 'entrada_geral');
    if (daChegada) return daChegada.papel === 'fase' ? chegada.secaoFaseMm2 : daChegada.papel === 'neutro' ? chegada.secaoNeutroMm2 : chegada.secaoTerraMm2;
    // Nenhum borne recebe mais do que comporta; a conferência avisa quando a corrente pediria mais.
    const limite = Math.min(...ends.map((x) => (x ? secaoMaximaDoBorne(x, x.moduloId === undefined ? undefined : modulos.get(x.moduloId)) : Infinity)));
    const caber = (s: number): number => Math.min(s, limite);
    // Carcaça e entradas de barra são o tronco de neutro e terra: levam a bitola que chega do medidor.
    const tronco = ends.find((x) => x?.categoria === 'terra_carcaca' || x?.categoria === 'barramento_entrada');
    if (tronco && (tronco.papel === 'neutro' || tronco.papel === 'terra')) return caber(tronco.papel === 'neutro' ? chegada.secaoNeutroMm2 : chegada.secaoTerraMm2);
    // Fio de fase que chega a um borne de entrada é alimentação: vale a corrente de quem protege, não o cabo do circuito.
    const alimentacao = ends.some((x) => x?.categoria === 'modulo_entrada' && x.papel === 'fase') && !ends.some((x) => x?.categoria === 'circuito');
    if (alimentacao) {
      const daBarra = ends.map((x) => barras.get(x?.barramentoId ?? '')?.origemDrId).find(Boolean);
      const fonte = ends.map((x) => (x?.categoria === 'modulo_saida' && x.moduloId !== undefined ? modulos.get(x.moduloId) : undefined)).find(Boolean) ?? (daBarra ? modulos.get(daBarra) : geral);
      return fonte ? caber(secaoSugeridaPorCorrenteA(fonte.corrente)) : undefined;
    }
    const circuito = Math.max(cabo(origem) ?? 0, cabo(destino) ?? 0);
    return circuito > 0 ? caber(circuito) : undefined;
  };
}

/** Cria as barras que faltam e liga só o que está sem fio. Devolve quantos fios entraram. */
export function ligarFaltantes(store: ProjectStore, quadroId: Id, soModulos?: (m: ModuloQuadro) => boolean): ResultadoAcaoInterior<{ novas: number; semSolucao: number }> {
  return executar(() => {
    let resultado = { novas: 0, semSolucao: 0 };
    store.transaction('Ligar o que falta no quadro', () => {
      for (const funcao of ['neutro', 'terra'] as const) {
        const c = quadroDe(store, quadroId);
        if (!barramentosDoQuadro(c).some((b) => b.funcao === funcao && b.origemDrId === undefined)) adicionarBarramentoDoQuadro(store, quadroId, funcao, 'base');
      }
      for (const m of quadroDe(store, quadroId).modulos ?? []) if (m.tipo === 'DR2P' || m.tipo === 'DR4P') garantirBarraDoDr(store, quadroId, m);
      gravarChegadaSeFaltar(store, quadroId);
      let r = ligarOQueFaltaQuadro(store.project, quadroDe(store, quadroId));
      // Barras pedidas e parafusos que faltam mudam o quadro: o plano é refeito até não pedir mais nada.
      for (let volta = 0; volta < 8; volta += 1) {
        const mudou = abrirBarrasPedidas(store, quadroId, r.barrasPedidas)
          || (r.semSolucao.length > 0 && abrirVagasNasBarras(store, quadroId, r.semSolucao));
        if (!mudou) break;
        r = ligarOQueFaltaQuadro(store.project, quadroDe(store, quadroId));
      }
      if (r.modulos.some((m, i) => m !== (quadroDe(store, quadroId).modulos ?? [])[i])) store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
      const c = quadroDe(store, quadroId);
      let novas = r.novas;
      if (soModulos) {
        const alvos = new Set((c.modulos ?? []).filter(soModulos).map((m) => m.id));
        const pontos = mapaDePontos(store.project, c);
        const serve = (id: string): boolean => {
          const pt = pontos.get(id);
          return pt?.categoria === 'barramento_entrada' || (pt?.categoria === 'modulo_entrada' && alvos.has(pt.moduloId ?? ''));
        };
        const daFonte = new Set((c.ligacoesQuadro ?? []).filter((l) => r.removidas.includes(l.id)).map((l) => l.destino));
        novas = novas.filter((l) => l.tipo === 'fase' && (serve(l.origem) || serve(l.destino) || daFonte.has(l.destino)));
      }
      // O fio de um circuito acompanha o cabo calculado dele; o da chegada, a bitola informada.
      const secao = secaoDoFio(store.project, c);
      const pontos = new Map(pontosDeConexaoDoQuadro(store.project, c).map((x) => [x.id, x]));
      const limite = (id: string): number => { const pt = pontos.get(id); return pt ? secaoMaximaDoBorne(pt, (c.modulos ?? []).find((m) => m.id === pt.moduloId)) : Infinity; };
      // A distribuição das fases sai do plano com a seção já conferida contra cada borne; o resto segue o cabo.
      const daDistribuicao = (l: LigacaoInternaQuadro): boolean => l.tipo === 'fase' && ![l.origem, l.destino].some((id) => (c.modulos ?? []).find((m) => m.id === pontos.get(id)?.moduloId)?.tipo === 'DPS') && ![l.origem, l.destino].some((id) => pontos.get(id)?.categoria === 'circuito' || pontos.get(id)?.categoria === 'entrada_geral');
      novas = novas.map((l) => (l.pente || daDistribuicao(l) ? l : { ...l, secaoMm2: secao(l.origem, l.destino) ?? Math.min(l.secaoMm2, limite(l.origem), limite(l.destino)) }));
      if (novas.length > 0 || r.removidas.length > 0) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: [...(c.ligacoesQuadro ?? []).filter((l) => !r.removidas.includes(l.id)), ...novas] });
      resultado = { novas: novas.length, semSolucao: r.semSolucao.length };
    });
    return resultado;
  });
}

/** Barra de distribuição que ficou sem nenhuma peça pendurada sai, com o fio que a alimentava. */
function removerDistribuicaoSemUso(store: ProjectStore, quadroId: Id): void {
  for (const b of barramentosDoQuadro(quadroDe(store, quadroId))) {
    if (b.rotulo !== ROTULO_DISTRIBUICAO) continue;
    const c = quadroDe(store, quadroId);
    const parafuso = `bus_${b.id}_t`;
    if ((c.ligacoesQuadro ?? []).some((l) => l.origem.startsWith(parafuso) || l.destino.startsWith(parafuso))) continue;
    const entrada = `bus_${b.id}_entrada`;
    store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: (c.ligacoesQuadro ?? []).filter((l) => l.origem !== entrada && l.destino !== entrada) });
    removerBarramentoDoQuadro(store, quadroId, b.id);
  }
}

const DISJUNTORES_DE_PENTE: ReadonlySet<string> = new Set(['1P', '2P', '3P']);

/**
 * Alimentação comum de um disjuntor (saída ou borne do geral e de um DR, ou barra de distribuição): é a que "arrumar"
 * pode refazer. Fios vindos de outro lugar foram escolha de quem montou e ficam.
 */
function alimentacaoQueSeRefaz(p: Project, c: Component): (l: LigacaoInternaQuadro) => Id | undefined {
  const pontos = mapaDePontos(p, c);
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m]));
  const barras = new Set(barramentosDoQuadro(c).filter((b) => b.rotulo === ROTULO_DISTRIBUICAO).map((b) => b.id));
  const ehFonte = (pt: PontoLigacaoQuadro): boolean => {
    const tipo = modulos.get(pt.moduloId ?? '')?.tipo;
    return tipo === 'GERAL' || tipo === 'DR2P' || tipo === 'DR4P' || barras.has(pt.barramentoId ?? '');
  };
  return (l) => {
    for (const [de, para] of [[l.origem, l.destino], [l.destino, l.origem]] as const) {
      const fonte = pontos.get(de);
      const alvo = pontos.get(para);
      if (fonte && alvo?.categoria === 'modulo_entrada' && alvo.papel === 'fase' && DISJUNTORES_DE_PENTE.has(modulos.get(alvo.moduloId ?? '')?.tipo ?? '') && ehFonte(fonte)) return alvo.moduloId;
    }
    return undefined;
  };
}

/** A chegada passa a ficar escrita no quadro quando a primeira ligação é feita. */
function gravarChegadaSeFaltar(store: ProjectStore, quadroId: Id): void {
  const c = quadroDe(store, quadroId);
  if (!c.chegadaQuadro) store.exec({ type: 'updateComponent', id: quadroId, patch: { chegadaQuadro: { ...chegadaDoQuadro(store.project, c) } } });
}

export function arrumarTrilhos(store: ProjectStore, quadroId: Id): ResultadoAcaoInterior<{ sobraram: number }> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    if ((c.modulos ?? []).length === 0) return { sobraram: 0 };
    const r = arrumarTrilhosDoQuadro(store.project, c);
    if (r.sobraram.length > 0) return { sobraram: r.sobraram.length };
    store.transaction('Arrumar os trilhos do quadro', () => {
      // Pente é uma peça reta sobre vizinhos: quem muda de lugar precisa de outro, com as fases da posição nova.
      const { ligacoes, modulos } = desfazerAlimentacoes(c.ligacoesQuadro ?? [], mapaDePontos(store.project, c), alimentacaoQueSeRefaz(store.project, c));
      store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
      if (modulos.size === 0) return;
      store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes });
      removerDistribuicaoSemUso(store, quadroId);
      const feito = ligarFaltantes(store, quadroId, (m) => modulos.has(m.id));
      if (!feito.ok) throw new Error(feito.erro);
    });
    return { sobraram: 0 };
  });
}

/**
 * Liga dois bornes. Disjuntor de um polo ainda sem alimentação assume a fase de quem chegou nele, e a seção do fio de
 * um circuito segue o cabo calculado.
 */
export function ligarBornes(store: ProjectStore, quadroId: Id, origem: string, destino: string): ResultadoAcaoInterior {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const pontos = pontosDeConexaoDoQuadro(store.project, c);
    const a = pontos.find((x) => x.id === origem);
    const b = pontos.find((x) => x.id === destino);
    if (!a || !b) throw new Error('Ponto de ligação inexistente no quadro.');
    const comp = compatibilidadeDePontos(c, a, b, contextoDeCapacidade(store.project, c, pontos));
    if (comp.nivel !== 'ok' && MOTIVOS_QUE_IMPEDEM.has(comp.motivo)) throw new Error('Este borne não recebe mais um condutor, ou a ligação já existe.');
    const secao = secaoDoFio(store.project, c)(origem, destino);
    store.transaction('Ligar bornes do quadro', () => {
      gravarChegadaSeFaltar(store, quadroId);
      for (const [fonte, alvo] of [[a, b], [b, a]] as const) {
        const m = (c.modulos ?? []).find((q) => q.id === alvo.moduloId);
        const fase = fonte.funcao === 'faseR' ? 'R' : fonte.funcao === 'faseS' ? 'S' : fonte.funcao === 'faseT' ? 'T' : null;
        const semAlimentacao = !(c.ligacoesQuadro ?? []).some((l) => l.origem === alvo.id || l.destino === alvo.id);
        if (m && m.polos === 1 && alvo.funcaoBorne === 'entrada' && alvo.papel === 'fase' && fase && semAlimentacao && m.fase !== fase) {
          store.exec({ type: 'updateModuloQuadro', quadroId, moduloId: m.id, patch: { fase } });
        }
      }
      const r = ligarPontosDoQuadro(store, quadroId, origem, destino, a.papel, secao);
      if (!r.ok) throw new Error(r.erro);
    });
    return undefined;
  });
}

export function gravarChegada(store: ProjectStore, quadroId: Id, chegada: ChegadaQuadro): ResultadoAcaoInterior {
  return executar(() => {
    store.transaction('Chegada do medidor', () => {
      store.exec({ type: 'updateComponent', id: quadroId, patch: { chegadaQuadro: { ...chegada } } });
      // Fases que deixaram de chegar levam os seus fios junto.
      const c = quadroDe(store, quadroId);
      const fora = ['entrada_geral', 'entrada_geral_L2', 'entrada_geral_L3'].slice(chegada.fases);
      const ficam = (c.ligacoesQuadro ?? []).filter((l) => !fora.includes(l.origem) && !fora.includes(l.destino));
      if (ficam.length !== (c.ligacoesQuadro ?? []).length) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: ficam });
    });
    return undefined;
  });
}
