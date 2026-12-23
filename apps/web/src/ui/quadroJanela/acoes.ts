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
  MOTIVOS_QUE_IMPEDEM,
  ligarOQueFaltaQuadro,
  itemCatalogoModulo,
  pontosDeConexaoDoQuadro,
  TERMINAIS_BARRAMENTO_MAX,
  secaoMaximaDoBorne,
  dimensoesMontagemDoQuadro,
  secaoSugeridaPorCorrenteA,
  type ChegadaQuadro,
  type Component,
  type DimensionamentoDoQuadro,
  type Id,
  type ModuloQuadro,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { executar, quadroDe, type ResultadoAcaoInterior } from '../quadroInteriorComum.ts';
import { adicionarBarramentoDoQuadro, atualizarBarramentoDoQuadro, ligarPontosDoQuadro } from '../quadroInteriorAcoes.ts';
import { apagarModuloDoQuadro, inserirModuloDoCatalogo, inserirModuloNoPrimeiroLivre } from '../quadroMontagemAcoes.ts';

/*
 * Ações da janela de montagem. Cada uma vale um passo de desfazer e nunca apaga fio que a pessoa fez, a não ser os
 * fios de uma peça que ela mesma removeu.
 */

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
    // O disjuntor nunca fica acima do que o cabo suporta.
    const { secaoSugeridaMm2: cabo, disjuntorSugeridoA: disjuntor } = final;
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

export function removerPeca(store: ProjectStore, quadroId: Id, moduloId: Id): ResultadoAcaoInterior {
  return executar(() => {
    store.transaction('Remover peça do quadro', () => {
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
  let r = adicionarBarramentoDoQuadro(store, quadroId, 'neutro', 'base');
  if (!r.ok) r = adicionarBarramentoDoQuadro(store, quadroId, 'neutro', 'topo');
  // Sem espaço físico a conferência continua avisando que o DR está sem barra própria.
  if (!r.ok) return;
  atualizarBarramentoDoQuadro(store, quadroId, r.valor.id, { origemDrId: dr.id, rotulo: 'N DR' });
  // Um parafuso por circuito protegido.
  crescerBarra(store, quadroId, r.valor.id, (dr.circuitosIds?.length ?? 1) + 1);
}

/** Aumenta a barra até `terminais` (ou o maior que couber), centrando-a quando a posição atual não comporta. */
function crescerBarra(store: ProjectStore, quadroId: Id, barraId: string, terminais: number): boolean {
  const c = quadroDe(store, quadroId);
  const atual = barramentosDoQuadro(c).find((b) => b.id === barraId);
  if (!atual) return false;
  const meio = dimensoesMontagemDoQuadro(store.project, c).L / 2;
  for (let n = Math.min(TERMINAIS_BARRAMENTO_MAX, terminais); n > atual.terminais; n -= 1) {
    if (atualizarBarramentoDoQuadro(store, quadroId, barraId, { terminais: n }).ok) return true;
    if (atualizarBarramentoDoQuadro(store, quadroId, barraId, { terminais: n, xMm: meio }).ok) return true;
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
    if (!pt || comFio.has(id) || (pt.papel !== 'neutro' && pt.papel !== 'terra') || pt.moduloId === undefined) continue;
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
    while (resta > 0 && dr === undefined) {
      let nova = adicionarBarramentoDoQuadro(store, quadroId, papel, 'base');
      if (!nova.ok) nova = adicionarBarramentoDoQuadro(store, quadroId, papel, 'topo');
      if (!nova.ok) break;
      mudou = true;
      resta -= nova.valor.terminais;
      if (resta > 0) crescer(nova.valor.id);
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
    if (catalogoId.startsWith('dps-')) id = `dps-${fases}p`;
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
  const geral = (c.modulos ?? []).find((m) => m.tipo === 'GERAL' || m.tipo === 'CAIXA_MOLDADA' || m.tipo === 'SECCIONADOR');
  const cabo = (id: string): number | undefined => {
    const pt = pontos.get(id);
    const m = pt?.moduloId === undefined ? undefined : modulos.get(pt.moduloId);
    const circuitoId = pt?.circuitoId ?? (m && m.tipo !== 'DR2P' && m.tipo !== 'DR4P' ? m.circuitoId : undefined);
    return circuitoId ? dimensionamento[circuitoId]?.secaoMm2 ?? undefined : undefined;
  };
  return (origem, destino) => {
    const ends = [origem, destino].map((id) => pontos.get(id));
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
      const fonte = ends.map((x) => (x?.categoria === 'modulo_saida' && x.moduloId !== undefined ? modulos.get(x.moduloId) : undefined)).find(Boolean) ?? geral;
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
      let r = ligarOQueFaltaQuadro(store.project, quadroDe(store, quadroId));
      for (let volta = 0; volta < 3 && r.semSolucao.length > 0 && abrirVagasNasBarras(store, quadroId, r.semSolucao); volta += 1) {
        r = ligarOQueFaltaQuadro(store.project, quadroDe(store, quadroId));
      }
      const c = quadroDe(store, quadroId);
      let novas = r.novas;
      if (soModulos) {
        const alvos = new Set((c.modulos ?? []).filter(soModulos).map((m) => m.id));
        const ehEntrada = (id: string): boolean => [...alvos].some((m) => id === `borne_entrada_${m}` || id.startsWith(`borne_entrada_${m}_p`));
        novas = novas.filter((l) => ehEntrada(l.origem) || ehEntrada(l.destino));
      }
      // O fio de um circuito acompanha o cabo calculado dele; o da chegada, a bitola informada.
      const secao = secaoDoFio(store.project, c);
      const pontos = new Map(pontosDeConexaoDoQuadro(store.project, c).map((x) => [x.id, x]));
      const limite = (id: string): number => { const pt = pontos.get(id); return pt ? secaoMaximaDoBorne(pt, (c.modulos ?? []).find((m) => m.id === pt.moduloId)) : Infinity; };
      novas = novas.map((l) => ({ ...l, secaoMm2: secao(l.origem, l.destino) ?? Math.min(l.secaoMm2, limite(l.origem), limite(l.destino)) }));
      if (novas.length > 0) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: [...(c.ligacoesQuadro ?? []), ...novas] });
      resultado = { novas: novas.length, semSolucao: r.semSolucao.length };
    });
    return resultado;
  });
}

export function arrumarTrilhos(store: ProjectStore, quadroId: Id): ResultadoAcaoInterior<{ sobraram: number }> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    if ((c.modulos ?? []).length === 0) return { sobraram: 0 };
    const r = arrumarTrilhosDoQuadro(store.project, c);
    if (r.sobraram.length === 0) store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
    return { sobraram: r.sobraram.length };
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
