import type { ArmaduraPapel } from '@hestia/model';
import { resumoVazio } from './resumo.ts';
import type { CaixaVista, ModoVista, OpcoesProjecaoArmadura, PlanoDeVista, ResultadoProjecaoArmaduras } from './tipos.ts';

// Cache da projeção por elemento + plano: mover/editar um elemento reprojeta só aquele grupo; os demais reutilizam
// as primitivas já calculadas. A chave por elemento é o próprio objeto do elemento (fraco) e a entrada guarda a
// referência da primeira barra gerada, invalidando sozinha se as regras/cotas mudarem a geometria.
export interface EntradaProjecaoElemento {
  barraRef: unknown;
  quantidade: number;
  resultado: ResultadoProjecaoArmaduras;
}
const CACHE_PROJECAO_ELEMENTO = new WeakMap<object, Map<string, EntradaProjecaoElemento>>();
const MAX_PLANOS_POR_ELEMENTO = 8;

export function lerEntradaProjecao(chaveElemento: object, chave: string): EntradaProjecaoElemento | undefined {
  return CACHE_PROJECAO_ELEMENTO.get(chaveElemento)?.get(chave);
}

export function guardarEntradaProjecao(chaveElemento: object, chave: string, entrada: EntradaProjecaoElemento): void {
  let mapa = CACHE_PROJECAO_ELEMENTO.get(chaveElemento);
  if (!mapa) {
    mapa = new Map();
    CACHE_PROJECAO_ELEMENTO.set(chaveElemento, mapa);
  }
  if (mapa.size >= MAX_PLANOS_POR_ELEMENTO) {
    const primeira = mapa.keys().next().value;
    if (primeira !== undefined) mapa.delete(primeira);
  }
  mapa.set(chave, entrada);
}

export function chaveProjecao(plano: PlanoDeVista, opts: OpcoesProjecaoArmadura): string {
  const o = plano.origem;
  const d = plano.direcao;
  const n = plano.normal;
  const j = plano.janela;
  return [
    o[0], o[1], o[2], d[0], d[1], d[2], n[0], n[1], n[2],
    j.uMin, j.uMax, j.vMin, j.vMax,
    plano.modo ?? '',
    plano.profundidadeMax ?? 'inf',
    opts.mostrarOcultas === true ? '1' : '0',
    opts.eps ?? '',
  ].join('|');
}

export function mesclarProjecoes(
  resultados: readonly ResultadoProjecaoArmaduras[],
  caixa: CaixaVista,
  modo: ModoVista,
  avisosColeta: readonly string[],
  truncadoColeta: boolean,
): ResultadoProjecaoArmaduras {
  const out: ResultadoProjecaoArmaduras = {
    primitivas: [],
    dots: [],
    linhas: [],
    caixa: { ...caixa },
    modo,
    resumo: resumoVazio(),
    avisos: [...avisosColeta],
    truncado: truncadoColeta,
  };
  const r = out.resumo;
  for (const item of resultados) {
    out.primitivas.push(...item.primitivas);
    out.dots.push(...item.dots);
    out.linhas.push(...item.linhas);
    if (item.avisos.length > 0) out.avisos.push(...item.avisos);
    out.truncado = out.truncado || item.truncado;
    const x = item.resumo;
    r.barrasProcessadas += x.barrasProcessadas;
    r.barrasComPrimitiva += x.barrasComPrimitiva;
    r.barrasVisiveis += x.barrasVisiveis;
    r.barrasOcultas += x.barrasOcultas;
    r.pesoVisivelKg += x.pesoVisivelKg;
    r.pesoOcultoKg += x.pesoOcultoKg;
    r.pesoTotalKg += x.pesoTotalKg;
    r.primitivas += x.primitivas;
    r.dots += x.dots;
    r.linhas += x.linhas;
    r.primitivasVisiveis += x.primitivasVisiveis;
    r.primitivasOcultas += x.primitivasOcultas;
    for (const [papel, dados] of Object.entries(x.porPapel)) {
      if (!dados) continue;
      const alvo = (r.porPapel[papel as ArmaduraPapel] ??= {
        barrasVisiveis: 0,
        barrasOcultas: 0,
        pesoVisivelKg: 0,
        pesoOcultoKg: 0,
      });
      alvo.barrasVisiveis += dados.barrasVisiveis;
      alvo.barrasOcultas += dados.barrasOcultas;
      alvo.pesoVisivelKg += dados.pesoVisivelKg;
      alvo.pesoOcultoKg += dados.pesoOcultoKg;
    }
  }
  return out;
}
