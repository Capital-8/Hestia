import type { Catalogo, Familia, Lang, Material } from '@hestia/model';
import { meshHashOf } from '@hestia/model';
import type { ResolucaoFamilia } from '@hestia/engine';
import { IDENTITY_MATRIX, type SceneEntity, type SceneMesh, type SceneMaterial, type SceneTexture } from '@hestia/plugin-api';
import { exportarCenaParaGlb, type ResumoGlb } from '../../render/blender/exportarGlb.ts';
import { exportarMovelIfc as exportarMovelIfcIo, nomeArquivoIfcMovel, type IfcMovelGeo } from '@hestia/io';
import { obterMovelExportavel, type MovelExportavel } from './exportarMovelMalha.ts';
import { escreverObjMtl } from './exportarMovelObj.ts';

export { limparCacheExportarMovel, obterMovelExportavel, type MaterialExportavel, type MovelExportavel } from './exportarMovelMalha.ts';
export { escreverObjMtl, type ResultadoObjMovel } from './exportarMovelObj.ts';

/*
 * Exportação do móvel do editor (etapa E): GLB pelo exportador glTF existente (`render/blender`), OBJ + MTL com um
 * grupo por peça e IFC4 pelo escritor do projeto (`@hestia/io`), sempre sobre a MESMA malha resolvida do 3D.
 * GLB e IFC saem em metros (GLB com o eixo Y para cima, convertido pelo exportador glTF); o OBJ usa a unidade pedida.
 */

export type FormatoMovelExport = 'glb' | 'obj' | 'ifc';
export type UnidadeMovelExport = 'm' | 'mm';

export interface OpcoesExportarMovel {
  formato: FormatoMovelExport;
  nome: string;
  /** Multiplicador de escala (1 = tamanho real); precisa ser finito e > 0. */
  escala: number;
  unidade: UnidadeMovelExport;
  incluirEstofados: boolean;
  materiaisProjeto?: readonly Material[];
  catalogo?: Catalogo;
  lang?: Lang;
  timestamp?: string;
}

export interface OpcoesNormalizadas {
  formato: FormatoMovelExport;
  nome: string;
  escala: number;
  unidade: UnidadeMovelExport;
  incluirEstofados: boolean;
  lang: Lang;
  timestamp: string;
}

export interface ResultadoGlbMovel {
  bytes: Uint8Array;
  resumo: ResumoGlb;
  nomeArquivo: string;
  cena: { projectName: string; entities: SceneEntity[]; materials: SceneMaterial[]; textures: SceneTexture[] };
}

export interface ResultadoIfcMovel {
  texto: string;
  nomeArquivo: string;
}

export interface ArquivoExportado {
  nome: string;
  conteudo: string | Uint8Array;
  mime: string;
}

export interface ResultadoExportarMovel {
  formato: FormatoMovelExport;
  nome: string;
  arquivos: ArquivoExportado[];
  partes: number;
  materiais: number;
  estofadosOmitidos: number;
}

function normalizar(familia: Familia, opcoes: Partial<OpcoesExportarMovel> | undefined): OpcoesNormalizadas {
  const nome = (opcoes?.nome ?? familia.nome ?? '').trim() || familia.nome || 'Movel';
  const bruto = opcoes?.escala;
  const escala = typeof bruto === 'number' && Number.isFinite(bruto) && bruto > 0 ? bruto : 1;
  const formato: FormatoMovelExport =
    opcoes?.formato === 'obj' || opcoes?.formato === 'ifc' || opcoes?.formato === 'glb' ? opcoes.formato : 'glb';
  const unidade: UnidadeMovelExport = opcoes?.unidade === 'mm' ? 'mm' : 'm';
  return {
    formato,
    nome,
    escala,
    unidade,
    incluirEstofados: opcoes?.incluirEstofados !== false,
    lang: opcoes?.lang ?? 'pt',
    timestamp: opcoes?.timestamp ?? '1970-01-01T00:00:00',
  };
}

function montarMovel(familia: Familia, res: ResolucaoFamilia, opcoes: Partial<OpcoesExportarMovel>): { movel: MovelExportavel; opts: OpcoesNormalizadas } {
  const opts = normalizar(familia, opcoes);
  const movel = obterMovelExportavel(familia, res, {
    incluirEstofados: opts.incluirEstofados,
    ...(opcoes.materiaisProjeto !== undefined ? { materiaisProjeto: opcoes.materiaisProjeto } : {}),
    ...(opcoes.catalogo !== undefined ? { catalogo: opcoes.catalogo } : {}),
  });
  return { movel, opts };
}

function baseDoArquivo(nome: string): string {
  return nome.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\.(glb|obj|mtl|ifc)$/i, '') || 'movel';
}

function escalarPosicoes(positions: readonly number[], fator: number): number[] {
  const out = new Array<number>(positions.length);
  for (let i = 0; i < positions.length; i++) out[i] = positions[i]! * fator;
  return out;
}

function meshDaParte(parte: MovelExportavel['partes'][number], escala: number): SceneMesh {
  const positions = escalarPosicoes(parte.positions, escala);
  const groups = parte.grupos.map((g) => ({ start: g.start, count: g.count, materialId: g.materialId }));
  const uvs = parte.uvs.length === (parte.positions.length / 3) * 2 ? parte.uvs : undefined;
  return {
    vertexCount: positions.length / 3,
    indexCount: parte.indices.length,
    positions,
    normals: parte.normals,
    ...(uvs !== undefined ? { uvs } : {}),
    indices: parte.indices,
    groups,
    hash: meshHashOf({ positions, indices: parte.indices, groups, ...(uvs !== undefined ? { uvs } : {}) }),
  };
}

/** GLB do móvel em metros e Y para cima, com um nó por peça (nome = nome da peça) e materiais da biblioteca. */
export function exportarMovelGlb(familia: Familia, res: ResolucaoFamilia, opcoes: Partial<OpcoesExportarMovel> = {}): ResultadoGlbMovel {
  const { movel, opts } = montarMovel(familia, res, opcoes);
  const entities: SceneEntity[] = movel.partes.map((parte) => ({
    id: `${parte.origem}:${parte.id}`,
    kind: `movel_${parte.origem}`,
    name: parte.nome || parte.id,
    transform: [...IDENTITY_MATRIX],
    mesh: meshDaParte(parte, opts.escala),
    visible: true,
  }));
  const materials: SceneMaterial[] = movel.materiais.map((m) => m.scene);
  const cena = {
    projectName: opts.nome,
    entities,
    materials,
    textures: [] as SceneTexture[],
  };
  const resultado = exportarCenaParaGlb(cena);
  return { bytes: resultado.bytes, resumo: resultado.resumo, nomeArquivo: `${baseDoArquivo(opts.nome)}.glb`, cena };
}

/** OBJ + MTL do móvel: um `o`/`g` por peça e `usemtl` por material; o MTL acompanha o nome do OBJ. */
export function exportarMovelObj(
  familia: Familia,
  res: ResolucaoFamilia,
  opcoes: Partial<OpcoesExportarMovel> = {},
): { obj: string; mtl: string; nomeArquivoObj: string; nomeArquivoMtl: string } {
  const { movel, opts } = montarMovel(familia, res, opcoes);
  return escreverObjMtl(movel, { escala: opts.escala, unidade: opts.unidade, nomeArquivo: baseDoArquivo(opts.nome) });
}

function movelParaIfc(movel: MovelExportavel, opts: OpcoesNormalizadas): IfcMovelGeo {
  return {
    id: movel.familyId || 'movel',
    nome: opts.nome,
    familyId: movel.familyId,
    partes: movel.partes.map((parte) => ({
      id: parte.id,
      nome: parte.nome || parte.id,
      positions: escalarPosicoes(parte.positions, opts.escala),
      indices: parte.indices,
      grupos: parte.grupos.map((g) => ({ start: g.start, count: g.count, materialId: g.materialId })),
    })),
    materiais: movel.materiais.map((m) => ({
      id: m.id,
      nome: m.nome,
      cor: m.cor,
      gloss: m.gloss,
      opacity: m.opacity,
    })),
  };
}

/** IFC4 do móvel: produto pai `IFCFURNITURE` com as peças como partes e material por peça. */
export function exportarMovelIfc(familia: Familia, res: ResolucaoFamilia, opcoes: Partial<OpcoesExportarMovel> = {}): ResultadoIfcMovel {
  const { movel, opts } = montarMovel(familia, res, opcoes);
  const dados = movelParaIfc(movel, opts);
  const texto = exportarMovelIfcIo(dados, { timestamp: opts.timestamp, lang: opts.lang });
  return { texto, nomeArquivo: nomeArquivoIfcMovel(opts.nome) };
}

/** Exporta no formato escolhido e devolve os arquivos prontos para entrega local (nenhuma chamada de rede). */
export function exportarMovel(familia: Familia, res: ResolucaoFamilia, opcoes: Partial<OpcoesExportarMovel> = {}): ResultadoExportarMovel {
  const { movel, opts } = montarMovel(familia, res, opcoes);
  const base = { formato: opts.formato, nome: opts.nome, partes: movel.partes.length, materiais: movel.materiais.length, estofadosOmitidos: movel.estofadosOmitidos };
  if (opts.formato === 'obj') {
    const obj = exportarMovelObj(familia, res, { ...opcoes, formato: 'obj' });
    return {
      ...base,
      arquivos: [
        { nome: obj.nomeArquivoObj, conteudo: obj.obj, mime: 'text/plain;charset=utf-8' },
        { nome: obj.nomeArquivoMtl, conteudo: obj.mtl, mime: 'text/plain;charset=utf-8' },
      ],
    };
  }
  if (opts.formato === 'ifc') {
    const ifc = exportarMovelIfc(familia, res, { ...opcoes, formato: 'ifc' });
    return { ...base, arquivos: [{ nome: ifc.nomeArquivo, conteudo: ifc.texto, mime: 'application/x-step' }] };
  }
  const glb = exportarMovelGlb(familia, res, { ...opcoes, formato: 'glb' });
  return { ...base, arquivos: [{ nome: glb.nomeArquivo, conteudo: glb.bytes, mime: 'model/gltf-binary' }] };
}

/** Unidades do seletor do diálogo de exportação. */
export const UNIDADES_EXPORTACAO: readonly UnidadeMovelExport[] = ['m', 'mm'];
