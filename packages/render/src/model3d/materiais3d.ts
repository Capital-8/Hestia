import * as THREE from 'three';
import {
  apresentacaoDe,
  emissivoCanonico,
  metalDoMaterial,
  rugosidadeDoContratoCanonica,
  view3dOf,
  type Apresentacao,
  type GraphicsCategory,
  type Material,
  type View3DSettings,
} from '@hestia/model';
import { mix } from '../plan/color.ts';
import { aplicarTexturaTriplanar, chaveDaTextura, type MapasTextura3D, type TexturasProvedor3D } from './texturas3d.ts';
import { obterTexturasAcabamento } from './texturasMobiliario.ts';

/** Cor do papel nas linhas ocultas: branco no claro e cinza escuro no escuro (a cor do chão escuro). */
const PAPER = { light: 0xffffff, dark: 0x2a2f36 };
const TRIPLANAR_ESCALA = 1.35;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * Injeta projeção box/triplanar no vertex shader usando `transformed` e `objectNormal` (em metros),
 * permitindo usar `map` e `bumpMap` em geometrias sem atributo `uv` (ex.: `SolidBatch`). A escala e a rotação vêm do
 * mapeamento do material (metros reais, como no render): o mesmo bitmap é compartilhado entre peças.
 */
export function aplicarMapeamentoTriplanar<T extends THREE.Material>(
  mat: T,
  textura?: { escalaMetros?: number; rotacao?: number } | null,
): T {
  const escala = typeof textura?.escalaMetros === 'number' && Number.isFinite(textura.escalaMetros) && textura.escalaMetros > 0
    ? textura.escalaMetros
    : 1 / TRIPLANAR_ESCALA;
  const rot = typeof textura?.rotacao === 'number' && Number.isFinite(textura.rotacao) ? textura.rotacao : 0;
  const rad = (rot * Math.PI) / 180;
  const uniformes = {
    triMapa: { value: new THREE.Vector4(1 / escala, Math.cos(rad), Math.sin(rad), TRIPLANAR_ESCALA) },
  };
  mat.customProgramCacheKey = () => 'triplanar-v2';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniformes);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
uniform vec4 triMapa;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vec4 triPos = vec4( transformed, 1.0 );
vec3 triNorm = objectNormal;
#ifdef USE_INSTANCING
  triPos = instanceMatrix * triPos;
  triNorm = mat3( instanceMatrix ) * triNorm;
#endif
vec3 absTriNorm = abs( triNorm );
vec2 triUv;
if ( absTriNorm.z >= absTriNorm.x && absTriNorm.z >= absTriNorm.y ) {
  triUv = triPos.xy;
} else if ( absTriNorm.y >= absTriNorm.x ) {
  triUv = triPos.xz;
} else {
  triUv = triPos.yz;
}
triUv = vec2( triMapa.y * triUv.x - triMapa.z * triUv.y, triMapa.z * triUv.x + triMapa.y * triUv.y ) * triMapa.x;
#ifdef USE_MAP
  vMapUv = ( mapTransform * vec3( triUv, 1.0 ) ).xy;
#endif
#ifdef USE_BUMPMAP
  vBumpMapUv = ( bumpMapTransform * vec3( triUv, 1.0 ) ).xy;
#endif`,
    );
  };
  return mat;
}

/** O que define o tipo dos materiais: a vista 3D, o tema e a apresentação por categoria (tom, clareamento e opacidade). */
export interface MarcoMateriais {
  view: View3DSettings;
  dark: boolean;
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
}

/**
 * Materiais da cena 3D por chave (estilo, tema, categoria, transparência, meio-tom, material). A atualização marca as chaves
 * que usa (`used`); as que ninguém usou saem (`descartarNaoUsados`). Um nível reaproveitado não chama os materiais de novo:
 * marca as chaves que usou quando foi montado (ver `scene3d.ts`, `montarNivel`).
 */
type TexturaPendente =
  | { kind: 'acabamento'; key: string; mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial; receita: string; textura?: { escalaMetros?: number; rotacao?: number } | null; temBaseCor: boolean }
  | { kind: 'imagem'; key: string; mat: THREE.MeshStandardMaterial; m: Material };

export class Materiais3D {
  private mats = new Map<string, THREE.Material>();
  /** Clones leves de texturas compartilhadas (compartilham pixels/source, isolam listeners `dispose` por renderer). */
  private texturasClonadas = new Map<THREE.Texture, THREE.Texture>();
  private pendentes: TexturaPendente[] = [];
  private aguardandoDownload: TexturaPendente[] = [];
  private pendentesChaves = new Set<string>();
  /** Chaves usadas desde o começo da atualização corrente. */
  used = new Set<string>();
  /** Chaves usadas na montagem do nível em curso (null fora da montagem). */
  noNivel: Set<string> | null = null;
  marco: MarcoMateriais = { view: view3dOf({}), dark: false };
  /** Texturas por imagem (só no estilo realista). Sem provedor ou com a textura ainda carregando, o material é o de sempre. */
  texturas: TexturasProvedor3D | null = null;
  /** Modo progressivo (opt-in para a vista interativa): cria materiais com cor base no 1º quadro e anexa texturas aos poucos. */
  texturasProgressivas = false;

  /** Devolve um clone da textura compartilhada pertencente a esta cena, evitando prender o `WebGLRenderer` no singleton global. */
  private clonarTextura(tex: THREE.Texture): THREE.Texture {
    let clone = this.texturasClonadas.get(tex);
    if (!clone) {
      clone = tex.clone();
      clone.needsUpdate = true;
      this.texturasClonadas.set(tex, clone);
    }
    return clone;
  }

  private clonarMapas(mapas: MapasTextura3D): MapasTextura3D {
    return {
      ...mapas,
      ...(mapas.cor ? { cor: this.clonarTextura(mapas.cor) } : {}),
      ...(mapas.normal ? { normal: this.clonarTextura(mapas.normal) } : {}),
      ...(mapas.rugosidade ? { rugosidade: this.clonarTextura(mapas.rugosidade) } : {}),
    };
  }

  get temTexturasPendentes(): boolean {
    return this.pendentes.length > 0;
  }

  /** Move itens que aguardavam download de volta à fila ativa (chamado quando o provedor baixa novos mapas). */
  acordarTexturas(): boolean {
    if (this.aguardandoDownload.length === 0) return this.pendentes.length > 0;
    const antigos = this.aguardandoDownload;
    this.aguardandoDownload = [];
    for (const item of antigos) {
      if (!this.mats.has(item.key) || this.pendentesChaves.has(item.key)) continue;
      this.pendentes.push(item);
      this.pendentesChaves.add(item.key);
    }
    return this.pendentes.length > 0;
  }

  /**
   * Processa até `maxPorQuadro` texturas pendentes, aplicando mapas no lugar (sem remontar geometria) e
   * pré-enviando para a GPU quando `renderer.initTexture` existir. Devolve `true` se ainda restam pendentes.
   */
  avancarTexturas(maxPorQuadro = 2, renderer?: { initTexture?: (tex: THREE.Texture) => void }): boolean {
    let feitos = 0;
    while (feitos < maxPorQuadro && this.pendentes.length > 0) {
      const item = this.pendentes.shift()!;
      this.pendentesChaves.delete(item.key);
      if (!this.mats.has(item.key)) continue;
      if (item.kind === 'acabamento') {
        const tex = obterTexturasAcabamento(item.receita);
        if (!tex?.map) {
          feitos++;
          continue;
        }
        const map = this.clonarTextura(tex.map);
        item.mat.map = map;
        let bumpMap: THREE.Texture | undefined;
        if (item.mat instanceof THREE.MeshStandardMaterial && tex.bumpMap) {
          bumpMap = this.clonarTextura(tex.bumpMap);
          item.mat.bumpMap = bumpMap;
          item.mat.bumpScale = 0.002;
        }
        if (item.mat instanceof THREE.MeshStandardMaterial) {
          item.mat.roughness = tex.roughness;
          item.mat.metalness = tex.metalness;
        }
        if (tex.opacity !== undefined && tex.opacity < 1) {
          item.mat.transparent = true;
          item.mat.opacity = tex.opacity;
        }
        item.mat.color.setHex(0xffffff);
        aplicarMapeamentoTriplanar(item.mat, item.textura);
        renderer?.initTexture?.(map);
        if (bumpMap) renderer?.initTexture?.(bumpMap);
        item.mat.needsUpdate = true;
        feitos++;
      } else {
        const m = item.m;
        const textura = m.aparencia?.textura;
        const escNormal = m.aparencia?.normalEscala ?? 1;
        if (textura && this.texturas) {
          const mapasOrig = this.texturas.obter(textura.imagemId);
          if (!mapasOrig) {
            this.aguardandoDownload.push(item);
            continue;
          }
          const mapas = this.clonarMapas(mapasOrig);
          aplicarTexturaTriplanar(item.mat, mapas, textura, 'mundo', escNormal);
          if (mapas.cor) renderer?.initTexture?.(mapas.cor);
          if (mapas.normal) renderer?.initTexture?.(mapas.normal);
          if (mapas.rugosidade) renderer?.initTexture?.(mapas.rugosidade);
          item.mat.needsUpdate = true;
          feitos++;
        } else if (this.texturas && (m.aparencia?.relevoMapa || m.aparencia?.rugosidadeMapa)) {
          const mn = m.aparencia.relevoMapa ? this.texturas.obter(m.aparencia.relevoMapa) : undefined;
          const mr = m.aparencia.rugosidadeMapa ? this.texturas.obter(m.aparencia.rugosidadeMapa) : undefined;
          if (!mn?.normal && !mr?.rugosidade) {
            this.aguardandoDownload.push(item);
            continue;
          }
          aplicarTexturaTriplanar(
            item.mat,
            {
              ...(mn?.normal ? { normal: mn.normal, convencaoNormal: mn.convencaoNormal } : {}),
              ...(mr?.rugosidade ? { rugosidade: mr.rugosidade } : {}),
            },
            { imagemId: m.aparencia.relevoMapa ?? m.aparencia.rugosidadeMapa!, escalaMetros: 0.6, rotacao: 0, deslocamento: [0, 0], repetir: true },
            'mundo',
            escNormal,
          );
          if (mn?.normal) renderer?.initTexture?.(mn.normal);
          if (mr?.rugosidade) renderer?.initTexture?.(mr.rugosidade);
          item.mat.needsUpdate = true;
          feitos++;
        }
      }
    }
    return this.pendentes.length > 0;
  }

  /** Material em cache com a chave dada; marca a chave como usada nesta atualização (e no nível em montagem). */
  cached<T extends THREE.Material>(key: string, make: () => T): T {
    this.used.add(key);
    this.noNivel?.add(key);
    let mat = this.mats.get(key) as T | undefined;
    if (!mat) {
      mat = make();
      this.mats.set(key, mat);
    }
    return mat;
  }

  /**
   * Material de uma face. Estilo realista: luz solar e brilho. Sombreado: cor do material com luz simples. Cores
   * consistentes: cor do material sem luz. Linhas ocultas: papel, com polygonOffset para as arestas não vazarem.
   * A substituição da categoria (cor, transparência, meio-tom) entra na chave: cada categoria tem seu material.
   */
  face(m: Material | undefined, cat: GraphicsCategory, fallback = '#999999'): THREE.Material {
    const { view, dark } = this.marco;
    const style = view.style;
    const ov = view.overrides[cat];
    const t = clamp01(ov.transparency);
    // Apresentação da categoria (plano de UX de 2026-11-23): clareamento mistura a cor com o papel e a opacidade entra
    // junto da transparência da vista. A vista efetiva (`viewComTons`) já combina a opacidade na transparência; quando
    // isso acontece, o valor da apresentação não é aplicado duas vezes.
    const ap = this.marco.apresentacoes?.[cat] ? apresentacaoDe(this.marco.apresentacoes[cat]) : undefined;
    const clareamento = ap ? (ap.clareamento ?? (ap.tone === 'halftone' ? 0.5 : 0)) : ov.halftone ? 0.5 : 0;
    const opacidade = ap ? clamp01(ap.opacidade ?? 1) : 1;
    const transparenciaAp = 1 - opacidade;
    const tEfetiva = t + 1e-9 >= transparenciaAp ? t : 1 - (1 - t) * opacidade;
    const paper = dark ? '#2a2f36' : '#ffffff';
    if (style === 'hiddenLine') {
      return this.cached(`${style}|${dark}|${cat}|${t}|${clareamento}|${opacidade}`, () => new THREE.MeshBasicMaterial({
        color: dark ? PAPER.dark : PAPER.light,
        transparent: 1 - tEfetiva < 1,
        opacity: 1 - tEfetiva,
        side: THREE.FrontSide,
        ...(opacidade < 1 ? { depthWrite: false } : {}),
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }));
    }
    const receita = m?.aparencia?.textura?.imagemId;
    const idAcabamento = receita?.startsWith('comp_') ? receita : m?.id?.startsWith('comp_') ? m.id : null;
    const adiarAcabamento = this.texturasProgressivas && idAcabamento !== null && !ov.color && clareamento === 0 && (style === 'realistic' || style === 'shaded');
    const tex = adiarAcabamento ? null : ((receita?.startsWith('comp_') ? obterTexturasAcabamento(receita) : null) ?? (m?.id ? obterTexturasAcabamento(m.id) : null));
    const gloss = m?.gloss ?? 0.1;
    const base = tex?.opacity ?? m?.opacity ?? 1;
    const colorOf = ov.color ?? m?.color ?? fallback;
    const color = clareamento > 0 ? mix(colorOf, paper, clareamento) : colorOf;
    // 0.2.9: o catálogo único declara `comp_*` como textura também nos componentes; o gerador procedural local
    // (`obterTexturasAcabamento`) traz cor + relevo, então ele vence o provedor genérico (que só tem a cor).
    const proceduralLocal = Boolean((tex?.map || adiarAcabamento) && m?.aparencia?.textura?.imagemId?.startsWith('comp_'));
    const adiarImagem = this.texturasProgressivas && style === 'realistic' && !proceduralLocal && Boolean(m?.aparencia?.textura || m?.aparencia?.relevoMapa || m?.aparencia?.rugosidadeMapa);
    const tx = style === 'realistic' && !proceduralLocal && !adiarImagem ? chaveDaTextura(m, this.texturas) : '';
    // Mapas procedurais do mobiliário (acabamentos de componentes): só quando o material não tem textura do catálogo.
    const usarMapa = Boolean(tex?.map && !tx && !ov.color && clareamento === 0 && (style === 'realistic' || style === 'shaded'));
    const emissivo = m?.aparencia?.emissivo;
    const key = [style, dark, cat, t, ov.color ?? '', ov.halftone, m?.id ?? '', m?.color ?? '', gloss, base, fallback, tx, m?.aparencia?.metal ?? '', m?.aparencia?.rugosidade ?? '', m?.aparencia?.textura?.escalaMetros ?? '', m?.aparencia?.textura?.rotacao ?? '', usarMapa || adiarAcabamento ? 'tex' : '', clareamento, opacidade, emissivo?.cor ?? '', emissivo?.forca ?? ''].join('|');
    return this.cached(key, () => {
      const opacity = base * (1 - tEfetiva);
      const corFinal = usarMapa ? 0xffffff : color;
      // `generic`: malha soldada sem normais por vértice; o sombreamento chapado sai das derivadas no shader.
      const props = {
        color: new THREE.Color(corFinal),
        transparent: opacity < 1,
        opacity,
        side: THREE.FrontSide,
        ...(cat === 'generic' ? { flatShading: true } : {}),
        ...(opacidade < 1 || (m?.id?.startsWith('comp_vidro_') && !(emissivo && emissivo.forca > 0)) ? { depthWrite: false } : {}),
      };
      if (style === 'realistic') {
        if (usarMapa && tex) {
          return aplicarMapeamentoTriplanar(new THREE.MeshStandardMaterial({
            ...props,
            ...(tex.map ? { map: this.clonarTextura(tex.map) } : {}),
            ...(tex.bumpMap ? { bumpMap: this.clonarTextura(tex.bumpMap), bumpScale: 0.002 } : {}),
            roughness: tex.roughness,
            metalness: tex.metalness,
          }), m?.aparencia?.textura);
        }
        const emissivoCan = emissivoCanonico(emissivo);
        const emissivoProps = emissivoCan && emissivoCan.forca > 0
          ? { emissive: new THREE.Color(emissivoCan.cor), emissiveIntensity: emissivoCan.forca }
          : {};
        const mat = new THREE.MeshStandardMaterial({
          ...props,
          ...emissivoProps,
          roughness: rugosidadeDoContratoCanonica(gloss, m?.aparencia?.rugosidade),
          metalness: m ? metalDoMaterial(m) : 0,
        });
        if (adiarAcabamento && idAcabamento && !this.pendentesChaves.has(key)) {
          this.pendentesChaves.add(key);
          this.pendentes.push({ kind: 'acabamento', key, mat, receita: idAcabamento, textura: m?.aparencia?.textura, temBaseCor: true });
          return mat;
        }
        if (adiarImagem && m && !this.pendentesChaves.has(key)) {
          this.pendentesChaves.add(key);
          this.pendentes.push({ kind: 'imagem', key, mat, m });
          return mat;
        }
        const textura = m?.aparencia?.textura;
        const mapasOrig = tx && textura ? this.texturas?.obter(textura.imagemId) : undefined;
        const escNormal = m?.aparencia?.normalEscala ?? 1;
        if (mapasOrig && textura) return aplicarTexturaTriplanar(mat, this.clonarMapas(mapasOrig), textura, 'mundo', escNormal);
        if (tx && this.texturas && (m?.aparencia?.relevoMapa || m?.aparencia?.rugosidadeMapa)) {
          const mn = m.aparencia.relevoMapa ? this.texturas.obter(m.aparencia.relevoMapa) : undefined;
          const mr = m.aparencia.rugosidadeMapa ? this.texturas.obter(m.aparencia.rugosidadeMapa) : undefined;
          if (mn?.normal || mr?.rugosidade) {
            return aplicarTexturaTriplanar(
              mat,
              {
                ...(mn?.normal ? { normal: this.clonarTextura(mn.normal), convencaoNormal: mn.convencaoNormal } : {}),
                ...(mr?.rugosidade ? { rugosidade: this.clonarTextura(mr.rugosidade) } : {}),
              },
              { imagemId: m.aparencia.relevoMapa ?? m.aparencia.rugosidadeMapa!, escalaMetros: 0.6, rotacao: 0, deslocamento: [0, 0], repetir: true },
              'mundo',
              escNormal,
            );
          }
        }
        return mat;
      }
      if (style === 'shaded' && usarMapa && tex?.map) {
        return aplicarMapeamentoTriplanar(new THREE.MeshLambertMaterial({ ...props, map: this.clonarTextura(tex.map) }), m?.aparencia?.textura);
      }
      if (style === 'shaded') {
        const mat = new THREE.MeshLambertMaterial(props);
        if (adiarAcabamento && idAcabamento && !this.pendentesChaves.has(key)) {
          this.pendentesChaves.add(key);
          this.pendentes.push({ kind: 'acabamento', key, mat, receita: idAcabamento, textura: m?.aparencia?.textura, temBaseCor: true });
        }
        return mat;
      }
      return new THREE.MeshBasicMaterial(props);
    });
  }

  /** Material das arestas (claro: quase preto; escuro: quase branco), meio transparente. */
  edge(): THREE.LineBasicMaterial {
    const dark = this.marco.dark;
    return this.cached(`edge|${dark}`, () => new THREE.LineBasicMaterial({ color: dark ? 0xd7dde5 : 0x1c2026, transparent: true, opacity: 0.5 }));
  }

  /** Libera (dispose) e tira do cache os materiais que a atualização não usou. */
  descartarNaoUsados(): void {
    for (const [k, m] of this.mats) {
      if (this.used.has(k)) continue;
      m.dispose();
      this.mats.delete(k);
    }
    if (this.pendentes.length > 0) {
      this.pendentes = this.pendentes.filter((p) => this.mats.has(p.key));
      this.pendentesChaves = new Set(this.pendentes.map((p) => p.key));
    }
    if (this.aguardandoDownload.length > 0) {
      this.aguardandoDownload = this.aguardandoDownload.filter((p) => this.mats.has(p.key));
    }
  }

  /** Libera todos os materiais e clones de textura (ao descartar a cena). */
  dispose(): void {
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
    for (const t of this.texturasClonadas.values()) t.dispose();
    this.texturasClonadas.clear();
    this.pendentes = [];
    this.aguardandoDownload = [];
    this.pendentesChaves.clear();
  }
}
