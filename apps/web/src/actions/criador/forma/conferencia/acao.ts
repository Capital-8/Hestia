/** Ação `criador.confrontar`: a lista de defeitos do móvel, medida contra as fotos abertas e contra a geometria. */

import { ActionError, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import { definicaoMaterialUnico } from '@hestia/model';
import type { Familia } from '@hestia/model';
import { objeto, texto, textos, type JsonObject } from '../../../content/common.ts';
import { lerFamilia } from '../../apoio.ts';
import { solidosDe } from '../../geometria.ts';
import type { V3 } from '../linear.ts';
import { lerCurva, lerReferencia } from '../sessao.ts';
import type { Achada } from './camera.ts';
import { conferirFoto, type EntradaFoto } from './foto.ts';
import { conferirGeometria } from './geometria.ts';
import type { CorpoVisto, Defeito } from './tipos.ts';

export function corposVistos(f: Familia, cores: (id: string) => { cor?: string; categoria?: string } | undefined = definicaoMaterialUnico): CorpoVisto[] {
  return solidosDe(f).solidos.map((s) => {
    const corpo = f.corpos?.find((c) => c.id === s.id);
    const p: V3[] = [];
    for (let i = 0; i < s.posicoes.length; i += 3) p.push([s.posicoes[i]! * 1000, s.posicoes[i + 1]! * 1000, s.posicoes[i + 2]! * 1000]);
    const t: [number, number, number][] = [];
    for (let i = 0; i < s.indices.length; i += 3) t.push([s.indices[i]!, s.indices[i + 1]!, s.indices[i + 2]!]);
    const mat = s.material ? cores(s.material) : undefined;
    const forma = corpo?.forma as { tipo?: string; perfil?: { diametro?: string }; caminho?: { pontos: string[][]; fechado?: boolean } } | undefined;
    const pontos = forma?.caminho?.pontos.map((q) => q.map(Number) as V3);
    // Os pontos do caminho são relativos à origem do corpo; com giro, o friso fica só como malha.
    const origem = (corpo?.quadro?.origem ?? ['0', '0', '0']).map(Number);
    const reto = !corpo?.quadro?.rotacao && origem.every(Number.isFinite);
    const friso = forma?.tipo === 'varredura' && reto && pontos && pontos.every((q) => q.every(Number.isFinite)) && Number(forma.perfil?.diametro) <= 40;
    return {
      id: s.id,
      // Os vértices são os do conjunto inteiro: fica só o que este corpo usa.
      malha: compactar(p, t),
      material: s.material,
      ...(mat?.cor ? { cor: [1, 3, 5].map((i) => parseInt(mat.cor!.slice(i, i + 2), 16)) as [number, number, number] } : {}),
      vidro: mat?.categoria === 'glass',
      forma: forma?.tipo ?? 'peca',
      ...(friso ? { friso: { pontos: pontos.map((q) => q.map((v, d) => v + origem[d]!) as V3), diametro: Number(forma.perfil!.diametro), fechado: forma.caminho!.fechado === true } } : {}),
    };
  });
}

function compactar(p: V3[], t: [number, number, number][]): CorpoVisto['malha'] {
  const novo = new Map<number, number>();
  const vertices: V3[] = [];
  const faces = t.map((f) =>
    f.map((v) => {
      let i = novo.get(v);
      if (i === undefined) novo.set(v, (i = vertices.push(p[v]!) - 1));
      return i;
    }) as [number, number, number],
  );
  return { p: vertices, t: faces };
}

export function entradaDe(bruto: JsonValue, i: number, corpos: readonly CorpoVisto[]): EntradaFoto {
  const o: JsonObject = objeto(bruto, `fotos[${i}]`);
  const ref = lerReferencia(texto(o.refId, `fotos[${i}].refId`));
  if (!ref.vista) throw new ActionError('invalid_params', `a referência "${ref.id}" não tem câmera: sem ela não há medida contra a foto`);
  const partes = (Array.isArray(o.partes) ? o.partes : []).map((p, k) => {
    const q = objeto(p, `fotos[${i}].partes[${k}]`);
    const curva = lerCurva(texto(q.curva, `partes[${k}].curva`));
    const nomes = Array.isArray(q.corpo) ? textos(q.corpo, 'corpo') : [texto(q.corpo, `partes[${k}].corpo`)];
    // O nome vale para o próprio corpo, seus espelhos e suas peças ("x" pega "x_m" e "x_moldura").
    return { nome: typeof q.nome === 'string' ? q.nome : curva.id, linha: curva.px, fechada: curva.fechada, soCor: q.soCor === true, firme: q.firme === true, corpos: corpos.filter((c) => nomes.some((n) => c.id === n || (n.endsWith('*') && c.id.startsWith(n.slice(0, -1))))) };
  });
  return {
    nome: ref.id,
    vista: ref.vista,
    ...(ref.camera ? { camera: ref.camera } : {}),
    raster: ref.raster,
    ...(typeof o.silhueta === 'string' ? { silhueta: lerCurva(o.silhueta).px } : {}),
    partes,
    ...(typeof o.imagemModelo === 'string' ? { modelo: lerReferencia(o.imagemModelo).raster } : {}),
  };
}

/** Ajuste de câmera já achado por foto e contorno: a volta seguinte parte dele. */
export const cameras = new Map<string, Achada>();

const MAXIMO = 5;

/** O mesmo defeito visto em duas fotos, ou nas duas peças de um par, conta uma vez, pelo pior. */
function juntar(defeitos: readonly Defeito[]): Defeito[] {
  const unicos = new Map<string, Defeito>();
  for (const d of defeitos) {
    const corpo = d.corpo?.replace(/_m(?=_|$| )/g, '') ?? '';
    const chave = d.tipo === 'contorno' ? d.tipo : `${d.tipo}|${corpo}`;
    const antes = unicos.get(chave);
    if (!antes) unicos.set(chave, d);
    else if (d.gravidade > antes.gravidade) unicos.set(chave, d);
  }
  return [...unicos.values()].sort((a, b) => b.gravidade - a.gravidade);
}

export function conferirComCache(corpos: readonly CorpoVisto[], f: EntradaFoto): ReturnType<typeof conferirFoto> {
  const chave = `${f.nome}|${JSON.stringify(f.silhueta ?? null)}|${JSON.stringify(f.camera ?? null)}`;
  const inicio = cameras.get(chave);
  const r = conferirFoto(corpos, { ...f, ...(inicio ? { inicio } : {}) });
  if (r.camera && !inicio) cameras.set(chave, r.camera);
  return r;
}

/** Erro do contorno contra uma foto. Sem câmera confiável não há medida. */
export interface ErroDaFoto {
  foto: string;
  cameraConfiavel: boolean;
  medioMm: number | null;
  maxMm: number | null;
}

/**
 * Erro por foto, para quem precisa decidir se a forma está aprovada sem depender de nota.
 * `fotos` tem o mesmo formato do parâmetro de `criador.confrontar`.
 */
export function errosDasFotos(f: Familia, fotos: readonly JsonValue[]): ErroDaFoto[] {
  const corpos = corposVistos(f);
  return fotos.map((bruto, i) => {
    const entrada = entradaDe(bruto, i, corpos);
    const m = corpos.length ? conferirComCache(corpos, entrada).medidas : {};
    const contorno = m.contorno as { medioMm: number; maxMm: number } | undefined;
    return { foto: entrada.nome, cameraConfiavel: m.cameraConfiavel === true, medioMm: contorno?.medioMm ?? null, maxMm: contorno?.maxMm ?? null };
  });
}

export interface Resultado {
  defeitos: Defeito[];
  /** Quantos ficaram para a próxima rodada. */
  outros: number;
  gravidadeTotal: number;
  medidas: unknown[];
  naoVerificado: string[];
}

export function confrontar(corpos: readonly CorpoVisto[], fotos: readonly EntradaFoto[], maximo = MAXIMO): Resultado {
  if (corpos.length === 0) {
    const d: Defeito = { tipo: 'peça que falta', gravidade: 1, onde: 'móvel inteiro', medida: 'nenhum corpo com volume', sugestao: 'a criação falhou ou nada foi gravado: leia o erro da última ação' };
    return { defeitos: [d], outros: 0, gravidadeTotal: 10, medidas: [], naoVerificado: ['tudo o mais'] };
  }
  const porFoto = fotos.map((f) => conferirComCache(corpos, f));
  const todos = porFoto.flatMap((r) => r.defeitos);
  // Fotos com exposições diferentes: uma pede mais claro e outra mais escuro no mesmo corpo. Nenhuma decide.
  const emDuvida = new Set(todos.filter((d) => d.maisClara === true && todos.some((o) => o.maisClara === false && o.corpo === d.corpo)).map((d) => d.corpo));
  const defeitos = juntar([...conferirGeometria(corpos), ...todos.filter((d) => d.maisClara === undefined || !emDuvida.has(d.corpo))]);
  const naoVerificado = [...new Set(porFoto.flatMap((r, i) => r.naoVerificado.map((n) => `${fotos[i]!.nome}: ${n}`)))];
  for (const id of emDuvida) naoVerificado.push(`cor de ${id}: as fotos discordam (mais clara numa, mais escura noutra)`);
  if (fotos.length === 0) naoVerificado.push('nada contra foto: abra uma com criador.referencia e trace a silhueta e as partes');
  else naoVerificado.push('o que nenhuma das fotos mostra');
  return {
    defeitos: defeitos.slice(0, maximo),
    outros: Math.max(0, defeitos.length - maximo),
    gravidadeTotal: Math.round(defeitos.reduce((s, d) => s + d.gravidade, 0) * 100) / 100,
    medidas: porFoto.map((r) => r.medidas),
    naoVerificado,
  };
}

export const conferenciaActions: readonly ActionDef[] = [
  {
    id: 'criador.confrontar',
    group: 'query',
    title: { pt: 'Conferir o móvel contra a foto', en: 'Check the piece against the photo' },
    description: {
      pt: 'Lista, por gravidade, os defeitos do móvel com medida, lugar e correção: bico, dente no eixo, base em ponta, friso solto ou cruzado, corpo flutuando e, com "fotos" [{refId, silhueta:"curva", partes:[{curva, corpo:"id" ou "prefixo*", nome, soCor: true para amostrar só a cor, firme: true em roda, pé ou quina para acertar a câmera}], imagemModelo:"ref da foto do modelo pela mesma câmera"}], contorno, peça que falta, tamanho e cor. Devolve os 5 mais graves ("todos": true devolve o resto); o que não dá para medir sai em "naoVerificado".',
      en: 'Lists defects (measured, ranked) from geometry and from reference photos with traced outlines.',
    },
    params: { type: 'object', properties: { familiaId: { type: 'string' }, fotos: { type: 'array', maxItems: 8 }, todos: { type: 'boolean' } }, required: ['familiaId'], additionalProperties: false },
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const corpos = corposVistos(f);
      const fotos = (Array.isArray(params.fotos) ? params.fotos : []).map((b, i) => entradaDe(b, i, corpos));
      return { result: confrontar(corpos, fotos, params.todos === true ? Infinity : undefined) as unknown as JsonValue };
    },
  },
];
