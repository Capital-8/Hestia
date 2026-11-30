import { encontrarVao, garantirCaixaria } from './caixaria.ts';
import { dimensoesDeFrente, sincronizarCaixaria } from './caixariaCompilar.ts';
import { clonarSeguro } from './dependencias.ts';
import { definirFrente, gradeDaCaixaria } from './frentesModulo.ts';
import type { Aninhado, Familia } from './tipos.ts';
import type { Caixaria, DivisaoItem, Vao } from './tiposCaixaria.ts';

/*
 * Operações estruturais do módulo (E7): espelhar a caixaria no eixo X, copiar conteúdo/subárvore entre espaços
 * e repetir módulos aninhados em linha, tudo em passos puros + `sincronizarCaixaria`.
 */

function inverterModo(item: DivisaoItem): DivisaoItem {
  if (item.modo === 'proporcional') return { ...item, valor: Math.round((1 - item.valor) * 1e6) / 1e6 };
  return { ...item, modo: item.modo === 'fixo_inicio' ? 'fixo_fim' : 'fixo_inicio' };
}

function espelharVaoX(vao: Vao): void {
  if (vao.preenchimento?.tipo === 'porta' && vao.preenchimento.dobradicaLado !== undefined) {
    vao.preenchimento.dobradicaLado = vao.preenchimento.dobradicaLado === 'esquerda' ? 'direita' : 'esquerda';
  }
  if (vao.divisao && vao.filhos) {
    if (vao.divisao.eixo === 'x') {
      vao.divisao.itens = [...vao.divisao.itens].reverse().map(inverterModo);
      vao.filhos = [...vao.filhos].reverse();
    }
    for (const filho of vao.filhos) if (filho) espelharVaoX(filho);
  }
}

function espelharFachadaX(cx: Caixaria, f: Familia): void {
  const reg = cx.frentes;
  if (!reg) return;
  const [L, A, , esp] = dimensoesDeFrente(f);
  const grade = gradeDaCaixaria(cx, L, A, 0, esp);
  const numCol = grade.xs.length - 1;
  reg.linhasExtras = reg.linhasExtras.map((l) => {
    if (l.eixo !== 'x') return l;
    return {
      ...l,
      modo: l.modo === 'proporcional' ? 'proporcional' : l.modo === 'fixo_inicio' ? 'fixo_fim' : 'fixo_inicio',
      valor: l.modo === 'proporcional' ? Math.round((1 - l.valor) * 1e6) / 1e6 : l.valor,
    };
  });
  const novas = reg.frentes.map((fr) => ({
    ...fr,
    area: {
      ...fr.area,
      c0: Math.max(0, numCol - 1 - fr.area.c1),
      c1: Math.max(0, numCol - 1 - fr.area.c0),
    },
    ...(fr.tipo === 'porta' && fr.abre !== undefined && fr.abre !== 'ambos'
      ? { abre: fr.abre === 'esquerda' ? ('direita' as const) : ('esquerda' as const) }
      : {}),
  }));
  reg.frentes = [];
  for (const fr of novas) {
    definirFrente(cx, fr, numCol, grade.zs.length - 1);
  }
}

/**
 * ESPELHAR MÓVEL (eixo X): inverte divisórias verticais, lados de porta/dobradiça, tamponamentos esquerdo/direito,
 * recorte/avanços do tampo e regiões da fachada horizontalmente. Um passo de desfazer via `executar`.
 */
export function espelharCaixariaEmX(f: Familia): string | null {
  const cx = garantirCaixaria(f);
  espelharVaoX(cx.raiz);
  if (cx.tamponamentos) {
    const { esquerda, direita, ...resto } = cx.tamponamentos;
    cx.tamponamentos = {
      ...resto,
      ...(direita !== undefined ? { esquerda: direita } : {}),
      ...(esquerda !== undefined ? { direita: esquerda } : {}),
    };
  }
  if (cx.tampo) {
    const { avancoEsq, avancoDir, recorte, ...resto } = cx.tampo;
    cx.tampo = {
      ...resto,
      avancoEsq: avancoDir,
      avancoDir: avancoEsq,
      ...(recorte ? { recorte: { ...recorte, ...(recorte.dx !== undefined ? { dx: -recorte.dx } : {}) } } : {}),
    };
  }
  espelharFachadaX(cx, f);
  sincronizarCaixaria(f);
  return null;
}

function contemVao(vao: Vao, alvoId: string): boolean {
  if (vao.id === alvoId) return true;
  return (vao.filhos ?? []).some((x) => x && contemVao(x, alvoId));
}

function renumerarSubarvore(
  vao: Vao,
  ehRaizCopia: boolean,
  idDestino: string,
  contV: { n: number },
  contI: { n: number },
): Vao {
  const id = ehRaizCopia ? idDestino : `v${contV.n++}`;
  const copia: Vao = { id };
  if (vao.preenchimento && vao.preenchimento.tipo !== 'nenhum') copia.preenchimento = clonarSeguro(vao.preenchimento);
  if (vao.divisao && vao.filhos) {
    copia.divisao = {
      eixo: vao.divisao.eixo,
      itens: vao.divisao.itens.map((it) => ({ ...it, id: `i${contI.n++}` })),
    };
    copia.filhos = vao.filhos.map((filho) => renumerarSubarvore(filho, false, idDestino, contV, contI));
  }
  return copia;
}

function maxIdsDaArvore(raiz: Vao): { maxV: number; maxI: number } {
  let maxV = 0;
  let maxI = 0;
  const visitar = (v: Vao): void => {
    const mv = /^v(\d+)$/.exec(v.id);
    if (mv) maxV = Math.max(maxV, Number(mv[1]));
    if (v.divisao) {
      for (const it of v.divisao.itens) {
        const mi = /^i(\d+)$/.exec(it.id);
        if (mi) maxI = Math.max(maxI, Number(mi[1]));
      }
    }
    for (const f of v.filhos ?? []) if (f) visitar(f);
  };
  visitar(raiz);
  return { maxV, maxI };
}

/**
 * COPIAR ESPAÇO: clona preenchimento e subdivisões do espaço `origemId` para `destinoId` com ids frescos.
 * Recusa se algum espaço não existir ou se `destinoId` estiver dentro de `origemId`.
 */
export function copiarConteudoEspaco(f: Familia, origemId: string, destinoId: string): string | null {
  if (origemId === destinoId) return 'escolha outro espaço de destino';
  const cx = garantirCaixaria(f);
  const orig = encontrarVao(cx.raiz, origemId);
  const dest = encontrarVao(cx.raiz, destinoId);
  if (orig === null || dest === null) return 'espaço não existe';
  if (contemVao(orig.vao, destinoId)) return 'o destino não pode estar dentro da origem';

  const usados = maxIdsDaArvore(cx.raiz);
  const contV = { n: usados.maxV + 1 };
  const contI = { n: usados.maxI + 1 };
  const clone = renumerarSubarvore(orig.vao, true, destinoId, contV, contI);
  dest.vao.divisao = clone.divisao;
  dest.vao.filhos = clone.filhos;
  dest.vao.preenchimento = clone.preenchimento;
  if (dest.vao.divisao === undefined) delete dest.vao.divisao;
  if (dest.vao.filhos === undefined) delete dest.vao.filhos;
  if (dest.vao.preenchimento === undefined) delete dest.vao.preenchimento;

  sincronizarCaixaria(f);
  return null;
}

/**
 * REPETIR MÓDULO ANINHADO: duplica `aninhadoId` ao lado no eixo X (`quantidade` novas cópias separadas por `passoMm`).
 */
export function repetirModuloAninhado(
  f: Familia,
  aninhadoId: string,
  quantidade: number,
  passoMm: number,
): string | null {
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 20) return 'quantidade entre 1 e 20';
  if (!Number.isFinite(passoMm) || passoMm === 0) return 'passo inválido';
  const lista = f.aninhados ?? [];
  const base = lista.find((a) => a.id === aninhadoId);
  if (base === undefined) return 'módulo aninhado não existe';

  const usados = new Set(lista.map((a) => a.id));
  const novos: Aninhado[] = [];
  for (let k = 1; k <= quantidade; k++) {
    let idx = lista.length + k;
    let id = `${base.id}_${idx}`;
    while (usados.has(id)) {
      idx++;
      id = `${base.id}_${idx}`;
    }
    usados.add(id);
    const copia: Aninhado = clonarSeguro(base);
    copia.id = id;
    copia.nome = `${base.nome} ${k + 1}`;
    const dx = k * passoMm;
    copia.origem = [`(${base.origem[0]}) + ${dx}`, base.origem[1], base.origem[2]];
    novos.push(copia);
  }
  f.aninhados = [...lista, ...novos];
  return null;
}
