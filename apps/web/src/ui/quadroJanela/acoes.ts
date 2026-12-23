import { dimensionarCircuito, dimensionarProjeto, verificarEscolha } from '@hestia/engine';
import {
  arrumarTrilhosDoQuadro,
  barramentosDoQuadro,
  ajustarFasesAChegada,
  chegadaDoQuadro,
  tabelasDoProjeto,
  totalDoCircuito,
  correntesDoTipoModulo,
  disjuntorParaCircuito,
  drDoModuloQuadro,
  ligarOQueFaltaQuadro,
  itemCatalogoModulo,
  pontosDeConexaoDoQuadro,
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
    return [id, { secaoMm2: final.secaoSugeridaMm2, disjuntorA: final.disjuntorSugeridoA }];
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
    if (catalogoId === 'geral') extra.polos = fases;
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
  const cabo = (id: string): number | undefined => {
    const pt = pontos.get(id);
    const m = pt?.moduloId === undefined ? undefined : modulos.get(pt.moduloId);
    const circuitoId = pt?.circuitoId ?? (m && m.tipo !== 'DR2P' && m.tipo !== 'DR4P' ? m.circuitoId : undefined);
    return circuitoId ? dimensionamento[circuitoId]?.secaoMm2 ?? undefined : undefined;
  };
  return (origem, destino) => {
    const daChegada = [origem, destino].map((id) => pontos.get(id)).find((x) => x?.categoria === 'entrada_geral');
    if (daChegada) return daChegada.papel === 'fase' ? chegada.secaoFaseMm2 : daChegada.papel === 'neutro' ? chegada.secaoNeutroMm2 : chegada.secaoTerraMm2;
    const circuito = Math.max(cabo(origem) ?? 0, cabo(destino) ?? 0);
    return circuito > 0 ? circuito : undefined;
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
      const c = quadroDe(store, quadroId);
      const r = ligarOQueFaltaQuadro(store.project, c);
      let novas = r.novas;
      if (soModulos) {
        const alvos = new Set((c.modulos ?? []).filter(soModulos).map((m) => m.id));
        const ehEntrada = (id: string): boolean => [...alvos].some((m) => id === `borne_entrada_${m}` || id.startsWith(`borne_entrada_${m}_p`));
        novas = novas.filter((l) => ehEntrada(l.origem) || ehEntrada(l.destino));
      }
      // O fio de um circuito acompanha o cabo calculado dele; o da chegada, a bitola informada.
      const secao = secaoDoFio(store.project, c);
      novas = novas.map((l) => ({ ...l, secaoMm2: secao(l.origem, l.destino) ?? l.secaoMm2 }));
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
