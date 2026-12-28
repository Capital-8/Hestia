import { malhaDosCorpos, uvProjecaoCaixa, type CorpoResolvido, type Malha } from '@hestia/engine';
import { materialComVeio, type Material } from '@hestia/model';
import * as THREE from 'three';
import { corDoCorpo, corpoVisivel3d, esferaDaMalhaDosCorpos } from './corposVisual.ts';
import type { EixoVeio } from '../model3d/texturas3d.ts';
import { geometriaDaMalha, type NivelDetalhe3d } from './logica.ts';
import { eixoDoVeio } from './veio3d.ts';
import { aplicarAparenciaEditor, malhaDaPeca, type ContextoAparenciaPecas } from './visualizadorPecas.ts';

/*
 * Malhas dos corpos na cena do editor (ficha B2). Um `Mesh` por corpo, com normais suaves (vêm prontas de `malhaDosCorpos`).
 * Corpos não são selecionáveis nem explodem: só aparecem junto das peças. Sem WebGL nos testes; a lógica pura está em `./corposVisual.ts`.
 */

interface CorpoNaCena {
  corpo: CorpoResolvido;
  /** Posição do corpo na lista dada a `definir` (os corpos sem malha não entram em `visuais`). */
  indice: number;
  /** Contorno do realce de seleção (criado só quando o corpo é selecionado). */
  contorno?: THREE.LineSegments;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  geometria: THREE.BufferGeometry;
}

/** Opacidade do corpo vazio (fantasma), igual à da peça vazia. */
const OPACIDADE_VAZIO = 0.35;

function comVeioVariado(m: Material, corpo: CorpoResolvido): Material {
  return corpo.variarVeio === undefined ? m : materialComVeio(m, corpo.variarVeio, ((corpo.indice % 8) + 8) % 8);
}

function criarMaterialCorpo(
  corpo: CorpoResolvido,
  materiais: Readonly<Record<string, string>>,
  opacidadePadrao: number,
  contexto?: ContextoAparenciaPecas,
  eixoVeio: EixoVeio = 0,
): THREE.MeshStandardMaterial {
  const vazio = corpo.vazio;
  const opacidade = vazio ? OPACIDADE_VAZIO : opacidadePadrao;
  const base: Material | undefined = corpo.material === null ? undefined : contexto?.materiaisVisuais?.[corpo.material];
  const visual = base === undefined ? undefined : comVeioVariado(base, corpo);
  const mat = new THREE.MeshStandardMaterial({
    color: visual !== undefined ? visual.color : corDoCorpo(corpo, materiais),
    metalness: 0.02,
    roughness: 0.72,
    side: THREE.DoubleSide,
    transparent: vazio || opacidade < 1,
    opacity: opacidade,
    depthWrite: !vazio,
  });
  return vazio ? mat : aplicarAparenciaEditor(mat, visual, opacidade, contexto, corpo.variarVeio === undefined ? eixoVeio : 0);
}

export class CorposNaCena {
  readonly grupo = new THREE.Group();
  semFantasmas = false;
  private visuais: CorpoNaCena[] = [];
  private malhas: Malha[] = [];
  private readonly indiceDoObjeto = new WeakMap<THREE.Object3D, number>();
  private selecionados: ReadonlySet<number> = new Set();
  private sobrevoados: ReadonlySet<number> = new Set();
  /** Opacidade própria do material do catálogo (ex.: voil) por malha: o controle de opacidade nunca a torna mais opaca. */
  private opacidadeMaterial = new WeakMap<THREE.Material, number>();

  /** Recria as malhas dos corpos. Lista vazia: não chama `malhaDosCorpos` (custo zero para famílias sem corpos). */
  definir(corpos: readonly CorpoResolvido[], materiais: Readonly<Record<string, string>>, opacidade: number, detalhe: NivelDetalhe3d, contexto?: ContextoAparenciaPecas): void {
    this.limpar();
    if (corpos.length === 0) return;
    const { solidas, vazios } = malhaDosCorpos([...corpos]);
    corpos.forEach((corpo, indice) => {
      const malha = malhaDaPeca(corpo.vazio ? vazios : solidas, indice);
      if (malha.indices.length === 0) return;
      // Corpos não trazem UV: projeção de caixa em metros, para o material com textura ficar na escala real.
      const geometria = geometriaDaMalha(malha.uvs === undefined ? { ...malha, uvs: uvProjecaoCaixa(malha.positions, malha.normals) } : malha);
      const material = criarMaterialCorpo(corpo, materiais, opacidade, contexto, eixoDoVeio(geometria));
      const visualMat = corpo.material === null || corpo.vazio ? undefined : contexto?.materiaisVisuais?.[corpo.material];
      this.opacidadeMaterial.set(material, visualMat?.opacity ?? 1);
      const mesh = new THREE.Mesh(geometria, material);
      mesh.name = `${corpo.nome} #${corpo.indice}`;
      mesh.visible = this.mostra(corpo, detalhe);
      this.grupo.add(mesh);
      this.visuais.push({ corpo, indice, mesh, material, geometria });
      this.indiceDoObjeto.set(mesh, indice);
      this.malhas.push(malha);
    });
    this.aplicarRealce();
  }

  private mostra(corpo: CorpoResolvido, detalhe: NivelDetalhe3d): boolean {
    return corpoVisivel3d(corpo, detalhe) && !(this.semFantasmas && corpo.vazio);
  }

  /** Corpo visível mais próximo sob o raio já preparado (índice da lista de `definir` e distância em metros), ou `null`. */
  corpoSobRaio(raycaster: THREE.Raycaster): { indice: number; distancia: number } | null {
    const alvos = this.visuais.filter((v) => v.mesh.visible && !v.corpo.vazio).map((v) => v.mesh);
    if (alvos.length === 0) return null;
    const achado = raycaster.intersectObjects(alvos, false)[0];
    const indice = achado === undefined ? undefined : this.indiceDoObjeto.get(achado.object);
    return achado === undefined || indice === undefined ? null : { indice, distancia: achado.distance };
  }

  /**
   * Realce por corpo: `selecionados` ganham brilho azul e contorno; `sobrevoados` (mouse em cima) ganham um brilho azul mais claro e sem contorno.
   * Índices da lista de `definir`; `[]` limpa. Só mexe no brilho do material: cor e textura seguem as do material do corpo.
   */
  definirRealce(selecionados: readonly number[], sobrevoados: readonly number[]): void {
    this.selecionados = new Set(selecionados);
    this.sobrevoados = new Set(sobrevoados);
    this.aplicarRealce();
  }

  private aplicarRealce(): void {
    for (const v of this.visuais) {
      const sel = this.selecionados.has(v.indice);
      const hover = !sel && this.sobrevoados.has(v.indice);
      v.material.emissive.setHex(sel ? 0x1f5fae : hover ? 0x3d8fe6 : 0);
      v.material.emissiveIntensity = sel ? 0.65 : hover ? 0.4 : 0;
      if (sel && v.contorno === undefined) {
        v.contorno = new THREE.LineSegments(new THREE.EdgesGeometry(v.geometria, 30), new THREE.LineBasicMaterial({ color: 0x0b5cc9 }));
        v.mesh.add(v.contorno);
      }
      if (v.contorno !== undefined) v.contorno.visible = sel;
    }
  }

  /** Há alguma malha de corpo na cena? */
  temMalha(): boolean {
    return this.visuais.length > 0;
  }

  /** Esfera de enquadramento dos corpos visíveis na cena, ou `null` sem malha. */
  esfera(): { centro: [number, number, number]; raio: number } | null {
    return esferaDaMalhaDosCorpos(this.malhas);
  }

  /** Opacidade 0.1..1 dos corpos sólidos (o fantasma vazio fica em 0,35). */
  definirOpacidade(opacidade: number): void {
    for (const visual of this.visuais) {
      if (visual.corpo.vazio) continue;
      const op = Math.min(opacidade, this.opacidadeMaterial.get(visual.material) ?? 1);
      visual.material.opacity = op;
      visual.material.transparent = op < 1;
      visual.material.depthWrite = op >= 1;
      visual.material.needsUpdate = true;
    }
  }

  definirDetalhe(detalhe: NivelDetalhe3d): void {
    for (const visual of this.visuais) visual.mesh.visible = this.mostra(visual.corpo, detalhe);
  }

  /** Remove e libera as malhas atuais. */
  limpar(): void {
    for (const visual of this.visuais) {
      this.grupo.remove(visual.mesh);
      if (visual.contorno !== undefined) {
        visual.contorno.geometry.dispose();
        (visual.contorno.material as THREE.Material).dispose();
      }
      visual.geometria.dispose();
      visual.material.dispose();
    }
    this.visuais = [];
    this.malhas = [];
  }

  destruir(): void {
    this.limpar();
  }
}
