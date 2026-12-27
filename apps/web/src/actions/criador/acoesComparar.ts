/** Ação `criador.comparar`: compara o móvel com uma referência (lado a lado, contorno na lateral e medidas em mm/%). */

import {
  ActionError,
  base64ParaBytes,
  validarAssinaturaImagem,
  type ActionDef,
  type ActionResult,
  type JsonValue,
  type ParamSchema,
} from '@hestia/action-api';
import { lerProjeto, textoOpcional } from '../content/common.ts';
import { lerFamilia } from './apoio.ts';
import {
  VISTAS_COMPARACAO,
  compararMedidas,
  estimarCameraDaVista,
  type CameraComparacao,
  type EntradaCameraComparacao,
  type PosicaoChavePedido,
  type VistaComparacao,
} from './comparacao.ts';
import { montarComparacaoImagem } from './comparacaoImagem.ts';
import { cameraAjustadaDaReferencia } from './forma/conferencia/acao.ts';
import { lerReferencia } from './forma/sessao.ts';
import { solidosDe } from './geometria.ts';

const ID: ParamSchema = { type: 'string', minLength: 1, maxLength: 64 };

function lerFichaMm(valor: unknown): Record<string, number> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

function lerPosicoes(valor: unknown): PosicaoChavePedido[] {
  if (!Array.isArray(valor)) return [];
  const out: PosicaoChavePedido[] = [];
  for (const item of valor) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.nome !== 'string' || typeof o.parteId !== 'string') continue;
    const eixo = o.eixo === 'x' || o.eixo === 'y' || o.eixo === 'z' ? o.eixo : null;
    const ref = o.referencia === 'min' || o.referencia === 'max' || o.referencia === 'centro' || o.referencia === 'tamanho' ? o.referencia : null;
    const fichaMm = typeof o.fichaMm === 'number' && Number.isFinite(o.fichaMm) ? o.fichaMm : null;
    if (!eixo || !ref || fichaMm === null) continue;
    out.push({
      nome: o.nome,
      parteId: o.parteId,
      eixo,
      referencia: ref,
      fichaMm,
      ...(typeof o.outraParteId === 'string' && o.outraParteId ? { outraParteId: o.outraParteId } : {}),
    });
  }
  return out;
}

function lerVec3(valor: unknown): readonly [number, number, number] | undefined {
  if (!Array.isArray(valor) || valor.length !== 3) return undefined;
  const [x, y, z] = valor;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return undefined;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return undefined;
  return [x, y, z];
}

function lerContorno(valor: unknown): readonly (readonly [number, number])[] | undefined {
  if (!Array.isArray(valor) || valor.length < 3) return undefined;
  const pts: [number, number][] = [];
  for (const item of valor) {
    if (!Array.isArray(item) || item.length !== 2) continue;
    const [x, y] = item;
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) {
      pts.push([x, y]);
    }
  }
  return pts.length >= 3 ? pts : undefined;
}

function lerCameraOpcional(valor: unknown): EntradaCameraComparacao | undefined {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return undefined;
  const o = valor as Record<string, unknown>;
  const out: {
    olho?: readonly [number, number, number];
    alvo?: readonly [number, number, number];
    azimute?: number;
    elevacao?: number;
    fov?: number;
    distanciaMm?: number;
  } = {};
  const olho = lerVec3(o.olho);
  const alvo = lerVec3(o.alvo);
  if (olho && alvo) {
    out.olho = olho;
    out.alvo = alvo;
  }
  if (typeof o.azimute === 'number' && Number.isFinite(o.azimute)) out.azimute = o.azimute;
  if (typeof o.elevacao === 'number' && Number.isFinite(o.elevacao)) out.elevacao = o.elevacao;
  if (typeof o.fov === 'number' && Number.isFinite(o.fov) && o.fov >= 10 && o.fov <= 120) out.fov = o.fov;
  if (typeof o.distanciaMm === 'number' && Number.isFinite(o.distanciaMm) && o.distanciaMm > 0) out.distanciaMm = o.distanciaMm;
  return Object.keys(out).length > 0 ? out : undefined;
}

export const compararActions: readonly ActionDef[] = [
  {
    id: 'criador.comparar',
    group: 'query',
    title: { pt: 'Comparar móvel com referência', en: 'Compare furniture with reference' },
    description: {
      pt: 'Gera imagem única lado a lado (e contorno sobreposto na vista lateral) na mesma câmera, além das diferenças em mm e % contra a ficha técnica.',
      en: 'Generates a single side-by-side comparison image (plus contour overlay in side view) and mm/% diffs against specs.',
    },
    params: {
      type: 'object',
      properties: {
        familiaId: ID,
        refId: { type: 'string' },
        silhueta: { type: 'string' },
        vista: { type: 'string', enum: [...VISTAS_COMPARACAO] },
        camera: { type: 'object' },
        referenciaBase64: { type: 'string' },
        contornoReferencia: { type: 'array' },
        fichaMm: { type: 'object' },
        posicoesChave: { type: 'array' },
        largura: { type: 'number', minimum: 120, maximum: 1024 },
        altura: { type: 'number', minimum: 90, maximum: 768 },
      },
      required: ['familiaId'],
      additionalProperties: false,
    },
    headless: true,
    mutates: false,
    async run(ctx, params): Promise<ActionResult> {
      const familia = lerFamilia(ctx, params.familiaId);
      const vistaRaw = textoOpcional(params.vista, 'vista') ?? 'perspectiva';
      if (!(VISTAS_COMPARACAO as readonly string[]).includes(vistaRaw)) {
        throw new ActionError('invalid_params', `vista inválida: use ${VISTAS_COMPARACAO.join(', ')}`);
      }
      const vista = vistaRaw as VistaComparacao;
      const fichaMm = lerFichaMm(params.fichaMm);
      const posicoesPedido = lerPosicoes(params.posicoesChave);
      const { solidos } = solidosDe(familia);
      const medidas = compararMedidas(familia, fichaMm, posicoesPedido, solidos);

      let referenciaBytes: Uint8Array | undefined;
      let referenciaMime: 'image/png' | 'image/jpeg' | 'image/webp' | undefined;
      let refRaster: { largura: number; altura: number; rgb: Uint8ClampedArray } | undefined;
      let camera: CameraComparacao;
      let contornoReferencia = lerContorno(params.contornoReferencia);
      let contornoPreCalculado: { medido: boolean; cameraConfiavel: boolean; medioMm: number | null; maxMm: number | null; motivo?: string } | undefined;
      const refId = textoOpcional(params.refId, 'refId');
      const silhuetaId = textoOpcional(params.silhueta, 'silhueta');

      if (refId) {
        const ref = lerReferencia(refId);
        refRaster = ref.raster;
        const daConf = cameraAjustadaDaReferencia(familia, refId, silhuetaId);
        if (daConf.silhuetaPx && !contornoReferencia) contornoReferencia = daConf.silhuetaPx;
        camera = daConf.cameraAjustada
          ? estimarCameraDaVista(vista, medidas.caixaModelo, {
              olho: daConf.cameraAjustada.olho,
              alvo: daConf.cameraAjustada.alvo,
              fov: daConf.cameraAjustada.fov,
            })
          : estimarCameraDaVista(vista, medidas.caixaModelo, lerCameraOpcional(params.camera));
        contornoPreCalculado = {
          medido: daConf.erroFoto.cameraConfiavel,
          cameraConfiavel: daConf.erroFoto.cameraConfiavel,
          medioMm: daConf.erroFoto.medioMm,
          maxMm: daConf.erroFoto.maxMm,
          ...(daConf.motivoCamera ? { motivo: daConf.motivoCamera } : {}),
        };
      } else {
        if (typeof params.referenciaBase64 === 'string' && params.referenciaBase64.trim()) {
          const dec = base64ParaBytes(params.referenciaBase64);
          if (!dec) throw new ActionError('invalid_params', 'referenciaBase64 inválido');
          const val = validarAssinaturaImagem(dec, undefined, 10 * 1024 * 1024);
          if (!val.ok) throw new ActionError('invalid_params', val.motivo);
          referenciaBytes = dec;
          referenciaMime = val.mime;
        }
        camera = estimarCameraDaVista(vista, medidas.caixaModelo, lerCameraOpcional(params.camera));
      }
      const posicaoAproximada = refId ? !contornoPreCalculado?.cameraConfiavel : camera.posicaoAproximada === true;
      const larguraPainel = typeof params.largura === 'number' ? Math.max(120, Math.min(1024, Math.floor(params.largura))) : 360;
      const alturaPainel = typeof params.altura === 'number' ? Math.max(90, Math.min(768, Math.floor(params.altura))) : 240;

      const img = await montarComparacaoImagem({
        familia,
        solidos,
        vista,
        camera,
        larguraPainel,
        alturaPainel,
        ...(referenciaBytes ? { referenciaBytes } : {}),
        ...(referenciaMime ? { referenciaMime } : {}),
        ...(refRaster ? { referenciaRaster: refRaster } : {}),
        ...(contornoReferencia ? { contornoReferencia } : {}),
        ...(contornoPreCalculado ? { omitirMedicaoContorno: true } : {}),
        medidas: [...medidas.gerais, ...medidas.posicoesChave],
        materiais: Object.values(lerProjeto(ctx).materials ?? {}),
      });

      const contornoSaida = contornoPreCalculado ?? {
        ...img.contorno,
        cameraConfiavel: camera.posicaoAproximada === false,
      };

      return {
        result: JSON.parse(JSON.stringify({
          familiaId: familia.id,
          vista,
          camera,
          posicaoAproximada,
          ...(posicaoAproximada ? { avisoCamera: contornoPreCalculado?.motivo ?? 'posição aproximada (câmera não informada)' } : {}),
          medidas: medidas.gerais,
          posicoesChave: medidas.posicoesChave,
          todasDentro1Pct: medidas.todasDentro1Pct,
          contorno: contornoSaida,
          width: img.width,
          height: img.height,
          imagemBase64: img.imagemBase64,
        })) as JsonValue,
      };
    },
  },
];
