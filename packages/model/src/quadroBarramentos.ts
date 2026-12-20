import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import {
  ALTURA_BARRAMENTO_PADRAO_MM,
  FUNCOES_BARRAMENTO_QUADRO,
  LIMITE_CONDUTORES_TERMINAL,
  MARGEM_CAIXA_QUADRO_MM,
  MONTAGENS_BARRAMENTO_QUADRO,
  PASSO_TERMINAL_BARRAMENTO_MM,
  PROFUNDIDADE_BARRAMENTO_PADRAO_MM,
  TERMINAIS_BARRAMENTO_MAX,
  TERMINAIS_BARRAMENTO_MIN,
  type BarramentoQuadro,
  type FuncaoBarramentoQuadro,
  type LigacaoInternaQuadro,
  type TrilhoQuadro,
} from './quadroTipos.ts';
import { dimensoesBasicasDoQuadro, alturaDoTrilhoMm, trilhosDoQuadro, type ProblemaInteriorQuadro } from './quadroTrilhos.ts';
import {
  layoutDosModulosDoQuadro,
  pontosDasEntradasDeEletroduto,
  retanguloDoModuloDisposto,
  retanguloDoTrilho,
  retanguloSobrepoe,
  type RetanguloQuadro,
} from './quadroGeometria.ts';

/*
 * Barramentos de neutro, terra e fase (ficha elet-quadro-trilhos): objeto próprio da instância do quadro, com terminais
 * nomeados (N-01, PE-01...), comprimento derivado dos terminais (~12 mm por terminal), posição livre no trilho, no fundo
 * sobre isoladores ou na lateral, colisão e lista de materiais. Valores típicos de mercado (conferir).
 */

export const PREFIXO_BARRAMENTO: Readonly<Record<FuncaoBarramentoQuadro, string>> = {
  neutro: 'N',
  terra: 'PE',
  fase: 'F',
};

/** Comprimento derivado da barra, em mm: número de terminais × passo típico. */
export function comprimentoDoBarramentoMm(terminais: number): number {
  const n = Math.max(0, Math.round(terminais));
  return n * PASSO_TERMINAL_BARRAMENTO_MM;
}

/** Módulos DIN ocupados por um barramento clipado no trilho. */
export function modulosDoBarramentoNoTrilho(terminais: number): number {
  return Math.max(1, Math.ceil(comprimentoDoBarramentoMm(terminais) / 18));
}

export function terminaisValidosDoBarramento(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= TERMINAIS_BARRAMENTO_MIN && n <= TERMINAIS_BARRAMENTO_MAX;
}

export function prefixoDoBarramento(funcao: FuncaoBarramentoQuadro): string {
  return PREFIXO_BARRAMENTO[funcao] ?? 'N';
}

/** Nome do terminal (1-based): N-01, PE-05, F-02... */
export function nomeDoTerminal(funcao: FuncaoBarramentoQuadro, indice: number): string {
  const p = prefixoDoBarramento(funcao);
  return `${p}-${String(Math.max(1, Math.round(indice))).padStart(2, '0')}`;
}

export function nomeDaEntradaDoBarramento(funcao: FuncaoBarramentoQuadro): string {
  const p = prefixoDoBarramento(funcao);
  return p === 'N' ? 'entrada N' : p === 'PE' ? 'entrada PE' : 'entrada F';
}

export function idDoPontoTerminal(barramentoId: string, indice: number): string {
  return `bar_${barramentoId}_t${indice}`;
}

export function idDoPontoEntradaBarramento(barramentoId: string): string {
  return `bar_${barramentoId}_entrada`;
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

export interface InfoBarramentoQuadro {
  barramento: BarramentoQuadro;
  retangulo: RetanguloQuadro;
  /** Comprimento da barra em mm (livre nos três tipos de montagem). */
  comprimentoMm: number;
  /** Eixo em que os terminais se distribuem no plano frontal. */
  eixo: 'x' | 'z';
  xCentroMm: number;
  zCentroMm: number;
  yCentroMm: number;
  larguraMm: number;
  alturaMm: number;
  profundidadeMm: number;
}

/** Geometria do barramento no plano frontal (mm, sistema local da família). */
export function infoDoBarramento(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  bar: BarramentoQuadro,
  trilhos?: readonly TrilhoQuadro[],
): InfoBarramentoQuadro {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const ts = trilhos ?? trilhosDoQuadro(p, c);
  const alturaMm = Math.max(1, bar.alturaMm ?? ALTURA_BARRAMENTO_PADRAO_MM);
  const profundidadeMm = Math.max(1, bar.profundidadeMm ?? PROFUNDIDADE_BARRAMENTO_PADRAO_MM);
  const comprimentoMm = comprimentoDoBarramentoMm(bar.terminais);
  let xCentro = dim.L / 2;
  let zCentro = dim.A / 2;
  let largura = comprimentoMm;
  let altura = alturaMm;
  let eixo: 'x' | 'z' = 'x';
  let yCentro = Math.max(6, dim.P / 2 - profundidadeMm / 2);
  if (bar.montagem === 'trilho') {
    const tr = ts[(bar.trilho ?? 1) - 1];
    const slot = Math.max(0, bar.slot ?? 0);
    const modulos = modulosDoBarramentoNoTrilho(bar.terminais);
    const xInicio = (tr?.recuoEsquerdo ?? 0) + slot * 18;
    xCentro = xInicio + (modulos * 18) / 2;
    zCentro = tr?.z ?? dim.A / 2;
    largura = modulos * 18;
    altura = Math.min(alturaMm, alturaDoTrilhoMm(tr?.tipo));
    eixo = 'x';
    yCentro = Math.max(6, dim.P - 16);
  } else if (bar.montagem === 'fundo') {
    const rot = bar.rotacao === 90 ? 90 : 0;
    xCentro = bar.xMm ?? dim.L / 2;
    zCentro = bar.zMm ?? Math.max(MARGEM_CAIXA_QUADRO_MM + alturaMm / 2, 24);
    if (rot === 90) {
      largura = alturaMm;
      altura = comprimentoMm;
      eixo = 'z';
    }
    yCentro = Math.max(4, dim.P - profundidadeMm - 8);
  } else {
    const lado = bar.lado === 'direita' ? 'direita' : 'esquerda';
    xCentro = bar.xMm ?? (lado === 'direita' ? dim.L - MARGEM_CAIXA_QUADRO_MM - alturaMm / 2 : MARGEM_CAIXA_QUADRO_MM + alturaMm / 2);
    zCentro = bar.zMm ?? Math.min(dim.A - MARGEM_CAIXA_QUADRO_MM - comprimentoMm / 2, Math.max(MARGEM_CAIXA_QUADRO_MM + comprimentoMm / 2, dim.A / 2));
    largura = alturaMm;
    altura = comprimentoMm;
    eixo = 'z';
    yCentro = Math.max(6, dim.P / 2 - profundidadeMm / 2);
  }
  return {
    barramento: bar,
    retangulo: { x: xCentro - largura / 2, z: zCentro - altura / 2, largura, altura },
    comprimentoMm,
    eixo,
    xCentroMm: xCentro,
    zCentroMm: zCentro,
    yCentroMm: yCentro,
    larguraMm: largura,
    alturaMm: altura,
    profundidadeMm,
  };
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

/** Barramento padrão sugerido ao adicionar: fixo no fundo, com terminais que cabem na largura da caixa. */
export function novoBarramentoPadrao(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  funcao: FuncaoBarramentoQuadro,
  id: string,
  existentes: readonly BarramentoQuadro[] = barramentosDoQuadro(c),
): BarramentoQuadro {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const terminais = Math.max(TERMINAIS_BARRAMENTO_MIN, Math.min(12, Math.floor((dim.L - 2 * 12) / PASSO_TERMINAL_BARRAMENTO_MM)));
  const comprimento = comprimentoDoBarramentoMm(terminais);
  const mesmoTipo = existentes.filter((b) => b.funcao === funcao && b.montagem === 'fundo').length;
  const margem = 12;
  const xPadrao = funcao === 'terra'
    ? dim.L - margem - comprimento / 2
    : margem + comprimento / 2;
  const x = Math.max(margem + comprimento / 2, Math.min(dim.L - margem - comprimento / 2, xPadrao));
  const z = Math.max(MARGEM_CAIXA_QUADRO_MM + ALTURA_BARRAMENTO_PADRAO_MM / 2, 24 + mesmoTipo * 26);
  return {
    id,
    funcao,
    terminais,
    montagem: 'fundo',
    xMm: Number.isFinite(x) ? x : dim.L / 2,
    zMm: z,
    rotacao: 0,
    rotulo: '',
  };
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
  const prefixos = ['borne_entrada_', 'borne_saida_', 'borne_neutro_saida_', 'borne_neutro_entrada_', 'borne_neutro_', 'borne_terra_'];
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
  barramentos.forEach((b, idx) => {
    const nome = b.rotulo?.trim() || b.id || `barramento ${idx + 1}`;
    if (!b || typeof b !== 'object') {
      out.push({ codigo: 'quadro-barramento-invalido', severidade: 'erro', mensagem: `Barramento ${idx + 1} inválido.` });
      return;
    }
    if (typeof b.id !== 'string' || b.id.trim() === '') {
      out.push({ codigo: 'quadro-barramento-id', severidade: 'erro', mensagem: `${nome}: o barramento precisa de um id.` });
    } else if (ids.has(b.id)) {
      out.push({ codigo: 'quadro-barramento-id-duplicado', severidade: 'erro', mensagem: `${nome}: id de barramento repetido "${b.id}".`, barramentoId: b.id });
    } else ids.add(b.id);
    if (!FUNCOES_BARRAMENTO_QUADRO.includes(b.funcao)) {
      out.push({ codigo: 'quadro-barramento-funcao', severidade: 'erro', mensagem: `${nome}: função inválida (use neutro, terra ou fase).`, barramentoId: b.id });
    }
    if (!terminaisValidosDoBarramento(b.terminais)) {
      out.push({ codigo: 'quadro-barramento-terminais', severidade: 'erro', mensagem: `${nome}: o número de terminais precisa ser um inteiro de ${TERMINAIS_BARRAMENTO_MIN} a ${TERMINAIS_BARRAMENTO_MAX}.`, barramentoId: b.id });
    }
    if (!MONTAGENS_BARRAMENTO_QUADRO.includes(b.montagem)) {
      out.push({ codigo: 'quadro-barramento-montagem', severidade: 'erro', mensagem: `${nome}: tipo de montagem inválido.`, barramentoId: b.id });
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
    const r = info.retangulo;
    const foraCaixa = r.x < -1e-6 || r.z < -1e-6 || r.x + r.largura > dim.L + 1e-6 || r.z + r.altura > dim.A + 1e-6;
    if (foraCaixa) {
      out.push({ codigo: 'quadro-barramento-fora-caixa', severidade: 'aviso', mensagem: `${nome} não cabe na caixa de ${Math.round(dim.L)} × ${Math.round(dim.A)} mm.`, barramentoId: b.id });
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
    // Colisão com outro barramento (retângulo no plano frontal).
    for (const outro of barramentos) {
      if (outro.id === b.id) continue;
      const infoOutro = infos.get(outro.id) ?? infoDoBarramento(p, c, outro, trilhos);
      if (retanguloSobrepoe(r, infoOutro.retangulo)) {
        out.push({ codigo: 'quadro-barramento-colisao', severidade: 'erro', mensagem: `${nome} colide com o barramento "${outro.rotulo?.trim() || outro.id}".`, barramentoId: b.id });
      }
    }
    // Condutores por terminal: aviso acima do limite, mostrando os circuitos que ocupam o terminal.
    if (terminaisValidosDoBarramento(b.terminais) && b.funcao !== 'fase') {
      const ligacoes = Array.isArray(c.ligacoesQuadro) ? (c.ligacoesQuadro as readonly LigacaoInternaQuadro[]) : [];
      for (let i = 1; i <= b.terminais; i++) {
        const pontoId = idDoPontoTerminal(b.id, i);
        const ligadas = ligacoes.filter((l) => l.origem === pontoId || l.destino === pontoId);
        if (ligadas.length > LIMITE_CONDUTORES_TERMINAL) {
          const circuitos = new Set<string>();
          for (const l of ligadas) {
            const outroId = l.origem === pontoId ? l.destino : l.origem;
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
            mensagem: `${nome}: o terminal ${nomeDoTerminal(b.funcao, i)} tem ${ligadas.length} condutores (máximo recomendado ${LIMITE_CONDUTORES_TERMINAL}).${lista}`,
            barramentoId: b.id,
          });
        }
      }
    }
  });
  // Barramento de terra deve estar ligado à carcaça (ponto de aterramento da caixa).
  const ligacoes = c.ligacoesQuadro ?? [];
  const terras = barramentos.filter((b) => b.funcao === 'terra');
  for (const b of terras) {
    const pontos = pontosDoBarramento(infos.get(b.id) ?? infoDoBarramento(p, c, b, trilhos)).map((x) => x.id);
    const ligado = ligacoes.some((l) => (pontos.includes(l.origem) && l.destino === 'terra_carcaca') || (pontos.includes(l.destino) && l.origem === 'terra_carcaca'));
    if (!ligado) {
      out.push({ codigo: 'quadro-terra-sem-carcaca', severidade: 'aviso', mensagem: `Barramento de terra "${b.rotulo?.trim() || b.id}" sem ligação à carcaça (ponto de aterramento da caixa).`, barramentoId: b.id });
    }
  }
  // Barramento de neutro nunca ligado à carcaça (isolado da caixa).
  for (const b of barramentos.filter((x) => x.funcao === 'neutro')) {
    const pontos = pontosDoBarramento(infos.get(b.id) ?? infoDoBarramento(p, c, b, trilhos)).map((x) => x.id);
    const ligadoCarcaca = ligacoes.some((l) => (pontos.includes(l.origem) && l.destino === 'terra_carcaca') || (pontos.includes(l.destino) && l.origem === 'terra_carcaca'));
    if (ligadoCarcaca) {
      out.push({ codigo: 'quadro-neutro-na-carcaca', severidade: 'erro', mensagem: `Barramento de neutro "${b.rotulo?.trim() || b.id}" está ligado à carcaça: o neutro deve ficar isolado da caixa.`, barramentoId: b.id });
    }
  }
  return out;
}

/** Verifica se o barramento pode ocupar a posição (colisão bloqueia; fora da caixa vira aviso). */
export function podePosicionarBarramento(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  bar: BarramentoQuadro,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): { ok: true } | { ok: false; codigo: string; mensagem: string } {
  const base = { ...bar };
  const problemas = validarBarramentosQuadro(p, { ...c, barramentosQuadro: [...barramentosDoQuadro(c).filter((b) => b.id !== bar.id), base] }, trilhos);
  const bloqueio = problemas.find((x) =>
    x.barramentoId === bar.id && (x.codigo === 'quadro-barramento-colisao' || x.codigo === 'quadro-barramento-colisao-modulo' || x.codigo === 'quadro-barramento-colisao-trilho' || x.codigo === 'quadro-barramento-colisao-entrada' || x.codigo === 'quadro-barramento-fora-trilho' || x.codigo === 'quadro-barramento-trilho'));
  if (bloqueio) return { ok: false, codigo: bloqueio.codigo, mensagem: bloqueio.mensagem };
  return { ok: true };
}

export type IdBarramento = Id;
