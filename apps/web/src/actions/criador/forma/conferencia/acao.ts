/** Ação `criador.confrontar`: a lista de defeitos do móvel, medida contra as fotos abertas e contra a geometria. */

import { ActionError, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import { definicaoMaterialUnico } from '@hestia/model';
import type { Familia } from '@hestia/model';
import { objeto, texto, textos, type JsonObject } from '../../../content/common.ts';
import { lerFamilia } from '../../apoio.ts';
import { solidosDe } from '../../geometria.ts';
import type { V3 } from '../linear.ts';
import { curvasDe, lerCurva, lerReferencia, referenciasAbertas } from '../sessao.ts';
import { cameraFotoAjustada, type Achada } from './camera.ts';
import { conferirFoto, type EntradaFoto } from './foto.ts';
import { conferirGeometria } from './geometria.ts';
import { caixaDe, type CorpoVisto, type Defeito } from './tipos.ts';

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

/** Cache curto do resultado completo de `conferirFoto` para o mesmo móvel + foto (evita recálculo em `criador.comparar`). */
const cacheConferencias = new Map<string, ReturnType<typeof conferirFoto>>();
const MAX_CACHE_CONFERENCIAS = 8;

function assinaturaCorpos(corpos: readonly CorpoVisto[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const c of corpos) {
    for (let i = 0; i < c.id.length; i++) {
      const ch = c.id.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
    }
    h1 = Math.imul(h1 ^ c.malha.p.length, 0x01000193);
    h2 = Math.imul(h2 ^ c.malha.t.length, 0x85ebca6b);
    for (const v of c.malha.p) {
      h1 = Math.imul(h1 ^ Math.round(v[0]), 0x01000193);
      h2 = Math.imul(h2 ^ (Math.round(v[1]) * 31 + Math.round(v[2])), 0x85ebca6b);
    }
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}_${corpos.length}`;
}

export function limparCacheConferencias(): void {
  cacheConferencias.clear();
}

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
  const chaveCam = `${f.nome}|${JSON.stringify(f.silhueta ?? null)}|${JSON.stringify(f.camera ?? null)}`;
  if (cameras.size === 0 && cacheConferencias.size > 0) cacheConferencias.clear();
  const inicio = cameras.get(chaveCam);
  // A câmera pode ser acertada em conjunto e as partes remarcadas: as duas entram na chave para não devolver conta velha.
  const partes = JSON.stringify(f.partes.map((p) => ({ ...p, corpos: p.corpos.map((c) => c.id) })));
  const resto = `${partes}|${f.modelo ? 'm' : 'n'}|${assinaturaCorpos(corpos)}`;
  const chaveDe = (camera: Achada | undefined): string => `${chaveCam}|${JSON.stringify(camera ?? null)}|${resto}`;
  const chaveResultado = chaveDe(inicio);
  const guardado = cacheConferencias.get(chaveResultado);
  if (guardado) {
    cacheConferencias.delete(chaveResultado);
    cacheConferencias.set(chaveResultado, guardado);
    return guardado;
  }
  const r = conferirFoto(corpos, { ...f, ...(inicio ? { inicio } : {}) });
  if (r.camera && !inicio) cameras.set(chaveCam, r.camera);
  if (cacheConferencias.size >= MAX_CACHE_CONFERENCIAS) {
    const antigo = cacheConferencias.keys().next().value;
    if (antigo !== undefined) cacheConferencias.delete(antigo);
  }
  // Guarda já com a câmera achada, que é a que a próxima volta vai procurar.
  cacheConferencias.set(chaveDe(cameras.get(chaveCam)), r);
  return r;
}

/** Erro do contorno contra uma foto. Sem câmera confiável não há medida. */
export interface ErroDaFoto {
  foto: string;
  cameraConfiavel: boolean;
  medioMm: number | null;
  maxMm: number | null;
}

/** Maior dimensão da caixa envolvente dos corpos em mm. */
export function tamanhoMaiorDimensaoMm(corpos: readonly CorpoVisto[]): number {
  const pontos = corpos.flatMap((c) => {
    if (c.malha.p.length === 0) return [];
    const { min, max } = caixaDe(c.malha.p);
    return [min, max];
  });
  if (pontos.length === 0) return 0;
  const { min, max } = caixaDe(pontos);
  return Math.round(Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]));
}

function escolherCurvaSilhueta(refId: string): { id: string; px: [number, number][] } | undefined {
  const fechadas = curvasDe(refId).filter((c) => c.fechada && c.px.length >= 3);
  if (fechadas.length === 0) return undefined;
  const preferida = fechadas.find((c) => /^(silhueta|fora|contorno)/i.test(c.id));
  if (preferida) return { id: preferida.id, px: preferida.px };
  let melhor = fechadas[0]!;
  let melhorArea = -1;
  for (const c of fechadas) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of c.px) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    const area = (x1 - x0) * (y1 - y0);
    if (area > melhorArea) [melhor, melhorArea] = [c, area];
  }
  return { id: melhor.id, px: melhor.px };
}

/** Lista as referências abertas na sessão, separando as que têm câmera calibrada das sem câmera. */
export function fotosDaSessao(): {
  entradas: EntradaFoto[];
  semCamera: { foto: string; motivo: string }[];
  specs: { refId: string; silhueta?: string }[];
} {
  const entradas: EntradaFoto[] = [];
  const semCamera: { foto: string; motivo: string }[] = [];
  const specs: { refId: string; silhueta?: string }[] = [];
  for (const ref of referenciasAbertas()) {
    if (!ref.vista) {
      semCamera.push({ foto: ref.id, motivo: 'referência aberta sem câmera calibrada' });
      continue;
    }
    const sil = escolherCurvaSilhueta(ref.id);
    entradas.push({
      nome: ref.id,
      vista: ref.vista,
      ...(ref.camera ? { camera: ref.camera } : {}),
      raster: ref.raster,
      ...(sil ? { silhueta: sil.px } : {}),
      partes: [],
    });
    specs.push({ refId: ref.id, ...(sil ? { silhueta: sil.id } : {}) });
  }
  return { entradas, semCamera, specs };
}

function extrairErroFoto(nome: string, m: Record<string, unknown>): {
  erroFoto: ErroDaFoto;
  tamanhoFotoMm: number | null;
  motivoCamera?: string;
} {
  const contorno = m.contorno as { medioMm: number; maxMm: number; tamanhoMm?: number } | undefined;
  const cameraConfiavel = m.cameraConfiavel === true;
  const motivoCamera = typeof m.motivoCamera === 'string' ? m.motivoCamera : undefined;
  return {
    erroFoto: {
      foto: nome,
      cameraConfiavel,
      medioMm: contorno?.medioMm ?? null,
      maxMm: contorno?.maxMm ?? null,
    },
    tamanhoFotoMm: typeof contorno?.tamanhoMm === 'number' && contorno.tamanhoMm > 0 ? contorno.tamanhoMm : null,
    ...(motivoCamera ? { motivoCamera } : {}),
  };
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
    return extrairErroFoto(entrada.nome, m).erroFoto;
  });
}

/**
 * Reaproveita a câmera ajustada e o erro de contorno da conferência única (`conferirComCache` + cache `cameras`)
 * para que `criador.comparar` não refaça contas de câmera nem de contorno.
 */
export function cameraAjustadaDaReferencia(
  f: Familia,
  refId: string,
  silhuetaId?: string,
): {
  erroFoto: ErroDaFoto;
  tamanhoFotoMm: number | null;
  motivoCamera?: string;
  cameraAjustada?: { olho: V3; alvo: V3; fov: number };
  silhuetaPx?: [number, number][];
} {
  const ref = lerReferencia(refId);
  if (!ref.vista) {
    return {
      erroFoto: { foto: ref.id, cameraConfiavel: false, medioMm: null, maxMm: null },
      tamanhoFotoMm: null,
      motivoCamera: 'referência aberta sem câmera calibrada',
    };
  }
  const sil = silhuetaId ? { id: silhuetaId, px: lerCurva(silhuetaId).px } : escolherCurvaSilhueta(ref.id);
  const corpos = corposVistos(f);
  const entrada: EntradaFoto = {
    nome: ref.id,
    vista: ref.vista,
    ...(ref.camera ? { camera: ref.camera } : {}),
    raster: ref.raster,
    ...(sil ? { silhueta: sil.px } : {}),
    partes: [],
  };
  if (corpos.length === 0) {
    return {
      erroFoto: { foto: ref.id, cameraConfiavel: false, medioMm: null, maxMm: null },
      tamanhoFotoMm: null,
      motivoCamera: 'móvel sem corpos com volume',
      ...(sil ? { silhuetaPx: sil.px } : {}),
    };
  }
  const conf = conferirComCache(corpos, entrada);
  const extraido = extrairErroFoto(ref.id, conf.medidas);
  let cameraAjustada: { olho: V3; alvo: V3; fov: number } | undefined;
  if (ref.camera) {
    const todos = caixaDe(corpos.flatMap((c) => {
      const { min, max } = caixaDe(c.malha.p);
      return [min, max];
    }));
    const centro: V3 = [0, 1, 2].map((d) => (todos.min[d]! + todos.max[d]!) / 2) as V3;
    const cam = conf.camera ? cameraFotoAjustada(ref.camera, centro, conf.camera.ajuste) : ref.camera;
    cameraAjustada = { olho: cam.olho, alvo: cam.alvo, fov: cam.fov };
  }
  return {
    ...extraido,
    ...(cameraAjustada ? { cameraAjustada } : {}),
    ...(sil ? { silhuetaPx: sil.px } : {}),
  };
}

export interface Resultado {
  defeitos: Defeito[];
  /** Quantos ficaram para a próxima rodada. */
  outros: number;
  gravidadeTotal: number;
  medidas: unknown[];
  naoVerificado: string[];
  errosFotos: ErroDaFoto[];
  tamanhosFotoMm: Record<string, number>;
  motivosCamera: Record<string, string>;
  tamanhoMm: number;
}

export function confrontar(corpos: readonly CorpoVisto[], fotos: readonly EntradaFoto[], maximo = MAXIMO): Resultado {
  if (corpos.length === 0) {
    const d: Defeito = { tipo: 'peça que falta', gravidade: 1, onde: 'móvel inteiro', medida: 'nenhum corpo com volume', sugestao: 'a criação falhou ou nada foi gravado: leia o erro da última ação' };
    return { defeitos: [d], outros: 0, gravidadeTotal: 10, medidas: [], naoVerificado: ['tudo o mais'], errosFotos: [], tamanhosFotoMm: {}, motivosCamera: {}, tamanhoMm: 0 };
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
  const errosFotos: ErroDaFoto[] = [];
  const tamanhosFotoMm: Record<string, number> = {};
  const motivosCamera: Record<string, string> = {};
  porFoto.forEach((r, i) => {
    const ex = extrairErroFoto(fotos[i]!.nome, r.medidas);
    errosFotos.push(ex.erroFoto);
    if (ex.tamanhoFotoMm !== null) tamanhosFotoMm[ex.erroFoto.foto] = ex.tamanhoFotoMm;
    if (ex.motivoCamera) motivosCamera[ex.erroFoto.foto] = ex.motivoCamera;
  });
  return {
    defeitos: defeitos.slice(0, maximo),
    outros: Math.max(0, defeitos.length - maximo),
    gravidadeTotal: Math.round(defeitos.reduce((s, d) => s + d.gravidade, 0) * 100) / 100,
    medidas: porFoto.map((r) => r.medidas),
    naoVerificado,
    errosFotos,
    tamanhosFotoMm,
    motivosCamera,
    tamanhoMm: tamanhoMaiorDimensaoMm(corpos),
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
    params: { type: 'object', properties: { familiaId: { type: 'string' }, fotos: { type: 'array', maxItems: 8 }, todos: { type: 'boolean' }, usarAbertas: { type: 'boolean' } }, required: ['familiaId'], additionalProperties: false },
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const corpos = corposVistos(f);
      const usarAbertas = (!Array.isArray(params.fotos) || params.fotos.length === 0) && params.usarAbertas === true;
      if (usarAbertas) {
        const sessao = fotosDaSessao();
        const res = confrontar(corpos, sessao.entradas, params.todos === true ? Infinity : undefined);
        const errosFotos = [
          ...res.errosFotos,
          ...sessao.semCamera.map((s): ErroDaFoto => ({ foto: s.foto, cameraConfiavel: false, medioMm: null, maxMm: null })),
        ];
        const motivosCamera = { ...res.motivosCamera };
        for (const s of sessao.semCamera) motivosCamera[s.foto] = s.motivo;
        const refPrincipal = sessao.specs[0];
        return {
          result: {
            ...res,
            errosFotos,
            motivosCamera,
            ...(refPrincipal ? { refPrincipal } : {}),
          } as unknown as JsonValue,
        };
      }
      const fotos = (Array.isArray(params.fotos) ? params.fotos : []).map((b, i) => entradaDe(b, i, corpos));
      return { result: confrontar(corpos, fotos, params.todos === true ? Infinity : undefined) as unknown as JsonValue };
    },
  },
];
