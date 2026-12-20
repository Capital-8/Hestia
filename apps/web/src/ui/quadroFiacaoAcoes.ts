import {
  configuracaoFiacaoDoQuadro,
  fiosDasLigacoesDoQuadro,
  fiosDoQuadro,
  proximoIdFioQuadro,
  resultadoFiacaoDoQuadro,
  normalizarFioQuadro,
  type ConfigFiacaoQuadro,
  type CorFioQuadro,
  type FaixaPonteiraQuadro,
  type FioQuadro,
  type FuncaoFioQuadro,
  type ProjectStore,
} from '@hestia/model';
import { executar, quadroDe, type ResultadoAcaoInterior } from './quadroInteriorComum.ts';

/*
 * Ações do painel "Fiação" do quadro (ficha elet-quadro-fiacao): cada edição grava por UM comando (`setFiosQuadro` ou
 * `setConfigFiacaoQuadro`) dentro de uma transação, com desfazer/refazer. O caminho é sempre calculado pelo roteador
 * puro; o usuário só fixa ordem/canal (override persistido).
 */

export function rotearFiosDoQuadroAcao(
  store: ProjectStore,
  quadroId: string,
  selecionados?: readonly string[],
): ResultadoAcaoInterior<{ fios: FioQuadro[]; rotas: number; avisos: number }> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = fiosDoQuadro(c);
    if (atuais.length === 0 && (c.ligacoesQuadro?.length ?? 0) > 0) {
      const derivados = fiosDasLigacoesDoQuadro(store.project, c);
      store.exec({ type: 'setFiosQuadro', quadroId, fios: derivados });
    }
    const c2 = quadroDe(store, quadroId);
    const fios = fiosDoQuadro(c2);
    const res = resultadoFiacaoDoQuadro(store.project, c2);
    const filtro = selecionados && selecionados.length > 0 ? new Set(selecionados) : null;
    const rotas = fios.filter((f) => !filtro || filtro.has(f.id)).filter((f) => res.rotas.has(f.id)).length;
    return { fios, rotas, avisos: res.avisos.length };
  });
}

/** Cria a lista de fios físicos a partir das ligações lógicas existentes (sem duplicar). */
export function gerarFiosDasLigacoesDoQuadroAcao(store: ProjectStore, quadroId: string): ResultadoAcaoInterior<FioQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = fiosDoQuadro(c);
    if (atuais.length > 0) return atuais;
    const derivados = fiosDasLigacoesDoQuadro(store.project, c);
    store.exec({ type: 'setFiosQuadro', quadroId, fios: derivados });
    return derivados;
  });
}

export function adicionarFioDoQuadro(
  store: ProjectStore,
  quadroId: string,
  pedido: Partial<FioQuadro> & { de: string; para: string },
): ResultadoAcaoInterior<FioQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = fiosDoQuadro(c);
    const id = pedido.id && !atuais.some((f) => f.id === pedido.id) ? pedido.id : proximoIdFioQuadro(atuais);
    const novo = normalizarFioQuadro({ ...pedido, id, numero: pedido.numero ?? atuais.length + 1, etiqueta: pedido.etiqueta ?? String(atuais.length + 1) }, atuais.length);
    if (!novo.de || !novo.para) throw new Error('O fio precisa de origem e destino.');
    if (novo.de === novo.para) throw new Error('O fio precisa de dois terminais diferentes.');
    store.exec({ type: 'setFiosQuadro', quadroId, fios: [...atuais, novo] });
    return novo;
  });
}

export function atualizarFioDoQuadroAcao(
  store: ProjectStore,
  quadroId: string,
  fioId: string,
  patch: Partial<Omit<FioQuadro, 'id'>>,
): ResultadoAcaoInterior<FioQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = fiosDoQuadro(c);
    if (!atuais.some((f) => f.id === fioId)) throw new Error(`Fio inexistente: ${fioId}`);
    const novos = atuais.map((f) => {
      if (f.id !== fioId) return f;
      const base: FioQuadro = { ...f, ...patch, id: f.id };
      if (patch.ponteira === undefined && 'ponteira' in patch) delete base.ponteira;
      if (base.canal === undefined || base.canal === '') delete base.canal;
      if (base.etiqueta !== undefined && base.etiqueta.trim() === '') delete base.etiqueta;
      return base;
    });
    store.exec({ type: 'setFiosQuadro', quadroId, fios: novos });
    return novos;
  });
}

export function removerFioDoQuadroAcao(store: ProjectStore, quadroId: string, fioId: string): ResultadoAcaoInterior<FioQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = fiosDoQuadro(c);
    if (!atuais.some((f) => f.id === fioId)) throw new Error(`Fio inexistente: ${fioId}`);
    const novos = atuais.filter((f) => f.id !== fioId);
    store.exec({ type: 'setFiosQuadro', quadroId, fios: novos });
    return novos;
  });
}

export function atualizarConfigFiacaoDoQuadroAcao(
  store: ProjectStore,
  quadroId: string,
  patch: Partial<ConfigFiacaoQuadro>,
): ResultadoAcaoInterior<ConfigFiacaoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atual = configuracaoFiacaoDoQuadro(c);
    const base: ConfigFiacaoQuadro = {
      ...(c.configFiacaoQuadro ?? {}),
      cores: { ...atual.cores },
      ponteiras: atual.ponteiras.map((p) => ({ ...p })),
      fatorRaioCurva: atual.fatorRaioCurva,
      folgaMm: atual.folgaMm,
      margemObstaculoMm: atual.margemObstaculoMm,
      margemBordaMm: atual.margemBordaMm,
      ...patch,
    };
    if (patch.cores) base.cores = { ...atual.cores, ...patch.cores };
    if (patch.ponteiras) base.ponteiras = patch.ponteiras.map((p) => ({ ...p }));
    store.exec({ type: 'setConfigFiacaoQuadro', quadroId, config: base });
    return base;
  });
}

export function definirCorFuncaoFioDoQuadro(
  store: ProjectStore,
  quadroId: string,
  funcao: FuncaoFioQuadro,
  cor: CorFioQuadro,
): ResultadoAcaoInterior<ConfigFiacaoQuadro> {
  return atualizarConfigFiacaoDoQuadroAcao(store, quadroId, { cores: { [funcao]: cor } });
}

export function atualizarFaixaPonteiraDoQuadro(
  store: ProjectStore,
  quadroId: string,
  faixaId: string,
  patch: Partial<Omit<FaixaPonteiraQuadro, 'id'>>,
): ResultadoAcaoInterior<ConfigFiacaoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atual = configuracaoFiacaoDoQuadro(c);
    if (!atual.ponteiras.some((f) => f.id === faixaId)) throw new Error(`Faixa de ponteira inexistente: ${faixaId}`);
    const ponteiras = atual.ponteiras.map((f) => (f.id === faixaId ? { ...f, ...patch, id: f.id } : { ...f }));
    const res = atualizarConfigFiacaoDoQuadroAcao(store, quadroId, { ponteiras });
    if (!res.ok) throw new Error(res.erro);
    return res.valor;
  });
}
