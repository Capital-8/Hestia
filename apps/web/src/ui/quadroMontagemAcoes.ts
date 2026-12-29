import {
  CATALOGO_MODULOS_QUADRO,
  dimensoesModuloQuadro,
  dimensoesMontagemDoQuadro,
  disporModulosQuadro,
  faixasDosBarramentosDoQuadro,
  ehModuloDePotencia,
  gerarAutoMontagem,
  isComponent,
  moduloInvadeBarramento,
  normalizarPosicoesDosModulos,
  novoModuloDoCatalogo,
  ocupacaoDosModulos,
  podeColocarModulo,
  polosDoCatalogo,
  polosOcupados,
  posicaoLivreParaPotencia,
  primeiroSlotLivre,
  proximoIdModuloQuadro,
  reacomodarModulosNoQuadro,
  type Component,
  type Id,
  type ModuloQuadro,
  type ProjectStore,
  type ResultadoAutoMontagem,
  type ResultadoPosicaoModulo,
} from '@hestia/model';

/*
 * Ações do modo "Montagem" do quadro de distribuição (ficha elet-quadro-montagem). Cada ação é pura sobre o
 * `ProjectStore`: valida antes, grava por UM comando e entra no desfazer/refazer como qualquer edição.
 */

function quadroDe(store: ProjectStore, quadroId: Id): Component {
  const e = store.project.elements[quadroId];
  if (!isComponent(e)) throw new Error(`Quadro inexistente: ${quadroId}`);
  return e;
}

export type ResultadoAcaoModulo<T = undefined> = { ok: true; valor: T } | { ok: false; erro: string; codigo?: string };

function falha(codigo: string | undefined, erro: string): ResultadoAcaoModulo<never> {
  return { ok: false, erro, ...(codigo ? { codigo } : {}) };
}

type ExtraModulo = Partial<Omit<ModuloQuadro, 'id' | 'tipo' | 'polos' | 'trilho' | 'slot'>> & { polos?: number };

function posicaoPotenciaLivreParaItem(
  atuais: readonly ModuloQuadro[],
  d: ReturnType<typeof dimensoesMontagemDoQuadro>,
  item: (typeof CATALOGO_MODULOS_QUADRO)[number],
  extra: ExtraModulo,
  barras: readonly { x: number; z: number; largura: number; altura: number }[],
): { x: number; z: number; ok: boolean } {
  const polos = polosDoCatalogo(item, extra.polos);
  const corrente = extra.corrente ?? item.correntePadrao;
  const fusivel = extra.fusivel ?? item.fusivelPadrao;
  const dim = dimensoesModuloQuadro(item.tipo, polos, {
    corrente,
    ...(fusivel !== undefined ? { fusivel } : {}),
    ...(extra.tamanhoCarcaca !== undefined ? { tamanhoCarcaca: extra.tamanhoCarcaca } : {}),
    ...(extra.dimensoesPotenciaMm !== undefined ? { dimensoesPotenciaMm: extra.dimensoesPotenciaMm } : {}),
  });
  const disp = disporModulosQuadro(atuais, d);
  const ocupados = disp.map((x) => ({ x: x.xInicioMm, z: x.zCentroMm - x.alturaMm / 2, largura: x.larguraMm, altura: x.alturaMm }));
  return posicaoLivreParaPotencia(d, dim.larguraMm, dim.alturaMm, [...ocupados, ...barras]);
}

/** Peça de placa que não cabe não é gravada: ficaria fora da caixa, sem aparecer. */
const SEM_LUGAR_NA_PLACA = 'Não há lugar livre na placa do quadro para esta peça (ela não vai no trilho); use uma caixa maior.';

function posicaoPotenciaLivreParaModulo(
  atuais: readonly ModuloQuadro[],
  d: ReturnType<typeof dimensoesMontagemDoQuadro>,
  modulo: ModuloQuadro,
  ignorarId?: Id,
): { x: number; z: number; ok: boolean } {
  const dim = dimensoesModuloQuadro(modulo.tipo, modulo.polos, modulo);
  const disp = disporModulosQuadro(atuais.filter((m) => m.id !== ignorarId), d);
  const ocupados = disp.map((x) => ({ x: x.xInicioMm, z: x.zCentroMm - x.alturaMm / 2, largura: x.larguraMm, altura: x.alturaMm }));
  return posicaoLivreParaPotencia(d, dim.larguraMm, dim.alturaMm, ocupados);
}

/** Insere um item do catálogo no trilho/slot com encaixe por polo; recusa colisão ou estouro sem alterar nada. */
export function inserirModuloDoCatalogo(
  store: ProjectStore,
  quadroId: Id,
  catalogoId: string,
  trilho: number,
  slot: number,
  extra: ExtraModulo = {},
): ResultadoAcaoModulo<ModuloQuadro> {
  try {
    const c = quadroDe(store, quadroId);
    const item = CATALOGO_MODULOS_QUADRO.find((x) => x.id === catalogoId);
    if (!item) return falha('catalogo', `Item de catálogo desconhecido: ${catalogoId}`);
    const atuais = c.modulos ?? [];
    const d = dimensoesMontagemDoQuadro(store.project, c);
    const ehPot = ehModuloDePotencia(item.tipo);
    const polos = polosDoCatalogo(item, extra.polos);
    const extraFinal: ExtraModulo = { ...extra };
    if (ehPot && !extraFinal.posicaoPotenciaMm) {
      const pos = posicaoPotenciaLivreParaItem(atuais, d, item, extraFinal, faixasDosBarramentosDoQuadro(store.project, c));
      if (!pos.ok) return falha('quadro-potencia-fora-espelho', SEM_LUGAR_NA_PLACA);
      extraFinal.posicaoPotenciaMm = { x: pos.x, z: pos.z };
    }
    const corrente = extraFinal.corrente ?? item.correntePadrao;
    const fusivel = extraFinal.fusivel ?? item.fusivelPadrao;
    const check = podeColocarModulo(
      atuais,
      {
        tipo: item.tipo,
        polos,
        trilho: ehPot ? 1 : trilho,
        slot: ehPot ? 0 : slot,
        corrente,
        ...(fusivel !== undefined ? { fusivel } : {}),
        ...(extraFinal.tamanhoCarcaca !== undefined ? { tamanhoCarcaca: extraFinal.tamanhoCarcaca } : {}),
        ...(extraFinal.dimensoesPotenciaMm !== undefined ? { dimensoesPotenciaMm: extraFinal.dimensoesPotenciaMm } : {}),
        ...(extraFinal.posicaoPotenciaMm !== undefined ? { posicaoPotenciaMm: extraFinal.posicaoPotenciaMm } : {}),
      },
      d,
    );
    if (!check.ok) return falha(check.codigo, check.mensagem);
    if (!ehPot) {
      const invasao = moduloInvadeBarramento(store.project, c, { id: '__novo__', tipo: item.tipo, polos }, trilho, slot);
      if (invasao) return falha('quadro-modulo-invade-barramento', invasao);
    }
    const modulo = novoModuloDoCatalogo(
      catalogoId,
      proximoIdModuloQuadro(atuais),
      ehPot ? extraFinal : { ...extraFinal, trilho, slot },
    );
    store.exec({ type: 'addModuloQuadro', quadroId, modulo });
    return { ok: true, valor: modulo };
  } catch (e) {
    return falha(undefined, e instanceof Error ? e.message : String(e));
  }
}

/** Insere o item no primeiro lugar livre do quadro (clique no catálogo). */
export function inserirModuloNoPrimeiroLivre(
  store: ProjectStore,
  quadroId: Id,
  catalogoId: string,
  extra: ExtraModulo = {},
): ResultadoAcaoModulo<ModuloQuadro> {
  try {
    const c = quadroDe(store, quadroId);
    const item = CATALOGO_MODULOS_QUADRO.find((x) => x.id === catalogoId);
    if (!item) return falha('catalogo', `Item de catálogo desconhecido: ${catalogoId}`);
    const atuais = c.modulos ?? [];
    const d = dimensoesMontagemDoQuadro(store.project, c);
    if (ehModuloDePotencia(item.tipo)) {
      return inserirModuloDoCatalogo(store, quadroId, catalogoId, 1, 0, extra);
    }
    const livre = primeiroSlotLivre(atuais, item.tipo, item.polos, d);
    if (!livre) return falha('quadro-cheio', 'Não há posição livre no quadro para este módulo.');
    return inserirModuloDoCatalogo(store, quadroId, catalogoId, livre.trilho, livre.slot, extra);
  } catch (e) {
    return falha(undefined, e instanceof Error ? e.message : String(e));
  }
}

/** Move um módulo existente para outro trilho/slot; converte os demais para posições explícitas para não perder o arranjo. */
export function moverModuloDoQuadro(store: ProjectStore, quadroId: Id, moduloId: Id, trilho: number, slot: number): ResultadoPosicaoModulo {
  try {
    const c = quadroDe(store, quadroId);
    const atuais = c.modulos ?? [];
    const alvo = atuais.find((m) => m.id === moduloId);
    if (!alvo) return { ok: false, codigo: 'inexistente', mensagem: `Módulo inexistente no quadro: ${moduloId}` };
    if (ehModuloDePotencia(alvo.tipo)) return { ok: false, codigo: 'quadro-potencia-posicao', mensagem: 'A caixa moldada ocupa posição de potência na placa de montagem; edite a posição x/z do módulo.' };
    const d = dimensoesMontagemDoQuadro(store.project, c);
    const check = podeColocarModulo(atuais, { tipo: alvo.tipo, polos: alvo.polos, trilho, slot, ...(alvo.fusivel !== undefined ? { fusivel: alvo.fusivel } : {}) }, d, alvo.id);
    if (!check.ok) return check;
    const invasao = moduloInvadeBarramento(store.project, c, alvo, trilho, slot, alvo.id);
    if (invasao) return { ok: false, codigo: 'quadro-modulo-invade-barramento', mensagem: invasao };
    const explicitos = normalizarPosicoesDosModulos(atuais, d);
    const novos = explicitos.map((m) => (m.id === moduloId ? { ...m, trilho, slot } : m));
    store.exec({ type: 'setModulosQuadro', quadroId, modulos: novos });
    return { ok: true };
  } catch (e) {
    return { ok: false, codigo: 'erro', mensagem: e instanceof Error ? e.message : String(e) };
  }
}

/** Edita tipo, polos, corrente, curva, alavanca, fase, etiqueta ou circuito de um módulo; se mudar a largura, confere colisão/estouro. */
export function atualizarModuloDoQuadro(store: ProjectStore, quadroId: Id, moduloId: Id, patch: Partial<Omit<ModuloQuadro, 'id'>>): ResultadoPosicaoModulo {
  try {
    const c = quadroDe(store, quadroId);
    const atuais = c.modulos ?? [];
    const alvo = atuais.find((m) => m.id === moduloId);
    if (!alvo) return { ok: false, codigo: 'inexistente', mensagem: `Módulo inexistente no quadro: ${moduloId}` };
    const novo: ModuloQuadro = { ...alvo, ...patch, id: alvo.id };
    const d = dimensoesMontagemDoQuadro(store.project, c);
    if (ehModuloDePotencia(novo.tipo)) {
      const mexePotencia = patch.tipo !== undefined || patch.polos !== undefined || patch.corrente !== undefined
        || patch.fusivel !== undefined || patch.tamanhoCarcaca !== undefined || patch.dimensoesPotenciaMm !== undefined || patch.posicaoPotenciaMm !== undefined;
      if (mexePotencia) {
        const check = podeColocarModulo(atuais, {
          tipo: novo.tipo, polos: novo.polos, trilho: 1, slot: 0, corrente: novo.corrente,
          ...(novo.fusivel !== undefined ? { fusivel: novo.fusivel } : {}),
          ...(novo.tamanhoCarcaca !== undefined ? { tamanhoCarcaca: novo.tamanhoCarcaca } : {}),
          ...(novo.dimensoesPotenciaMm !== undefined ? { dimensoesPotenciaMm: novo.dimensoesPotenciaMm } : {}),
          ...(novo.posicaoPotenciaMm !== undefined ? { posicaoPotenciaMm: novo.posicaoPotenciaMm } : {}),
        }, d, alvo.id);
        if (!check.ok) return check;
      }
      store.exec({ type: 'updateModuloQuadro', quadroId, moduloId, patch });
      return { ok: true };
    }
    const temPosicao = alvo.trilho !== undefined && alvo.slot !== undefined;
    if (temPosicao && (patch.tipo !== undefined || patch.polos !== undefined)) {
      const check = podeColocarModulo(atuais, { tipo: novo.tipo, polos: novo.polos, trilho: alvo.trilho!, slot: alvo.slot! }, d, alvo.id);
      if (!check.ok) return check;
      const invasao = moduloInvadeBarramento(store.project, c, { ...alvo, tipo: novo.tipo, polos: novo.polos }, alvo.trilho!, alvo.slot!, alvo.id);
      if (invasao) return { ok: false, codigo: 'quadro-modulo-invade-barramento', mensagem: invasao };
    }
    if (temPosicao && (patch.tipo !== undefined || patch.polos !== undefined)) {
      // Normaliza os demais para que a posição explícita do alvo não colida com módulos legados.
      const explicitos = normalizarPosicoesDosModulos(atuais, d);
      const existente = explicitos.find((m) => m.id === alvo.id);
      const check = podeColocarModulo(explicitos, { tipo: novo.tipo, polos: novo.polos, trilho: alvo.trilho!, slot: alvo.slot! }, d, alvo.id);
      if (!check.ok) return check;
      const novos = explicitos.map((m) => (m.id === alvo.id ? { ...novo, trilho: alvo.trilho, slot: alvo.slot } : m));
      void existente;
      store.exec({ type: 'setModulosQuadro', quadroId, modulos: novos });
      return { ok: true };
    }
    store.exec({ type: 'updateModuloQuadro', quadroId, moduloId, patch });
    return { ok: true };
  } catch (e) {
    return { ok: false, codigo: 'erro', mensagem: e instanceof Error ? e.message : String(e) };
  }
}

/** Duplica o módulo no primeiro slot livre (ou logo após a origem, se couber). */
export function duplicarModuloDoQuadro(store: ProjectStore, quadroId: Id, moduloId: Id): ResultadoAcaoModulo<ModuloQuadro> {
  try {
    const c = quadroDe(store, quadroId);
    const atuais = c.modulos ?? [];
    const origem = atuais.find((m) => m.id === moduloId);
    if (!origem) return falha('inexistente', `Módulo inexistente no quadro: ${moduloId}`);
    const d = dimensoesMontagemDoQuadro(store.project, c);
    if (ehModuloDePotencia(origem.tipo)) {
      const pos = posicaoPotenciaLivreParaModulo(atuais, d, origem);
      const copiaPot: ModuloQuadro = {
        ...structuredClone(origem),
        id: proximoIdModuloQuadro(atuais),
        ...(pos.ok ? { posicaoPotenciaMm: { x: pos.x, z: pos.z } } : {}),
      };
      store.exec({ type: 'addModuloQuadro', quadroId, modulo: copiaPot });
      return { ok: true, valor: copiaPot };
    }
    const largura = polosOcupados(origem);
    const ocupacao = ocupacaoDosModulos(atuais, d);
    const pos = ocupacao.get(origem.id);
    const candidatos: Array<{ trilho: number; slot: number }> = [];
    if (pos) {
      // Procura o próximo lugar livre à direita no mesmo trilho e depois nos outros.
      for (let t = pos.trilho; t <= d.trilhos; t++) {
        const inicio = t === pos.trilho ? pos.slot + pos.polos : 0;
        for (let s = inicio; s + largura <= d.posicoesPorTrilho; s++) candidatos.push({ trilho: t, slot: s });
      }
    }
    const livre = candidatos.find((p) => podeColocarModulo(atuais, { tipo: origem.tipo, polos: origem.polos, trilho: p.trilho, slot: p.slot }, d).ok)
      ?? primeiroSlotLivre(atuais, origem.tipo, origem.polos, d);
    if (!livre) return falha('quadro-cheio', 'Não há posição livre no quadro para duplicar este módulo.');
    const copia: ModuloQuadro = {
      ...structuredClone(origem),
      id: proximoIdModuloQuadro(atuais),
      trilho: livre.trilho,
      slot: livre.slot,
    };
    store.exec({ type: 'addModuloQuadro', quadroId, modulo: copia });
    return { ok: true, valor: copia };
  } catch (e) {
    return falha(undefined, e instanceof Error ? e.message : String(e));
  }
}

/** Apaga o módulo do quadro (um passo de desfazer). */
export function apagarModuloDoQuadro(store: ProjectStore, quadroId: Id, moduloId: Id): ResultadoPosicaoModulo {
  try {
    const c = quadroDe(store, quadroId);
    if (!(c.modulos ?? []).some((m) => m.id === moduloId)) return { ok: false, codigo: 'inexistente', mensagem: `Módulo inexistente no quadro: ${moduloId}` };
    store.exec({ type: 'removeModuloQuadro', quadroId, moduloId });
    return { ok: true };
  } catch (e) {
    return { ok: false, codigo: 'erro', mensagem: e instanceof Error ? e.message : String(e) };
  }
}

/** Move a caixa moldada para uma posição de potência (x, z em mm da placa de montagem); valida caber e não sobrepor. */
export function moverModuloPotencia(store: ProjectStore, quadroId: Id, moduloId: Id, x: number, z: number): ResultadoPosicaoModulo {
  try {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, codigo: 'quadro-potencia-posicao', mensagem: 'A posição de potência precisa de x e z numéricos (mm).' };
    return atualizarModuloDoQuadro(store, quadroId, moduloId, { posicaoPotenciaMm: { x, z } });
  } catch (e) {
    return { ok: false, codigo: 'erro', mensagem: e instanceof Error ? e.message : String(e) };
  }
}

/** Prévia da auto-montagem (não altera o projeto). */
export function preverAutoMontagem(store: ProjectStore, quadroId: Id): ResultadoAutoMontagem {
  return gerarAutoMontagem(store.project, quadroId);
}

/** Aplica a auto-montagem em UM comando (um passo de desfazer); devolve o resultado mostrado na prévia. */
export function aplicarAutoMontagem(store: ProjectStore, quadroId: Id): ResultadoAutoMontagem {
  const resultado = gerarAutoMontagem(store.project, quadroId);
  store.exec({ type: 'setModulosQuadro', quadroId, modulos: resultado.modulos });
  return resultado;
}

/** Reacomoda automaticamente os módulos nos trilhos atuais (um passo de desfazer); não apaga os que não couberem. */
export function reacomodarModulosDoQuadro(store: ProjectStore, quadroId: Id): ResultadoAcaoModulo<{ naoCabem: number }> {
  try {
    const c = quadroDe(store, quadroId);
    const d = dimensoesMontagemDoQuadro(store.project, c);
    const r = reacomodarModulosNoQuadro(c.modulos ?? [], d);
    store.exec({ type: 'setModulosQuadro', quadroId, modulos: r.modulos });
    return { ok: true, valor: { naoCabem: r.naoCabem.length } };
  } catch (e) {
    return falha(undefined, e instanceof Error ? e.message : String(e));
  }
}

/** Marca/desmarca a alavanca de um módulo (um passo de desfazer). */
export function alternarAlavancaDoModulo(store: ProjectStore, quadroId: Id, moduloId: Id): ResultadoPosicaoModulo {
  try {
    const c = quadroDe(store, quadroId);
    const alvo = (c.modulos ?? []).find((m) => m.id === moduloId);
    if (!alvo) return { ok: false, codigo: 'inexistente', mensagem: `Módulo inexistente no quadro: ${moduloId}` };
    return atualizarModuloDoQuadro(store, quadroId, moduloId, { ligado: alvo.ligado === false });
  } catch (e) {
    return { ok: false, codigo: 'erro', mensagem: e instanceof Error ? e.message : String(e) };
  }
}
