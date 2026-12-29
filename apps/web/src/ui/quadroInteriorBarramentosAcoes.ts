import {
  atualizarBarramentoQuadro,
  barraLivreDasPecas,
  barramentoPadraoNoLado,
  barramentosDoQuadro,
  comprimentoDoBarramentoMm,
  dimensoesBasicasDoQuadro,
  infoDoBarramento,
  normalizarLadoBarramento,
  podePosicionarBarramento,
  proximoIdBarramentoQuadro,
  removerBarramentoQuadro,
  trilhosDoQuadro,
  type BarramentoQuadro,
  type Component,
  type FuncaoBarramentoQuadro,
  type Id,
  type LadoBarramentoQuadro,
  type ProjectStore,
} from '@hestia/model';
import { executar, quadroDe, type ResultadoAcaoInterior } from './quadroInteriorComum.ts';

/*
 * Ações de barramentos do interior do quadro (ficha elet-quadro-trilhos2): lista persistente, posição por lado/livre,
 * montagem, duplicação e remoção com validação de sobreposição. Separado de quadroInteriorAcoes.ts pelo tamanho.
 */

/**
 * Procura uma posição livre para o barramento candidato no lado/montagem escolhidos: para lados fixos varia a posição
 * ao longo da borda e a distância à borda; para livre varre a grade de 24 mm. Bloqueia sobreposição de módulos/trilhos,
 * entradas, outro barramento e saída da caixa.
 */
function encontrarPosicaoLivreBarramento(
  store: ProjectStore,
  c: Component,
  base: BarramentoQuadro,
  atuais: readonly BarramentoQuadro[],
  aceitar: (cand: BarramentoQuadro) => boolean = () => true,
): BarramentoQuadro | null {
  const dim = dimensoesBasicasDoQuadro(store.project, c);
  const trilhos = trilhosDoQuadro(store.project, c);
  const comprimento = comprimentoDoBarramentoMm(base.terminais);
  const altura = base.alturaMm ?? 14;
  const testar = (cand: BarramentoQuadro): BarramentoQuadro | null => {
    if (!Number.isFinite(cand.xMm ?? 0) || !Number.isFinite(cand.zMm ?? 0)) return null;
    const r = podePosicionarBarramento(store.project, { ...c, barramentosQuadro: [...atuais, cand] }, cand, trilhos);
    return r.ok && aceitar(cand) ? cand : null;
  };
  const lado = base.lado ?? 'base';
  if (base.montagem === 'trilho') {
    const trilho = Math.max(1, Math.min(trilhos.length, base.trilho ?? 1));
    const tr = trilhos[trilho - 1];
    const mods = Math.max(1, Math.ceil(comprimento / 18));
    const cap = Math.max(0, Math.round(tr?.comprimentoModulos ?? 0));
    for (let slot = 0; slot + mods <= cap; slot++) {
      const cand = testar({ ...base, montagem: 'trilho', trilho, slot });
      if (cand) return cand;
    }
    return null;
  }
  if (lado === 'base' || lado === 'topo') {
    const distancias = [base.distanciaMm ?? 20, 12, 30, 44, 58, 72, 88, 104];
    const xs = new Set<number>();
    if (base.xMm !== undefined) xs.add(base.xMm);
    xs.add(dim.L / 2);
    for (let x = 12; x <= dim.L - 12; x += 24) xs.add(x);
    for (const d of distancias) {
      for (const x of xs) {
        const cand = testar({
          ...base,
          lado,
          xMm: Math.round(x * 100) / 100,
          zMm: lado === 'base' ? d + altura / 2 : dim.A - d - altura / 2,
          distanciaMm: d,
        });
        if (cand) return cand;
      }
    }
    return null;
  }
  if (lado === 'esquerda' || lado === 'direita') {
    const distancias = [base.distanciaMm ?? 12, 12, 24, 36, 48, 62, 78, 94, 112];
    const zs = new Set<number>();
    if (base.zMm !== undefined) zs.add(base.zMm);
    zs.add(dim.A / 2);
    for (let z = 12; z <= dim.A - 12; z += 24) zs.add(z);
    for (const d of distancias) {
      for (const z of zs) {
        const cand = testar({
          ...base,
          lado,
          zMm: Math.round(z * 100) / 100,
          xMm: lado === 'esquerda' ? d + altura / 2 : dim.L - d - altura / 2,
          distanciaMm: d,
        });
        if (cand) return cand;
      }
    }
    return null;
  }
  // Livre: grade de 24 mm a partir da posição sugerida.
  for (let z = 12; z <= dim.A - 12; z += 24) {
    for (let x = 12; x <= dim.L - 12; x += 24) {
      const cand = testar({ ...base, lado: 'livre', xMm: x, zMm: z });
      if (cand) return cand;
    }
  }
  return null;
}

export function adicionarBarramentoDoQuadro(
  store: ProjectStore,
  quadroId: Id,
  funcao: FuncaoBarramentoQuadro,
  lado: LadoBarramentoQuadro = 'base',
): ResultadoAcaoInterior<BarramentoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = barramentosDoQuadro(c);
    const id = proximoIdBarramentoQuadro([...atuais.map((b) => b.id)]);
    const dim = dimensoesBasicasDoQuadro(store.project, c);
    const base = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, funcao, id, lado);
    // Primeiro fora das fileiras; sem lugar, ao menos sem ficar por cima de uma peça montada.
    const procurar = (reservarTrilhos: boolean) => encontrarPosicaoLivreBarramento(store, c, base, atuais, (cand) => barraLivreDasPecas(store.project, c, cand, reservarTrilhos));
    const escolhido = procurar(true) ?? procurar(false);
    if (!escolhido) throw new Error('Não há espaço livre na caixa para o barramento; redimensione os trilhos, ajuste os barramentos ou aumente o quadro.');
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
    const atual = atuais.find((b) => b.id === barramentoId);
    if (!atual) throw new Error(`Barramento inexistente: ${barramentoId}`);
    const dim = dimensoesBasicasDoQuadro(store.project, c);
    const ladoAlvo = normalizarLadoBarramento(patch.lado) ?? normalizarLadoBarramento(atual.lado) ?? 'base';
    let candidato: BarramentoQuadro = { ...atual, ...patch, id: atual.id };
    // Trocar o lado sem dar coordenada: reposiciona no padrão do lado novo (preserva tipo/terminais/montagem).
    if (patch.lado !== undefined && patch.lado !== atual.lado && patch.xMm === undefined && patch.zMm === undefined && patch.distanciaMm === undefined) {
      if (ladoAlvo === 'livre') {
        const comprimento = comprimentoDoBarramentoMm(candidato.terminais);
        const orientacao = candidato.orientacao ?? 'horizontal';
        const larg = orientacao === 'vertical' ? (candidato.alturaMm ?? 14) : comprimento;
        const alt = orientacao === 'vertical' ? comprimento : (candidato.alturaMm ?? 14);
        candidato = { ...candidato, ...(atual.lado === 'esquerda' ? { xMm: larg / 2 } : atual.lado === 'direita' ? { xMm: dim.L - larg / 2 } : {}), ...(actualZ(store, c, atual, dim.A, alt)) };
      } else {
        const base = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, candidato.funcao, candidato.id, ladoAlvo, candidato.terminais);
        candidato = {
          ...candidato,
          xMm: base.xMm,
          zMm: base.zMm,
          distanciaMm: base.distanciaMm,
          orientacao: base.orientacao,
        };
      }
    }
    if (patch.montagem === 'trilho' && patch.trilho === undefined) candidato.trilho = candidato.trilho ?? 1;
    if (patch.montagem === 'trilho' && patch.slot === undefined) candidato.slot = candidato.slot ?? 0;
    if (patch.montagem === 'fundo' && patch.lado === undefined && candidato.lado === undefined) {
      const base = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, candidato.funcao, candidato.id, 'base', candidato.terminais);
      candidato = { ...candidato, ...base };
    }
    const pos = podePosicionarBarramento(store.project, { ...c, barramentosQuadro: atuais.map((b) => (b.id === barramentoId ? candidato : b)) }, candidato, trilhosDoQuadro(store.project, c));
    if (!pos.ok) throw new Error(pos.mensagem);
    const novos = atualizarBarramentoQuadro(atuais, barramentoId, candidato);
    store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: novos });
    return novos;
  });
}

function actualZ(store: ProjectStore, c: Component, atual: BarramentoQuadro, A: number, altura: number): Partial<BarramentoQuadro> {
  const infoAtual = infoDoBarramento(store.project, c, atual, trilhosDoQuadro(store.project, c));
  const z = Math.max(altura / 2, Math.min(A - altura / 2, infoAtual.zCentroMm));
  return { zMm: z };
}

export function duplicarBarramentoDoQuadro(store: ProjectStore, quadroId: Id, barramentoId: string): ResultadoAcaoInterior<BarramentoQuadro> {
  return executar(() => {
    const c = quadroDe(store, quadroId);
    const atuais = barramentosDoQuadro(c);
    const origem = atuais.find((b) => b.id === barramentoId);
    if (!origem) throw new Error(`Barramento inexistente: ${barramentoId}`);
    const id = proximoIdBarramentoQuadro([...atuais.map((b) => b.id)]);
    const copiaBase: BarramentoQuadro = { ...structuredClone(origem), id, rotulo: origem.rotulo ?? '' };
    const dim = dimensoesBasicasDoQuadro(store.project, c);
    const lado = copiaBase.lado ?? 'base';
    if (origem.montagem === 'trilho') {
      const trilhos = trilhosDoQuadro(store.project, c);
      const tr = trilhos[Math.max(1, (origem.trilho ?? 1)) - 1];
      const mods = Math.max(1, Math.ceil(comprimentoDoBarramentoMm(origem.terminais) / 18));
      const tr2 = trilhos.find((t) => Math.round(t.comprimentoModulos) >= mods) ?? tr;
      const candBase = { ...copiaBase, trilho: (trilhos.indexOf(tr2!) + 1) || 1, slot: 0 };
      const livre = encontrarPosicaoLivreBarramento(store, c, candBase, atuais);
      if (!livre) throw new Error('Não há espaço livre no trilho para duplicar o barramento.');
      store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: [...atuais, livre] });
      return livre;
    }
    // Procura a próxima posição livre partindo da posição da origem.
    const comprimento = comprimentoDoBarramentoMm(origem.terminais);
    const altura = origem.alturaMm ?? 14;
    const candidatos: BarramentoQuadro[] = [];
    const infoOrigem = infoDoBarramento(store.project, c, origem, trilhosDoQuadro(store.project, c));
    if (lado === 'base' || lado === 'topo') {
      const z = infoOrigem.eixo === 'x' ? infoOrigem.zCentroMm : dim.A / 2;
      for (let x = Math.max(comprimento / 2 + 4, infoOrigem.xCentroMm + comprimento + 12); x <= dim.L - comprimento / 2 - 4; x += 24) candidatos.push({ ...copiaBase, lado, xMm: x, zMm: z });
      for (let x = Math.min(dim.L - comprimento / 2 - 4, infoOrigem.xCentroMm - comprimento - 12); x >= comprimento / 2 + 4; x -= 24) candidatos.push({ ...copiaBase, lado, xMm: x, zMm: z });
    } else if (lado === 'esquerda' || lado === 'direita') {
      for (let z = Math.max(comprimento / 2 + 4, infoOrigem.zCentroMm + comprimento + 12); z <= dim.A - comprimento / 2 - 4; z += 24) candidatos.push({ ...copiaBase, lado, zMm: z, xMm: infoOrigem.xCentroMm });
      for (let z = Math.min(dim.A - comprimento / 2 - 4, infoOrigem.zCentroMm - comprimento - 12); z >= comprimento / 2 + 4; z -= 24) candidatos.push({ ...copiaBase, lado, zMm: z, xMm: infoOrigem.xCentroMm });
    } else {
      candidatos.push({ ...copiaBase, lado: 'livre', xMm: infoOrigem.xCentroMm + comprimento + 12, zMm: infoOrigem.zCentroMm });
      candidatos.push({ ...copiaBase, lado: 'livre', xMm: infoOrigem.xCentroMm, zMm: infoOrigem.zCentroMm + altura + 12 });
    }
    for (const cand of candidatos) {
      const r = podePosicionarBarramento(store.project, { ...c, barramentosQuadro: [...atuais, cand] }, cand, trilhosDoQuadro(store.project, c));
      if (r.ok) {
        store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: [...atuais, cand] });
        return cand;
      }
    }
    const livre = encontrarPosicaoLivreBarramento(store, c, { ...copiaBase, lado }, atuais);
    if (!livre) throw new Error('Não há espaço livre na caixa para duplicar o barramento.');
    store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: [...atuais, livre] });
    return livre;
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
    const pontaBus = `bus_${barramentoId}_`;
    const pontaBar = `bar_${barramentoId}_`;
    const ligacoes = (c.ligacoesQuadro ?? []).filter((l) => !l.origem.startsWith(pontaBus) && !l.destino.startsWith(pontaBus) && !l.origem.startsWith(pontaBar) && !l.destino.startsWith(pontaBar));
    const removidas = (c.ligacoesQuadro ?? []).length - ligacoes.length;
    store.transaction('Remover barramento do quadro', () => {
      store.exec({ type: 'setBarramentosQuadro', quadroId, barramentos: novos });
      if (removidas > 0) store.exec({ type: 'setLigacoesQuadro', quadroId, ligacoes });
    });
    return { ligacoesRemovidas: removidas };
  });
}
