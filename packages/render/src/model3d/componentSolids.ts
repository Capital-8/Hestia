import { malhaDoComponente, malhaDosCorpos, resolverComponente, type Malha, type ResolucaoFamilia } from '@hestia/engine';
import {
  ACABAMENTOS_MOVEIS,
  categoriaDoElemento,
  familiaDoComponente,
  idComMapeamento,
  idComVeio,
  isComponent,
  normalizarMapeamentoPeca,
  levelElevation,
  type Component,
  MAPA_ACABAMENTOS,
  MATERIAIS_INSTALACOES,
  matrizDoComponente,
  materialDaInstalacao,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  resolverMaterialVisualCorpo,
  resolverMaterialVisualPeca,
  type FacePeca,
  type Id,
  type Material,
  type Project,
} from '@hestia/model';
import { corpoVisivel3d, malhaDoCorpoNoMundo } from '../familia/corposVisual.ts';
import { pecaVisivel } from '../familia/logica.ts';
import { batchOf, ofElement, type SolidBatch } from './solids.ts';

/*
 * Componentes (móveis) na vista 3D do projeto (ADR 0049). FICHA E8-render: implementar as funções abaixo e integrá-las à cena e à planta.
 * Testes em `componentSolids.test.ts`. Modelo a seguir: `genericSolids.ts` (mesmo formato de `SolidBatch`, mesmo picking por elemento).
 */

/**
 * Ids dos materiais de tela dos componentes (5 bases por papel + catálogo de acabamentos de marcenaria/pedra/metal/vidro/
 * tecido + instalações). 0.2.9: todos vêm do catálogo ÚNICO, com a mesma textura/escala/veio/rugosidade do editor e do
 * render.
 */
export const MATERIAIS_DE_COMPONENTE: Readonly<Record<Id, Material>> = {
  ...Object.fromEntries(ACABAMENTOS_MOVEIS.map((a) => [a.id, materialDoAcabamento(a)])),
  ...Object.fromEntries(MATERIAIS_INSTALACOES.map((m) => [m.id, materialDaInstalacao(m)])),
  ...Object.fromEntries(
    (['comp_corpo', 'comp_porta', 'comp_tampo', 'comp_fundo', 'comp_rodape'] as const).map((id) => [id, materialDoCatalogoUnico(id)!]),
  ),
};

/** Material do corpo no projeto (fichas K1 e K2): material do projeto, id do catálogo, apelido `mat_*` ou cinza neutro; nunca mais a madeira fixa. */
const materialDoCorpo = (p: Project, material: string | null): Id => resolverMaterialVisualCorpo(material, p.materials, (id) => MAPA_ACABAMENTOS[id] !== undefined);

/** Malha local dos corpos sólidos por resolução (família, tipo e valores): `res` muda quando algum deles muda, então o cache se invalida sozinho. */
const MALHA_LOCAL_CORPOS = new WeakMap<ResolucaoFamilia, Malha>();

/** Malha dos corpos da instância no mundo (`matrizDoComponente` + elevação do nível), ou `null` sem corpos sólidos. */
function malhaDeCorposNoMundo(p: Project, c: Component, res: ResolucaoFamilia): Malha | null {
  const corpos = res.corpos ?? [];
  if (corpos.length === 0) return null;
  let local = MALHA_LOCAL_CORPOS.get(res);
  if (!local) {
    local = malhaDosCorpos(corpos).solidas;
    MALHA_LOCAL_CORPOS.set(res, local);
  }
  return malhaDoCorpoNoMundo(local, matrizDoComponente(c), levelElevation(p, c.levelId));
}

/**
 * Sólidos dos componentes do nível `levelId`, em lotes por categoria e material (`SolidBatch`). A categoria vem de
 * `categoriaDoElemento` (adendos 1 e 2 do ADR 0060): arquitetura/estrutura = `component`, hidrossanitário =
 * `plumbingFixture`, elétrico = `electricalFixture`, HVAC = `mechanicalEquipment`; assim "Ocultar categoria" atinge só os
 * componentes daquela disciplina. Para cada elemento `component` do nível: `malhaDoComponente(p, c)` de `@hestia/engine`
 * (só `solidas`; peças vazias não aparecem no projeto) e, para cada peça, `resolverMaterialVisualPeca(c, peca.papel,
 * peca.material ?? undefined)` resolve o acabamento visual (overrides da instância `acabCorpo`/`acabPorta`/`acabTampo`,
 * material especial ou padrão por papel). Os triângulos de cada elemento ficam numa faixa de `indices` registrada com o id
 * do elemento (como `ofElement` faz em `genericSolids.ts`), para o picking e o realce funcionarem. Lotes ordenados por
 * categoria e material; sem componente, `[]`. Componentes de família ausente ou sem peça não geram nada. Elementos ocultos
 * NÃO são tratados aqui (a cena já filtra).
 */
export function buildComponentSolids(p: Project, levelId: Id): SolidBatch[] {
  const batches = new Map<string, SolidBatch>();
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || c.levelId !== levelId) continue;
    const cat = categoriaDoElemento(c, p);
    if (!cat) continue;
    const res = resolverComponente(p, c);
    const contribuicao = contribuicaoDoComponente(p, c, res, cat);
    for (const grupo of contribuicao.grupos) {
      const batch = batchOf(batches, grupo.materialId, cat);
      ofElement(batch, c.id, () => {
        for (const trecho of grupo.trechos) acrescentarTrecho(batch, trecho);
      });
    }
  }
  return [...batches.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([, b]) => b)
    .filter((b) => b.indices.length > 0);
}

/** Trechos consecutivos de triângulos de um material com a mesma situação de UV, já expandidos (vértices próprios por triângulo). */
interface TrechoDeTriangulos {
  temUv: boolean;
  positions: number[];
  normals: number[];
  /** Só quando `temUv`. */
  uvs: number[];
}

interface ContribuicaoDoComponente {
  grupos: Array<{ materialId: Id; trechos: TrechoDeTriangulos[] }>;
}

/**
 * O que o componente `c` põe nos lotes, por material, já expandido em triângulos. Depende só do elemento (identidade), da
 * resolução da família, da cota do nível, dos materiais e das famílias do projeto: com tudo igual (editar uma parede, mover
 * outro móvel) o resultado é o de antes e não se refaz a malha de milhares de triângulos do móvel inteiro.
 */
const CONTRIBUICAO_POR_COMPONENTE = new WeakMap<
  Component,
  { res: ResolucaoFamilia; cota: number; materiais: Project['materials']; familias: unknown; disciplinas: unknown; cat: string; contribuicao: ContribuicaoDoComponente }
>();

function contribuicaoDoComponente(p: Project, c: Component, res: ResolucaoFamilia, cat: string): ContribuicaoDoComponente {
  const cota = levelElevation(p, c.levelId);
  const guardada = CONTRIBUICAO_POR_COMPONENTE.get(c);
  if (guardada && guardada.res === res && guardada.cota === cota && guardada.materiais === p.materials && guardada.familias === p.componentFamilies && guardada.disciplinas === p.disciplines && guardada.cat === cat) {
    return guardada.contribuicao;
  }
  const contribuicao = montarContribuicao(p, c, res);
  CONTRIBUICAO_POR_COMPONENTE.set(c, { res, cota, materiais: p.materials, familias: p.componentFamilies, disciplinas: p.disciplines, cat, contribuicao });
  return contribuicao;
}

function montarContribuicao(p: Project, c: Component, res: ResolucaoFamilia): ContribuicaoDoComponente {
    const malha = malhaDoComponente(p, c, res).solidas;
    const porMaterial = new Map<Id, Array<{ malha: Malha; t: number }>>();
    const adicionar = (materialId: Id, malhaDoTriangulo: Malha, t: number): void => {
      let triangulos = porMaterial.get(materialId);
      if (!triangulos) {
        triangulos = [];
        porMaterial.set(materialId, triangulos);
      }
      triangulos.push({ malha: malhaDoTriangulo, t });
    };
    const fam = familiaDoComponente(p, c);
    const mundo = malhaDeCorposNoMundo(p, c, res);
    const ocultarPecas = fam?.corposSubstituemPecas3d === true && mundo !== null && (res.corpos ?? []).some((x) => !x.vazio && corpoVisivel3d(x, 'fino'));
    /** Material visual de uma face: aparência explícita (face, depois peça) ou o padrão do papel, como antes. */
    const materialDaFaceMemo = new Map<string, Id>();
    const materialDaFace = (indicePeca: number, peca: (typeof res.pecas)[number], face: FacePeca | undefined): Id => {
      // Um valor por (peça, face): a malha tem milhares de triângulos e só algumas faces; o resultado é o mesmo.
      const chave = `${indicePeca}|${face ?? ''}`;
      const guardado = materialDaFaceMemo.get(chave);
      if (guardado !== undefined) return guardado;
      const resolvido = materialDaFaceSemMemo(peca, face);
      materialDaFaceMemo.set(chave, resolvido);
      return resolvido;
    };
    const materialDaFaceSemMemo = (peca: (typeof res.pecas)[number], face: FacePeca | undefined): Id => {
      const explicito = (face === undefined ? undefined : peca.faces?.[face]?.material) ?? peca.material ?? undefined;
      const base = explicito !== undefined && (MATERIAIS_DE_COMPONENTE[explicito] !== undefined || p.materials[explicito] !== undefined)
        ? explicito
        : resolverMaterialVisualPeca(c, peca.papel, explicito);
      const mapa = normalizarMapeamentoPeca(peca.mapeamento);
      return mapa === undefined ? base : idComMapeamento(base, mapa);
    };
    if (!ocultarPecas) {
      for (let t = 0; t < malha.pecaDoTriangulo.length; t++) {
        const indicePeca = malha.pecaDoTriangulo[t]!;
        const peca = res.pecas[indicePeca];
        if (!peca || peca.vazio || !pecaVisivel(peca, 'fino', true)) continue;
        adicionar(materialDaFace(indicePeca, peca, malha.faceDoTriangulo?.[t]), malha, t);
      }
    }
    // Corpos (ficha B2): sólidos no mundo pela matriz da instância e a elevação do nível; vazios ficam de fora, como as peças vazias.
    if (mundo !== null) {
      const materialDoCorpoMemo = new Map<number, Id | null>();
      for (let t = 0; t < mundo.pecaDoTriangulo.length; t++) {
        const indiceDoCorpo = mundo.pecaDoTriangulo[t]!;
        let materialId = materialDoCorpoMemo.get(indiceDoCorpo);
        if (materialId === undefined) {
          const corpo = res.corpos?.[indiceDoCorpo];
          materialId =
            !corpo || !corpoVisivel3d(corpo, 'fino')
              ? null
              : corpo.variarVeio !== undefined
                ? idComVeio(materialDoCorpo(p, corpo.material), corpo.variarVeio, corpo.indice)
                : materialDoCorpo(p, corpo.material);
          materialDoCorpoMemo.set(indiceDoCorpo, materialId);
        }
        if (materialId !== null) adicionar(materialId, mundo, t);
      }
    }
    const grupos: ContribuicaoDoComponente['grupos'] = [];
    for (const [materialId, triangulos] of porMaterial) grupos.push({ materialId, trechos: expandirTriangulos(triangulos) });
    return { grupos };
}

/** Expande os triângulos em trechos consecutivos de mesma situação de UV (o que `pushTriangulo` decide por triângulo). */
function expandirTriangulos(triangulos: ReadonlyArray<{ malha: Malha; t: number }>): TrechoDeTriangulos[] {
  const trechos: TrechoDeTriangulos[] = [];
  let atual: TrechoDeTriangulos | null = null;
  for (const { malha, t } of triangulos) {
    const temUv = malha.uvs !== undefined && malha.uvs.length === (malha.positions.length / 3) * 2;
    if (!atual || atual.temUv !== temUv) {
      atual = { temUv, positions: [], normals: [], uvs: [] };
      trechos.push(atual);
    }
    for (let k = 0; k < 3; k++) {
      const i = malha.indices[t * 3 + k]!;
      atual.positions.push(malha.positions[i * 3]!, malha.positions[i * 3 + 1]!, malha.positions[i * 3 + 2]!);
      atual.normals.push(malha.normals[i * 3]!, malha.normals[i * 3 + 1]!, malha.normals[i * 3 + 2]!);
      if (temUv) atual.uvs.push(malha.uvs![i * 2] ?? 0, malha.uvs![i * 2 + 1] ?? 0);
    }
  }
  return trechos;
}

/**
 * Acrescenta um trecho ao lote com a mesma regra de UV de antes: o lote só ganha o atributo quando o primeiro trecho (lote
 * ainda vazio) o tem; depois, trecho sem UV recebe 0,0 e trecho com UV em lote sem o atributo perde o UV.
 */
function acrescentarTrecho(batch: SolidBatch, trecho: TrechoDeTriangulos): void {
  const usarUv = trecho.temUv && (batch.uvs !== undefined || batch.positions.length === 0);
  if (usarUv && batch.uvs === undefined) batch.uvs = [];
  const base = batch.positions.length / 3;
  const n = trecho.positions.length / 3;
  for (let i = 0; i < trecho.positions.length; i++) batch.positions.push(trecho.positions[i]!);
  for (let i = 0; i < trecho.normals.length; i++) batch.normals.push(trecho.normals[i]!);
  if (batch.uvs !== undefined) {
    if (usarUv) for (let i = 0; i < trecho.uvs.length; i++) batch.uvs.push(trecho.uvs[i]!);
    else for (let i = 0; i < n * 2; i++) batch.uvs.push(0);
  }
  for (let i = 0; i < n; i++) batch.indices.push(base + i);
}
