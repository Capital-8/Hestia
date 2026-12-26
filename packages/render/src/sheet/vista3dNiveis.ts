import * as THREE from 'three';
import { assinaturasDoProjeto, hashTexto, resolveLevel, type ResolvedLevel } from '@hestia/engine';
import { view3dOf, type Id, type Project } from '@hestia/model';
import { ModelScene, type VetoresDaCena } from '../model3d/scene3d.ts';
import { assinaturaDoSitio } from './vista3dCache.ts';
import { CATEGORIAS_DO_EDIFICIO, eixosDasRedes, ehDeRede, temInstalacoes } from './vista3dRedes.ts';

/**
 * Gerenciador incremental de vetores 3D por pavimento (`levelId`) + parte `'__global__'`.
 * Evita refazer o merge de GPU (`lotes.atualizar`) e re-exportar os 11 pavimentos não alterados
 * após uma edição local.
 */

export const CHAVE_PARTE_GLOBAL = '__global__';

export interface ConjuntoPartesVetores {
  chaves: Map<string, string>;
  partes: Map<string, VetoresDaCena>;
  sujas: string[];
  removidas: string[];
  box: THREE.Box3;
  boxEnquadramento: THREE.Box3;
  unifilar: boolean;
  eixos?: ReturnType<typeof eixosDasRedes>;
}

const TERRENO_VASTO = 3;

function caixaEnquadramento(box: THREE.Box3, boxEdificacao?: THREE.Box3): THREE.Box3 {
  if (!boxEdificacao || boxEdificacao.isEmpty()) return box.clone();
  const lado = (b: THREE.Box3): number => Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
  return (lado(box) > TERRENO_VASTO * lado(boxEdificacao) ? boxEdificacao : box).clone();
}

export function chavesPorParteVista3d(p: Project, isometrico: boolean): Map<string, string> {
  const vista = view3dOf(p);
  const ocultas = Object.entries(vista.overrides ?? {})
    .filter(([, v]) => v?.visible === false)
    .map(([k]) => k)
    .sort()
    .join(',');
  const a = assinaturasDoProjeto(p);
  const unifilar = isometrico && temInstalacoes(p);
  const telhados = a.comTelhado.map((id) => a.nivel.get(id) ?? '-').join('|');
  const out = new Map<string, string>();
  a.ordem.forEach((id, i) => {
    const abaixo = i > 0 ? (a.nivel.get(a.ordem[i - 1]!) ?? '-') : '-';
    const atual = a.nivel.get(id) ?? '-';
    const acima = i < a.ordem.length - 1 ? (a.nivel.get(a.ordem[i + 1]!) ?? '-') : '-';
    const deTelhado = a.anexadosAoTelhado.has(id) ? telhados : '-';
    out.set(id, hashTexto([isometrico ? 'iso' : '3d', unifilar ? 'uni' : 'full', ocultas, a.global, abaixo, atual, acima, deTelhado].join('\u0001')));
  });
  // A parte global leva o que não é grupo de nível (guarda-corpo, cortina, massa, placas, terreno, divisas), e isso vem
  // de elementos de qualquer nível: ela segue todos. Redefinir sem mudar a geometria não custa recálculo no Wasm.
  const niveis = a.ordem.map((id) => a.nivel.get(id) ?? '-').join('|');
  out.set(
    CHAVE_PARTE_GLOBAL,
    hashTexto([isometrico ? 'iso' : '3d', unifilar ? 'uni' : 'full', ocultas, a.global, a.horizontais, niveis, assinaturaDoSitio(p)].join('\u0001')),
  );
  return out;
}

export class ConstrutorVetoresPorParte {
  private cena: ModelScene | null = null;
  private isometrico = false;
  private ultimasChaves = new Map<string, string>();
  private ultimasPartes = new Map<string, VetoresDaCena>();
  private ultimasMalhas: ReadonlyMap<string, object> = new Map();

  /**
   * Atualiza a cena 3D (somente vetores, sem merge GPU) e devolve o mapa de partes.
   * Só re-exporta os pavimentos cuja chave mudou (`sujas`), reaproveitando os demais.
   */
  atualizar(
    p: Project,
    isometrico: boolean,
    resolvidos?: ReadonlyMap<Id, ResolvedLevel>,
  ): ConjuntoPartesVetores {
    const vista = view3dOf(p);
    let overrides = vista.overrides;
    if (isometrico && temInstalacoes(p)) {
      overrides = { ...overrides };
      for (const cat of CATEGORIAS_DO_EDIFICIO) overrides[cat] = { ...overrides[cat], visible: false };
    }
    const unifilar = isometrico && temInstalacoes(p);
    const elementos = unifilar
      ? Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !ehDeRede(p, e)))
      : p.elements;
    const projetoDeLinhas: Project = {
      ...p,
      elements: elementos,
      view3d: { ...vista, style: 'hiddenLine', edges: true, overrides },
    };

    if (!this.cena || this.isometrico !== isometrico) {
      this.cena?.dispose();
      this.cena = new ModelScene({ semVegetacao: true, somenteVetores: true });
      this.isometrico = isometrico;
      this.ultimasChaves.clear();
      this.ultimasPartes.clear();
      this.ultimasMalhas = new Map();
    }

    const chaves = chavesPorParteVista3d(p, isometrico);
    const sujasSet = new Set<string>();
    for (const [id, k] of chaves) {
      if (this.ultimasChaves.get(id) !== k || !this.ultimasPartes.has(id)) sujasSet.add(id);
    }
    const removidas: string[] = [];
    for (const id of [...this.ultimasPartes.keys()]) {
      if (!chaves.has(id)) {
        removidas.push(id);
        this.ultimasPartes.delete(id);
        this.ultimasChaves.delete(id);
      }
    }

    if (sujasSet.size > 0 || removidas.length > 0) {
      const levels = p.levels.map((l) => resolvidos?.get(l.id) ?? resolveLevel(projetoDeLinhas, l.id));
      this.cena.update(projetoDeLinhas, levels, { dark: false, edges: true, shadows: false });
      // A cena pode refazer um nível por decisão do projeto inteiro (orçamento de arestas, nível de detalhe), que a chave
      // da parte não vê: nível com malha nova é exportado de novo.
      const malhas = this.cena.malhasDosNiveis();
      for (const [id, malha] of malhas) if (this.ultimasMalhas.get(id) !== malha) sujasSet.add(id);
      this.ultimasMalhas = malhas;
      const exportadas = this.cena.exportarVetoresPorParte(sujasSet);
      for (const [id, v] of exportadas) {
        this.ultimasPartes.set(id, v);
      }
      this.ultimasChaves = chaves;
    }

    const box = new THREE.Box3();
    const boxEdificacao = new THREE.Box3();
    for (const v of this.ultimasPartes.values()) {
      if (!v.box.isEmpty()) box.union(v.box);
      if (v.boxEdificacao && !v.boxEdificacao.isEmpty()) boxEdificacao.union(v.boxEdificacao);
    }
    const eixos = unifilar ? eixosDasRedes(p) : undefined;
    if (eixos) {
      const q = new THREE.Vector3();
      for (const e of eixos) {
        box.expandByPoint(q.fromArray(e.a)).expandByPoint(q.fromArray(e.b));
        boxEdificacao.expandByPoint(q.fromArray(e.a)).expandByPoint(q.fromArray(e.b));
      }
    }
    return {
      chaves,
      partes: this.ultimasPartes,
      sujas: [...sujasSet],
      removidas,
      box,
      boxEnquadramento: caixaEnquadramento(box, boxEdificacao.isEmpty() ? undefined : boxEdificacao),
      unifilar,
      ...(eixos ? { eixos } : {}),
    };
  }

  limpar(): void {
    this.cena?.dispose();
    this.cena = null;
    this.ultimasChaves.clear();
    this.ultimasPartes.clear();
    this.ultimasMalhas = new Map();
  }
}
