/** Ação `criador.ajustar`: roda o ajuste automático contra as fotos e grava no móvel o que melhorou. */

import type { ActionDef, ActionResult, JsonValue } from '@hestia/action-api';
import type { Familia } from '@hestia/model';
import { textos } from '../../../content/common.ts';
import { gravar, lerFamilia } from '../../apoio.ts';
import type { V3 } from '../linear.ts';
import { formaDeMalha } from '../montagem.ts';
import { conferirComCache, corposVistos, entradaDe } from './acao.ts';
import { ajustar } from './ajuste.ts';
import type { CorpoVisto } from './tipos.ts';

type Corpo = NonNullable<Familia['corpos']>[number];

const mm = (v: number): number => Math.round(v * 10) / 10;

/** Soma um deslocamento a uma medida da família, que pode ser uma expressão ("L/2"). */
function somar(texto: string, d: number): string {
  if (mm(d) === 0) return texto;
  const n = Number(texto);
  if (Number.isFinite(n)) return String(mm(n + d));
  return `(${texto}) ${d < 0 ? '-' : '+'} ${Math.abs(mm(d))}`;
}

/** Os sólidos repetem vértice por normal: a malha gravada precisa deles juntos para sombrear liso. */
function soldar(m: CorpoVisto['malha']): CorpoVisto['malha'] {
  const indice = new Map<string, number>();
  const p: V3[] = [];
  const novo = m.p.map((v) => {
    const k = v.map(mm).join();
    let i = indice.get(k);
    if (i === undefined) indice.set(k, (i = p.push(v) - 1));
    return i;
  });
  const t = m.t.map((f) => f.map((i) => novo[i]!) as [number, number, number]).filter(([a, b, c]) => a !== b && b !== c && a !== c);
  return { p, t };
}

/** Leva para o corpo da família o que o ajuste mudou no sólido dele. */
function aplicarNoCorpo(c: Corpo, antes: CorpoVisto, depois: CorpoVisto): boolean {
  const passo = (i: number): V3 => [0, 1, 2].map((d) => depois.malha.p[i]![d]! - antes.malha.p[i]![d]!) as V3;
  if (!depois.malha.p.some((_, i) => Math.hypot(...passo(i)) > 0.5)) return false;
  const origem = c.quadro?.origem ?? ['0', '0', '0'];
  if (c.forma.tipo === 'malha') {
    const r = formaDeMalha(soldar(depois.malha));
    c.forma = r.forma as Corpo['forma'];
    c.quadro = { origem: (r.origem ?? [0, 0, 0]).map((v) => String(mm(v))) as [string, string, string] };
    delete c.deformar;
  } else if (antes.friso && depois.friso && c.forma.tipo === 'varredura') {
    const de = antes.friso.pontos;
    c.forma.caminho.pontos = c.forma.caminho.pontos.map((q, i) => q.map((v, d) => somar(v, depois.friso!.pontos[i]![d]! - de[i]![d]!)) as typeof q);
  } else {
    const d = passo(0);
    c.quadro = { ...c.quadro, origem: origem.map((v, k) => somar(v, d[k]!)) as [string, string, string] };
  }
  return true;
}

export const ajusteActions: readonly ActionDef[] = [
  {
    id: 'criador.ajustar',
    group: 'content',
    title: { pt: 'Ajustar o móvel às fotos', en: 'Fit the piece to the photos' },
    description: {
      pt: 'Sem rodada da IA, move pontos de controle do móvel até o contorno e as partes caírem sobre o traçado das fotos (mesmo "fotos" de criador.confrontar). As medidas de fora não mudam, nenhuma foto piora e, se nada melhorar, o móvel fica como está. "fixos": ids que não saem do lugar; "limiteMm": quanto um ponto pode andar; "aplicar": false só mede. Devolve o erro por foto antes e depois (mm), as fotos não usadas e o que não conseguiu.',
      en: 'Automatically moves control points so that the outline and parts match the traced photos. Never makes a view worse.',
    },
    params: {
      type: 'object',
      properties: { familiaId: { type: 'string' }, fotos: { type: 'array', minItems: 1, maxItems: 8 }, fixos: { type: 'array' }, limiteMm: { type: 'number', minimum: 1 }, aplicar: { type: 'boolean' } },
      required: ['familiaId', 'fotos'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    async run(ctx, params): Promise<ActionResult> {
      const f = lerFamilia(ctx, params.familiaId);
      const corpos = corposVistos(f);
      const brutas = params.fotos as JsonValue[];
      // A câmera é a mesma da conferência: não é procurada de novo, e o resultado se repete.
      const entradas = brutas.map((b, i) => {
        const e = entradaDe(b, i, corpos);
        const achada = e.silhueta ? conferirComCache(corpos, e).camera : undefined;
        return achada ? { ...e, inicio: achada } : e;
      });
      const porId = new Map((f.corpos ?? []).map((c) => [c.id, c]));
      // Cópia viva (espelho, matriz, repetição) não tem corpo próprio onde gravar a mudança.
      const presos = corpos.filter((c) => {
        const corpo = porId.get(c.id);
        return !corpo || corpo.espelho || corpo.matriz || corpo.repetir;
      });
      const r = await ajustar(corpos, entradas, {
        fixos: [...presos.map((c) => c.id), ...(params.fixos ? textos(params.fixos, 'fixos') : [])],
        ...(typeof params.limiteMm === 'number' ? { limiteMm: params.limiteMm } : {}),
      });
      let mudados = 0;
      r.corpos.forEach((depois, i) => {
        const corpo = porId.get(depois.id);
        if (corpo && depois !== corpos[i] && aplicarNoCorpo(corpo, corpos[i]!, depois)) mudados++;
      });
      const result = {
        antes: r.antes,
        depois: r.depois,
        naoUsadas: r.naoUsadas,
        naoConseguiu: r.naoConseguiu,
        corposMudados: mudados,
        passos: r.passos,
        ms: r.ms,
      };
      if (params.aplicar === false || mudados === 0) return { result: result as unknown as JsonValue };
      return gravar(f, result);
    },
  },
];
