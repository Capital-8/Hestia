import type { LigacaoResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { corDoDominio } from './corDoDominio.ts';

/*
 * Marcadores das ligações na cena do editor (ficha C2b): um disco na seção (redonda) ou uma placa (retangular), mais uma
 * seta na direção para fora, tudo na cor do domínio. A ligação selecionada no painel fica realçada (brilho próprio).
 * O tamanho sai da função pura `marcadorDaLigacao`, testável sem WebGL; a classe só monta e libera a geometria.
 */

/** Comprimento da seta (m). */
export const COMPRIMENTO_SETA_LIGACAO = 0.12;
/** Espessura do disco e da placa (m). */
export const ESPESSURA_MARCA_LIGACAO = 0.004;
/** Piso de raio/meia-medida (m): a ligação sempre aparece, mesmo com medida 0 resolvida. */
export const MINIMO_MARCA_LIGACAO = 0.01;
/** Brilho próprio (emissivo) da ligação selecionada. */
const BRILHO_REALCE = 0.6;
/** Brilho próprio da alça sob o cursor (destaque do hover no 3D). */
const BRILHO_HOVER = 0.35;
/** Fator de escala do marcador sob o cursor: a alça "+" cresce no hover. */
export const ESCALA_ALCA_HOVER = 1.45;
/** Metade do "+" (m) desenhado no ponto de ligação: a alça é maior que a marca da seção. */
export const COMPRIMENTO_ALCA_LIGACAO = 0.075;
/** Piso (m) da metade do "+": peças de DN pequeno continuam com uma alça fácil de achar. */
const MINIMO_MEIA_ALCA = 0.05;

export interface MarcadorLigacao {
  forma: 'disco' | 'placa';
  /** Raio do disco (m); 0 na placa. */
  raio: number;
  /** Largura e altura da placa (m); 0 no disco. */
  largura: number;
  altura: number;
}

/** Forma e medidas (m) do marcador de uma ligação resolvida. */
export function marcadorDaLigacao(ligacao: LigacaoResolvida): MarcadorLigacao {
  if (ligacao.secao === 'retangular') {
    return {
      forma: 'placa',
      raio: 0,
      largura: Math.max(ligacao.largura, MINIMO_MARCA_LIGACAO),
      altura: Math.max(ligacao.altura, MINIMO_MARCA_LIGACAO),
    };
  }
  return { forma: 'disco', raio: Math.max(ligacao.diametro / 2, MINIMO_MARCA_LIGACAO), largura: 0, altura: 0 };
}

/** Libera um material ou a lista de materiais (o three aceita as duas formas). */
function descartarMateriais(material: THREE.Material | THREE.Material[]): void {
  for (const m of Array.isArray(material) ? material : [material]) m.dispose();
}

interface LigacaoNaCena {
  id: string;
  grupo: THREE.Group;
  marca: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  alca: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  seta: THREE.ArrowHelper;
}

/** Meia-medida do "+" (m) para a ligação: nunca menor que o piso e acompanha o DN/medida da seção. */
export function meiaAlcaDaLigacao(marcador: MarcadorLigacao): number {
  const raio = marcador.forma === 'disco' ? marcador.raio : Math.max(marcador.largura, marcador.altura) / 2;
  return Math.max(MINIMO_MEIA_ALCA, COMPRIMENTO_ALCA_LIGACAO, raio * 2.2);
}

function criarVisual(ligacao: LigacaoResolvida): LigacaoNaCena {
  const marcador = marcadorDaLigacao(ligacao);
  const cor = corDoDominio(ligacao.dominio);
  const direcao = new THREE.Vector3(...ligacao.direcao).normalize();
  const grupo = new THREE.Group();
  grupo.name = `ligacao ${ligacao.id}`;
  grupo.position.set(...ligacao.posicao);

  const material = new THREE.MeshStandardMaterial({
    color: cor,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    metalness: 0.05,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  let marca: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  if (marcador.forma === 'disco') {
    // Cilindro de altura 1 (eixo Y) escalado para o raio e a espessura; o eixo Y vai para a direção.
    marca = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24), material);
    marca.scale.set(marcador.raio, ESPESSURA_MARCA_LIGACAO, marcador.raio);
    marca.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direcao);
  } else {
    // Caixa unitária escalada para largura × altura × espessura; o eixo Z (espessura) vai para a direção.
    marca = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    marca.scale.set(marcador.largura, marcador.altura, ESPESSURA_MARCA_LIGACAO);
    marca.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direcao);
  }
  marca.name = `marca ${ligacao.id}`;
  grupo.add(marca);

  // Alça "+" do ponto de ligação: três eixos no mundo em volta da porta. Maior que a marca da seção e escalada no hover.
  const meia = meiaAlcaDaLigacao(marcador);
  const geoAlca = new THREE.BufferGeometry();
  geoAlca.setAttribute('position', new THREE.Float32BufferAttribute([-meia, 0, 0, meia, 0, 0, 0, -meia, 0, 0, meia, 0, 0, 0, -meia, 0, 0, meia], 3));
  const alca = new THREE.LineSegments(geoAlca, new THREE.LineBasicMaterial({ color: cor, depthTest: false, depthWrite: false, toneMapped: false }));
  alca.name = `alca ${ligacao.id}`;
  alca.userData = { semPick: true };
  alca.renderOrder = 3;
  grupo.add(alca);

  const seta = new THREE.ArrowHelper(direcao, new THREE.Vector3(0, 0, 0), COMPRIMENTO_SETA_LIGACAO, cor, COMPRIMENTO_SETA_LIGACAO * 0.3, COMPRIMENTO_SETA_LIGACAO * 0.2);
  seta.name = `seta ${ligacao.id}`;
  grupo.add(seta);

  return { id: ligacao.id, grupo, marca, alca, seta };
}

/** Marcadores das ligações na cena (um grupo por ligação). Sem WebGL nos testes: só usa objetos do three. */
export class LigacoesNaCena {
  readonly grupo = new THREE.Group();
  private visuais: LigacaoNaCena[] = [];

  /** Recria os marcadores. Devolve quantas ligações entraram na cena. Lista vazia limpa. */
  definir(ligacoes: readonly LigacaoResolvida[], selecionada: string | null): number {
    this.limpar();
    for (const ligacao of ligacoes) {
      const visual = criarVisual(ligacao);
      this.grupo.add(visual.grupo);
      this.visuais.push(visual);
    }
    this.realcar(selecionada);
    return this.visuais.length;
  }

  /** Realça a ligação de `id` (brilho próprio); `hover` destaca a alça sob o cursor e mostra o "+" maior. */
  realcar(id: string | null, hover: string | null = null): void {
    for (const visual of this.visuais) {
      const selecionada = visual.id === id;
      const sobCursor = hover !== null && visual.id === hover;
      visual.marca.material.emissiveIntensity = selecionada ? BRILHO_REALCE : sobCursor ? BRILHO_HOVER : 0;
      visual.grupo.scale.setScalar(sobCursor ? ESCALA_ALCA_HOVER : 1);
    }
  }

  /** Quantos marcadores estão na cena (para teste e conferência). */
  quantidade(): number {
    return this.visuais.length;
  }

  /** Remove e libera a geometria e os materiais dos marcadores atuais. */
  limpar(): void {
    for (const visual of this.visuais) {
      this.grupo.remove(visual.grupo);
      visual.marca.geometry.dispose();
      visual.marca.material.dispose();
      visual.alca.geometry.dispose();
      visual.alca.material.dispose();
      visual.seta.line.geometry.dispose();
      descartarMateriais(visual.seta.line.material);
      visual.seta.cone.geometry.dispose();
      descartarMateriais(visual.seta.cone.material);
    }
    this.visuais = [];
  }

  destruir(): void {
    this.limpar();
  }
}
