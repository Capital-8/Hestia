import { malhaDasPecas, type PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { trocarAuxiliarLuz, type DadosAuxiliarLuz } from './auxiliarLuz.ts';
import { deslocamentoDeExplosao, esferaDeEnquadramento, geometriaDaMalha, pecaVisivel, type NivelDetalhe3d } from './logica.ts';
import type { AlvoSelecao3D, CliqueFace3D, CliqueVao3D, HoverVao3D, ModoInteracao3DFamilia, SondaClique3D, VaoResolvido } from './tiposVisualizador.ts';
import { pontoNoPlanoDaFachada, type GradeFachada, type RetanguloFachadaMm } from './fachadaOverlay.ts';
import { modoFachada } from './vaosOverlayApoio.ts';
import { VaosOverlay } from './vaosOverlay.ts';
import { conjuntoDoRealce } from './realceGrupo.ts';
import { AlcasPeca, type AlvoAlcasPeca, type IdAlcaPeca } from './alcasPeca.ts';
import { GizmoAninhado, type AlvoComponente3D, type CaixaVisual, type GuiaVisual } from './gizmoAninhado.ts';

/*
 * Visualizador 3D da família (three.js). FICHA E3-visual. Não tem teste de unidade (precisa de WebGL): o
 * orquestrador confere o resultado abrindo o editor no navegador. Use SEMPRE as funções de `./logica.ts` e
 * `malhaDasPecas` de `@hestia/engine`; não duplique regra de cor, explosão ou visibilidade aqui.
 */

export interface OpcoesVisualizador {
  /** Mapa id de material do projeto → "#rrggbb" (opcional). */
  materiais?: Readonly<Record<string, string>>;
}

export interface CortePlano {
  ativo: boolean;
  eixo: 'x' | 'y' | 'z';
  /** Posição do plano de corte em metros, no sistema da família. Fica visível o lado de MENOR coordenada. */
  posicao: number;
}

import { aplicarSelecaoNasVisuais, criarMaterialPeca, malhaDaPeca, montarMarcadoresPeca, previewFaceDaPeca, aplicarOpacidadeNasPecas, planosDeCorte, posicionarVista, type PecaNaCena } from './visualizadorPecas.ts';

export class VisualizadorFamilia {
  private readonly canvas: HTMLCanvasElement;
  private readonly materiais: Readonly<Record<string, string>>;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly cena = new THREE.Scene();
  private readonly cameraVista = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
  private readonly controles: OrbitControls;
  private readonly gizmoAninhado: GizmoAninhado;
  private readonly alcasPeca: AlcasPeca;
  private readonly raiz = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly geoDisco = new THREE.CylinderGeometry(1, 1, 1, 24);
  private readonly geoCaixa = new THREE.BoxGeometry(1, 1, 1);
  private readonly matMarcador = new THREE.MeshBasicMaterial({
    color: 0x222222,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly ouvintes = new Set<(indice: number | null, somar: boolean) => void>();
  private readonly ouvintesPassarVao = new Set<(hover: HoverVao3D | null) => void>();
  private readonly ouvintesClicarVao = new Set<(clique: CliqueVao3D) => void>();
  private readonly ouvintesClicarFace = new Set<(clique: CliqueFace3D) => void>();
  private readonly ouvintesSonda = new Set<(sonda: SondaClique3D) => void>();
  /** Alvo do clique na ferramenta Selecionar (muda o que bloqueia o hover do espaço). */
  private alvoSelecao: AlvoSelecao3D = 'peca';
  private readonly indiceDoObjeto = new WeakMap<THREE.Object3D, number>();
  private readonly vaosOverlay = new VaosOverlay();
  private auxiliarLuz: THREE.Group | null = null;
  private visuais: PecaNaCena[] = [];
  private pecas: readonly PecaResolvida[] = [];
  private esfera: { centro: [number, number, number]; raio: number } = { centro: [0, 0, 0], raio: 1 };
  private selecionada: number | null = null;
  /** Peças realçadas como grupo (módulo aninhado selecionado), além da `selecionada`. */
  private grupoRealce: ReadonlySet<number> = new Set();
  private alertaPecas: ReadonlySet<number> = new Set();
  private modoInteracao: ModoInteracao3DFamilia = 'selecionar';
  private fatorExplosao = 0;
  private opacidade = 1;
  private detalhe: NivelDetalhe3d = 'fino';
  private portas = true;
  private inicioToque: { x: number; y: number } | null = null;
  private quadro: number | null = null;
  private enquadrou = false;
  private destruido = false;

  /** Cria renderer (antialias, fundo transparente), cena, câmera em perspectiva (fov 40°), luzes (hemisférica + direcional) e controles de órbita. Não inicia o laço de desenho sozinho: desenha sob demanda (`requestAnimationFrame` só quando algo muda). */
  constructor(canvas: HTMLCanvasElement, opcoes: OpcoesVisualizador = {}) {
    this.canvas = canvas;
    this.materiais = opcoes.materiais ?? {};
    this.gizmoAninhado = new GizmoAninhado(this.raiz, this.cameraVista, canvas, () => this.agendarDesenho());
    this.alcasPeca = new AlcasPeca(this.raiz, this.cameraVista, canvas, () => this.agendarDesenho());
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.localClippingEnabled = true;
    const pixelRatio = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);

    this.cameraVista.up.set(0, 0, 1);
    this.controles = new OrbitControls(this.cameraVista, canvas);
    this.controles.enableDamping = false;
    this.controles.addEventListener('change', this.aoMudarControles);

    const hemisferica = new THREE.HemisphereLight(0xffffff, 0x5a5a5a, 2.2);
    const direcional = new THREE.DirectionalLight(0xffffff, 2.4);
    direcional.position.set(3, -4, 6);
    this.raiz.add(this.vaosOverlay.grupo);
    this.cena.add(hemisferica, direcional, this.raiz);

    canvas.addEventListener('pointerdown', this.aoPointerDown);
    canvas.addEventListener('pointermove', this.aoPointerMove);
    canvas.addEventListener('pointerleave', this.aoPointerLeave);
    canvas.addEventListener('pointerup', this.aoPointerUp);
    canvas.addEventListener('pointercancel', this.aoPointerCancel);

    this.redimensionar(canvas.clientWidth || canvas.width || 1, canvas.clientHeight || canvas.height || 1);
    this.agendarDesenho();
  }

  /** Recria as malhas (uma `Mesh` por peça para poder realçar e explodir; vazias em azul translúcido). Mantém a câmera e a seleção quando possível. */
  definirPecas(pecas: readonly PecaResolvida[]): void {
    if (this.destruido) return;
    const selecionadaAnterior = this.selecionada;
    this.limparPecas();
    this.pecas = [...pecas];
    this.esfera = esferaDeEnquadramento(this.pecas);
    const { solidas, vazios } = malhaDasPecas(this.pecas);
    this.pecas.forEach((peca, indice) => {
      const geometria = geometriaDaMalha(malhaDaPeca(peca.vazio ? vazios : solidas, indice));
      const material = criarMaterialPeca(peca, this.materiais, this.opacidade);
      const mesh = new THREE.Mesh(geometria, material);
      mesh.name = `${peca.nome} #${peca.indice}`;
      mesh.position.fromArray(deslocamentoDeExplosao(peca, this.fatorExplosao, this.esfera.centro));
      mesh.visible = pecaVisivel(peca, this.detalhe, this.portas);
      this.indiceDoObjeto.set(mesh, indice);
      const materialArestas = new THREE.LineBasicMaterial({ color: 0x0078d4 });
      const arestas = new THREE.LineSegments(new THREE.EdgesGeometry(geometria), materialArestas);
      arestas.visible = false;
      mesh.add(arestas);
      const marcadores = montarMarcadoresPeca(peca, this.geoDisco, this.geoCaixa, this.matMarcador);
      for (const marcador of marcadores) mesh.add(marcador);
      this.raiz.add(mesh);
      this.visuais.push({ peca, mesh, material, geometria, arestas, materialArestas, marcadores });
    });
    this.vaosOverlay.definirPecasLimites(this.pecas);
    this.selecionada = selecionadaAnterior !== null && selecionadaAnterior < this.visuais.length ? selecionadaAnterior : null;
    this.aplicarSelecao();
    if (!this.enquadrou && this.visuais.length > 0) {
      this.enquadrou = true;
      this.vista('iso');
    }
    this.agendarDesenho();
  }

  /** Realça a peça de índice `indice` da lista passada a `definirPecas` (arestas azuis e brilho); `null` limpa. */
  selecionar(indice: number | null): void {
    if (this.destruido) return;
    this.selecionada = indice !== null && indice >= 0 && indice < this.visuais.length ? indice : null;
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  /** Realça um grupo de peças (índices da lista de `definirPecas`) com o mesmo aspecto da seleção; peças ocultas não entram. `[]` limpa. */
  /** Alerta de geometria: peças em vermelho no 3D (índices de `definirPecas`). */
  definirAlertaPecas(indices: readonly number[]): void {
    if (!this.destruido) { this.alertaPecas = conjuntoDoRealce(indices, this.visuais.length); this.aplicarSelecao(); }
  }

  definirRealceGrupo(indices: readonly number[]): void {
    if (this.destruido) return;
    this.grupoRealce = conjuntoDoRealce(indices, this.visuais.length);
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  /** `cb` recebe o índice da peça clicada (clique sem arrasto) ou `null` ao clicar no vazio, e `somar` (Shift ou Ctrl/Cmd no clique). Devolve a função que cancela. */
  aoSelecionar(cb: (indice: number | null, somar: boolean) => void): () => void {
    this.ouvintes.add(cb);
    return () => {
      this.ouvintes.delete(cb);
    };
  }

  /**
   * Ferramenta Selecionar: cada clique sem arrasto entrega uma `SondaClique3D` (peça, espaço e ponto da fachada sob o
   * clique) em vez de decidir aqui; a web escolhe o alvo. Com ouvintes de sonda, `aoSelecionar` e `aoClicarVao` não
   * disparam no modo Selecionar. Devolve a função que cancela.
   */
  aoSondar(cb: (sonda: SondaClique3D) => void): () => void {
    this.ouvintesSonda.add(cb);
    return () => {
      this.ouvintesSonda.delete(cb);
    };
  }

  /** Alvo do Selecionar: com `espaco` o hover do espaço nunca é bloqueado por peça; com `fachada` não há hover de espaço. */
  definirAlvoSelecao(alvo: AlvoSelecao3D): void {
    this.alvoSelecao = alvo;
  }

  /** Linhas da grade da fachada (mm); só aparecem nas ferramentas da fachada. `null` limpa. */
  definirGradeFachada(grade: GradeFachada | null): void {
    if (this.destruido) return;
    this.vaosOverlay.fachada.definirGrade(grade);
    this.agendarDesenho();
  }

  /** Fantasma do retângulo que está sendo desenhado (mm), verde se vale e vermelho se não. */
  definirFantasmaFachada(retangulo: RetanguloFachadaMm | null, valido = true): void {
    if (this.destruido) return;
    this.vaosOverlay.fachada.definirFantasma(retangulo, valido);
    this.agendarDesenho();
  }

  /** Realce da parte da fachada selecionada (mm). */
  definirParteFachadaSelecionada(retangulo: RetanguloFachadaMm | null): void {
    if (this.destruido) return;
    this.vaosOverlay.fachada.definirParteSelecionada(retangulo);
    this.agendarDesenho();
  }

  /** Guia do corte sob o mouse na ferramenta Dividir. */
  definirGuiaFachada(eixo: 'x' | 'z' | null, posMm: number | null): void {
    if (this.destruido) return;
    this.vaosOverlay.fachada.definirGuia(eixo, posMm);
    this.agendarDesenho();
  }

  /** Ponto (mm) do plano da fachada sob o ponteiro (x da esquerda, z do início da grade); `null` fora do plano. */
  pontoNaFachada(clientX: number, clientY: number): { xMm: number; zMm: number } | null {
    if (this.destruido || !this.prepararRaycaster(clientX, clientY)) return null;
    return pontoNoPlanoDaFachada(this.raycaster.ray, 0);
  }

  /** Define os vãos resolvidos da caixaria para picking, destaque e chapa fantasma no 3D. */
  definirVaos(vaos: readonly VaoResolvido[]): void {
    if (this.destruido) return;
    const estavaEmHover = this.vaosOverlay.obterHoverVaoAtual() !== null;
    this.vaosOverlay.definirVaos(vaos);
    if (estavaEmHover && this.vaosOverlay.obterHoverVaoAtual() === null) {
      this.notificarPassarVao(null);
    }
    this.agendarDesenho();
  }

  /** Define o auxiliar 3D da fonte de luz da família (cone/forma/raio) ou `null` para removê-lo. Só do editor. */
  definirAuxiliarLuz(dados: DadosAuxiliarLuz | null): void {
    if (this.destruido) return;
    this.auxiliarLuz = trocarAuxiliarLuz(this.raiz, this.auxiliarLuz, dados);
    this.agendarDesenho();
  }

  /** Define o modo de interação 3D (seleção, inserção em vãos ou faces externas) e a espessura padrão (mm) para a chapa fantasma. */
  definirModoInteracao(modo: ModoInteracao3DFamilia, espessuraPadraoMm = 18): void {
    if (this.destruido) return;
    const estavaEmHover = this.vaosOverlay.obterHoverVaoAtual() !== null;
    this.modoInteracao = modo;
    this.vaosOverlay.definirModo(modo, espessuraPadraoMm);
    if (estavaEmHover && this.vaosOverlay.obterHoverVaoAtual() === null) {
      this.notificarPassarVao(null);
    }
    this.agendarDesenho();
  }

  /** Define se `porta` no 3D aplica no módulo inteiro (cobrindo divisórias) ou só no sub-vão clicado. */
  definirAlvoPorta(alvo: 'inteiro' | 'vao'): void { if (!this.destruido) this.vaosOverlay.definirAlvoPorta(alvo); }

  /** Grade de frentes (mm) do modo Frente no 3D; usada para desenhar a frente fantasma. */
  definirGradeFrentes(grade: { xs: number[]; zs: number[] } | null): void { if (!this.destruido) this.vaosOverlay.definirGradeFrentes(grade); }

  /** Vãos marcados no modo Frente (ids na ordem da marcação): realce azul de cada um e a frente que os cobre. */
  definirVaosMarcados(ids: readonly string[]): void { if (!this.destruido) { this.vaosOverlay.definirVaosMarcados(ids); this.agendarDesenho(); } }

  /** Realça o vão com `vaoId` (ou limpa o destaque quando `null`). */
  selecionarVao(vaoId: string | null): void {
    if (this.destruido) return;
    this.vaosOverlay.selecionarVao(vaoId);
    this.agendarDesenho();
  }

  /** Registra ouvinte de hover sobre vãos no 3D. Devolve a função que cancela. */
  aoPassarVao(cb: (hover: HoverVao3D | null) => void): () => void {
    this.ouvintesPassarVao.add(cb);
    return () => {
      this.ouvintesPassarVao.delete(cb);
    };
  }

  /** Registra ouvinte de clique em vão no 3D (clique sem arrasto). Devolve a função que cancela. */
  aoClicarVao(cb: (clique: CliqueVao3D) => void): () => void {
    this.ouvintesClicarVao.add(cb);
    return () => {
      this.ouvintesClicarVao.delete(cb);
    };
  }

  /** Registra ouvinte de clique em face externa (modos tampo, tamponamento e recorte). Devolve a função que cancela. */
  aoClicarFaceExterna(cb: (clique: CliqueFace3D) => void): () => void {
    this.ouvintesClicarFace.add(cb);
    return () => {
      this.ouvintesClicarFace.delete(cb);
    };
  }

  definirExplodir(fator: number): void {
    if (this.destruido) return;
    this.fatorExplosao = fator;
    for (const visual of this.visuais) {
      visual.mesh.position.fromArray(deslocamentoDeExplosao(visual.peca, this.fatorExplosao, this.esfera.centro));
    }
    this.agendarDesenho();
  }

  /** Opacidade 0.1..1 das peças sólidas (1 = opaco). */
  definirOpacidade(opacidade: number): void {
    if (this.destruido) return;
    this.opacidade = Math.max(0.1, Math.min(1, Number.isFinite(opacidade) ? opacidade : 1));
    aplicarOpacidadeNasPecas(this.visuais, this.opacidade);
    this.agendarDesenho();
  }

  /** Gizmo de mover do módulo aninhado (só modo mover); `null` oculta. Não inicia arrasto: quem decide é a web. */
  definirGizmoAninhado(alvo: AlvoComponente3D | null): void { this.gizmoAninhado.definirAlvo(alvo); }
  /** Id da alça de mover sob o pixel (CSS), ou null. Não altera nada. */
  pickGizmo(clientX: number, clientY: number): string | null { return this.gizmoAninhado.pick(clientX, clientY); }
  /** Realça a alça de mover sob o pixel (ou tira o realce). */
  hoverGizmo(clientX: number, clientY: number): void { this.gizmoAninhado.hover(clientX, clientY); }
  /** NDC da câmera desta vista para o pixel (CSS). */
  ndcDoPonteiro(clientX: number, clientY: number): { x: number; y: number } { return this.gizmoAninhado.ndc(clientX, clientY); }
  camera(): THREE.Camera { return this.cameraVista; }
  /** Liga/desliga o controle de órbita (desligado durante o arrasto do gizmo). */
  bloquearOrbita(bloquear: boolean): void { this.controles.enabled = !bloquear; }
  /** Preview do arrasto: soma `dM` (m) aos meshes de `indices` e ao gizmo. Não grava nada. */
  transladarGrupoPreview(indices: readonly number[], dM: [number, number, number]): void { this.gizmoAninhado.transladar(indices, dM, (i) => this.visuais[i]?.mesh); }
  /** Repõe a posição normal (explosão atual) dos meshes e do gizmo. */
  limparPreview(): void { this.definirExplodir(this.fatorExplosao); this.gizmoAninhado.limparDeslocamento(); }
  /** Guias do encaixe do arrasto (m) sobre a caixa; `caixa` null ou lista vazia escondem. */
  definirGuiasEncaixe(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void { this.gizmoAninhado.definirGuiasEncaixe(guias, caixa); }

  /** Alças de redimensionar da peça selecionada (caixa em metros); `null` esconde. Não inicia arrasto: quem decide é a web. */
  definirAlcasPeca(alvo: AlvoAlcasPeca | null): void { this.alcasPeca.definirAlvo(alvo); }
  /** Id da alça da peça sob o pixel (CSS), ou null. Não altera nada. */
  pickAlcaPeca(clientX: number, clientY: number): IdAlcaPeca | null { return this.alcasPeca.pick(clientX, clientY); }
  /** Realça a alça da peça sob o pixel e devolve o id dela. */
  hoverAlcaPeca(clientX: number, clientY: number): IdAlcaPeca | null { return this.alcasPeca.hover(clientX, clientY); }
  /** Realça a alça `id` (ou nenhuma). */
  realcarAlcaPeca(id: IdAlcaPeca | null): void { this.alcasPeca.definirRealce(id); }
  /** Prévia do arrasto de uma face: estica a peça `indice` no `eixo` para [`minM`, `maxM`] (m), face oposta fixa. Só visual. */
  previewFacePeca(indice: number, eixo: 0 | 1 | 2, minM: number, maxM: number): void {
    const visual = this.visuais[indice];
    if (this.destruido || visual === undefined) return;
    previewFaceDaPeca(visual.mesh, visual.peca, eixo, minM, maxM, deslocamentoDeExplosao(visual.peca, this.fatorExplosao, this.esfera.centro));
    this.agendarDesenho();
  }
  /** Prévia do arrasto de mover: soma `dM` (m) à posição do mesh da peça `indice`. */
  previewMoverPeca(indice: number, dM: [number, number, number]): void {
    const visual = this.visuais[indice];
    if (this.destruido || visual === undefined) return;
    visual.mesh.position.fromArray(deslocamentoDeExplosao(visual.peca, this.fatorExplosao, this.esfera.centro)).add(new THREE.Vector3(...dM));
    this.agendarDesenho();
  }
  /** Volta escala e posição normais dos meshes (fim ou cancelamento de uma prévia de peça). */
  limparPreviewPeca(): void {
    for (const v of this.visuais) v.mesh.scale.set(1, 1, 1);
    this.definirExplodir(this.fatorExplosao);
  }

  definirDetalhe(detalhe: NivelDetalhe3d, portas: boolean): void {
    if (this.destruido) return;
    this.detalhe = detalhe;
    this.portas = portas;
    for (const visual of this.visuais) visual.mesh.visible = pecaVisivel(visual.peca, detalhe, portas);
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  definirCorte(corte: CortePlano): void {
    if (this.destruido) return;
    this.renderer.localClippingEnabled = true;
    this.renderer.clippingPlanes = planosDeCorte(corte);
    this.agendarDesenho();
  }

  /** Vistas rápidas: 'iso' (3/4 frontal), 'frente', 'lateral', 'planta'. Enquadra a esfera das peças. */
  vista(nome: 'iso' | 'frente' | 'lateral' | 'planta'): void {
    if (this.destruido) return;
    const centro = posicionarVista(this.cameraVista, this.esfera, nome);
    this.controles.target.copy(centro);
    this.controles.update();
    this.agendarDesenho();
  }

  redimensionar(largura: number, altura: number): void {
    if (this.destruido) return;
    const l = Math.max(1, Math.floor(largura));
    const a = Math.max(1, Math.floor(altura));
    this.renderer.setSize(l, a);
    this.cameraVista.aspect = l / a;
    this.cameraVista.updateProjectionMatrix();
    this.agendarDesenho();
  }

  /** Libera geometrias, materiais, controles, listeners e o renderer. Idempotente. */
  destruir(): void {
    if (this.destruido) return;
    this.destruido = true;
    if (this.quadro !== null) {
      cancelAnimationFrame(this.quadro);
      this.quadro = null;
    }
    this.canvas.removeEventListener('pointerdown', this.aoPointerDown);
    this.canvas.removeEventListener('pointermove', this.aoPointerMove);
    this.canvas.removeEventListener('pointerleave', this.aoPointerLeave);
    this.canvas.removeEventListener('pointerup', this.aoPointerUp);
    this.canvas.removeEventListener('pointercancel', this.aoPointerCancel);
    this.controles.removeEventListener('change', this.aoMudarControles);
    this.controles.dispose();
    this.gizmoAninhado.destruir();
    this.alcasPeca.destruir();
    this.limparPecas();
    this.vaosOverlay.destruir();
    this.raiz.remove(this.vaosOverlay.grupo);
    this.auxiliarLuz = trocarAuxiliarLuz(this.raiz, this.auxiliarLuz, null);
    this.geoDisco.dispose();
    this.geoCaixa.dispose();
    this.matMarcador.dispose();
    this.ouvintes.clear();
    this.ouvintesPassarVao.clear();
    this.ouvintesClicarVao.clear();
    this.ouvintesClicarFace.clear();
    this.ouvintesSonda.clear();
    this.cena.clear();
    this.renderer.dispose();
  }


  private limparPecas(): void {
    for (const visual of this.visuais) {
      this.raiz.remove(visual.mesh);
      visual.arestas.geometry.dispose();
      visual.materialArestas.dispose();
      visual.geometria.dispose();
      visual.material.dispose();
    }
    this.visuais = [];
    this.pecas = [];
  }

  /** Liga/desliga as arestas azuis e o brilho conforme a peça selecionada; marcadores somem no detalhe grosso (menos na selecionada). */
  private aplicarSelecao(): void {
    aplicarSelecaoNasVisuais(this.visuais, { selecionada: this.selecionada, grupo: this.grupoRealce, alerta: this.alertaPecas, detalhe: this.detalhe });
  }

  /** Prepara o raycaster a partir da posição do ponteiro em coordenadas CSS; devolve falso se o canvas não tem área. */
  private prepararRaycaster(clientX: number, clientY: number): boolean {
    const retangulo = this.canvas.getBoundingClientRect();
    if (retangulo.width <= 0 || retangulo.height <= 0) return false;
    const ndc = new THREE.Vector2(
      ((clientX - retangulo.left) / retangulo.width) * 2 - 1,
      -((clientY - retangulo.top) / retangulo.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.cameraVista);
    return true;
  }

  /** Índice da peça visível sob o pixel (CSS) e a distância (m) até ela, ou null. */
  private pecaSobComDistancia(clientX: number, clientY: number): { indice: number; distancia: number } | null {
    if (!this.prepararRaycaster(clientX, clientY)) return null;
    const alvos = this.visuais.filter((visual) => visual.mesh.visible).map((visual) => visual.mesh);
    const primeiro = this.raycaster.intersectObjects(alvos, false)[0];
    if (!primeiro) return null;
    const indice = this.indiceDoObjeto.get(primeiro.object);
    return indice === undefined ? null : { indice, distancia: primeiro.distance };
  }

  /** Índice da peça visível sob o pixel (CSS), ou null. */
  private pecaSob(clientX: number, clientY: number): number | null {
    return this.pecaSobComDistancia(clientX, clientY)?.indice ?? null;
  }

  /** O que o hover do espaço deve respeitar: com alvo Peça só o fundo (visto de frente cobre o interior) deixa passar. */
  private pecaBloqueiaHoverDoEspaco(clientX: number, clientY: number): boolean {
    if (this.alvoSelecao === 'espaco') return false;
    if (this.alvoSelecao === 'fachada') return true;
    const achada = this.pecaSobComDistancia(clientX, clientY);
    if (achada === null) return false;
    return this.pecas[achada.indice]?.papel !== 'fundo';
  }

  /** Tudo o que há sob o clique, para a web decidir o alvo do Selecionar. */
  private sondar(evento: PointerEvent): SondaClique3D {
    const peca = this.pecaSobComDistancia(evento.clientX, evento.clientY);
    const preparado = this.prepararRaycaster(evento.clientX, evento.clientY);
    return {
      indicePeca: peca?.indice ?? null,
      distanciaPeca: peca?.distancia ?? null,
      espaco: preparado ? this.vaosOverlay.sondarVao(this.raycaster, evento.clientX, evento.clientY) : null,
      fachada: preparado ? pontoNoPlanoDaFachada(this.raycaster.ray, 0) : null,
      somar: evento.shiftKey || evento.ctrlKey || evento.metaKey,
      alt: evento.altKey,
      clientX: evento.clientX,
      clientY: evento.clientY,
    };
  }

  private notificarPassarVao(hover: HoverVao3D | null): void {
    for (const cb of Array.from(this.ouvintesPassarVao)) cb(hover);
  }

  private notificarClicarVao(clique: CliqueVao3D): void {
    for (const cb of Array.from(this.ouvintesClicarVao)) cb(clique);
  }

  private notificarClicarFace(clique: CliqueFace3D): void {
    for (const cb of Array.from(this.ouvintesClicarFace)) cb(clique);
  }

  private agendarDesenho(): void {
    if (this.destruido || this.quadro !== null) return;
    this.quadro = requestAnimationFrame(() => {
      this.quadro = null;
      if (this.destruido) return;
      this.renderer.render(this.cena, this.cameraVista);
    });
  }

  private readonly aoMudarControles = (): void => {
    this.gizmoAninhado.atualizar();
    this.alcasPeca.atualizar();
    this.agendarDesenho();
  };

  private readonly aoPointerDown = (evento: PointerEvent): void => {
    this.inicioToque = { x: evento.clientX, y: evento.clientY };
  };

  private readonly aoPointerMove = (evento: PointerEvent): void => {
    if (this.destruido || evento.buttons !== 0) return;
    if (!this.prepararRaycaster(evento.clientX, evento.clientY)) return;
    const bloqueadoPorPeca = this.modoInteracao === 'selecionar' && this.pecaBloqueiaHoverDoEspaco(evento.clientX, evento.clientY);
    const resultado = this.vaosOverlay.atualizarHover(
      this.raycaster,
      evento.clientX,
      evento.clientY,
      bloqueadoPorPeca,
    );
    if (resultado.mudouHoverVao) this.notificarPassarVao(resultado.hoverVao);
    if (resultado.mudouVisual) this.agendarDesenho();
  };

  private readonly aoPointerLeave = (): void => {
    if (this.destruido) return;
    const { mudouHoverVao, mudouVisual } = this.vaosOverlay.limparHover();
    if (mudouHoverVao) this.notificarPassarVao(null);
    if (mudouVisual) this.agendarDesenho();
  };

  private readonly aoPointerUp = (evento: PointerEvent): void => {
    const inicio = this.inicioToque;
    this.inicioToque = null;
    if (this.destruido || inicio === null || evento.button !== 0) return;
    if (Math.hypot(evento.clientX - inicio.x, evento.clientY - inicio.y) > 4) return;

    if (this.modoInteracao === 'tampo' || this.modoInteracao === 'tamponamento' || this.modoInteracao === 'recorte') {
      if (!this.prepararRaycaster(evento.clientX, evento.clientY)) return;
      let face = this.vaosOverlay.clicarFaceExterna(this.raycaster);
      if (face === null) {
        const indice = this.pecaSob(evento.clientX, evento.clientY);
        const peca = indice === null ? undefined : this.pecas[indice];
        if (peca !== undefined && (peca.papel === 'tampo' || peca.papel === 'topo')) {
          face = 'topo';
        }
      }
      if (face !== null) {
        this.notificarClicarFace({ face, clientX: evento.clientX, clientY: evento.clientY });
      }
      return;
    }

    if (modoFachada(this.modoInteracao)) return; // a web desenha e divide a fachada pelos próprios eventos do ponteiro

    if (this.modoInteracao === 'selecionar') {
      if (this.ouvintesSonda.size > 0) {
        const sonda = this.sondar(evento);
        for (const cb of Array.from(this.ouvintesSonda)) cb(sonda);
        return;
      }
      const indice = this.pecaSob(evento.clientX, evento.clientY);
      this.selecionar(indice);
      const somar = evento.shiftKey || evento.ctrlKey || evento.metaKey;
      for (const cb of Array.from(this.ouvintes)) cb(indice, somar);
      if (indice === null && this.prepararRaycaster(evento.clientX, evento.clientY)) {
        const clique = this.vaosOverlay.clicarVao(this.raycaster, evento.clientX, evento.clientY);
        this.selecionarVao(clique?.vaoId ?? null);
        if (clique !== null) this.notificarClicarVao(clique);
      } else {
        this.selecionarVao(null);
      }
      return;
    }

    if (!this.prepararRaycaster(evento.clientX, evento.clientY)) return;
    const clique = this.vaosOverlay.clicarVao(this.raycaster, evento.clientX, evento.clientY);
    if (clique !== null) {
      // No modo Frente a marcação (vaosOverlay) é o realce: o vão clicado não vira "selecionado" por cima dela.
      this.selecionarVao(this.modoInteracao === 'frente' ? null : clique.vaoId);
      this.notificarClicarVao({ ...clique, alt: evento.altKey });
    }
  };

  private readonly aoPointerCancel = (): void => {
    this.inicioToque = null;
  };
}
