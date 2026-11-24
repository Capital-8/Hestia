import {
  assetParts,
  furnitureDefArrays,
  furniturePartWorldTransform,
  furnitureWorldTransform,
  isFurniture,
  meshHashOf,
  parseSlot,
  slotDeBloco,
  type Furniture,
  type FurnitureAsset,
  type FurnitureMaterial,
  type FurnitureMeshDef,
  type FurnitureTexture,
  type Project,
  type SobreposicoesDe,
} from '@hestia/model';
import type { SceneEntity, SceneMaterial, SceneMesh, SceneTexture } from '@hestia/plugin-api';
import type { AvisoTextura, CodigoAvisoTextura } from '../render/integracao/avisosTextura.ts';
import { blocoVisivel, type EstadoDaVista } from '../render/integracao/sceneVisibilidade.ts';
import { avisoDeSobreposicao, avisarSobreposicao, resolverMaterial, type ContextoMaterial } from './resolverMaterial.ts';

/**
 * Blocos (móveis da biblioteca e importados, todos `FurnitureAsset`) no contrato de cena do render (W9).
 *
 * O 3D desenha cada definição como `InstancedMesh`, sem faixas de elemento (só a caixa de picking tem `ranges`), então a
 * extração pela cena viva nunca viu a geometria real. Aqui a geometria vem direto do modelo, sem passar pela cena three:
 *  - UMA malha por definição (hash de conteúdo `blake3:`), em coordenadas locais da definição, com `uvs`;
 *  - UMA entidade por instância do móvel × peça do bloco, com a matriz local→mundo (inclui espelho e escala): o sidecar
 *    deduplica pelo hash e inverte o enrolamento quando o determinante é negativo;
 *  - UM material por grupo (`FurnitureMaterial`), com a textura embutida quando o 3D também a mostra.
 *
 * Convenções: asset NOVO (`uvConvention: 'top-left'`) usa a MESMA convenção do contrato (`CONTRATO-CENA §2.3`):
 * repetições da textura com origem no canto superior esquerdo (v para baixo), como o PNG. Cada leitor normaliza o V do
 * seu formato (`docs/render/UV-CONVENCAO.md`); por isso a exportação NÃO inverte nada. Asset LEGADO (sem o campo, salvo
 * antes da W9f) guarda o V cru do leitor: a exportação aplica `v' = 1 − v`, exatamente como antes da W9f.
 */

/** Teto de uma textura embutida enviada ao render (o mesmo do comando de gravação e do sidecar). */
export const TEXTURA_BLOCO_LIMITE_BYTES = 32 * 1024 * 1024;
/** Máximo de grupos por malha no contrato (`MESH_MAX_GROUPS`). */
const MAX_GRUPOS = 64;

/**
 * Lado máximo de uma textura no desktop: acima disso o sidecar recusa a cena (`asset_too_large`, CONTRATO-CENA §7.1.1).
 * `maxTextureDimension2D` da GPU pode ser menor, mas só o sidecar sabe; aqui vale o teto do contrato.
 */
export const TEXTURA_BLOCO_LADO_MAX = 8192;
/**
 * Orçamento total das texturas de blocos de uma cena, em bytes decodificados (RGBA + cadeia de mips = largura × altura × 4 × 4/3).
 * Espelha o orçamento de CPU das texturas do sidecar (`TEXTURE_CPU_BUDGET_BYTES`, 256 MiB, `render-raster/params.rs`): acima dele
 * o LRU do sidecar descartaria texturas a cada quadro. O `QualityPlan` só tem o teto de lado (`texture_max_side`); o orçamento
 * total é do sidecar e esta constante o repete no lado TypeScript para a cena nunca pedir mais do que cabe.
 */
export const TEXTURA_BLOCOS_ORCAMENTO_BYTES = 256 * 1024 * 1024;
/** Sem largura/altura no asset, estima-se o custo decodificado como este múltiplo do arquivo (PNG/JPEG comprimidos). */
const FATOR_DECODIFICADO_SEM_DIMENSAO = 8;

/**
 * Motivo de uma textura embutida não chegar ao render (o material fica só com a cor). Nunca derruba a sessão.
 * B3: o vocabulário é o do sistema único de avisos (`avisosTextura.ts`), que inclui `sobreposicao_orfa`.
 */
export type CodigoAvisoTexturaBloco = CodigoAvisoTextura;

/** Aviso estruturado de textura de bloco (log/UI): sempre diz qual textura, qual material e por quê. */
export type AvisoTexturaBloco = AvisoTextura;

/** Custo estimado da textura decodificada na GPU/CPU do sidecar (RGBA + mips). */
export function custoDecodificadoDeTextura(t: FurnitureTexture): number {
  if (t.width && t.height && t.width > 0 && t.height > 0) return Math.ceil((t.width * t.height * 4 * 4) / 3);
  return t.byteLength * FATOR_DECODIFICADO_SEM_DIMENSAO;
}

/** Textura embutida já gravada no cache do app (preenchido pela ponte do host). */
export interface TexturaLocalDeBloco {
  /** Nome relativo ao cache de texturas. */
  uri: string;
  /** BLAKE3 dos bytes do arquivo devolvido por `render_gravar_textura`. */
  hash: string;
}

export interface OpcoesBlocos {
  /** Textura de bloco já gravada (por SHA-256 do arquivo): evita o hash provisório e o reenvio da cena. */
  resolver?: (sha256: string) => TexturaLocalDeBloco | undefined;
  /** Recebe cada textura que não segue para o render (inválida, grande demais, fora do orçamento). Chamado a cada montagem de cena. */
  aviso?: (aviso: AvisoTexturaBloco) => void;
  /** Orçamento total de texturas de blocos (bytes decodificados); padrão `TEXTURA_BLOCOS_ORCAMENTO_BYTES`. */
  orcamentoBytes?: number;
}

export interface BlocosDaCena {
  entities: SceneEntity[];
  /** Materiais dos blocos (os do projeto, com a textura embutida, e as variantes por grupo), por id. */
  materials: Map<string, SceneMaterial>;
  textures: SceneTexture[];
}

const hex32 = (sha256: string): string => sha256.toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 32);

/** Id da textura embutida no contrato: `bloco-<32 primeiros hex do SHA-256>`. */
export function idTexturaDeBloco(t: FurnitureTexture): string {
  return `bloco-${hex32(t.sha256)}`;
}

/** Nome do arquivo no cache de texturas: `bloco-<sha>.png|jpg` (alfabeto aceito pelo comando de gravação). */
export function nomeTexturaDeBloco(t: FurnitureTexture): string {
  return `${idTexturaDeBloco(t)}.${t.mime === 'image/png' ? 'png' : 'jpg'}`;
}

/** Hash provisório (SHA-256 não é BLAKE3: o sidecar o trata como não verificável); a ponte do host o troca pelo BLAKE3. */
export function hashProvisorioDeBloco(t: FurnitureTexture): string {
  return `sha256:${t.sha256.toLowerCase()}`;
}

/** Índices de textura que o material usa: a cor e os mapas (ORM→rugosidade/metal e oclusão). Ordem determinística. */
function indicesDeTextura(fm: FurnitureMaterial): number[] {
  const s = new Set<number>();
  if (fm.textureIndex !== undefined) s.add(fm.textureIndex);
  for (const i of Object.values(fm.maps ?? {})) if (i !== undefined) s.add(i);
  return [...s].sort((a, b) => a - b);
}

/** A textura embutida de um material do asset (por índice), ou o motivo de ela não seguir. */
function avaliarTextura(asset: FurnitureAsset, fm: FurnitureMaterial, indice: number): { textura: FurnitureTexture } | { aviso: AvisoTexturaBloco } {
  const t = asset.textures[indice];
  const aviso = (codigo: CodigoAvisoTexturaBloco, detalhe: string, textureId?: string): { aviso: AvisoTexturaBloco } => ({ aviso: { codigo, materialId: fm.id, ...(textureId ? { textureId } : {}), detalhe } });
  if (!t) return aviso('indice_invalido', `material ${fm.id}: textura ${indice} não existe no bloco ${asset.name}`);
  if (!/^[0-9a-f]{32,64}$/i.test(t.sha256) || (t.mime !== 'image/png' && t.mime !== 'image/jpeg')) return aviso('formato_invalido', `textura ${t.fileName} sem SHA-256 válido ou fora de PNG/JPEG`);
  const id = idTexturaDeBloco(t);
  if (!(t.byteLength > 0)) return aviso('formato_invalido', `textura ${t.fileName} vazia`, id);
  if (t.byteLength > TEXTURA_BLOCO_LIMITE_BYTES) return aviso('acima_do_limite', `textura ${t.fileName}: ${t.byteLength} bytes acima do limite de ${TEXTURA_BLOCO_LIMITE_BYTES}`, id);
  if ((t.width ?? 0) > TEXTURA_BLOCO_LADO_MAX || (t.height ?? 0) > TEXTURA_BLOCO_LADO_MAX) return aviso('dimensao_acima_do_limite', `textura ${t.fileName}: ${t.width}×${t.height} acima de ${TEXTURA_BLOCO_LADO_MAX} px de lado`, id);
  return { textura: t };
}

interface UsoDeMaterial {
  /** Id do material do grupo no contrato (base ou variante). */
  id: string;
  fmIndex: number;
  doubleSided: boolean;
  /** A definição não tem UVs: o grupo usa a cor, sem textura. */
  semUv: boolean;
}

interface MalhaDeBloco {
  mesh: SceneMesh;
  usos: UsoDeMaterial[];
}

const cacheDeMalhas = new WeakMap<FurnitureMeshDef, Map<string, MalhaDeBloco | null>>();

/** Teto de malhas guardadas por definição (base + variantes): editar cor ao vivo não pode crescer sem limite. */
const MAX_MALHAS_POR_DEF = 16;

/** Id do material de um uso do grupo: sempre o do resolvedor (`#nu`/`#ds` e `~chave` só existem lá). */
type IdDoGrupo = (fm: FurnitureMaterial, fmIndex: number, doubleSided: boolean, semUv: boolean) => string;

/** JSON estável (chaves em ordem em todos os níveis) para a assinatura de cache da malha. */
function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Slot `b:<12hex>:<índice>` que ainda existe no asset (hash e índice do material). */
function slotDeBlocoValido(asset: FurnitureAsset, slot: string): boolean {
  const a = parseSlot(slot);
  return a?.tipo === 'bloco' && a.hash === asset.contentHash.slice(0, 12).toLowerCase() && a.indice >= 0 && asset.materials[a.indice] !== undefined;
}

/**
 * Assinatura estável das sobreposições que interessam a ESTE asset (slot órfão não entra): instâncias com o
 * mesmo conjunto compartilham a malha de variante (`MATERIAL-UNICO §4`).
 */
function assinaturaDaInstancia(asset: FurnitureAsset, instancia?: SobreposicoesDe): string {
  if (!instancia) return '';
  const partes: string[] = [];
  for (const slot of Object.keys(instancia).sort()) {
    if (!slotDeBlocoValido(asset, slot)) continue;
    partes.push(`${slot}=${canonico(instancia[slot])}`);
  }
  return partes.join(';');
}

/** Slots que não existem mais no asset: exporta como SEM sobreposição e avisa uma vez por sessão. */
function avisarSlotsOrfaosDeBloco(asset: FurnitureAsset, instancia: SobreposicoesDe, saida?: (a: AvisoTextura) => void): void {
  for (const slot of Object.keys(instancia).sort()) {
    if (slotDeBlocoValido(asset, slot)) continue;
    const a = parseSlot(slot);
    // `materialId` é a identidade da chave do aviso: o material do slot quando o hash é deste asset; senão, o próprio slot.
    const alvo = a?.tipo === 'bloco' && a.hash === asset.contentHash.slice(0, 12).toLowerCase() ? (asset.materials[a.indice]?.id ?? slot) : slot;
    avisarSobreposicao({ codigo: 'sobreposicao_orfa', materialId: alvo, detalhe: `sobreposição ${slot} não existe no móvel ${asset.name}` }, saida);
  }
}

/** Reagrupa os índices por material quando a definição passa de `MAX_GRUPOS` grupos (o contrato recusa mais que isso). */
function compactarGrupos(indices: number[], grupos: Array<{ start: number; count: number; materialId: string }>): { indices: number[]; groups: Array<{ start: number; count: number; materialId: string }> } {
  const porMaterial = new Map<string, number[]>();
  for (const g of grupos) {
    let lista = porMaterial.get(g.materialId);
    if (!lista) porMaterial.set(g.materialId, (lista = []));
    for (let i = g.start; i < g.start + g.count; i++) lista.push(indices[i]!);
  }
  const out: number[] = [];
  const groups: Array<{ start: number; count: number; materialId: string }> = [];
  for (const [materialId, lista] of porMaterial) {
    groups.push({ start: out.length, count: lista.length, materialId });
    for (const v of lista) out.push(v);
  }
  return { indices: out, groups };
}

/** Constrói a malha do contrato de uma definição (local), sem cache. */
function construirMalha(asset: FurnitureAsset, def: FurnitureMeshDef, idDoGrupo: IdDoGrupo, legado: boolean): MalhaDeBloco | null {
  const a = furnitureDefArrays(def);
  const n = a.positions.length / 3;
  let malha: MalhaDeBloco | null = null;
  if (n > 0 && a.indices.length >= 3) {
    const temUv = a.uvs.length === n * 2;
    const usos = new Map<string, UsoDeMaterial>();
    let grupos: Array<{ start: number; count: number; materialId: string }> = [];
    for (const g of def.groups) {
      if (!(g.count > 0)) continue;
      const fmIndex = asset.materials[g.materialIndex] ? g.materialIndex : 0;
      const fm = asset.materials[fmIndex];
      if (!fm) continue;
      const doubleSided = g.doubleSided === true;
      const semUv = !temUv;
      const id = idDoGrupo(fm, fmIndex, doubleSided, semUv);
      const uso: UsoDeMaterial = { id, fmIndex, doubleSided, semUv };
      usos.set(uso.id, uso);
      grupos.push({ start: g.start, count: g.count, materialId: uso.id });
    }
    let indices = Array.from(a.indices);
    if (grupos.length > MAX_GRUPOS) ({ indices, groups: grupos } = compactarGrupos(indices, grupos));
    if (grupos.length > 0) {
      const positions = Array.from(a.positions);
      const normals = a.normals.length === a.positions.length ? Array.from(a.normals) : undefined;
      // Asset novo: os UVs já seguem a convenção do contrato (origem no canto superior esquerdo), sem inversão na saída.
      // Asset legado: V cru do leitor (base-esquerda), recebe `v' = 1 − v` como antes da W9f (pixel idêntico).
      const uvs = temUv ? (legado ? Array.from(a.uvs, (v, i) => (i % 2 === 1 ? 1 - v : v)) : Array.from(a.uvs)) : undefined;
      const hash = meshHashOf({ positions, normals, uvs, indices, groups: grupos });
      malha = {
        mesh: { vertexCount: n, indexCount: indices.length, positions, ...(normals ? { normals } : {}), ...(uvs ? { uvs } : {}), indices, groups: grupos, hash },
        usos: [...usos.values()],
      };
    }
  }
  return malha;
}

/**
 * Malha do contrato de uma definição, com cache por objeto e por variante de material: sem sobreposição a chave é a de
 * antes (convenção de UV + ids do asset); com sobreposição os ids resolvidos (`…~chave`, que dependem do conteúdo do
 * material e das texturas aprovadas) entram na chave. Instâncias com o mesmo conjunto de sobreposições compartilham.
 */
function malhaDaDefinicao(asset: FurnitureAsset, def: FurnitureMeshDef, idDoGrupo: IdDoGrupo, assinatura = ''): MalhaDeBloco | null {
  // Asset legado (sem o marcador da W9f) guarda o V cru do leitor e precisa da inversão antiga na saída.
  const legado = asset.uvConvention !== 'top-left';
  const base = `${legado ? 'legado' : 'top-left'}|${asset.materials.map((m) => m.id).join(',')}`;
  let porChave = cacheDeMalhas.get(def);
  if (!porChave) {
    porChave = new Map();
    cacheDeMalhas.set(def, porChave);
  }
  if (assinatura === '') {
    const guardada = porChave.get(base);
    if (guardada !== undefined) return guardada;
    const malha = construirMalha(asset, def, idDoGrupo, legado);
    porChave.set(base, malha);
    return malha;
  }
  const a = furnitureDefArrays(def);
  const n = a.positions.length / 3;
  const temUv = a.uvs.length === n * 2;
  const ids: string[] = [];
  for (const g of def.groups) {
    if (!(g.count > 0)) continue;
    const fmIndex = asset.materials[g.materialIndex] ? g.materialIndex : 0;
    const fm = asset.materials[fmIndex];
    if (fm) ids.push(idDoGrupo(fm, fmIndex, g.doubleSided === true, !temUv));
  }
  const chave = `${base}|${assinatura}|${ids.join(',')}`;
  const guardada = porChave.get(chave);
  if (guardada !== undefined) return guardada;
  const malha = construirMalha(asset, def, idDoGrupo, legado);
  porChave.set(chave, malha);
  if (porChave.size > MAX_MALHAS_POR_DEF) {
    // Descarta a variante mais antiga (a base fica): o cache é só aceleração, reconstruir é determinístico.
    for (const k of porChave.keys()) {
      if (k !== base) {
        porChave.delete(k);
        break;
      }
    }
  }
  return malha;
}

/**
 * Blocos da cena: entidades (uma por instância × peça), materiais (com a textura embutida) e texturas.
 * `ctx` é o contexto do resolvedor único (`resolverMaterial`): material do projeto vence a embutida, e o id/ds/nu saem
 * de lá. `opcoes === false` não envia textura embutida (plugins, web).
 * `visibilidade` é o estado da vista (A5): móvel oculto, categoria de bloco desligada ou nível fora da vista não vira
 * entidade — a mesma regra do 3D (`blocoVisivel`). Ausente = tudo visível, saída idêntica à de antes da A5.
 */
export function blocosDaCena(project: Project, ctx: ContextoMaterial, opcoes: OpcoesBlocos | false = {}, visibilidade?: EstadoDaVista): BlocosDaCena {
  const out: BlocosDaCena = { entities: [], materials: new Map(), textures: [] };
  const assets = project.furniture?.assets;
  if (!assets) return out;
  const texturas = new Map<string, SceneTexture>();
  const moveis = Object.values(project.elements)
    .filter((e): e is Furniture => isFurniture(e as { kind: string }))
    .filter((e) => blocoVisivel(e, visibilidade));
  moveis.sort((a, b) => (a.id < b.id ? -1 : 1));
  const cotas = new Map(project.levels.map((l) => [l.id, l.elevation]));

  const avisar = opcoes === false ? undefined : opcoes.aviso;
  // O aviso é da UI/log: se ele lançar, a cena segue (textura inválida nunca derruba a sessão).
  const aviso = avisar
    ? (a: AvisoTexturaBloco): void => {
        try {
          avisar(a);
        } catch {
          // ignorado
        }
      }
    : undefined;

  // 1) Materiais que alguma malha DESENHÁVEL usa (mesmo critério de `construirMalha`). Antes das texturas para o
  //    resolvedor já conhecer as embutidas aprovadas ao resolver os ids das variantes de sobreposição.
  const usados = new Map<string, { asset: FurnitureAsset; indices: Set<number> }>();
  for (const e of moveis) {
    const asset = assets[e.assetId];
    if (!asset) continue;
    const porDef = new Map(asset.defs.map((d) => [d.id, d]));
    let entry: { asset: FurnitureAsset; indices: Set<number> } | undefined;
    for (const parte of assetParts(asset)) {
      const def = porDef.get(parte.defId);
      if (!def) continue;
      const a = furnitureDefArrays(def);
      const n = a.positions.length / 3;
      if (!(n > 0 && a.indices.length >= 3)) continue;
      for (const g of def.groups) {
        if (!(g.count > 0)) continue;
        const fmIndex = asset.materials[g.materialIndex] ? g.materialIndex : 0;
        if (!asset.materials[fmIndex]) continue;
        (entry ??= { asset, indices: new Set<number>() }).indices.add(fmIndex);
      }
    }
    if (!entry) continue;
    const atual = usados.get(asset.id);
    if (atual) for (const i of entry.indices) atual.indices.add(i);
    else usados.set(asset.id, entry);
  }

  // 2) Textura embutida de cada material usado: valida (limites, formato) e escolhe o que cabe no orçamento total. Os blocos
  // mais repetidos têm prioridade; o que não cabe volta à cor, com aviso estruturado. Nada disso lança.
  const aprovadas = new Map<string, FurnitureTexture>();
  // O material do projeto com textura de catálogo que resolve vence a embutida (o resolvedor não anexa a embutida nesse caso).
  const projetoVence = (asset: FurnitureAsset, fmIndex: number, fm: FurnitureMaterial): boolean => {
    if (!ctx.materiais[fm.id]) return false;
    const r = resolverMaterial(ctx, { tipo: 'bloco', assetId: asset.id, fmIndex, semUv: false, duplaFace: false });
    return r !== null && r.scene.textures !== undefined;
  };
  if (opcoes !== false) {
    const instancias = new Map<string, number>();
    for (const e of moveis) instancias.set(e.assetId, (instancias.get(e.assetId) ?? 0) + 1);
    const candidatas = new Map<string, { textura: FurnitureTexture; uso: number; materiais: string[] }>();
    for (const { asset, indices } of usados.values()) {
      for (const i of indices) {
        const fm = asset.materials[i];
        if (!fm || fm.useEmbeddedTexture === false || projetoVence(asset, i, fm)) continue;
        for (const indice of indicesDeTextura(fm)) {
          const r = avaliarTextura(asset, fm, indice);
          if ('aviso' in r) {
            aviso?.(r.aviso);
            continue;
          }
          const sha = r.textura.sha256.toLowerCase();
          const c = candidatas.get(sha) ?? { textura: r.textura, uso: 0, materiais: [] };
          c.uso += instancias.get(asset.id) ?? 1;
          c.materiais.push(fm.id);
          candidatas.set(sha, c);
        }
      }
    }
    const teto = opcoes.orcamentoBytes ?? TEXTURA_BLOCOS_ORCAMENTO_BYTES;
    let gasto = 0;
    // `sort` é estável: empate de uso mantém a ordem de descoberta (determinística pela ordem dos móveis).
    for (const [sha, c] of [...candidatas].sort((a, b) => b[1].uso - a[1].uso)) {
      const custo = custoDecodificadoDeTextura(c.textura);
      if (gasto + custo > teto) {
        aviso?.({ codigo: 'orcamento_excedido', textureId: idTexturaDeBloco(c.textura), materialId: c.materiais[0], detalhe: `textura ${c.textura.fileName}: ${custo} bytes decodificados não cabem no orçamento de ${teto} (usados ${gasto})` });
        continue;
      }
      gasto += custo;
      aprovadas.set(sha, c.textura);
    }
  }
  // Texturas aprovadas (por SHA-256 minúsculo) entram no contexto do resolvedor; sem elas a embutida não é anexada.
  // O aviso de sobreposição (slot órfão, `ref` inexistente) passa pelo sistema único, uma vez por sessão.
  const embutidas = Object.fromEntries([...aprovadas].map(([sha, t]) => [sha, { textureId: idTexturaDeBloco(t) }]));
  const ctxComEmbutidas: ContextoMaterial = {
    ...ctx,
    aviso: (a) => avisoDeSobreposicao(a, avisar),
    ...(Object.keys(embutidas).length > 0 ? { embutidas } : {}),
  };

  // 3) Entidades: uma por instância × peça. Sem sobreposição a malha é a compartilhada; com sobreposição a instância usa
  // uma malha de variante cujos grupos levam os ids `…~chave` (o id entra no hash HSM1 da malha).
  const idDoGrupoDe = (asset: FurnitureAsset, instancia?: SobreposicoesDe): IdDoGrupo => (fm, fmIndex, doubleSided, semUv) =>
    resolverMaterial(
      ctxComEmbutidas,
      { tipo: 'bloco', assetId: asset.id, fmIndex, semUv, duplaFace: doubleSided, ...(instancia ? { instancia } : {}) },
      slotDeBloco(asset, fmIndex),
    )?.id ?? fm.id;

  for (const e of moveis) {
    const asset = assets[e.assetId];
    const base = { kind: 'furniture', ...(e.name ? { name: e.name } : {}), ...(e.levelId ? { levelId: e.levelId } : {}) };
    const partes = asset ? assetParts(asset) : [];
    const porDef = new Map((asset?.defs ?? []).map((d) => [d.id, d]));
    const instancia = e.sobreposicoes;
    if (asset && instancia) avisarSlotsOrfaosDeBloco(asset, instancia, avisar);
    const idDoGrupo = asset ? idDoGrupoDe(asset, instancia) : undefined;
    const assinatura = asset && instancia ? assinaturaDaInstancia(asset, instancia) : '';
    const entidades: SceneEntity[] = [];
    partes.forEach((parte, k) => {
      const def = porDef.get(parte.defId);
      const malha = asset && def && idDoGrupo ? malhaDaDefinicao(asset, def, idDoGrupo, assinatura) : null;
      if (!asset || !malha) return;
      // Material(is) variante(s) da instância: o `SceneMaterial` do id `…~chave` sai do MESMO resolvedor da malha.
      if (instancia) {
        for (const u of malha.usos) {
          if (!u.id.includes('~')) continue;
          const r = resolverMaterial(ctxComEmbutidas, { tipo: 'bloco', assetId: asset.id, fmIndex: u.fmIndex, semUv: u.semUv, duplaFace: u.doubleSided, instancia }, slotDeBloco(asset, u.fmIndex));
          if (r) out.materials.set(r.id, r.scene);
        }
      }
      entidades.push({
        id: partes.length === 1 ? e.id : `${e.id}#${k}`,
        ...base,
        materialIds: [...new Set(malha.usos.map((u) => u.id))],
        transform: furniturePartWorldTransform(e, parte, asset, cotas.get(e.levelId) ?? 0),
        mesh: malha.mesh,
        visible: true,
      });
    });
    if (entidades.length === 0) {
      // Sem asset ou sem geometria: a entidade continua na lista (sem malha), como qualquer elemento do projeto.
      out.entities.push({ id: e.id, ...base, transform: furnitureWorldTransform(e, asset, cotas.get(e.levelId) ?? 0), mesh: null, visible: true });
    } else out.entities.push(...entidades);
  }

  // 4) Um material por id do resolvedor: base, `#ds`, `#nu` e `#nu#ds` (as variantes não usadas são descartadas abaixo).
  for (const { asset, indices } of usados.values()) {
    for (const i of indices) {
      if (!asset.materials[i]) continue;
      for (const semUv of [false, true]) {
        for (const duplaFace of [false, true]) {
          const r = resolverMaterial(ctxComEmbutidas, { tipo: 'bloco', assetId: asset.id, fmIndex: i, semUv, duplaFace });
          if (r) out.materials.set(r.id, r.scene);
        }
      }
    }
  }
  // `SceneTexture` de cada textura embutida referenciada por um material (mesma uri/hash de antes). O espaço de cor vem
  // dos slots que a usam: normal/rugosidade/metal/AO são dados lineares; cor e emissivo são sRGB (CONTRATO-CENA §3.5).
  const origens = new Map([...aprovadas.values()].map((t) => [idTexturaDeBloco(t), t]));
  const slotsPorTextura = new Map<string, Set<string>>();
  for (const m of out.materials.values()) {
    for (const tx of m.textures ?? []) {
      let slots = slotsPorTextura.get(tx.textureId);
      if (!slots) slotsPorTextura.set(tx.textureId, (slots = new Set()));
      slots.add(tx.slot);
    }
  }
  const LINEARES = new Set(['normal', 'roughness', 'metalness', 'ao']);
  for (const m of out.materials.values()) {
    for (const tx of m.textures ?? []) {
      const origem = origens.get(tx.textureId);
      if (!origem || texturas.has(tx.textureId)) continue;
      const local = opcoes === false ? undefined : opcoes.resolver?.(origem.sha256);
      const slots = slotsPorTextura.get(tx.textureId) ?? new Set([tx.slot]);
      const colorSpace = [...slots].every((s) => LINEARES.has(s)) ? 'linear' : 'srgb';
      // spec: CONTRATO-CENA §3.5 (cor/emissivo = srgb; normal/rugosidade/metal/AO = linear)
      texturas.set(tx.textureId, { id: tx.textureId, mime: origem.mime, hash: local?.hash ?? hashProvisorioDeBloco(origem), uri: local?.uri ?? nomeTexturaDeBloco(origem), colorSpace });
    }
  }
  // Só as variantes que alguma malha usa entram na cena (o resto é ruído e conta no limite de materiais).
  const referenciados = new Set<string>();
  for (const e of out.entities) for (const g of e.mesh?.groups ?? []) if (g.materialId) referenciados.add(g.materialId);
  for (const id of [...out.materials.keys()]) if (id.includes('#') && !referenciados.has(id)) out.materials.delete(id);
  const usadas = new Set<string>();
  for (const m of out.materials.values()) for (const t of m.textures ?? []) usadas.add(t.textureId);
  out.textures = [...texturas.values()].filter((t) => usadas.has(t.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
  return out;
}
