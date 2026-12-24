import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import {
  CORES_BARRAMENTO_QUADRO,
  LADOS_BARRAMENTO_QUADRO,
  LIMITE_CONDUTORES_TERMINAL,
  MONTAGENS_BARRAMENTO_QUADRO,
  ORIENTACOES_BARRAMENTO_QUADRO,
  TERMINAIS_BARRAMENTO_MAX,
  TERMINAIS_BARRAMENTO_MIN,
  type BarramentoQuadro,
  type FuncaoBarramentoQuadro,
  type LigacaoInternaQuadro,
  type LadoBarramentoQuadro,
  type TrilhoQuadro,
} from './quadroTipos.ts';
import { definicaoMaterialUnico } from './catalogoMateriaisUnico.ts';
import { dimensoesBasicasDoQuadro, alturaDoTrilhoMm, trilhosDoQuadro, type ProblemaInteriorQuadro } from './quadroTrilhos.ts';
import {
  MATERIAL_BARRAMENTO_POR_COR,
  barramentoPadraoNoLado,
  ehTipoBarramentoValido,
  infoDoBarramento,
  modulosDoBarramentoNoTrilho,
  terminaisValidosDoBarramento,
  type InfoBarramentoQuadro,
} from './quadroBarramentosPosicao.ts';
import { nomeLegivelDoBarramento } from './quadroBarramentosNomes.ts';
import {
  layoutDosModulosDoQuadro,
  pontosDasEntradasDeEletroduto,
  retanguloDoModuloDisposto,
  retanguloDoTrilho,
  retanguloSobrepoe,
  type RetanguloQuadro,
} from './quadroGeometria.ts';

/*
 * Barramentos de neutro, terra, fases, ponte/equipotencial e tipo genérico (ficha elet-quadro-trilhos2, estendendo
 * elet-quadro-trilhos): objeto próprio da instância do quadro, com terminais nomeados (N-01, PE-01...), comprimento
 * derivado dos terminais (~12 mm por terminal), posição por lado ou livre, orientação automática, colisão e materiais
 * do catálogo único. Valores típicos de mercado (conferir).
 */

export * from './quadroBarramentosPosicao.ts';

export const PREFIXO_BARRAMENTO: Readonly<Record<FuncaoBarramentoQuadro, string>> = {
  neutro: 'N',
  terra: 'PE',
  fase: 'F',
  faseR: 'R',
  faseS: 'S',
  faseT: 'T',
  ponte: 'P',
  equipotencial: 'P',
  outro: 'O',
};

export function prefixoDoBarramento(funcao: FuncaoBarramentoQuadro | string): string {
  return PREFIXO_BARRAMENTO[funcao as FuncaoBarramentoQuadro] ?? 'O';
}

/** Nome do terminal (1-based): N-01, PE-05, R-02... */
export function nomeDoTerminal(funcao: FuncaoBarramentoQuadro | string, indice: number): string {
  const p = prefixoDoBarramento(funcao);
  return `${p}-${String(Math.max(1, Math.round(indice))).padStart(2, '0')}`;
}

export function nomeDaEntradaDoBarramento(funcao: FuncaoBarramentoQuadro | string): string {
  const p = prefixoDoBarramento(funcao);
  return `entrada ${p}`;
}

/** Id estável do ponto de ligação de cada terminal do barramento. */
export function idDoPontoTerminal(barramentoId: string, indice: number): string {
  return `bus_${barramentoId}_t${indice}`;
}

export function idDoPontoEntradaBarramento(barramentoId: string): string {
  return `bus_${barramentoId}_entrada`;
}

export function barramentosDoQuadro(c: Pick<Component, 'barramentosQuadro'>): BarramentoQuadro[] {
  return Array.isArray(c.barramentosQuadro) ? c.barramentosQuadro : [];
}

export function proximoIdBarramentoQuadro(ids: readonly string[]): string {
  const usados = new Set(ids);
  let n = 1;
  while (usados.has(`b${n}`)) n += 1;
  return `b${n}`;
}

export interface PontoBarramentoQuadro {
  id: string;
  nome: string;
  barramentoId: string;
  funcao: FuncaoBarramentoQuadro;
  /** 1..terminais; ausente na entrada do barramento. */
  terminal?: number;
  entrada: boolean;
  posicao: [number, number, number];
  direcao: [number, number, number];
}

/** Pontos nomeados do barramento: terminais (N-01...) e o ponto de entrada ("entrada N"). */
export function pontosDoBarramento(info: InfoBarramentoQuadro): PontoBarramentoQuadro[] {
  const bar = info.barramento;
  const n = terminaisValidosDoBarramento(bar.terminais) ? bar.terminais : Math.max(TERMINAIS_BARRAMENTO_MIN, Math.min(TERMINAIS_BARRAMENTO_MAX, Math.round(bar.terminais) || TERMINAIS_BARRAMENTO_MIN));
  const out: PontoBarramentoQuadro[] = [];
  const comprimento = info.comprimentoMm;
  const y = info.yCentroMm;
  const dir: [number, number, number] = [0, 1, 0];
  for (let i = 1; i <= n; i++) {
    const t = n === 1 ? 0.5 : (i - 0.5) / n;
    const x = info.eixo === 'x'
      ? info.xCentroMm - comprimento / 2 + t * comprimento
      : info.xCentroMm;
    const z = info.eixo === 'z'
      ? info.zCentroMm - comprimento / 2 + t * comprimento
      : info.zCentroMm;
    out.push({
      id: idDoPontoTerminal(bar.id, i),
      nome: nomeDoTerminal(bar.funcao, i),
      barramentoId: bar.id,
      funcao: bar.funcao,
      terminal: i,
      entrada: false,
      posicao: [x, y, z],
      direcao: dir,
    });
  }
  // Entrada do barramento na extremidade inicial (lado esquerdo/inferior) do corpo.
  const xEntrada = info.eixo === 'x' ? info.xCentroMm - comprimento / 2 : info.xCentroMm;
  const zEntrada = info.eixo === 'x' ? info.zCentroMm : info.zCentroMm - comprimento / 2;
  out.push({
    id: idDoPontoEntradaBarramento(bar.id),
    nome: nomeDaEntradaDoBarramento(bar.funcao),
    barramentoId: bar.id,
    funcao: bar.funcao,
    entrada: true,
    posicao: [xEntrada, y, zEntrada],
    direcao: [-1, 0, 0],
  });
  return out;
}

/** Barramento padrão sugerido ao adicionar: no lado escolhido, com terminais que cabem na largura da caixa. */
export function novoBarramentoPadrao(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  funcao: FuncaoBarramentoQuadro,
  id: string,
  _existentes: readonly BarramentoQuadro[] = barramentosDoQuadro(c),
  lado: LadoBarramentoQuadro = 'base',
): BarramentoQuadro {
  const dim = dimensoesBasicasDoQuadro(p, c);
  return barramentoPadraoNoLado({ L: dim.L, A: dim.A }, funcao, id, lado ?? 'base');
}

export function atualizarBarramentoQuadro(
  barramentos: readonly BarramentoQuadro[],
  id: string,
  patch: Partial<Omit<BarramentoQuadro, 'id'>>,
): BarramentoQuadro[] {
  return barramentos.map((b) => (b.id === id ? { ...b, ...patch, id: b.id } : b));
}

export function removerBarramentoQuadro(barramentos: readonly BarramentoQuadro[], id: string): BarramentoQuadro[] {
  return barramentos.filter((b) => b.id !== id);
}

export function moduloDoPontoDoBarramento(id: string, modulos: readonly ModuloQuadro[]): ModuloQuadro | undefined {
  const prefixos = ['borne_entrada_', 'borne_saida_', 'borne_comando_', 'borne_neutro_saida_', 'borne_neutro_entrada_', 'borne_neutro_', 'borne_terra_'];
  for (const p of prefixos) {
    if (!id.startsWith(p)) continue;
    const resto = id.slice(p.length);
    const m = modulos.find((x) => x.id === resto);
    if (m) return m;
  }
  return undefined;
}

export function circuitosDoModuloDoBarramento(m: ModuloQuadro): string[] {
  const out: string[] = [];
  if (m.circuitoId) out.push(m.circuitoId);
  for (const c of m.circuitosIds ?? []) if (!out.includes(c)) out.push(c);
  return out;
}

/** Validação completa dos barramentos: dados, limites, caixa, colisões, condutores por terminal e aterramento. */
export function validarBarramentosQuadro(
  p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>,
  c: Component,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): ProblemaInteriorQuadro[] {
  const out: ProblemaInteriorQuadro[] = [];
  const barramentos = barramentosDoQuadro(c);
  if (!Array.isArray(barramentos)) {
    return [{ codigo: 'quadro-barramentos-invalido', severidade: 'erro', mensagem: 'A lista de barramentos do quadro precisa ser uma lista.' }];
  }
  const dim = dimensoesBasicasDoQuadro(p, c);
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhos);
  const modulos = c.modulos ?? [];
  const obstaculosFixos: Array<{ tipo: 'trilho' | 'modulo'; nome: string; rect: RetanguloQuadro }> = [];
  trilhos.forEach((t, i) => obstaculosFixos.push({ tipo: 'trilho', nome: `trilho ${i + 1}`, rect: retanguloDoTrilho(t, alturaDoTrilhoMm(t.tipo)) }));
  layout.forEach((d) => obstaculosFixos.push({ tipo: 'modulo', nome: `módulo "${d.moduloId}"`, rect: retanguloDoModuloDisposto(d) }));
  const entradas = pontosDasEntradasDeEletroduto(p, c, dim).map((e) => ({
    nome: e.nome,
    rect: { x: e.posicao[0] - 8, z: e.posicao[2] - 5, largura: 16, altura: 10 } as RetanguloQuadro,
  }));
  const infos = new Map<string, InfoBarramentoQuadro>();
  const ids = new Set<string>();
  const ligacoes: readonly LigacaoInternaQuadro[] = Array.isArray(c.ligacoesQuadro) ? c.ligacoesQuadro : [];
  interface LigacaoNoPonto {
    lig: LigacaoInternaQuadro;
    outro: string;
  }
  const ligacoesPorPonto = new Map<string, LigacaoNoPonto[]>();
  const indexarLigacao = (ponto: string, outro: string, lig: LigacaoInternaQuadro): void => {
    let lista = ligacoesPorPonto.get(ponto);
    if (!lista) {
      lista = [];
      ligacoesPorPonto.set(ponto, lista);
    }
    lista.push({ lig, outro });
  };
  for (const l of ligacoes) {
    if (!l || typeof l !== 'object') continue;
    const origem = l.origem;
    const destino = l.destino;
    indexarLigacao(origem, destino, l);
    if (destino !== origem) indexarLigacao(destino, origem, l);
  }
  const paraColisao: Array<{ b: BarramentoQuadro; info: InfoBarramentoQuadro; nome: string }> = [];
  barramentos.forEach((b, idx) => {
    const nome = b ? nomeLegivelDoBarramento(barramentos, b) : `Barra ${idx + 1}`;
    if (!b || typeof b !== 'object') {
      out.push({ codigo: 'quadro-barramento-invalido', severidade: 'erro', mensagem: `Barramento ${idx + 1} inválido.` });
      return;
    }
    if (typeof b.id !== 'string' || b.id.trim() === '') {
      out.push({ codigo: 'quadro-barramento-id', severidade: 'erro', mensagem: `${nome}: o barramento precisa de um id.` });
    } else if (ids.has(b.id)) {
      out.push({ codigo: 'quadro-barramento-id-duplicado', severidade: 'erro', mensagem: `${nome}: id de barramento repetido "${b.id}".`, barramentoId: b.id });
    } else ids.add(b.id);
    if (!ehTipoBarramentoValido(b.funcao)) {
      out.push({ codigo: 'quadro-barramento-funcao', severidade: 'erro', mensagem: `${nome}: tipo inválido (use neutro, terra, fase R/S/T, ponte ou outro).`, barramentoId: b.id });
    }
    if (!terminaisValidosDoBarramento(b.terminais)) {
      out.push({ codigo: 'quadro-barramento-terminais', severidade: 'erro', mensagem: `${nome}: o número de terminais precisa ser um inteiro de ${TERMINAIS_BARRAMENTO_MIN} a ${TERMINAIS_BARRAMENTO_MAX}.`, barramentoId: b.id });
    }
    if (!MONTAGENS_BARRAMENTO_QUADRO.includes(b.montagem)) {
      out.push({ codigo: 'quadro-barramento-montagem', severidade: 'erro', mensagem: `${nome}: tipo de montagem inválido.`, barramentoId: b.id });
    }
    if (b.lado !== undefined && b.lado !== 'lateralEsquerda' && b.lado !== 'lateralDireita' && !(LADOS_BARRAMENTO_QUADRO as readonly string[]).includes(b.lado)) {
      out.push({ codigo: 'quadro-barramento-lado', severidade: 'erro', mensagem: `${nome}: lado inválido (use topo, base, esquerda, direita ou livre).`, barramentoId: b.id });
    }
    if (b.orientacao !== undefined && !(ORIENTACOES_BARRAMENTO_QUADRO as readonly string[]).includes(b.orientacao)) {
      out.push({ codigo: 'quadro-barramento-orientacao', severidade: 'erro', mensagem: `${nome}: orientação inválida (use horizontal ou vertical).`, barramentoId: b.id });
    }
    if (b.distanciaMm !== undefined && (!Number.isFinite(b.distanciaMm) || b.distanciaMm < 0)) {
      out.push({ codigo: 'quadro-barramento-distancia', severidade: 'erro', mensagem: `${nome}: a distância à borda precisa ser um número não negativo (mm).`, barramentoId: b.id });
    }
    if (b.margemMm !== undefined && (!Number.isFinite(b.margemMm) || b.margemMm < 0)) {
      out.push({ codigo: 'quadro-barramento-distancia', severidade: 'erro', mensagem: `${nome}: a margem à borda precisa ser um número não negativo (mm).`, barramentoId: b.id });
    }
    if (b.distanciaEspelhoMm !== undefined && (!Number.isFinite(b.distanciaEspelhoMm) || b.distanciaEspelhoMm < 0)) {
      out.push({ codigo: 'quadro-barramento-distancia', severidade: 'erro', mensagem: `${nome}: a distância ao espelho precisa ser um número não negativo (mm).`, barramentoId: b.id });
    }
    if (b.corMaterial !== undefined && (typeof b.corMaterial !== 'string' || (!definicaoMaterialUnico(b.corMaterial) && !Object.values(MATERIAL_BARRAMENTO_POR_COR).includes(b.corMaterial)))) {
      out.push({ codigo: 'quadro-barramento-cor', severidade: 'erro', mensagem: `${nome}: a cor precisa ser um material do catálogo único de materiais.`, barramentoId: b.id });
    }
    if (b.cor !== undefined && (typeof b.cor !== 'string' || (!definicaoMaterialUnico(b.cor) && !(CORES_BARRAMENTO_QUADRO as readonly string[]).includes(b.cor) && !Object.values(MATERIAL_BARRAMENTO_POR_COR).includes(b.cor)))) {
      out.push({ codigo: 'quadro-barramento-cor', severidade: 'erro', mensagem: `${nome}: a cor precisa ser uma chave ou material do catálogo único.`, barramentoId: b.id });
    }
    if (b.alturaMm !== undefined && (!Number.isFinite(b.alturaMm) || b.alturaMm <= 0)) {
      out.push({ codigo: 'quadro-barramento-dimensoes', severidade: 'erro', mensagem: `${nome}: a altura da barra precisa ser maior que zero.`, barramentoId: b.id });
    }
    if (b.profundidadeMm !== undefined && (!Number.isFinite(b.profundidadeMm) || b.profundidadeMm <= 0)) {
      out.push({ codigo: 'quadro-barramento-dimensoes', severidade: 'erro', mensagem: `${nome}: a profundidade da barra precisa ser maior que zero.`, barramentoId: b.id });
    }
    if (b.montagem === 'trilho') {
      const tr = trilhos[(b.trilho ?? 1) - 1];
      if (!tr) {
        out.push({ codigo: 'quadro-barramento-trilho', severidade: 'erro', mensagem: `${nome}: o trilho ${String(b.trilho ?? '?')} não existe.`, barramentoId: b.id });
      } else if (!Number.isInteger(b.slot) || (b.slot ?? -1) < 0) {
        out.push({ codigo: 'quadro-barramento-posicao', severidade: 'erro', mensagem: `${nome}: o slot no trilho precisa ser um inteiro maior ou igual a zero.`, barramentoId: b.id });
      } else {
        const mods = modulosDoBarramentoNoTrilho(b.terminais);
        const cap = Math.max(0, Math.round(tr.comprimentoModulos));
        if ((b.slot ?? 0) + mods > cap) {
          out.push({ codigo: 'quadro-barramento-fora-trilho', severidade: 'erro', mensagem: `${nome}: ocupa ${mods} posição(ões) e passa das ${cap} posições do trilho ${b.trilho}.`, barramentoId: b.id, trilho: b.trilho });
        }
      }
    }
    const info = infoDoBarramento(p, c, b, trilhos);
    infos.set(b.id, info);
    paraColisao.push({ b, info, nome });
    const r = info.retangulo;
    const foraCaixa = r.x < -1e-6 || r.z < -1e-6 || r.x + r.largura > dim.L + 1e-6 || r.z + r.altura > dim.A + 1e-6;
    if (foraCaixa) {
      out.push({ codigo: 'quadro-barramento-fora-caixa', severidade: 'erro', mensagem: `${nome} não cabe no espelho de ${Math.round(dim.L)} × ${Math.round(dim.A)} mm.`, barramentoId: b.id });
    }
    if (b.montagem !== 'trilho') {
      for (const ob of obstaculosFixos) {
        if (retanguloSobrepoe(r, ob.rect)) {
          out.push({ codigo: 'quadro-barramento-colisao-trilho', severidade: 'erro', mensagem: `${nome} colide com o ${ob.nome}.`, barramentoId: b.id });
        }
      }
      for (const en of entradas) {
        if (retanguloSobrepoe(r, en.rect)) {
          out.push({ codigo: 'quadro-barramento-colisao-entrada', severidade: 'erro', mensagem: `${nome} colide com a ${en.nome}.`, barramentoId: b.id });
        }
      }
    } else {
      for (const d of layout) {
        if ((d.trilho ?? 1) !== (b.trilho ?? 1)) continue;
        const inicio = b.slot ?? 0;
        const fim = inicio + modulosDoBarramentoNoTrilho(b.terminais);
        if (inicio < d.slot + d.polos && d.slot < fim) {
          out.push({ codigo: 'quadro-barramento-colisao-modulo', severidade: 'erro', mensagem: `${nome} colide com o módulo "${d.moduloId}" no trilho ${b.trilho}.`, barramentoId: b.id, trilho: b.trilho, moduloId: d.moduloId });
        }
      }
    }
    // Condutores por terminal: aviso acima do limite, mostrando os circuitos que ocupam o terminal.
    if (terminaisValidosDoBarramento(b.terminais) && (b.funcao === 'neutro' || b.funcao === 'terra')) {
      for (let i = 1; i <= b.terminais; i++) {
        const pontoId = idDoPontoTerminal(b.id, i);
        const legadoId = `bar_${b.id}_t${i}`;
        const ligadas = new Set<LigacaoInternaQuadro>();
        for (const e of ligacoesPorPonto.get(pontoId) ?? []) ligadas.add(e.lig);
        for (const e of ligacoesPorPonto.get(legadoId) ?? []) ligadas.add(e.lig);
        if (ligadas.size > LIMITE_CONDUTORES_TERMINAL) {
          const circuitos = new Set<string>();
          for (const l of ligadas) {
            const outroId = l.origem === pontoId || l.origem === legadoId ? l.destino : l.origem;
            const m = moduloDoPontoDoBarramento(outroId, modulos);
            for (const cir of (m ? circuitosDoModuloDoBarramento(m) : [])) {
              const nomeCir = p.circuitosEletricos?.[cir]?.nome?.trim();
              if (nomeCir) circuitos.add(nomeCir);
              else circuitos.add(cir);
            }
          }
          const lista = circuitos.size > 0 ? ` Circuitos: ${[...circuitos].sort().join(', ')}.` : '';
          out.push({
            codigo: 'quadro-terminal-sobrecarregado',
            severidade: 'aviso',
            mensagem: `${nome}: o terminal ${nomeDoTerminal(b.funcao, i)} tem ${ligadas.size} condutores (máximo recomendado ${LIMITE_CONDUTORES_TERMINAL}).${lista}`,
            barramentoId: b.id,
          });
          void lista;
        }
      }
    }
  });
  // Colisão entre barramentos (retângulo no plano frontal), uma vez por par.
  for (let i = 0; i < paraColisao.length; i++) {
    const a = paraColisao[i]!;
    for (let j = i + 1; j < paraColisao.length; j++) {
      const b = paraColisao[j]!;
      if (a.b.id === b.b.id) continue;
      if (retanguloSobrepoe(a.info.retangulo, b.info.retangulo)) {
        out.push({
          codigo: 'quadro-barramento-colisao',
          severidade: 'erro',
          mensagem: `${b.nome} colide com a ${a.nome.toLowerCase()}.`,
          barramentoId: b.b.id,
        });
      }
    }
  }
  const temLigacoesConfiguradas = c.ligacoesQuadro !== undefined;
  const pontosComAlias = (b: BarramentoQuadro): Set<string> => {
    const pontos = pontosDoBarramento(infos.get(b.id) ?? infoDoBarramento(p, c, b, trilhos));
    const conjunto = new Set<string>();
    for (const pt of pontos) {
      conjunto.add(pt.id);
      conjunto.add(pt.id.replace(/^bus_/, 'bar_'));
    }
    return conjunto;
  };
  const ligadoATerraCarcaca = (pontos: ReadonlySet<string>): boolean => {
    for (const id of pontos) {
      for (const e of ligacoesPorPonto.get(id) ?? []) {
        if (e.outro === 'terra_carcaca') return true;
      }
    }
    return false;
  };
  const terras = barramentos.filter((b) => b && typeof b === 'object' && b.funcao === 'terra');
  // Barra ligada por ponte a outra que já tem carcaça também está aterrada.
  const pontosDasTerras = new Map(terras.map((b) => [b.id, pontosComAlias(b)] as const));
  const aterradas = new Set(terras.filter((b) => ligadoATerraCarcaca(pontosDasTerras.get(b.id)!)).map((b) => b.id));
  const tocaAterrada = (pontos: ReadonlySet<string>): boolean => [...pontos].some((id) => (ligacoesPorPonto.get(id) ?? [])
    .some((e) => [...aterradas].some((a) => pontosDasTerras.get(a)!.has(e.outro))));
  for (let n = -1; n !== aterradas.size;) {
    n = aterradas.size;
    for (const b of terras) if (!aterradas.has(b.id) && tocaAterrada(pontosDasTerras.get(b.id)!)) aterradas.add(b.id);
  }
  for (const b of terras) {
    if (!aterradas.has(b.id) && temLigacoesConfiguradas) {
      out.push({ codigo: 'quadro-terra-sem-carcaca', severidade: 'aviso', mensagem: `"${nomeLegivelDoBarramento(barramentos, b)}" sem ligação à carcaça (ponto de aterramento da caixa).`, barramentoId: b.id });
    }
  }
  for (const b of barramentos.filter((x) => x && typeof x === 'object' && x.funcao === 'neutro')) {
    if (ligadoATerraCarcaca(pontosComAlias(b))) {
      out.push({ codigo: 'quadro-neutro-na-carcaca', severidade: 'erro', mensagem: `"${nomeLegivelDoBarramento(barramentos, b)}" está ligado à carcaça: o neutro deve ficar isolado da caixa.`, barramentoId: b.id });
    }
  }
  // Ponte/equipotencial deve ligar dois barramentos (aviso quando há fiação configurada e menos de dois destinos).
  if (temLigacoesConfiguradas) {
    for (const b of barramentos.filter((x) => x && typeof x === 'object' && (x.funcao === 'ponte' || x.funcao === 'equipotencial'))) {
      const pontos = pontosComAlias(b);
      const destinos = new Set<string>();
      for (const id of pontos) {
        for (const e of ligacoesPorPonto.get(id) ?? []) {
          const ponta = e.outro;
          for (const outro of barramentos) {
            if (!outro || outro.id === b.id) continue;
            if (ponta.startsWith(`bus_${outro.id}_`) || ponta.startsWith(`bar_${outro.id}_`)) destinos.add(outro.id);
          }
        }
      }
      if (destinos.size < 2) {
        out.push({ codigo: 'quadro-ponte-sem-ligacao', severidade: 'aviso', mensagem: `"${nomeLegivelDoBarramento(barramentos, b)}" precisa ligar dois barramentos.`, barramentoId: b.id });
      }
    }
  }
  return out;
}

/** Verifica se o barramento pode ocupar a posição (colisão e espelho bloqueiam). */
export function podePosicionarBarramento(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  bar: BarramentoQuadro,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): { ok: true } | { ok: false; codigo: string; mensagem: string } {
  const base = { ...bar };
  const problemas = validarBarramentosQuadro(p, { ...c, barramentosQuadro: [...barramentosDoQuadro(c).filter((b) => b.id !== bar.id), base] }, trilhos);
  const bloqueio = problemas.find((x) =>
    x.barramentoId === bar.id && (
      x.codigo === 'quadro-barramento-colisao' ||
      x.codigo === 'quadro-barramento-colisao-modulo' ||
      x.codigo === 'quadro-barramento-colisao-trilho' ||
      x.codigo === 'quadro-barramento-colisao-entrada' ||
      x.codigo === 'quadro-barramento-fora-trilho' ||
      x.codigo === 'quadro-barramento-trilho' ||
      x.codigo === 'quadro-barramento-fora-caixa'
    ));
  if (bloqueio) return { ok: false, codigo: bloqueio.codigo, mensagem: bloqueio.mensagem };
  return { ok: true };
}

export type IdBarramento = Id;
