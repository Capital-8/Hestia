/** Ações do decalque: abrir a referência (câmera ou escala), traçar as linhas e ver o traçado sobre a imagem. */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { numero, numeroOpcional, objeto, texto, textoOpcional, type JsonObject } from '../../content/common.ts';
import { ajustarCamera, type Marca } from './camera.ts';
import { decalcar, type PedidoLinha } from './decalque.ts';
import { anel, copiar, CORES, cruz, grade, linha, type Rotulo } from './desenho.ts';
import type { V2, V3 } from './linear.ts';
import { codificar, curvasDe, guardarCurva, guardarReferencia, lerImagem, lerReferencia, type Plano, type Referencia } from './sessao.ts';
import { VISTAS_ORTO, vistaDaCamera, vistaOrto, type VistaOrto } from './vista.ts';

const ID: ParamSchema = { type: 'string', minLength: 1, maxLength: 64 };
const r1 = (v: number): number => Math.round(v * 10) / 10;

function numeros(valor: JsonValue | undefined, campo: string, minimo: number): number[] {
  if (!Array.isArray(valor) || valor.length < minimo || !valor.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new ActionError('invalid_params', `"${campo}" deve ter ${minimo} números`);
  }
  return valor as number[];
}

function marcas(valor: JsonValue | undefined, campo: string): Marca[] {
  if (!Array.isArray(valor)) throw new ActionError('invalid_params', `"${campo}" deve ser uma lista de {px:[u,v], mm:[x,y,z]}`);
  return valor.map((bruto, i) => {
    const o = objeto(bruto, `${campo}[${i}]`);
    return {
      px: numeros(o.px, `${campo}[${i}].px`, 2).slice(0, 2) as V2,
      mm: numeros(o.mm, `${campo}[${i}].mm`, 3).slice(0, 3) as V3,
      ...(typeof o.nome === 'string' ? { nome: o.nome } : {}),
    };
  });
}

/** Ajusta a câmera e recusa ajuste ruim, apontando o ponto que mais atrapalha. */
function calibrarFoto(ref: Referencia, pontos: Marca[]): Record<string, unknown> {
  if (pontos.length < 6 || pontos.length > 24) throw new ActionError('invalid_params', `marque de 6 a 24 pontos (vieram ${pontos.length}), bem espalhados e em profundidades diferentes`);
  const { largura, altura } = ref.raster;
  const a = ajustarCamera(pontos, largura, altura);
  const limite = largura * 0.02;
  const nome = (i: number): string => pontos[i]!.nome ?? `ponto ${i}`;
  const piores = a.errosPx.map((e, i) => ({ i, e })).sort((x, y) => y.e - x.e).slice(0, 3);
  if (a.erroMedioPx > limite) {
    const semUm = pontos.length > 6 ? piores.map(({ i }) => ({ i, e: ajustarCamera(pontos.filter((_, k) => k !== i), largura, altura).erroMedioPx })).sort((x, y) => x.e - y.e)[0] : undefined;
    throw new ActionError(
      'invalid_params',
      `ajuste recusado: erro médio ${r1(a.erroMedioPx)} px (limite ${r1(limite)}). Piores: ${piores.map((p) => `${nome(p.i)} ${r1(p.e)} px`).join(', ')}.${semUm ? ` Sem "${nome(semUm.i)}" o erro cairia para ${r1(semUm.e)} px: confira o pixel e os mm dele.` : ''} Confira também se a foto não foi recortada.`,
    );
  }
  ref.vista = vistaDaCamera(a.camera, largura, altura);
  ref.camera = a.camera;
  return {
    camera: { olho: a.camera.olho.map((v) => Math.round(v * 1000) / 1000), alvo: a.camera.alvo.map((v) => Math.round(v * 1000) / 1000), fov: r1(a.camera.fov), giro: r1(a.camera.giro) },
    erroMedioPx: r1(a.erroMedioPx),
    piores: piores.map((p) => ({ ponto: nome(p.i), erroPx: r1(p.e) })),
    ...(a.erroMedioPx > largura * 0.008 ? { aviso: 'ajuste aceito, mas fraco: corrija os piores pontos antes de traçar detalhes' } : {}),
  };
}

function calibrarDesenho(ref: Referencia, valor: JsonValue): Record<string, unknown> {
  const o = objeto(valor, 'orto');
  if (!VISTAS_ORTO.includes(o.vista as VistaOrto)) throw new ActionError('invalid_params', `"orto.vista" deve ser uma de: ${VISTAS_ORTO.join(', ')}`);
  const m = marcas(o.pontos, 'orto.pontos');
  if (m.length !== 2) throw new ActionError('invalid_params', '"orto.pontos" precisa de exatamente 2 pontos {px, mm} afastados');
  try {
    const v = vistaOrto(o.vista as VistaOrto, [m[0]!, m[1]!], ref.raster.largura, ref.raster.altura);
    ref.vista = v;
    return { mmPorPx: Math.round((1 / v.pxPorMm) * 1000) / 1000, giroDaFolha: r1(v.giro) };
  } catch (e) {
    throw new ActionError('invalid_params', (e as Error).message);
  }
}

/** Foto com tudo que foi traçado; anéis = pontos marcados pela IA, cruzes = onde a câmera os recoloca. */
export async function verTracado(ref: Referencia, marcados: Marca[] = [], comGrade = false): Promise<{ imagem: Awaited<ReturnType<typeof codificar>>; legenda: Record<string, string> }> {
  const r = copiar(ref.raster);
  const rotulos: Rotulo[] = [];
  const legenda: Record<string, string> = {};
  if (comGrade) grade(r, rotulos);
  curvasDe(ref.id).forEach((c, i) => {
    const cor = CORES[i % CORES.length]!;
    linha(r, c.px, cor.rgb, 2.5, c.fechada);
    legenda[c.id] = cor.nome;
    rotulos.push({ texto: c.id, em: c.px[Math.floor(c.px.length / 3)]!, cor: cor.rgb });
  });
  for (const m of marcados) {
    anel(r, m.px, [255, 225, 0]);
    const q = ref.vista?.projetar(m.mm);
    if (q) cruz(r, q, [0, 225, 235]);
  }
  return { imagem: await codificar(r, rotulos), legenda };
}

function planoDe(valor: JsonValue | undefined, campo: string): Plano | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, campo);
  if (o.eixo !== 'x' && o.eixo !== 'y' && o.eixo !== 'z') throw new ActionError('invalid_params', `"${campo}.eixo" deve ser "x", "y" ou "z"`);
  return { eixo: o.eixo, valor: numero(o.valor, `${campo}.valor`) };
}

function pedidoDe(valor: JsonValue, i: number): PedidoLinha {
  const o: JsonObject = objeto(valor, `linhas[${i}]`);
  if (!Array.isArray(o.pontos) || o.pontos.length < 2 || o.pontos.length > 64) throw new ActionError('invalid_params', `"linhas[${i}].pontos" precisa de 2 a 64 pontos [u, v]`);
  const plano = planoDe(o.plano, `linhas[${i}].plano`);
  const faixa = numeroOpcional(o.faixa, `linhas[${i}].faixa`);
  const maxPontos = numeroOpcional(o.maxPontos, `linhas[${i}].maxPontos`);
  return {
    id: texto(o.id, `linhas[${i}].id`),
    pontos: o.pontos.map((p, k) => numeros(p, `linhas[${i}].pontos[${k}]`, 2)),
    ...(plano ? { plano } : {}),
    fechada: o.fechada === true,
    livre: o.livre === true,
    ...(faixa === undefined ? {} : { faixa: Math.max(2, Math.min(60, faixa)) }),
    ...(maxPontos === undefined ? {} : { maxPontos: Math.max(4, Math.min(60, maxPontos)) }),
  };
}

export const referenciaActions: readonly ActionDef[] = [
  {
    id: 'criador.referencia',
    group: 'query',
    title: { pt: 'Abrir foto ou desenho de referência', en: 'Open a reference photo or drawing' },
    description: {
      pt: 'Abre uma referência ("caminho" do arquivo no MCP, ou "anexo" da conversa) só na memória, sem gravar no projeto. FOTO: "pontos" [{px:[u,v], mm:[x,y,z], nome}] (6 a 12, espalhados em profundidade) recupera a câmera; ajuste ruim é recusado. DESENHO ortogonal: "orto" {vista, pontos:[{px,mm},{px,mm}]}. Chame de novo sem a imagem para corrigir pontos. "mostrar": true devolve a imagem com os pontos; "grade": true devolve a imagem com linhas de coordenadas em pixels (olhe-a ANTES de marcar pontos ou partes).',
      en: 'Opens a reference photo (camera recovered from "pontos") or orthographic drawing ("orto"). Kept in memory only.',
    },
    params: {
      type: 'object',
      properties: { refId: ID, dados: { type: 'string' }, caminho: { type: 'string' }, anexo: { type: 'string' }, pontos: { type: 'array' }, orto: { type: 'object' }, mostrar: { type: 'boolean' }, grade: { type: 'boolean' } },
      required: ['refId'],
      additionalProperties: false,
    },
    headless: true,
    mutates: false,
    async run(_ctx, params): Promise<ActionResult> {
      const id = texto(params.refId, 'refId');
      const dados = textoOpcional(params.dados, 'dados');
      const anexo = textoOpcional(params.anexo, 'anexo');
      if (params.caminho !== undefined && dados === undefined) throw new ActionError('invalid_params', '"caminho" só funciona pelo MCP; na conversa use "anexo"');
      const ref: Referencia = dados === undefined && anexo === undefined ? lerReferencia(id) : { id, raster: await lerImagem(dados, anexo) };
      const pontos = params.pontos === undefined ? undefined : marcas(params.pontos, 'pontos');
      const calibre = pontos ? calibrarFoto(ref, pontos) : params.orto === undefined ? {} : calibrarDesenho(ref, params.orto);
      guardarReferencia(ref);
      const saida: Record<string, unknown> = { refId: id, imagem: [ref.raster.largura, ref.raster.altura], ...calibre };
      if (params.mostrar === true || params.grade === true) Object.assign(saida, (await verTracado(ref, pontos ?? [], params.grade === true)).imagem);
      return { result: saida as JsonValue };
    },
  },
  {
    id: 'criador.tracar',
    group: 'query',
    title: { pt: 'Traçar linhas sobre a referência', en: 'Trace lines over the reference' },
    description: {
      pt: 'Marque poucos pontos grosseiros em px ao longo de cada linha (8 a 20; 1 no terceiro número = quina) e o programa prende o traçado na borda. "linhas": [{id, pontos, plano:{eixo:"x"|"y"|"z", valor:mm}, fechada, faixa (px), livre}]. Devolve a curva limpa em mm no plano (x→[y,z], y→[x,z], z→[x,y]) e o "apoio" (quanto caiu sobre borda). Use a curva pelo nome: forma {tipo:"contorno"|"barra", curva:"id"} ou em criador.contornos. "mostrar": true devolve o traçado sobre a imagem: confira.',
      en: 'Traces lines from a few rough pixel points, snapping to edges; returns clean curves in mm on the given plane.',
    },
    params: { type: 'object', properties: { refId: ID, linhas: { type: 'array', minItems: 1, maxItems: 24 }, mostrar: { type: 'boolean' } }, required: ['refId', 'linhas'], additionalProperties: false },
    headless: true,
    mutates: false,
    async run(_ctx, params): Promise<ActionResult> {
      const ref = lerReferencia(texto(params.refId, 'refId'));
      const pedidos = (params.linhas as JsonValue[]).map(pedidoDe);
      const curvas = pedidos.map((p) => decalcar(ref, p));
      curvas.forEach(guardarCurva);
      const linhas = curvas.map((c) => ({
        id: c.id,
        apoio: Math.round(c.apoio * 100) / 100,
        ...(c.apoio < 0.6 && !pedidos.find((p) => p.id === c.id)!.livre ? { aviso: 'pouca borda: confira com "mostrar" ou marque mais pontos' } : {}),
        ...(c.controle && c.mm
          ? {
              pontos: c.controle.map((k) => [...k.p.map(r1), ...(k.quina ? [1] : [])]),
              min: [0, 1, 2].map((d) => r1(Math.min(...c.mm!.map((q) => q[d]!)))),
              max: [0, 1, 2].map((d) => r1(Math.max(...c.mm!.map((q) => q[d]!)))),
            }
          : { semPlano: 'curva guardada só em pixels (serve a criador.ajustar e criador.recorte)' }),
      }));
      const saida: Record<string, unknown> = { linhas };
      if (params.mostrar === true) {
        const v = await verTracado(ref);
        Object.assign(saida, v.imagem, { legenda: v.legenda });
      }
      return { result: saida as JsonValue };
    },
  },
];
