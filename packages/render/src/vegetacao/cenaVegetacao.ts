import { plantasAssentadas, type Trepada } from '@hestia/engine';
import { isTrepadeira, ventoDoProjeto, type Id, type Project } from '@hestia/model';
import { obterEspecieVegetacao, type EspecieVegetacao } from './catalogo.ts';
import { gerarMalhaVegetacao } from './gerador.ts';
import { trepadaComEspecie, type FolhaDaEspecie } from './trepadeiraFolha.ts';
import { malhaDoTrecho, trechosDaTrepada } from './trepadeiraMalha.ts';
import { converterMalha, malhaDeAtivo, referenciaDaMalha, type MalhaDeCena } from './malhaDeCena.ts';
import { registrarMateriaisEspecie, type CenaSnapshotVegetacao } from './exportaEstudio.ts';

/**
 * Vegetação do projeto no contrato de cena do render (0.3.0), por INSTÂNCIAS: um ativo por espécie e nível de detalhe
 * (`vegetation_asset`, invisível) e uma entidade `vegetation` por planta, só com o hash da malha compartilhada e a
 * matriz. O vento da cena vai em `overrides.__hestia_wind`. Nada aqui gera uma malha por planta.
 */

type Entidade = Record<string, unknown>;

export interface ConteudoVegetacao {
  entities: Entidade[];
  materials: Array<Record<string, unknown>>;
  textures: Array<Record<string, unknown>>;
  overrides: Record<string, { params: Record<string, unknown> }>;
  /** Contagens para diagnóstico e testes. */
  resumo: { plantas: number; especies: number; folhasTrepadeira: number };
}

/** Matriz 4x4 (colunas) de uma instância: giro em Z, escala horizontal e vertical, posição. */
export function matrizDaInstancia(x: number, y: number, z: number, giro: number, sxy: number, sz: number): number[] {
  const c = Math.cos(giro) * sxy;
  const s = Math.sin(giro) * sxy;
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, sz, 0, x, y, z, 1];
}

function classeVentoDaEspecie(sp: EspecieVegetacao): 'palm' | 'tree' | 'shrub' | 'hedge' {
  if (sp.grupo === 'palmeiras') return 'palm';
  if (sp.grupo === 'arvores') return 'tree';
  return 'shrub';
}

/** Valor estável em [0, 1) a partir do id: a mesma planta balança sempre igual, plantas diferentes fora de sincronia. */
function sorteioDoId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function nomeInstancia(sp: EspecieVegetacao, id: string): string {
  const k = classeVentoDaEspecie(sp);
  const fase = sorteioDoId(id);
  // Cada planta também cede um pouco mais ou menos que a vizinha (±15%).
  const amplitude = sp.pesoVento * (0.85 + 0.3 * sorteioDoId(`${id}#a`));
  return `veg|t=ffffff|w=${fase.toFixed(3)}|a=${amplitude.toFixed(2)}${sp.grupo === 'palmeiras' ? '|p=1' : ''}|k=${k}`; // units-ok: nome interno do material de vento na cena, não é texto de tela
}

/**
 * Parâmetros de vento do projeto para o motor (`__hestia_wind`). As chaves novas só saem quando o campo existe no
 * projeto: um arquivo antigo (ou um projeto sem `vento`) mantém exatamente as quatro chaves de sempre. O tempo do vídeo
 * continua sendo fornecido pelo motor; nada de `windTimeSec` aqui.
 */
export function paramsDeVento(p: Project): Record<string, unknown> {
  const v = ventoDoProjeto(p);
  const out: Record<string, unknown> = {
    windEnabled: v.ativo,
    windSpeedKmh: v.velocidadeKmh,
    windDirDeg: v.direcaoGraus,
    windFollowSun: v.seguirSol,
  };
  const raw = p.vento;
  if (raw?.rajadas !== undefined) out.windGust = v.rajadas;
  if (raw?.periodoLacoSegundos !== undefined) out.windLoopSec = v.periodoLacoSegundos;
  if (raw?.previaAoVivo !== undefined) out.windPreviewLive = v.previaAoVivo;
  if (raw?.desfoqueDeMovimento !== undefined) out.windMotionBlur = v.desfoqueDeMovimento;
  if (raw?.animarNaCaptura !== undefined) out.windAnimateCapture = v.animarNaCaptura;
  return out;
}

/** Os três níveis de um ativo (invisíveis, com a malha completa); o `name` do lod0 aponta os outros pelos hashes reais. */
function ativosDaEspecie(chave: string, materialIds: string[], a0: MalhaDeCena, a1: MalhaDeCena, a2: MalhaDeCena): Entidade[] {
  const ativo = (lod: 0 | 1 | 2, mesh: MalhaDeCena, name?: string): Entidade => ({
    id: `asset_lod${lod}_${chave}`, kind: 'vegetation_asset', ...(name ? { name } : {}), visible: false,
    transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds, mesh,
  });
  return [ativo(1, a1), ativo(2, a2), ativo(0, a0, `l1=${a1.hash}|l2=${a2.hash}`)];
}

interface TrechoDeCena {
  origem: [number, number, number];
  lods: [MalhaDeCena, MalhaDeCena, MalhaDeCena];
}

/** A malha de uma trepadeira é única: guardada pela própria geração (editar outra coisa não a refaz nem refaz o hash). */
const TRECHOS = new WeakMap<Trepada, TrechoDeCena[]>();

function trechosDaCena(t: Trepada, folha: FolhaDaEspecie, mats: Record<string, string>): TrechoDeCena[] {
  let r = TRECHOS.get(t);
  if (!r) {
    r = trechosDaTrepada(t).map(({ parte, origem }) => {
      const lod = (n: 0 | 1 | 2): MalhaDeCena => converterMalha(malhaDoTrecho(parte, folha, origem, n), mats);
      return { origem, lods: [lod(0), lod(1), lod(2)] };
    });
    TRECHOS.set(t, r);
  }
  return r;
}

export function conteudoDeVegetacao(p: Project, ocultos?: ReadonlySet<Id>): ConteudoVegetacao {
  const plantas = plantasAssentadas(p, ocultos);
  const trepadeiras = Object.values(p.elements).filter(isTrepadeira).filter((t) => !ocultos?.has(t.id));
  const out: ConteudoVegetacao = { entities: [], materials: [], textures: [], overrides: {}, resumo: { plantas: plantas.length, especies: 0, folhasTrepadeira: 0 } };
  if (plantas.length === 0 && trepadeiras.length === 0) return out;
  const texVistas = new Set<string>();
  const matVistas = new Set<string>();
  const materiaisDa = new Map<string, Record<string, string>>();

  const matsEspecie = (sp: EspecieVegetacao): Record<string, string> => {
    let m = materiaisDa.get(sp.id);
    if (!m) {
      m = registrarMateriaisEspecie(sp, out.materials, out.textures, texVistas, matVistas) as unknown as Record<string, string>;
      materiaisDa.set(sp.id, m);
    }
    return m;
  };

  const porEspecie = new Map<string, typeof plantas>();
  for (const q of plantas) {
    const l = porEspecie.get(q.especieId);
    if (l) l.push(q);
    else porEspecie.set(q.especieId, [q]);
  }
  for (const [id, lista] of porEspecie) {
    const sp = obterEspecieVegetacao(id);
    const mats = matsEspecie(sp);
    const malha = gerarMalhaVegetacao({ especieId: sp.id, variacao: 0, idade: 'adulta' });
    const a0 = malhaDeAtivo(`${sp.id}|0`, malha.lod0, mats);
    const a1 = malhaDeAtivo(`${sp.id}|1`, malha.lod1, mats);
    const a2 = malhaDeAtivo(`${sp.id}|2`, malha.lod2, mats);
    out.entities.push(...ativosDaEspecie(sp.id, Object.values(mats), a0, a1, a2));
    const ref = referenciaDaMalha(a0);
    const ids = Object.values(mats);
    for (const q of lista) {
      const sxy = q.copa / malha.diametroCopaM;
      const sz = q.altura / malha.alturaM;
      out.entities.push({
        id: `veg:${q.id}`,
        kind: 'vegetation',
        name: nomeInstancia(sp, q.id),
        visible: true,
        transform: matrizDaInstancia(q.at.x, q.at.y, q.z, q.giro, sxy, sz),
        materialIds: ids,
        mesh: ref,
      });
    }
  }
  out.resumo.especies = porEspecie.size;

  for (const t of trepadeiras) {
    const { trepada, folha, especie: sp } = trepadaComEspecie(p, t);
    if (trepada.folhas.length === 0) continue;
    const mats = matsEspecie(sp);
    const ids = Object.values(mats);
    trechosDaCena(trepada, folha, mats).forEach((trecho, k) => {
      const chave = `vine_${t.id}_${k}`;
      out.entities.push(...ativosDaEspecie(chave, ids, ...trecho.lods));
      out.entities.push({
        id: `vine:${t.id}:${k}`,
        kind: 'vine',
        name: nomeInstancia(sp, `${t.id}:${k}`),
        visible: true,
        transform: matrizDaInstancia(trecho.origem[0], trecho.origem[1], trecho.origem[2], 0, 1, 1),
        materialIds: ids,
        mesh: referenciaDaMalha(trecho.lods[0]),
      });
    });
    out.resumo.folhasTrepadeira += trepada.folhas.length;
  }
  out.overrides['__hestia_wind'] = { params: paramsDeVento(p) };
  return out;
}

export type { CenaSnapshotVegetacao };
