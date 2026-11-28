import {
  aplicarSobreposicao,
  chaveDeConteudo,
  deMaterialDeBloco,
  deMaterialDeComponente,
  deMaterialDoProjeto,
  paraSceneMaterial,
  type FurnitureAsset,
  type Id,
  type Material,
  type MaterialUnico,
  type SlotTextura,
  type SobreposicaoAjuste,
  type TexturaRef,
} from '@hestia/model';
import type { SceneMaterial } from '@hestia/plugin-api';
import type { TexturasCatalogo } from '@hestia/io';
import { avisarUmaVez, type AvisoTextura } from '../render/integracao/avisosTextura.ts';
import { camposDaProcedural, SIZE_M_ACABAMENTO_PROCEDURAL, texturasDaImagem } from './sceneTexturas.ts';

/**
 * Resolvedor ÚNICO de material do render (`docs/render/MATERIAL-UNICO.md §2`): parede, piso, escada, abertura, bloco,
 * componente e vidro tingido passam por aqui. É puro: as tabelas (`MATERIAIS_DE_COMPONENTE`, `APARENCIA_VIDRO`) e o
 * catálogo entram injetados no contexto, então roda em node sem `@hestia/render`.
 *
 * Id de saída = id legado (`idBase`) + sufixos determinísticos (`#<tipo de vidro>`, `#nu`, `#ds`) + `~<hash12>` só com
 * sobreposição. Ids legados diferentes com conteúdo igual NÃO se fundem (o exportador deduplica pelo id).
 */

/** Aviso estruturado do resolvedor (órfão de sobreposição); o texto é do chamador. */
export interface AvisoMaterial {
  codigo: 'sobreposicao_orfa';
  materialId?: string;
  detalhe?: string;
}

/**
 * Emite um aviso de sobreposição pelo sistema único de avisos (`avisosTextura.ts`): uma vez por
 * `código|textura|material` na sessão, sem lançar. Sem `saida`, vai ao `console.warn`. Os exportadores
 * (blocos e componentes) chamam esta função para que remontar a cena não repita o mesmo aviso.
 */
export function avisarSobreposicao(a: AvisoTextura, saida?: (a: AvisoTextura) => void): void {
  avisarUmaVez(a, (x) => {
    try {
      if (saida) saida(x);
      else globalThis.console?.warn?.(`[render] ${x.codigo}: ${x.detalhe}`, x);
    } catch {
      // aviso nunca derruba a exportação
    }
  });
}

/** Grampeia em 0..1 (limites do contrato para `gloss`; o piso do sidecar é 2e-4, longe dos valores daqui). */
const entreZeroEUm = (x: number): number => Math.min(1, Math.max(0, x));

/** 4 casas, como a forma canônica do material único (`materialUnico.ts:82`): evita ruído binário no contrato. */
const quatroCasas = (x: number): number => Math.round(x * 1e4) / 1e4;

/**
 * W9r — brilho do contrato para que a rugosidade do sidecar IGUALEM a do 3D. O 3D usa
 * `roughness = aparencia.rugosidade ?? (1 − gloss·0,75)` (`materiais3d.ts:135`, `materialEfetivo`, `materialBlocks.ts:125`)
 * e o sidecar faz `roughness = 1 − gloss` com piso (`material.rs:104-106`). Com rugosidade explícita o contrato continua
 * `gloss = 1 − rugosidade`; sem ela, `gloss = 0,75·gloss` (o piso não entra: `gloss ≤ 0,75` dá `roughness ≥ 0,25`), com
 * 4 casas para o literal bater (0,8 → 0,6) e o contrato não levar ruído binário.
 * FUNÇÃO ÚNICA de todos os caminhos do `resolverMaterial` (projeto, componente/acabamento, vidro tingido e bloco — o
 * bloco chega com `gloss = 1 − fm.roughness`, como o 3D o sintetiza em `furnitureCena.ts:24`).
 */
export function glossDoContrato(brilho: number, rugosidade?: number): number {
  if (typeof rugosidade === 'number' && Number.isFinite(rugosidade)) return entreZeroEUm(1 - rugosidade);
  return quatroCasas(entreZeroEUm(brilho * 0.75));
}

/** AvisoMaterial → AvisoTextura (vocabulário único de avisos). */
export function avisoDeSobreposicao(a: AvisoMaterial, saida?: (a: AvisoTextura) => void): void {
  avisarSobreposicao({ codigo: a.codigo, ...(a.materialId ? { materialId: a.materialId } : {}), detalhe: a.detalhe ?? '' }, saida);
}

/** Sobreposição `ref`: usa outro material do projeto (a `ajuste` fica em `materialUnico.ts`). */
export interface SobreposicaoRef {
  tipo: 'ref';
  materialId: Id;
}
export type SobreposicaoDeMaterial = SobreposicaoAjuste | SobreposicaoRef;
export type SobreposicoesDe = Readonly<Record<string, SobreposicaoDeMaterial>>;

/** Textura embutida aprovada pelo chamador (limites/orçamento decididos em `sceneBlocos.ts`). */
export interface TexturaEmbutidaAprovada {
  /** Id no contrato (`bloco-<32hex>`). */
  textureId: string;
}

export interface ContextoMaterial {
  /** `Material` do projeto por id. */
  materiais: Readonly<Record<Id, Material>>;
  /** `MATERIAIS_DE_COMPONENTE` (injetado por `@hestia/render`). */
  componentes: Readonly<Record<Id, Material>>;
  /** `APARENCIA_VIDRO` (injetado): tipos de vidro tingido por nome. */
  vidro: Readonly<Record<string, { color: string; opacity: number; gloss?: number }>>;
  /** Assets de móveis do projeto (blocos). */
  assets: Readonly<Record<Id, FurnitureAsset>>;
  /** Catálogo de texturas online (como `TexturasDaCena`). */
  catalogo: TexturasCatalogo | null;
  base: string;
  aviso?: (a: AvisoMaterial) => void;
  /** Texturas embutidas de bloco aprovadas, por SHA-256 minúsculo. Ausente = nenhuma segue para o render. */
  embutidas?: Readonly<Record<string, TexturaEmbutidaAprovada>>;
  /**
   * B3.6: emite as texturas procedurais (`comp_*` com receita, `proc:` e `basica:`) como slot `Color` do contrato. As
   * receitas só viram bytes no armazém (`armazemTexturas.ts`); desligado, o material fica na cor.
   */
  procedurais?: boolean;
  /**
   * Acabamentos de `MATERIAIS_DE_COMPONENTE` com receita procedural em `texturasMobiliario.ts` (injetado por
   * `@hestia/render`). Só esses ganham textura de cor por padrão; os demais continuam na cor chapada.
   */
  acabamentosProcedurais?: ReadonlySet<Id>;
}

export type AlvoMaterial =
  | { tipo: 'projeto'; materialId: Id; vidro?: string }
  | { tipo: 'componente'; materialId: Id; instancia?: SobreposicoesDe }
  | { tipo: 'bloco'; assetId: Id; fmIndex: number; semUv: boolean; duplaFace: boolean; instancia?: SobreposicoesDe };

export interface MaterialResolvido {
  id: string;
  chave: string;
  material: MaterialUnico;
  scene: SceneMaterial;
  /** Referências efetivas (depois de vidro, malha e sobreposição) — o armazém de texturas da B3 as materializa. */
  texturas: TexturaRef[];
}

interface Resolucao {
  material: MaterialUnico;
  idBase: string;
  sufixo: string;
  semUv: boolean;
  duplaFace: boolean;
}

type SlotDoContrato = NonNullable<SceneMaterial['textures']>[number]['slot'];

/** Slots do modelo único → slot do contrato, na ordem em que saem (determinística). */
const SLOTS_DO_CONTRATO: ReadonlyArray<readonly [SlotTextura, SlotDoContrato]> = [
  ['cor', 'color'],
  ['normal', 'normal'],
  ['rugosidade', 'roughness'],
  ['metal', 'metalness'],
  ['ao', 'ao'],
  ['emissivo', 'emissive'],
];

/** Mapeamento planar em metros do contrato (o mesmo de todas as texturas do material). */
function mapeamentoDoContrato(m: MaterialUnico): NonNullable<SceneMaterial['textureMapping']> {
  return {
    scaleMeters: m.mapeamento.sizeM,
    rotationDeg: m.mapeamento.rotacaoGraus,
    offsetMeters: [m.mapeamento.deslocamentoM[0], m.mapeamento.deslocamentoM[1]],
    repeat: m.mapeamento.repetir,
    ...(m.mapeamento.variacao ? { variation: true } : {}),
  };
}

/** Fonte embutida aprovada (`ctx.embutidas`): o id do contrato, ou nada quando a ponte ainda não liberou a textura. */
function idDaEmbutida(ref: TexturaRef, ctx: ContextoMaterial): string | undefined {
  return ref.fonte.tipo === 'embutida' ? ctx.embutidas?.[ref.fonte.sha256]?.textureId : undefined;
}

/**
 * Campos de textura do contrato. Cor: catálogo (que pode trazer normal/rugosidade do mesmo item), procedural (só cor) ou
 * embutida. Demais slots (normal/rugosidade/metal/AO/emissivo): embutidos aprovados do bloco importado — o ORM do glTF
 * entra UMA vez por SHA e serve rugosidade (G) e metal (B), com a oclusão (R) no slot `ao`. Sem mapa ⇒ `null`.
 */
function camposDeTextura(m: MaterialUnico, ctx: ContextoMaterial): Pick<SceneMaterial, 'textures' | 'textureMapping'> | null {
  const campos: Array<{ slot: SlotDoContrato; textureId: string }> = [];
  const adicionar = (slot: SlotDoContrato, textureId: string | undefined): void => {
    if (textureId !== undefined && !campos.some((t) => t.slot === slot)) campos.push({ slot, textureId });
  };
  const cor = m.texturas.cor;
  if (cor?.fonte.tipo === 'catalogo') {
    const r = texturasDaImagem(
      cor.fonte.imagemId,
      { escalaMetros: m.mapeamento.sizeM, rotacao: m.mapeamento.rotacaoGraus, deslocamento: m.mapeamento.deslocamentoM, repetir: m.mapeamento.repetir },
      ctx.catalogo,
      ctx.base,
    );
    for (const t of r?.campos.textures ?? []) adicionar(t.slot, t.textureId);
  } else if (cor?.fonte.tipo === 'embutida') {
    adicionar('color', idDaEmbutida(cor, ctx));
  } else if (cor?.fonte.tipo === 'procedural') {
    // B3.6: a receita entra como slot `Color` planar; o armazém materializa o PNG (sem decodificador, cai na cor).
    if (ctx.procedurais) {
      for (const t of camposDaProcedural(cor.fonte.receita, {
        escalaMetros: m.mapeamento.sizeM,
        rotacao: m.mapeamento.rotacaoGraus,
        deslocamento: [m.mapeamento.deslocamentoM[0], m.mapeamento.deslocamentoM[1]],
        repetir: m.mapeamento.repetir,
      }).textures ?? []) adicionar(t.slot, t.textureId);
    }
  }
  // `usuario` e fontes sem bytes conhecidos ficam na cor (como antes).
  for (const [chave, slot] of SLOTS_DO_CONTRATO) {
    if (chave === 'cor') continue;
    const ref = m.texturas[chave];
    if (ref) adicionar(slot, idDaEmbutida(ref, ctx));
  }
  if (campos.length === 0) return null;
  return { textures: campos, textureMapping: mapeamentoDoContrato(m) };
}

/** Passo 1 — material base de cada alvo (projeto, componente ou bloco), como o 3D lê hoje. `null` = chamador usa o principal. */
function materialBase(ctx: ContextoMaterial, alvo: AlvoMaterial): Resolucao | null {
  if (alvo.tipo === 'projeto') {
    const m = ctx.materiais[alvo.materialId];
    if (!m) return null;
    return { material: deMaterialDoProjeto(m), idBase: alvo.materialId, sufixo: '', semUv: false, duplaFace: false };
  }
  if (alvo.tipo === 'componente') {
    // O material do projeto vence o da biblioteca (mesma precedência de `materialNoProjeto`/`sceneExport`).
    const doProjeto = ctx.materiais[alvo.materialId];
    const m = doProjeto ?? ctx.componentes[alvo.materialId];
    if (!m) return null;
    let material = doProjeto ? deMaterialDoProjeto(doProjeto) : deMaterialDeComponente(m);
    // B3.6: o 3D pinta os acabamentos da biblioteca com a textura procedural (`obterTexturasAcabamento`, pelo id do
    // material — inclusive quando o projeto sobrescreve o acabamento sem `aparencia.textura`); o contrato recebe a mesma
    // receita como cor planar em metros. Acabamento sem receita (ou material do projeto com catálogo) continua como está.
    if (ctx.procedurais && material.texturas.cor === undefined && ctx.acabamentosProcedurais?.has(alvo.materialId)) {
      material = {
        ...material,
        texturas: { ...material.texturas, cor: { fonte: { tipo: 'procedural', receita: alvo.materialId } } },
        mapeamento: { modo: 'planar-mundo', sizeM: SIZE_M_ACABAMENTO_PROCEDURAL, rotacaoGraus: 0, deslocamentoM: [0, 0], repetir: true },
      };
    }
    return { material, idBase: alvo.materialId, sufixo: '', semUv: false, duplaFace: false };
  }
  const asset = ctx.assets[alvo.assetId];
  const fm = asset?.materials[alvo.fmIndex];
  if (!asset || !fm) return null;
  const doProjeto = ctx.materiais[fm.id];
  const doBloco = deMaterialDeBloco(asset, fm);
  // Sem material do projeto, a embutida só entra se estiver aprovada (limites/orçamento); até lá o material fica na cor.
  let material = doProjeto ? deMaterialDoProjeto(doProjeto) : { ...doBloco, texturas: {} };
  // O bloco manda no metal do seu próprio material (`fm.metallic`), como em `sceneBlocos.ts`.
  if (fm.metallic !== undefined && Number.isFinite(fm.metallic) && fm.metallic > 0) material = { ...material, metal: Math.min(1, fm.metallic) };
  // O `Material` do projeto criado pelo comando é um espelho do bloco (não guarda emissivo): o emissivo do importado vale.
  if (doProjeto && doBloco.emissivo) material = { ...material, emissivo: doBloco.emissivo };
  // A textura de catálogo do material do projeto vence a embutida; sem UVs a embutida não entra (variante `#nu`).
  // Procedurais ficam de fora do caminho de bloco neste passo: `sceneBlocos.ts` não registra `SceneTexture` procedural,
  // então o material segue na cor/embutida (nunca um `textureId` sem textura no contrato).
  const projetoTemTextura = doProjeto !== undefined && camposDeTextura(material, ctx.procedurais ? { ...ctx, procedurais: false } : ctx) !== null;
  // Todas as embutidas APROVADAS do material entram juntas (cor, normal, ORM→rugosidade/metal e oclusão); sem aprovação
  // a textura não é referenciada (nunca um `textureId` sem `SceneTexture` no contrato).
  const embutidasAprovadas: Partial<Record<SlotTextura, TexturaRef>> = {};
  for (const chave of SLOTS_DO_CONTRATO) {
    const ref = doBloco.texturas[chave[0]];
    if (ref?.fonte.tipo === 'embutida' && ctx.embutidas?.[ref.fonte.sha256] !== undefined) embutidasAprovadas[chave[0]] = ref;
  }
  if (!projetoTemTextura && !alvo.semUv && Object.keys(embutidasAprovadas).length > 0) {
    material = { ...material, texturas: { ...material.texturas, ...embutidasAprovadas }, mapeamento: { ...doBloco.mapeamento } };
  }
  return { material, idBase: fm.id, sufixo: '', semUv: alvo.semUv, duplaFace: alvo.duplaFace };
}

/**
 * Passo 3 — malha: sem UVs, remove as texturas `uv-da-malha` (sufixo `#nu`); grupo de dois lados (`#ds`). A ordem dos
 * sufixos é a de hoje: vidro antes, `#nu` depois, `#ds` por último.
 */
function aplicarMalha(r: Resolucao): Resolucao {
  let { material } = r;
  if (r.semUv) {
    if (material.mapeamento.modo === 'uv-da-malha' && Object.keys(material.texturas).length > 0) material = { ...material, texturas: {} };
    r = { ...r, material, sufixo: `${r.sufixo}#nu` };
  }
  if (r.duplaFace) r = { ...r, material: { ...r.material, duplaFace: true }, sufixo: `${r.sufixo}#ds` };
  return r;
}

/** Passo 4 — sobreposição da instância (`Furniture.sobreposicoes`/`Component.sobreposicoes`). */
function aplicarSobreposicaoDaInstancia(
  ctx: ContextoMaterial,
  alvo: AlvoMaterial,
  r: Resolucao,
  slot?: string,
): { resolucao: Resolucao; sobreposta: boolean; tinta?: string } {
  const instancia = alvo.tipo === 'projeto' ? undefined : alvo.instancia;
  const o = slot !== undefined ? instancia?.[slot] : undefined;
  if (!o) return { resolucao: r, sobreposta: false };
  if (o.tipo === 'ajuste') {
    const resolucao = { ...r, material: aplicarSobreposicao(r.material, o) };
    // `cor` explícita do ajuste vira TINT da textura embutida (ver `tinta` na saída).
    const tinta = typeof o.cor === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.cor) ? o.cor : undefined;
    return { resolucao, sobreposta: true, ...(tinta !== undefined ? { tinta } : {}) };
  }
  const ref = ctx.materiais[o.materialId];
  if (!ref) {
    ctx.aviso?.({ codigo: 'sobreposicao_orfa', materialId: o.materialId, detalhe: `sobreposição ${slot} aponta para material inexistente: ${o.materialId}` });
    return { resolucao: r, sobreposta: false };
  }
  // `ref` troca o material inteiro, mantendo o que a malha exige (`duplaFace`/`semUv` do passo 3).
  let material = deMaterialDoProjeto(ref);
  if (r.semUv && material.mapeamento.modo === 'uv-da-malha') material = { ...material, texturas: {} };
  if (r.duplaFace) material = { ...material, duplaFace: true };
  return { resolucao: { ...r, material }, sobreposta: true };
}

/** Material resolvido de um alvo, ou `null` quando o material/asset não existe (o chamador cai no principal). */
export function resolverMaterial(ctx: ContextoMaterial, alvo: AlvoMaterial, slot?: string): MaterialResolvido | null {
  const base = materialBase(ctx, alvo);
  if (!base) return null;
  let r: Resolucao = base;

  // Passo 2 — vidro tingido: tipo desconhecido é ignorado (cai no base, como hoje).
  if (alvo.tipo === 'projeto' && alvo.vidro !== undefined) {
    const ap = ctx.vidro[alvo.vidro];
    if (ap) {
      const gloss = ap.gloss ?? r.material.gloss;
      r = { ...r, material: { ...r.material, cor: ap.color, opacidade: ap.opacity, gloss }, sufixo: `${r.sufixo}#${alvo.vidro}` };
    }
  }

  r = aplicarMalha(r);
  const { resolucao, sobreposta, tinta } = aplicarSobreposicaoDaInstancia(ctx, alvo, r, slot);
  r = resolucao;

  // Passo 5 — saída: mesma chave para o mesmo conteúdo; id legado + sufixos (+ `~chave` só com sobreposição).
  const chave = chaveDeConteudo(r.material);
  const id = `${r.idBase}${r.sufixo}${sobreposta ? `~${chave}` : ''}`;
  // Blocos: procedural não entra no contrato (sem registro de `SceneTexture` em `sceneBlocos.ts`); cor/embutida como antes.
  const ctxDoContrato = alvo.tipo === 'bloco' && ctx.procedurais ? { ...ctx, procedurais: false } : ctx;
  const campos = camposDeTextura(r.material, ctxDoContrato);
  // W9r: o `gloss` do contrato vem da função única (paridade da rugosidade com o 3D), não do `gloss` cru do modelo.
  const scene: SceneMaterial = {
    ...paraSceneMaterial(id, r.material),
    gloss: glossDoContrato(r.material.gloss, r.material.rugosidade),
    ...(campos ?? {}),
  };
  // `paraSceneMaterial` zera o fator de uma textura embutida (os bytes já trazem a cor), mas um ajuste de cor explícito
  // do usuário é um TINT: o contrato multiplica `color` pela textura em linear (CONTRATO-CENA §3.4).
  if (tinta !== undefined) scene.color = tinta;
  const texturas = Object.values(r.material.texturas).filter((t): t is TexturaRef => t !== undefined);
  return { id, chave, material: r.material, scene, texturas };
}
