import { malhaDasPecas, malhaDosCorpos, recortarMalhaPorVazios, uvProjecaoCaixa, type Malha, type PecaResolvida, type ResolucaoFamilia } from '@hestia/engine';
import {
  CATALOGO_PADRAO,
  MAPA_ACABAMENTOS,
  deMaterialDoProjeto,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  paraSceneMaterial,
  type Catalogo,
  type FacePeca,
  type Familia,
  type Material,
} from '@hestia/model';
import type { SceneMaterial } from '@hestia/plugin-api';
import { montarMateriaisFamilia } from './familiaMateriais3d.ts';

/*
 * Extração pura do móvel para exportação: lê a MESMA malha resolvida do 3D (`res.pecas`, `res.corpos`), com as mesmas
 * regras do visualizador (`malhaDasPecas` + recorte por vazios, `malhaDosCorpos`, projeção de UV de caixa) e resolve o
 * material de cada peça/face na biblioteca única. O resultado fica em cache por resolução (o exportar não recalcula a
 * malha a cada abertura do diálogo nem por quadro).
 */

export interface GrupoMaterialExport {
  start: number;
  count: number;
  materialId: string;
}

export interface MaterialExportavel {
  id: string;
  nome: string;
  cor: string;
  gloss: number;
  opacity: number;
  /** `SceneMaterial` pronto para o exportador GLB (mesma aparência do editor/3D). */
  scene: SceneMaterial;
}

export interface ParteExportavel {
  id: string;
  nome: string;
  origem: 'peca' | 'corpo';
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  grupos: GrupoMaterialExport[];
}

export interface MovelExportavel {
  nome: string;
  familyId: string;
  partes: ParteExportavel[];
  materiais: MaterialExportavel[];
  pecasOmitidasPorCorpos: boolean;
  estofadosOmitidos: number;
}

export interface EntradaMalhaMovel {
  incluirEstofados: boolean;
  materiaisProjeto?: readonly Material[];
  catalogo?: Catalogo;
}

const CORES_PAPEL: Readonly<Record<string, string>> = {
  porta: '#e9d6b4',
  frente_gaveta: '#e9d6b4',
  tampo: '#8c6a4a',
  fundo: '#b9b2a6',
  rodape: '#c9a97a',
};
const COR_PADRAO = '#d8b98b';

function materialSintetico(id: string, nome: string, cor: string, gloss = 0.25, opacity = 1): Material {
  return { id, name: nome, color: cor, hatch: 'solid', gloss, opacity, cost: 0, unit: 'm2' };
}

function sceneDe(id: string, visual: Material): SceneMaterial {
  return paraSceneMaterial(id, deMaterialDoProjeto(visual));
}

interface ContextoMaterialMovel {
  porId: Readonly<Record<string, Material>>;
  cores: Readonly<Record<string, string>>;
  catalogo: Catalogo;
}

function materialPorId(id: string, ctx: ContextoMaterialMovel, fallbackCor: string, fallbackNome: string): MaterialExportavel {
  let visual: Material | undefined = ctx.porId[id];
  if (visual === undefined) visual = materialDoCatalogoUnico(id);
  if (visual === undefined) {
    const acab = MAPA_ACABAMENTOS[id];
    if (acab !== undefined) visual = materialDoAcabamento(acab);
  }
  if (visual === undefined) {
    const chapa = ctx.catalogo.chapas.find((c) => c.id === id);
    const fita = chapa === undefined ? ctx.catalogo.fitas.find((f) => f.id === id) : undefined;
    const cor = chapa?.cor ?? fita?.cor ?? ctx.cores[id] ?? fallbackCor;
    const nome = chapa?.nome ?? fita?.nome ?? id;
    visual = materialSintetico(id, nome, cor);
  }
  return {
    id,
    nome: visual.name || fallbackNome,
    cor: visual.color || fallbackCor,
    gloss: visual.gloss,
    opacity: visual.opacity,
    scene: sceneDe(id, visual),
  };
}

function materialPadrao(key: string, nome: string, cor: string, ctx: ContextoMaterialMovel): MaterialExportavel {
  const existente = ctx.porId[key];
  if (existente !== undefined) {
    return { id: key, nome: existente.name || nome, cor: existente.color || cor, gloss: existente.gloss, opacity: existente.opacity, scene: sceneDe(key, existente) };
  }
  const visual = materialSintetico(key, nome, cor);
  return { id: key, nome, cor, gloss: visual.gloss, opacity: visual.opacity, scene: sceneDe(key, visual) };
}

interface TriangulosDaMalha {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  faces: Array<FacePeca | undefined>;
  total: number;
}

/** Cópia da malha de uma peça/corpo (triângulos com `pecaDoTriangulo === indice`), com UV de caixa quando não há UV. */
function extrairTriangulos(m: Malha, indice: number): TriangulosDaMalha {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const faces: Array<FacePeca | undefined> = [];
  const temUvs = m.uvs !== undefined && m.uvs.length === (m.positions.length / 3) * 2;
  for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
    if (m.pecaDoTriangulo[t] !== indice) continue;
    const base = positions.length / 3;
    for (let v = 0; v < 3; v++) {
      const vi = m.indices[t * 3 + v]!;
      positions.push(m.positions[vi * 3]!, m.positions[vi * 3 + 1]!, m.positions[vi * 3 + 2]!);
      normals.push(m.normals[vi * 3]!, m.normals[vi * 3 + 1]!, m.normals[vi * 3 + 2]!);
      if (temUvs) uvs.push(m.uvs![vi * 2] ?? 0, m.uvs![vi * 2 + 1] ?? 0);
    }
    indices.push(base, base + 1, base + 2);
    faces.push(m.faceDoTriangulo?.[t]);
  }
  if (!temUvs && positions.length > 0) uvs.push(...uvProjecaoCaixa(positions, normals));
  return { positions, normals, uvs, indices, faces, total: indices.length / 3 };
}

interface ParteMontada {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  grupos: GrupoMaterialExport[];
}

function agruparTris(
  tris: TriangulosDaMalha,
  materialDoTriangulo: (face: FacePeca | undefined) => { id: string; material: MaterialExportavel },
  registro: (m: MaterialExportavel) => void,
): ParteMontada {
  const buckets = new Map<string, number[]>();
  for (let t = 0; t < tris.total; t++) {
    const escolhido = materialDoTriangulo(tris.faces[t]);
    registro(escolhido.material);
    let lista = buckets.get(escolhido.id);
    if (lista === undefined) {
      lista = [];
      buckets.set(escolhido.id, lista);
    }
    lista.push(tris.indices[t * 3]!, tris.indices[t * 3 + 1]!, tris.indices[t * 3 + 2]!);
  }
  const indices: number[] = [];
  const grupos: GrupoMaterialExport[] = [];
  for (const [materialId, lista] of buckets) {
    grupos.push({ start: indices.length, count: lista.length, materialId });
    for (const i of lista) indices.push(i);
  }
  return { positions: tris.positions, normals: tris.normals, uvs: tris.uvs, indices, grupos };
}

function corpoVisivelParaExportacao(corpo: { vistas: string[] | null; detalhe3d: string[] | null }): boolean {
  if (corpo.vistas !== null && !corpo.vistas.includes('3d')) return false;
  if (corpo.detalhe3d !== null && !corpo.detalhe3d.includes('fino')) return false;
  return true;
}

function montarMovel(familia: Familia, res: ResolucaoFamilia, entrada: EntradaMalhaMovel): MovelExportavel {
  const mapa = montarMateriaisFamilia(entrada.materiaisProjeto ?? []);
  const ctx: ContextoMaterialMovel = { porId: mapa.porId, cores: mapa.cores, catalogo: entrada.catalogo ?? CATALOGO_PADRAO };
  const estofadoIds = new Set((familia.corpos ?? []).filter((c) => c.estofado !== undefined).map((c) => c.id));
  const corposTodos = res.corpos ?? [];
  const corpos = entrada.incluirEstofados ? corposTodos : corposTodos.filter((c) => !estofadoIds.has(c.id));
  const estofadosOmitidos = corposTodos.length - corpos.length;
  const pecasOmitidasPorCorpos =
    familia.corposSubstituemPecas3d === true
    && corpos.some((c) => !c.vazio && corpoVisivelParaExportacao(c));

  const materiais = new Map<string, MaterialExportavel>();
  const registrar = (m: MaterialExportavel): void => {
    if (!materiais.has(m.id)) materiais.set(m.id, m);
  };
  const partes: ParteExportavel[] = [];

  if (!pecasOmitidasPorCorpos) {
    const bruta = malhaDasPecas(res.pecas);
    const solidas = corpos.some((c) => c.vazio) ? recortarMalhaPorVazios(bruta.solidas, corpos) : bruta.solidas;
    res.pecas.forEach((peca: PecaResolvida, indice) => {
      if (peca.vazio) return;
      const tris = extrairTriangulos(solidas, indice);
      if (tris.total === 0) return;
      const padrao = materialPadrao(`padrao_${peca.papel}`, peca.papel, CORES_PAPEL[peca.papel] ?? COR_PADRAO, ctx);
      const montada = agruparTris(
        tris,
        (face) => {
          const id = (face === undefined ? undefined : peca.faces?.[face]?.material) ?? peca.material;
          if (id === null || id === undefined || id === '') return { id: padrao.id, material: padrao };
          return { id, material: materialPorId(id, ctx, CORES_PAPEL[peca.papel] ?? COR_PADRAO, id) };
        },
        registrar,
      );
      partes.push({
        id: `${peca.id}:${peca.indice}`,
        nome: peca.nome,
        origem: 'peca',
        ...montada,
      });
    });
  }

  if (corpos.length > 0) {
    const malhas = malhaDosCorpos(corpos);
    corpos.forEach((corpo, indice) => {
      if (corpo.vazio || !corpoVisivelParaExportacao(corpo)) return;
      const tris = extrairTriangulos(malhas.solidas, indice);
      if (tris.total === 0) return;
      const id = corpo.material;
      const padrao = materialPadrao(`padrao_${corpo.papel}`, corpo.papel, COR_PADRAO, ctx);
      const escolhido = id === null || id === '' ? padrao : materialPorId(id, ctx, COR_PADRAO, id);
      const montada = agruparTris(tris, () => ({ id: escolhido.id, material: escolhido }), registrar);
      partes.push({
        id: `${corpo.id}:${corpo.indice}`,
        nome: corpo.nome,
        origem: 'corpo',
        ...montada,
      });
    });
  }

  return {
    nome: familia.nome,
    familyId: familia.id,
    partes,
    materiais: [...materiais.values()],
    pecasOmitidasPorCorpos,
    estofadosOmitidos,
  };
}

/** Cache por resolução: a malha resolvida só é extraída uma vez para cada estado do móvel/opções. */
let cacheMalha = new WeakMap<ResolucaoFamilia, Map<string, MovelExportavel>>();

function assinaturaDoCatalogo(catalogo: Catalogo | undefined): string {
  if (catalogo === undefined) return '';
  return catalogo.chapas.map((c) => `${c.id}=${c.nome}=${c.cor ?? ''}`).join(';') + '|' + catalogo.fitas.map((f) => `${f.id}=${f.nome}=${f.cor ?? ''}`).join(';');
}

export function obterMovelExportavel(familia: Familia, res: ResolucaoFamilia, entrada: EntradaMalhaMovel): MovelExportavel {
  const materiais = entrada.materiaisProjeto ?? [];
  const assinaturaMateriais = materiais.map((m) => `${m.id}=${m.name}=${m.color}=${m.gloss}=${m.opacity}`).join('|');
  const chave = `${familia.id}|${entrada.incluirEstofados ? 1 : 0}|${familia.corposSubstituemPecas3d === true ? 1 : 0}|${assinaturaMateriais}|${assinaturaDoCatalogo(entrada.catalogo)}`;
  let porChave = cacheMalha.get(res);
  if (porChave === undefined) {
    porChave = new Map();
    cacheMalha.set(res, porChave);
  }
  const guardado = porChave.get(chave);
  if (guardado !== undefined) return guardado;
  const montado = montarMovel(familia, res, entrada);
  porChave.set(chave, montado);
  return montado;
}

/** Limpa o cache de exportação (diagnóstico e testes; o WeakMap já libera com a resolução). */
export function limparCacheExportarMovel(): void {
  cacheMalha = new WeakMap();
}
