import type { PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { VisualizadorFamilia } from './visualizador.ts';

/*
 * Troca de móvel no visualizador 3D retido: o enquadramento é calculado com as peças/corpos do móvel NOVO (uma vez),
 * descartando os do anterior; editar o mesmo móvel não mexe na câmera. Sem WebGL: a instância é montada com os campos
 * de cena reais do three e um renderizador/controles de teste.
 */

function peca(id: string, origem: [number, number, number], extensao: [number, number, number]): PecaResolvida {
  const [largura, profundidade, altura] = extensao;
  return {
    id,
    nome: id,
    indice: 1,
    papel: 'painel',
    eixo: 'z',
    vazio: false,
    origem,
    tamanho: [largura, profundidade],
    espessura: altura,
    extensao,
    contorno: null,
    material: null,
    fita: null,
    veio: null,
    grupo: null,
    chapa: null,
    usinagens: [],
    deAninhado: null,
  };
}

interface CorposFalsos {
  temMalha: ReturnType<typeof vi.fn>;
  esfera: ReturnType<typeof vi.fn>;
  limpar: ReturnType<typeof vi.fn>;
  definir: ReturnType<typeof vi.fn>;
  estado: { malha: boolean; esfera: { centro: [number, number, number]; raio: number } | null };
}

function criarCorposFalsos(): CorposFalsos {
  const estado: CorposFalsos['estado'] = { malha: false, esfera: null };
  const corpos = {
    estado,
    temMalha: vi.fn(() => estado.malha),
    esfera: vi.fn(() => estado.esfera),
    limpar: vi.fn(() => {
      estado.malha = false;
      estado.esfera = null;
    }),
    definir: vi.fn((lista: readonly unknown[]) => {
      estado.malha = lista.length > 0;
      estado.esfera = null;
    }),
  };
  return corpos as unknown as CorposFalsos;
}

function criarVisualizadorDeTeste(): { v: VisualizadorFamilia; corpos: CorposFalsos; camera: THREE.PerspectiveCamera; alvo: THREE.Vector3 } {
  const v = Object.create(VisualizadorFamilia.prototype) as VisualizadorFamilia;
  const campos = v as unknown as Record<string, unknown>;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
  const alvo = new THREE.Vector3();
  const corpos = criarCorposFalsos();
  campos['destruido'] = false;
  campos['materiais'] = {};
  campos['materiaisVisuais'] = {};
  campos['texturas'] = null;
  campos['fitas'] = {};
  campos['materiaisDeFita'] = new Map();
  campos['cameraVista'] = camera;
  campos['controles'] = { target: alvo, update: () => undefined };
  campos['raiz'] = new THREE.Group();
  campos['geoDisco'] = new THREE.CylinderGeometry(1, 1, 1, 24);
  campos['geoCaixa'] = new THREE.BoxGeometry(1, 1, 1);
  campos['matMarcador'] = new THREE.MeshBasicMaterial();
  campos['pontoNoPlanoDaFachada'] = () => null;
  campos['visuais'] = [];
  campos['pecas'] = [];
  campos['corpos'] = [];
  campos['esfera'] = { centro: [0, 0, 0], raio: 1 };
  campos['selecionada'] = null;
  campos['selecionadas'] = new Set();
  campos['assinaturaPecas'] = null;
  campos['grupoRealce'] = new Set();
  campos['alertaPecas'] = new Set();
  campos['hoverPecas'] = new Set();
  campos['modoInteracao'] = 'selecionar';
  campos['fatorExplosao'] = 0;
  campos['opacidade'] = 1;
  campos['raioX'] = false;
  campos['isolada'] = null;
  campos['pecasOcultas'] = new Set();
  campos['detalhe'] = 'fino';
  campos['portas'] = true;
  campos['substituirPecasPorCorpos'] = false;
  campos['enquadrou'] = false;
  campos['enquadrouSemCorpos'] = false;
  campos['indiceDoObjeto'] = new WeakMap();
  campos['vaosOverlay'] = { definirPecasLimites: () => undefined };
  campos['corposCena'] = corpos;
  campos['agendarDesenho'] = () => undefined;
  return { v, corpos, camera, alvo };
}

const pequeno = [peca('antigo', [0, 0, 0], [0.5, 0.4, 0.6])];
const grande = [peca('novo', [0, 0, 0], [3, 0.6, 2.4])];
const editado = [peca('novo', [0, 0, 0], [3.4, 0.6, 2.0])];

describe('enquadramento ao trocar de móvel no visualizador retido', () => {
  it('descarta peças e corpos do móvel anterior e enquadra o novo, mesmo com material e fitas antes das peças', () => {
    const { v, corpos, camera, alvo } = criarVisualizadorDeTeste();
    // Móvel anterior enquadrado (pequeno) + corpos antigos guardados.
    v.reiniciarEnquadramento();
    v.definirMateriais({ antigo: '#111111' });
    v.definirMateriaisVisuais({ antigo: { id: 'antigo', nome: 'antigo', color: '#111111', gloss: 0.5, categoria: 'wood', hachura: 'solid' } as never });
    v.definirFitas({});
    v.definirPecas(pequeno);
    expect(alvo.toArray()).toEqual([0.25, 0.2, 0.3]);
    corpos.estado.malha = true;
    corpos.estado.esfera = { centro: [100, 0, 0], raio: 50 };
    (v as unknown as { corpos: readonly unknown[] }).corpos = [{ id: 'corpo_antigo' }];

    // Troca de móvel: reinicia (descarta), depois materiais/fitas ANTES das peças novas.
    v.reiniciarEnquadramento();
    expect(corpos.limpar).toHaveBeenCalled();
    expect(corpos.estado.malha).toBe(false);
    expect((v as unknown as { corpos: readonly unknown[] }).corpos).toEqual([]);
    expect((v as unknown as { pecas: readonly unknown[] }).pecas).toEqual([]);
    v.definirMateriais({ novo: '#222222' });
    v.definirMateriaisVisuais({ novo: { id: 'novo', nome: 'novo', color: '#222222', gloss: 0.5, categoria: 'wood', hachura: 'solid' } as never });
    v.definirFitas({});
    // As aparências não podem ressuscitar as peças antigas.
    expect((v as unknown as { pecas: readonly unknown[] }).pecas).toEqual([]);
    v.definirPecas(grande);
    v.definirCorpos([]);

    // Centro do móvel novo, não o do antigo (nem a esfera do corpo antigo).
    expect(alvo.x).toBeCloseTo(1.5, 9);
    expect(alvo.y).toBeCloseTo(0.3, 9);
    expect(alvo.z).toBeCloseTo(1.2, 9);
    // Móvel novo muito maior: câmera bem mais longe (distância literal entre 5 e 8 m).
    const distancia = camera.position.distanceTo(alvo);
    expect(distancia).toBeGreaterThan(5);
    expect(distancia).toBeLessThan(8);
    const nomes = (v as unknown as { raiz: THREE.Group }).raiz.children.map((o) => o.name);
    expect(nomes).toEqual(['novo #1']);
  });

  it('editar o móvel (peças/medidas) não re-enquadra a câmera', () => {
    const { v, camera, alvo } = criarVisualizadorDeTeste();
    v.reiniciarEnquadramento();
    v.definirPecas(grande);
    v.definirCorpos([]);
    expect(alvo.toArray()).toEqual([1.5, 0.3, 1.2]);
    // A pessoa orbitou/arrastou a câmera para outro lugar.
    camera.position.set(10, 20, 30);
    alvo.set(4, 5, 6);

    v.definirPecas(editado);
    v.definirMateriais({ novo: '#333333' });
    v.definirFitas({});

    expect(camera.position.toArray()).toEqual([10, 20, 30]);
    expect(alvo.toArray()).toEqual([4, 5, 6]);
  });

  it('móvel novo sem corpos enquadra uma vez centrado nas peças e não re-enquadra ao editar', () => {
    const { v, camera, alvo } = criarVisualizadorDeTeste();
    v.reiniciarEnquadramento();
    v.definirPecas(pequeno);
    v.definirCorpos([]);
    const posicaoInicial = camera.position.clone();
    const alvoInicial = alvo.clone();
    expect(alvoInicial.toArray()).toEqual([0.25, 0.2, 0.3]);

    // Edição simples de medida (mesmo móvel): câmera fica onde está.
    v.definirPecas([peca('antigo', [0, 0, 0], [0.8, 0.4, 0.6])]);
    expect(camera.position.toArray()).toEqual(posicaoInicial.toArray());
    expect(alvo.toArray()).toEqual(alvoInicial.toArray());
  });
});
