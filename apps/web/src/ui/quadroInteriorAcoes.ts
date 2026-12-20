import {
  atualizarBarramentoQuadro,
  atualizarLigacaoInternaQuadro,
  atualizarTrilhoQuadro,
  barramentosDoQuadro,
  compactarTrilhoQuadro,
  coresLigacoesQuadroValidas,
  dimensoesMontagemDoQuadro,
  dimensoesBasicasDoQuadro,
  duplicarTrilhoQuadro,
  isComponent,
  ligarAutomaticamenteQuadro,
  limparPentesDoQuadro,
  materiaisDosBarramentosQuadro,
  moverModuloEmpurrando,
  normalizarPosicoesDosModulos,
  novoBarramentoPadrao,
  novoTrilhoPadrao,
  pentesDoQuadro,
  podeColocarModulo,
  podePosicionarBarramento,
  pontosDeConexaoDoQuadro,
  polosOcupadosDoModulo,
  proximoIdBarramentoQuadro,
  removerBarramentoQuadro,
  removerTrilhoQuadro,
  secaoSugeridaPorCorrenteA,
  temTrilhosConfigurados,
  trilhoPorNumero,
  trilhosDoQuadro,
  valoresDoProximoQuadroTamanho,
  aumentoSugeridoParaTrilhos,
  proximoQuadroQueComporta,
  type BarramentoQuadro,
  type Component,
  type CorCondutorQuadro,
  type CoresLigacoesQuadro,
  type FuncaoBarramentoQuadro,
  type Id,
  type LigacaoInternaQuadro,
  type ModuloQuadro,
  type PenteQuadro,
  type ProjectStore,
  type ResultadoLigacaoAutomatica,
  type TipoCondutorQuadro,
  type TrilhoQuadro,
} from '@hestia/model';

/*
 * Ações do interior configurável do quadro (ficha elet-quadro-trilhos): trilhos, módulos com empurrar/compactar,
 * barramentos com bloqueio de colisão, pente, fiação interna e ligação automática. Cada ação valida antes de gravar e
 * escreve por comando(s) do histórico dentro de UMA transação (um passo de desfazer).
 */

export type ResultadoAcaoInterior<T = undefined> = { ok: true; valor: T } | { ok: false; erro: string; codigo?: string };

function falha(codigo: string | undefined, erro: string): ResultadoAcaoInterior<never> {
  return { ok: false, erro, ...(codigo ? { codigo } : {}) };
}

function quadroDe(store: ProjectStore, quadroId: Id): Component {
  const e = store.project.elements[quadroId];
  if (!isComponent(e)) throw new Error(`Quadro inexistente: ${quadroId}`);
  return e;
}

function executar<T>(fn: () => T): ResultadoAcaoInterior<T> {
  try {
    return { ok: true, valor: fn() };
  } catch (e) {
    return falha(undefined, e instanceof Error ? e.message : String(e));
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Trilhos
// ---------------------------------------------------------------------------------------------------------------------

export function adicionarTrilhoDoQuadro(store: ProjectStore, quadroId: Id): ResultadoAcaoInterior<TrilhoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = trilhosDoQuadro(store.project, c);
    const dim = dimensoesBasicasDoQuadro(store.project, c);
    const novo = novoTrilhoPadrao(atuais, dim);
    store.exec({ type: 'setTrilhosQuadro', quadroId, trilhos: [...atuais, novo] });
    return novo;
  });
}

export function atualizarTrilhoDoQuadro(store: ProjectStore, quadroId: Id, trilhoId: string, patch: Partial<Omit<TrilhoQuadro, 'id'>>): ResultadoAcaoInterior<TrilhoQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = trilhosDoQuadro(store.project, c);
    if (!atuais.some((t) => t.id === trilhoId)) throw new Error(`Trilho inexistente: ${trilhoId}`);
    const novos = atualizarTrilhoQuadro(atuais, trilhoId, patch);
    store.exec({ type: 'setTrilhosQuadro', quadroId, trilhos: novos });
    return novos;
  });
}

export function moverTrilhoDoQuadro(store: ProjectStore, quadroId: Id, trilhoId: string, z: number): ResultadoAcaoInterior<TrilhoQuadro[]> {
  return atualizarTrilhoDoQuadro(store, quadroId, trilhoId, { z });
}

export function redimensionarTrilhoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  trilhoId: string,
  patch: Partial<Pick<TrilhoQuadro, 'recuoEsquerdo' | 'recuoDireito' | 'comprimentoModulos' | 'tipo' | 'rotulo'>>,
): ResultadoAcaoInterior<TrilhoQuadro[]> {
  return atualizarTrilhoDoQuadro(store, quadroId, trilhoId, patch);
}

export function duplicarTrilhoDoQuadro(store: ProjectStore, quadroId: Id, trilhoId: string): ResultadoAcaoInterior<TrilhoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = trilhosDoQuadro(store.project, c);
    const dim = dimensoesBasicasDoQuadro(store.project, c);
    const novo = duplicarTrilhoQuadro(atuais, trilhoId, dim);
    if (!novo) throw new Error(`Trilho inexistente: ${trilhoId}`);
    store.exec({ type: 'setTrilhosQuadro', quadroId, trilhos: [...atuais, novo] });
    return novo;
  });
}

export function removerTrilhoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  trilhoId: string,
  moverPara?: number,
): ResultadoAcaoInterior<{ aviso?: string }> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = trilhosDoQuadro(store.project, c);
    const r = removerTrilhoQuadro(atuais, trilhoId, {
      modulos: c.modulos ?? [],
      barramentos: barramentosDoQuadro(c),
      pentes: pentesDoQuadro(c, atuais),
    }, moverPara);
    if (!r.ok) throw new Error(r.mensagem);
    store.transaction('Remover trilho do quadro', () => {
      store.exec({ type: 'setTrilhosQuadro', quadroId, trilhos: r.trilhos });
      if ((c.modulos ?? []).length > 0) store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
      if (c.barramentosQuadro !== undefined) store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: r.barramentos });
      if (c.pentesQuadro !== undefined) store.exec({ type: 'setPentesQuadro', quadroId, pentes: r.pentes });
    });
    return { ...(r.aviso ? { aviso: r.aviso } : {}) };
  });
}

export function compactarTrilhoDoQuadro(store: ProjectStore, quadroId: Id, trilho: number): ResultadoAcaoInterior<ModuloQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const trilhos = trilhosDoQuadro(store.project, c);
    const track = trilhoPorNumero(trilhos, trilho);
    if (!track) throw new Error(`Trilho ${trilho} não existe.`);
    const d = dimensoesMontagemDoQuadro(store.project, c);
    const explicitos = normalizarPosicoesDosModulos(c.modulos ?? [], d);
    const r = compactarTrilhoQuadro(explicitos, trilho, track.comprimentoModulos);
    if (!r.ok) throw new Error(r.mensagem);
    store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
    return r.modulos;
  });
}

/** Move um módulo empurrando os vizinhos do trilho de destino (sem perder módulos). */
export function moverModuloEmpurrandoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  moduloId: Id,
  trilho: number,
  slot: number,
): ResultadoAcaoInterior<ModuloQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const trilhos = trilhosDoQuadro(store.project, c);
    const track = trilhoPorNumero(trilhos, trilho);
    if (!track) throw new Error(`Trilho ${trilho} não existe.`);
    const d = dimensoesMontagemDoQuadro(store.project, c);
    if (!(c.modulos ?? []).some((m) => m.id === moduloId)) throw new Error(`Módulo inexistente no quadro: ${moduloId}`);
    const explicitos = normalizarPosicoesDosModulos(c.modulos ?? [], d);
    const r = moverModuloEmpurrando(explicitos, moduloId, trilho, slot, track.comprimentoModulos);
    if (!r.ok) throw new Error(r.mensagem);
    store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
    return r.modulos;
  });
}

/** Mover para outro trilho (primeiro ou mais próximo lugar livre do trilho de destino). */
export function moverModuloParaTrilhoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  moduloId: Id,
  trilhoDestino: number,
): ResultadoAcaoInterior<ModuloQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = c.modulos ?? [];
    const alvo = atuais.find((m) => m.id === moduloId);
    if (!alvo) throw new Error(`Módulo inexistente no quadro: ${moduloId}`);
    const trilhos = trilhosDoQuadro(store.project, c);
    const track = trilhoPorNumero(trilhos, trilhoDestino);
    if (!track) throw new Error(`Trilho ${trilhoDestino} não existe.`);
    const d = dimensoesMontagemDoQuadro(store.project, c);
    const explicitos = normalizarPosicoesDosModulos(atuais, d);
    const largura = polosOcupadosDoModulo(alvo);
    let escolhido: number | null = null;
    for (let s = 0; s + largura <= track.comprimentoModulos; s++) {
      if (podeColocarModulo(explicitos, { tipo: alvo.tipo, polos: alvo.polos, trilho: trilhoDestino, slot: s }, d, alvo.id).ok) { escolhido = s; break; }
    }
    if (escolhido === null) throw new Error(`Não há lugar livre no trilho ${trilhoDestino} para o módulo "${alvo.id}".`);
    const novos = explicitos.map((m) => (m.id === alvo.id ? { ...m, trilho: trilhoDestino, slot: escolhido! } : m));
    store.exec({ type: 'setModulosQuadro', quadroId, modulos: novos });
    return novos;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Pente
// ---------------------------------------------------------------------------------------------------------------------

export function atualizarPenteDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  trilho: number,
  patch: Partial<Pick<PenteQuadro, 'inicio' | 'comprimento'>>,
): ResultadoAcaoInterior<PenteQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = trilhosDoQuadro(store.project, c);
    const track = trilhoPorNumero(atuais, trilho);
    if (!track) throw new Error(`Trilho ${trilho} não existe.`);
    const pentes = limparPentesDoQuadro(pentesDoQuadro(c, atuais).map((p) => (p.trilho === trilho ? { ...p, ...patch } : p)), atuais);
    store.exec({ type: 'setPentesQuadro', quadroId, pentes });
    return pentes;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Barramentos
// ---------------------------------------------------------------------------------------------------------------------

function listasIguais(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function adicionarBarramentoDoQuadro(store: ProjectStore, quadroId: Id, funcao: FuncaoBarramentoQuadro): ResultadoAcaoInterior<BarramentoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = barramentosDoQuadro(c);
    const id = proximoIdBarramentoQuadro([...atuais.map((b) => b.id)]);
    const base = novoBarramentoPadrao(store.project, c, funcao, id, atuais);
    // Procura posição livre no fundo (sobe em faixas) sem colidir com trilhos, módulos, entradas ou outros barramentos.
    const dim = dimensoesBasicasDoQuadro(store.project, c);
    let escolhido: BarramentoQuadro | null = null;
    const xs = [base.xMm!, dim.L / 2, 24, dim.L - 24];
    for (const z of [base.zMm!, 24, 50, 76, 102, 128, 154, 180]) {
      for (const x of xs) {
        const cand: BarramentoQuadro = { ...base, xMm: Math.max(0, Math.min(dim.L, x ?? dim.L / 2)), zMm: Math.max(0, Math.min(dim.A, z)) };
        if (podePosicionarBarramento(store.project, { ...c, barramentosQuadro: [...atuais, cand] }, cand, trilhosDoQuadro(store.project, c)).ok) {
          escolhido = cand;
          break;
        }
      }
      if (escolhido) break;
    }
    if (!escolhido) throw new Error('Não há espaço livre na caixa para o barramento; redimensione os trilhos ou aumente o quadro.');
    store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: [...atuais, escolhido] });
    return escolhido;
  });
}

export function atualizarBarramentoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  barramentoId: string,
  patch: Partial<Omit<BarramentoQuadro, 'id'>>,
): ResultadoAcaoInterior<BarramentoQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = barramentosDoQuadro(c);
    if (!atuais.some((b) => b.id === barramentoId)) throw new Error(`Barramento inexistente: ${barramentoId}`);
    const novos = atualizarBarramentoQuadro(atuais, barramentoId, patch);
    const candidato = novos.find((b) => b.id === barramentoId)!;
    const pos = podePosicionarBarramento(store.project, { ...c, barramentosQuadro: novos }, candidato, trilhosDoQuadro(store.project, c));
    if (!pos.ok) throw new Error(pos.mensagem);
    store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: novos });
    return novos;
  });
}

export function moverBarramentoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  barramentoId: string,
  patchPos: Partial<Omit<BarramentoQuadro, 'id' | 'funcao' | 'terminais'>>,
): ResultadoAcaoInterior<BarramentoQuadro[]> {
  return atualizarBarramentoDoQuadro(store, quadroId, barramentoId, patchPos);
}

export function removerBarramentoDoQuadro(store: ProjectStore, quadroId: Id, barramentoId: string): ResultadoAcaoInterior<{ ligacoesRemovidas: number }> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = barramentosDoQuadro(c);
    if (!atuais.some((b) => b.id === barramentoId)) throw new Error(`Barramento inexistente: ${barramentoId}`);
    const novos = removerBarramentoQuadro(atuais, barramentoId);
    const ponta = `bar_${barramentoId}_`;
    const ligacoes = (c.ligacoesQuadro ?? []).filter((l) => !l.origem.startsWith(ponta) && !l.destino.startsWith(ponta));
    const removidas = (c.ligacoesQuadro ?? []).length - ligacoes.length;
    store.transaction('Remover barramento do quadro', () => {
      store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: novos });
      if (removidas > 0) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes });
    });
    return { ligacoesRemovidas: removidas };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Ligações internas
// ---------------------------------------------------------------------------------------------------------------------

function proximoIdLigacao(ligacoes: readonly LigacaoInternaQuadro[]): string {
  const usados = new Set(ligacoes.map((l) => l.id));
  let n = 1;
  while (usados.has(`l${n}`)) n += 1;
  return `l${n}`;
}

export function ligarPontosDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  origem: string,
  destino: string,
  tipo?: TipoCondutorQuadro,
  secaoMm2?: number,
): ResultadoAcaoInterior<LigacaoInternaQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    if (!origem || !destino) throw new Error('Escolha o ponto de origem e o de destino.');
    if (origem === destino) throw new Error('A ligação precisa de dois pontos diferentes.');
    const pontos = pontosDeConexaoDoQuadro(store.project, c, trilhosDoQuadro(store.project, c));
    const po = pontos.find((x) => x.id === origem);
    const pd = pontos.find((x) => x.id === destino);
    if (!po || !pd) throw new Error('Ponto de ligação inexistente no quadro.');
    const tipoFinal: TipoCondutorQuadro = tipo ?? (po.papel === pd.papel ? po.papel : po.papel);
    const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));
    const corrente = Math.max(
      po.moduloId ? (modulos.get(po.moduloId)?.corrente ?? 0) : 0,
      pd.moduloId ? (modulos.get(pd.moduloId)?.corrente ?? 0) : 0,
    );
    const secaoFinal = typeof secaoMm2 === 'number' && Number.isFinite(secaoMm2) && secaoMm2 > 0 ? secaoMm2 : secaoSugeridaPorCorrenteA(corrente > 0 ? corrente : 16);
    const ligacoes = [...(c.ligacoesQuadro ?? [])];
    const ligacao: LigacaoInternaQuadro = { id: proximoIdLigacao(ligacoes), origem, destino, tipo: tipoFinal, secaoMm2: secaoFinal };
    ligacoes.push(ligacao);
    store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes });
    return ligacao;
  });
}

export function atualizarLigacaoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  ligacaoId: string,
  patch: Partial<Pick<LigacaoInternaQuadro, 'tipo' | 'secaoMm2'>>,
): ResultadoAcaoInterior<LigacaoInternaQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = c.ligacoesQuadro ?? [];
    if (!atuais.some((l) => l.id === ligacaoId)) throw new Error(`Ligação inexistente: ${ligacaoId}`);
    const novas = atualizarLigacaoInternaQuadro(atuais, ligacaoId, patch);
    store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: novas });
    return novas;
  });
}

export function removerLigacaoDoQuadro(store: ProjectStore, quadroId: Id, ligacaoId: string): ResultadoAcaoInterior<LigacaoInternaQuadro[]> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = c.ligacoesQuadro ?? [];
    if (!atuais.some((l) => l.id === ligacaoId)) throw new Error(`Ligação inexistente: ${ligacaoId}`);
    const novas = atuais.filter((l) => l.id !== ligacaoId);
    store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: novas });
    return novas;
  });
}

export function ligarAutomaticamenteDoQuadro(store: ProjectStore, quadroId: Id): ResultadoAcaoInterior<ResultadoLigacaoAutomatica> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const resultado = ligarAutomaticamenteQuadro(store.project, c);
    store.transaction('Ligar automaticamente o quadro', () => {
      if (!listasIguais(c.barramentosQuadro ?? [], resultado.barramentos)) {
        store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: resultado.barramentos });
      }
      if (!listasIguais(c.ligacoesQuadro ?? [], resultado.ligacoes)) {
        store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes: resultado.ligacoes });
      }
    });
    return resultado;
  });
}

export function definirCoresLigacoesDoQuadro(store: ProjectStore, quadroId: Id, tipo: TipoCondutorQuadro, cor: CorCondutorQuadro): ResultadoAcaoInterior<CoresLigacoesQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const cores: CoresLigacoesQuadro = { ...(c.coresLigacoesQuadro ?? {}), [tipo]: cor };
    store.exec({ type: 'setCoresLigacoesQuadro', quadroId, cores });
    return cores;
  });
}

/** Aumenta o quadro para o próximo tamanho típico que comporta os trilhos atuais. */
export function aumentarQuadroParaProximoDoQuadro(store: ProjectStore, quadroId: Id): ResultadoAcaoInterior<{ modulosDIN: number; L: number; A: number; P: number }> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const trilhos = trilhosDoQuadro(store.project, c);
    const destino = aumentoSugeridoParaTrilhos(store.project, c, trilhos) ?? proximoQuadroQueComporta(store.project, c, trilhos);
    if (!destino) throw new Error('Nenhum tamanho típico de quadro comporta os trilhos atuais; reduza o comprimento ou os recuos.');
    const values = valoresDoProximoQuadroTamanho(store.project, c, destino);
    store.exec({ type: 'updateComponent', id: quadroId, patch: { values } });
    return { modulosDIN: destino.modulosDIN, L: destino.L, A: destino.A, P: destino.P };
  });
}

export { materiaisDosBarramentosQuadro, coresLigacoesQuadroValidas, temTrilhosConfigurados };
