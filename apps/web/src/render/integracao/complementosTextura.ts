/**
 * W56 — mapas complementares da biblioteca/catálogo no caminho do render.
 *
 * Uma textura `basica:<id>` (madeira, pedra, cerâmica e tijolo empacotados no app) traz só a COR no `.webp`; o item
 * homônimo do catálogo online pode trazer `NormalDX` e `Roughness`. O exportador (`sceneExport`) emite a cor procedural
 * e a escala do material, mas não consulta o catálogo para o `basica:`. Este passo, já no caminho da view Render
 * (`cenaHost`), completa os slots que faltam com o MESMO `textureMapping` (escala em metros, rotação, deslocamento e
 * repetição) e registra as `SceneTexture` correspondentes. É puro: não baixa nem gera bytes.
 *
 * Fica de fora: cor (os bytes empacotados são a cor do 3D), materiais de bloco (`uvSource: 'mesh'`), materiais sem mapa
 * de cor no fio (web/WASM com `procedurais: false`) e categorias sem textura de origem (concreto/tecido do projeto).
 */
import type { TexturasCatalogo } from '@hestia/io';
import { TEXTURAS_BASICAS_MAPAS, type Project } from '@hestia/model';
import type { SceneContent, SceneMaterial } from '@hestia/plugin-api';
import { idTexturaProcedural, texturaProcedural, texturasDaImagem } from '../../plugins/sceneTexturas.ts';

const PREFIXO_BASICA = 'basica:';
const PREFIXO_CATALOGO = 'catalogo:';

/** O `imagemId` de um material precisa do catálogo online? `catalogo:` sempre; `basica:` para normal/rugosidade. */
export function imagemUsaCatalogo(imagemId: string | undefined): boolean {
  return typeof imagemId === 'string' && (imagemId.startsWith(PREFIXO_CATALOGO) || imagemId.startsWith(PREFIXO_BASICA));
}

export interface OpcoesComplementosTextura {
  catalogo: TexturasCatalogo | null;
  base: string;
  /** Em desktop, injeta também mapas locais empacotados (`_NormalGL`/`_Roughness`/`_AO`) quando faltarem no catálogo. */
  locais?: boolean;
}

interface DeclaracaoBasica {
  /** Id do item no catálogo (`basica:Wood022` → `Wood022`). */
  id: string;
  escalaMetros: number;
  rotacao: number;
  deslocamento: [number, number];
  repetir: boolean;
  variacao?: boolean;
}

function declaracoesBasicas(projeto: Project): Map<string, DeclaracaoBasica> {
  const out = new Map<string, DeclaracaoBasica>();
  for (const m of Object.values(projeto.materials)) {
    const t = m.aparencia?.textura;
    if (!t || !t.imagemId.startsWith(PREFIXO_BASICA)) continue;
    out.set(m.id, {
      id: t.imagemId.slice(PREFIXO_BASICA.length),
      escalaMetros: t.escalaMetros,
      rotacao: t.rotacao,
      deslocamento: [t.deslocamento[0], t.deslocamento[1]],
      repetir: t.repetir,
      ...(t.variacao === true ? { variacao: true } : {}),
    });
  }
  return out;
}

/** Id do material sem os sufixos de variante (`#smoke`, `#nu`, `~hash`). */
function idBase(id: string): string {
  const i = id.search(/[#~]/);
  return i > 0 ? id.slice(0, i) : id;
}

/**
 * Completa os mapas de normal/rugosidade dos materiais `basica:` a partir do catálogo e (quando `locais` está ativo)
 * dos `.webp` CC0 empacotados em `/texturas-basicas/`, na escala do material. Devolve o MESMO objeto quando não há o
 * que completar.
 */
export function completarMapasDaBiblioteca<T extends SceneContent>(
  conteudo: T,
  projeto: Project,
  opcoes: OpcoesComplementosTextura,
): T {
  if (!opcoes.catalogo && !opcoes.locais) return conteudo;
  const declaracoes = declaracoesBasicas(projeto);
  if (declaracoes.size === 0) return conteudo;

  const texturas = new Map(conteudo.textures.map((t) => [t.id, t]));
  let mudou = false;
  const materiais = conteudo.materials.map((m): SceneMaterial => {
    if (m.uvSource === 'mesh') return m;
    const decl = declaracoes.get(idBase(m.id));
    if (!decl) return m;
    // Só completa quem já tem a cor no fio (a procedural `basica:`); sem cor, os mapas extras não têm a que se colar.
    const existentes = new Set((m.textures ?? []).map((t) => t.slot));
    if (!existentes.has('color')) return m;
    const mapeamento = m.textureMapping ?? {
      scaleMeters: decl.escalaMetros,
      rotationDeg: decl.rotacao,
      offsetMeters: decl.deslocamento,
      repeat: decl.repetir,
      ...(decl.variacao ? { variation: true } : {}),
    };
    const extras: Array<{ slot: 'normal' | 'roughness' | 'ao'; textureId: string }> = [];
    if (opcoes.catalogo) {
      const r = texturasDaImagem(`${PREFIXO_CATALOGO}${decl.id}`, {
        escalaMetros: mapeamento.scaleMeters,
        rotacao: mapeamento.rotationDeg,
        deslocamento: [mapeamento.offsetMeters[0], mapeamento.offsetMeters[1]],
        repetir: mapeamento.repeat,
        variacao: mapeamento.variation,
      }, opcoes.catalogo, opcoes.base);
      if (r) {
        const doCatalogo = (r.campos.textures ?? []).filter(
          (t): t is { slot: 'normal' | 'roughness' | 'ao'; textureId: string } =>
            (t.slot === 'normal' || t.slot === 'roughness' || t.slot === 'ao') && !existentes.has(t.slot),
        );
        const usados = new Set(doCatalogo.map((t) => t.textureId));
        for (const t of r.texturas) if (usados.has(t.id)) texturas.set(t.id, t);
        for (const e of doCatalogo) {
          existentes.add(e.slot);
          extras.push(e);
        }
      }
    }
    if (opcoes.locais) {
      const local = TEXTURAS_BASICAS_MAPAS[decl.id];
      if (local) {
        const candidatos: Array<{ slot: 'normal' | 'roughness' | 'ao'; receita: string; normalConv?: 'gl' }> = [
          { slot: 'normal', receita: `${PREFIXO_BASICA}${decl.id}_NormalGL`, normalConv: 'gl' },
          { slot: 'roughness', receita: `${PREFIXO_BASICA}${decl.id}_Roughness` },
          ...(local.ao ? [{ slot: 'ao' as const, receita: `${PREFIXO_BASICA}${decl.id}_AO` }] : []),
        ];
        for (const c of candidatos) {
          if (existentes.has(c.slot)) continue;
          const texId = idTexturaProcedural(c.receita);
          extras.push({ slot: c.slot, textureId: texId });
          if (!texturas.has(texId)) texturas.set(texId, texturaProcedural(c.receita, 'linear', c.normalConv));
          existentes.add(c.slot);
        }
      }
    }
    if (extras.length === 0) return m;
    mudou = true;
    return { ...m, textures: [...(m.textures ?? []), ...extras], textureMapping: mapeamento };
  });
  if (!mudou) return conteudo;
  return {
    ...conteudo,
    materials: materiais,
    textures: [...texturas.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}
