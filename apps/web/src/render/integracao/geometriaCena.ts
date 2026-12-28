/**
 * Extração da geometria da cena do render, sem tocar no editor nem na interface: serve ao worker de cena
 * (`cenaWorker.ts`) e aos testes de equivalência. Mantém a `ModelScene` headless e o cache de extração por entidade entre
 * os pedidos, então editar um elemento refaz só o nível dele (e os vizinhos por cota) e só as entidades cujo CONTEÚDO
 * mudou (a impressão digital do trecho, ver `cacheExtracaoCena.ts`).
 *
 * É a mesma montagem de `cenaHost.cenaFonte` + `extractElementMeshes`; a diferença é que aqui a resolução de nível é sempre a
 * do motor (`resolveLevelTs`), porque o worker não tem o `editor`.
 */

import type { Project } from '@hestia/model';
import { resolveLevelTs } from '@hestia/engine';
import { ModelScene, conteudoDeVegetacao } from '@hestia/render';
import type { SceneMesh } from '@hestia/plugin-api';
import { CacheExtracaoCena } from '../../plugins/cacheExtracaoCena.ts';
import { contextoDeExtracao, extractElementMeshes } from '../../plugins/sceneExport.ts';
import { projetoIgualSemRender } from './cacheCena.ts';
import { extrairComponentesLocais, usarInstanciasComponentes } from './componentesLocais.ts';

export type VegetacaoDaCena = ReturnType<typeof conteudoDeVegetacao>;

export class ExtratorDeGeometria {
  private cena: ModelScene | null = null;
  private projeto: Project | null = null;
  private chaveOcultos = '';
  private semComponentes = false;
  private readonly cache = new CacheExtracaoCena();
  /** Matrizes local→mundo dos componentes deduplicados da última extração. */
  ultimosTransforms: Map<string, number[]> = new Map();

  /** Acertos/faltas do cache por entidade (diagnóstico e testes). */
  estatisticas(): { acertos: number; faltas: number; tamanho: number } {
    return this.cache.estatisticas();
  }

  resetarEstatisticas(): void {
    this.cache.resetarEstatisticas();
  }

  /**
   * Malhas por id do projeto `p` com os elementos `ocultos` escondidos (Hide in View). Lança o que a resolução lançar
   * (p.ex. kernel ainda carregando): quem chama decide esperar ou cair no caminho síncrono.
   */
  extrair(p: Project, ocultos: readonly string[] = []): Map<string, SceneMesh> {
    const chave = [...ocultos].sort().join(',');
    const { materialPrincipal, materiaisValidos } = contextoDeExtracao(p);
    const querInstancias = usarInstanciasComponentes();
    let comp: { meshes: Map<string, SceneMesh>; transforms: Map<string, number[]> } | null = null;
    if (querInstancias) {
      try {
        comp = extrairComponentesLocais(p, ocultos.length > 0 ? new Set(ocultos) : new Set(), undefined, materiaisValidos);
      } catch {
        comp = null;
      }
    }
    const semComp = comp !== null;
    if (!this.cena || !projetoIgualSemRender(this.projeto, p) || this.chaveOcultos !== chave || this.semComponentes !== semComp) {
      const cena = this.cena ?? new ModelScene({ moveis: { sincrono: true } });
      const niveis = p.levels.map((l) => resolveLevelTs(p, l.id));
      cena.update(p, niveis, {
        edges: false,
        shadows: true,
        dark: false,
        semArestas: true,
        semComponentes: semComp,
        ...(ocultos.length > 0 ? { hidden: new Set(ocultos) } : {}),
      });
      this.cena = cena;
      this.projeto = p;
      this.chaveOcultos = chave;
      this.semComponentes = semComp;
    }
    const meshes = extractElementMeshes(this.cena!.scene, (id) => materialPrincipal.get(id) ?? null, materiaisValidos, this.cache);
    if (comp) {
      for (const [id, mesh] of comp.meshes) meshes.set(id, mesh);
      this.ultimosTransforms = comp.transforms;
    } else {
      this.ultimosTransforms = new Map();
    }
    return meshes;
  }

  /** Extrai também a vegetação por instâncias dentro do worker (0.3.0), tirando `meshHashOf` das árvores da thread principal. */
  extrairVegetacao(p: Project, ocultos: readonly string[] = []): VegetacaoDaCena {
    return conteudoDeVegetacao(p, ocultos.length > 0 ? new Set(ocultos) : undefined);
  }

  limpar(): void {
    this.cena?.dispose();
    this.cena = null;
    this.projeto = null;
    this.chaveOcultos = '';
    this.semComponentes = false;
    this.ultimosTransforms = new Map();
    this.cache.limpar();
  }
}
