/* eslint-disable max-lines -- integração MEP: o visualizador junta peças, corpos e ligações; dividir (cena dos corpos/ligações em classe própria) na 0.2.9. */
import { malhaDasPecas, recortarMalhaPorVazios, type CorpoResolvido, type LigacaoResolvida, type PecaResolvida } from '@hestia/engine';
import type { FacePeca, Material } from '@hestia/model';
import * as THREE from 'three';
import type { TexturasProvedor3D } from '../model3d/texturas3d.ts';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { trocarAuxiliarLuz, type DadosAuxiliarLuz } from './auxiliarLuz.ts';
import {
  corDaFace,
  corDaPeca,
  deslocamentoDeExplosao,
  esferaDeEnquadramento,
  geometriaDaMalha,
  ORDEM_FACES,
  pecaVisivel,
  type NivelDetalhe3d,
} from './logica.ts';
import { CorposNaCena } from './visualizadorCorpos.ts';
import { LigacoesNaCena } from './visualizadorLigacoes.ts';
import { PlanosNaCena, type Plano3D } from './visualizadorPlanos.ts';
import { PlanoTrabalhoNaCena, type DadosPlanoTrabalhoFamilia } from './visualizadorPlanoTrabalho.ts';
import type { AlvoSelecao3D, CliqueFace3D, CliqueVao3D, HoverVao3D, ModoInteracao3DFamilia, SobrevooParte3D, SondaClique3D, VaoResolvido } from './tiposVisualizador.ts';
import { pontoNoPlanoDaFachada, type GradeFachada, type RetanguloFachadaMm } from './fachadaOverlay.ts';
import { VaosOverlay } from './vaosOverlay.ts';
import { conjuntoDoRealce } from './realceGrupo.ts';
import { DestaqueMaterialPecas } from './destaqueMaterialPecas.ts';
import { AlcasPeca, type AlvoAlcasPeca, type IdAlcaPeca } from './alcasPeca.ts';
import { AlcasFamilia, type AlcaFamiliaVisual } from './alcasFamilia.ts';
import { EditorMalhaNaCena, type DadosEditorMalha } from './editorMalha.ts';
import { GizmoAninhado, type AlvoComponente3D, type CaixaVisual, type GuiaVisual } from './gizmoAninhado.ts';

/*
 * Visualizador 3D da família (three.js). FICHA E3-visual. Não tem teste de unidade (precisa de WebGL): o
 * orquestrador confere o resultado abrindo o editor no navegador. Use SEMPRE as funções de `./logica.ts` e
 * `malhaDasPecas` de `@hestia/engine`; não duplique regra de cor, explosão ou visibilidade aqui.
 */

export interface OpcoesVisualizador {
  /** Mapa id de material do projeto → "#rrggbb" (opcional). */
  materiais?: Readonly<Record<string, string>>;
  /** Aparência completa do catálogo único por id (textura, escala/veio e rugosidade) — opcional. */
  materiaisVisuais?: Readonly<Record<string, Material>>;
  /** Provedor de texturas do 3D (opcional; sem ele o material fica na cor/rugosidade). */
  texturas?: TexturasProvedor3D | null;
  /** Fitas do catálogo por id (cor e espessura) para desenhar a faixa de borda no 3D (opcional). */
  fitas?: Readonly<Record<string, FitaVisual>>;
  /** Não desenha o fantasma dos vazios (foto do móvel pronto); eles continuam recortando os sólidos. */
  semFantasmas?: boolean;
}

export interface CortePlano {
  ativo: boolean;
  eixo: 'x' | 'y' | 'z';
  /** Posição do plano de corte em metros, no sistema da família. Fica visível o lado de MENOR coordenada. */
  posicao: number;
}

import { aplicarSelecaoNasVisuais, assinaturaGeometriaPecas, criarMateriaisPeca, malhaDaPeca, materiaisDaPeca, montarFitasPeca, montarMarcadoresPeca, previewFaceDaPeca, aplicarOpacidadeNasPecas, planosDeCorte, posicionarVista, posicionarVistaAjustada, resolverAparenciaPeca, visivelComOcultas, type PecaNaCena } from './visualizadorPecas.ts';
import { eixoDoVeio } from './veio3d.ts';
import type { FitaVisual } from './fitasVisual.ts';
import { pecaSobRaycaster, prepararRaycasterCanvas, tratarPointerMoveVisualizador, tratarPointerUpVisualizador } from './visualizadorPonteiro.ts';

export class VisualizadorFamilia {
  private readonly canvas: HTMLCanvasElement;
  private materiais: Readonly<Record<string, string>>;
  private materiaisVisuais: Readonly<Record<string, Material>>;
  private materiaisProjeto: ReadonlySet<string> = new Set();
  private texturas: TexturasProvedor3D | null;
  private fitas: Readonly<Record<string, FitaVisual>>;
  private readonly materiaisDeFita = new Map<number, THREE.MeshStandardMaterial>();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly cena = new THREE.Scene();
  private readonly hemisferica: THREE.HemisphereLight;
  private readonly direcional: THREE.DirectionalLight;
  private readonly luzPreenchimento: THREE.DirectionalLight;
  private readonly luzRecorte: THREE.DirectionalLight;
  private readonly cameraVista = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
  private readonly controles: OrbitControls;
  private readonly gizmoAninhado: GizmoAninhado;
  private readonly editorMalha: EditorMalhaNaCena;
  private readonly alcasPeca: AlcasPeca;
  private readonly alcasFamilia: AlcasFamilia;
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
  private readonly ouvintesSobrevoo = new Set<(sobrevoo: SobrevooParte3D | null) => void>();
  private ultimoSobrevoo = '';
  /** Peças realçadas pelo mouse em cima (nome da parte); além do grupo e da seleção. */
  private hoverPecas: ReadonlySet<number> = new Set();
  /** Alvo do clique na ferramenta Selecionar (muda o que bloqueia o hover do espaço). */
  private alvoSelecao: AlvoSelecao3D = 'peca';
  private readonly indiceDoObjeto = new WeakMap<THREE.Object3D, number>();
  private readonly vaosOverlay = new VaosOverlay();
  private auxiliarLuz: THREE.Group | null = null;
  private readonly corposCena = new CorposNaCena();
  private readonly ligacoesCena = new LigacoesNaCena();
  private readonly planosCena = new PlanosNaCena();
  private readonly planoTrabalhoCena = new PlanoTrabalhoNaCena();
  private visuais: PecaNaCena[] = [];
  private pecas: readonly PecaResolvida[] = [];
  private corpos: readonly CorpoResolvido[] = [];
  private esfera: { centro: [number, number, number]; raio: number } = { centro: [0, 0, 0], raio: 1 };
  private selecionada: number | null = null;
  /** Várias peças selecionadas (Shift/Ctrl): além da selecionada principal. */
  private selecionadas: ReadonlySet<number> = new Set();
  /** Assinatura da última geometria montada; igual = só a aparência mudou. */
  private assinaturaPecas: string | null = null;
  /** Peças realçadas como grupo (módulo aninhado selecionado), além da `selecionada`. */
  private grupoRealce: ReadonlySet<number> = new Set();
  private alertaPecas: ReadonlySet<number> = new Set();
  private modoInteracao: ModoInteracao3DFamilia = 'selecionar';
  private fatorExplosao = 0;
  private opacidade = 1;
  private raioX = false;
  private isolada: string | null = null;
  /** Peças ocultas pelo Hide do editor de famílias (só visualização; não altera a lista de peças). */
  private pecasOcultas: ReadonlySet<string> = new Set();
  private detalhe: NivelDetalhe3d = 'fino';
  private portas = true;
  private substituirPecasPorCorpos = false;
  private inicioToque: { x: number; y: number } | null = null;
  private quadro: number | null = null;
  private enquadrou = false;
  private ajustada: 'iso' | 'frente' | null = null;
  /** Enquadrou só com as peças (corpos ainda não tinham malha): reenquadra uma vez quando os corpos chegam. */
  private enquadrouSemCorpos = false;
  private destruido = false;

  /** Cria renderer (antialias, fundo transparente), cena, câmera em perspectiva (fov 40°), luzes (hemisférica + direcional) e controles de órbita. Não inicia o laço de desenho sozinho: desenha sob demanda (`requestAnimationFrame` só quando algo muda). */
  constructor(canvas: HTMLCanvasElement, opcoes: OpcoesVisualizador = {}) {
    this.canvas = canvas;
    this.materiais = opcoes.materiais ?? {};
    this.materiaisVisuais = opcoes.materiaisVisuais ?? {};
    this.texturas = opcoes.texturas ?? null;
    this.fitas = opcoes.fitas ?? {};
    this.corposCena.semFantasmas = opcoes.semFantasmas === true;
    this.gizmoAninhado = new GizmoAninhado(this.raiz, this.cameraVista, canvas, () => this.agendarDesenho());
    this.editorMalha = new EditorMalhaNaCena(() => this.agendarDesenho());
    this.alcasPeca = new AlcasPeca(this.raiz, this.cameraVista, canvas, () => this.agendarDesenho());
    this.alcasFamilia = new AlcasFamilia(this.raiz, this.cameraVista, canvas, () => this.agendarDesenho());
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.localClippingEnabled = true;
    const pixelRatio = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);

    this.cameraVista.up.set(0, 0, 1);
    this.controles = new OrbitControls(this.cameraVista, canvas);
    this.controles.enableDamping = false;
    this.controles.addEventListener('change', this.aoMudarControles);

    this.hemisferica = new THREE.HemisphereLight(0xffffff, 0x5a5a5a, 2.2);
    this.direcional = new THREE.DirectionalLight(0xffffff, 2.4);
    this.direcional.position.set(3, -4, 6);
    this.luzPreenchimento = new THREE.DirectionalLight(0xffffff, 0);
    this.luzRecorte = new THREE.DirectionalLight(0xffffff, 0);
    this.raiz.add(this.vaosOverlay.grupo, this.corposCena.grupo, this.ligacoesCena.grupo, this.planosCena.grupo, this.editorMalha.grupo, this.planoTrabalhoCena.grupo);
    this.cena.add(this.hemisferica, this.direcional, this.luzPreenchimento, this.luzRecorte, this.raiz);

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
    const assinatura = assinaturaGeometriaPecas(pecas);
    if (assinatura === this.assinaturaPecas && this.visuais.length === pecas.length) {
      // Só a aparência mudou (material, face, textura, cor, fita, visibilidade): reaproveita malhas e arestas.
      this.pecas = [...pecas];
      pecas.forEach((peca, indice) => {
        const visual = this.visuais[indice];
        if (visual === undefined) return;
        visual.peca = peca;
        visual.mesh.name = `${peca.nome} #${peca.indice}`;
        this.remontarAparencia(visual);
        visual.mesh.visible = this.pecaVisivelNaTela(peca);
      });
      this.aplicarSelecao();
      if (!this.enquadrou && this.visuais.length > 0) {
        this.enquadrou = true;
        this.enquadrouSemCorpos = !this.corposCena.temMalha();
        this.vista('iso');
      }
      this.agendarDesenho();
      return;
    }
    const selecionadaAnterior = this.selecionada;
    this.limparPecas();
    this.pecas = [...pecas];
    this.esfera = this.esferaAtual();
    const { solidas: bruta, vazios } = malhaDasPecas(this.pecas);
    const solidas = this.corpos.some((c) => c.vazio) ? recortarMalhaPorVazios(bruta, this.corpos) : bruta;
    this.pecas.forEach((peca, indice) => {
      const geometria = geometriaDaMalha(malhaDaPeca(peca.vazio ? vazios : solidas, indice));
      const materiais = criarMateriaisPeca(peca, this.materiais, this.opacidade, this.raioX, {
        materiaisVisuais: this.materiaisVisuais,
        texturas: this.texturas,
        materiaisProjeto: this.materiaisProjeto,
      }, eixoDoVeio(geometria, peca));
      const material = materiais[0]!;
      const mesh = new THREE.Mesh(geometria, geometria.groups.length > 0 ? materiais : material);
      mesh.name = `${peca.nome} #${peca.indice}`;
      mesh.position.fromArray(deslocamentoDeExplosao(peca, this.fatorExplosao, this.esfera.centro));
      mesh.visible = this.pecaVisivelNaTela(peca);
      this.indiceDoObjeto.set(mesh, indice);
      const materialArestas = new THREE.LineBasicMaterial({ color: 0x0078d4 });
      const arestas = new THREE.LineSegments(new THREE.EdgesGeometry(geometria), materialArestas);
      arestas.visible = false;
      mesh.add(arestas);
      const marcadores = montarMarcadoresPeca(peca, this.geoDisco, this.geoCaixa, this.matMarcador);
      for (const marcador of marcadores) mesh.add(marcador);
      const fitas = montarFitasPeca(peca, this.fitas, this.geoCaixa, (cor) => this.materialDeFita(cor));
      for (const faixa of fitas) mesh.add(faixa);
      this.raiz.add(mesh);
      this.visuais.push({ peca, mesh, material, materiais, geometria, arestas, materialArestas, marcadores, fitas });
    });
    this.assinaturaPecas = assinatura;
    this.vaosOverlay.definirPecasLimites(this.pecas);
    this.selecionada = selecionadaAnterior !== null && selecionadaAnterior < this.visuais.length ? selecionadaAnterior : null;
    this.selecionadas = this.selecionada === null ? new Set() : new Set([this.selecionada]);
    this.aplicarSelecao();
    if (!this.enquadrou && this.visuais.length > 0) {
      this.enquadrou = true;
      this.enquadrouSemCorpos = !this.corposCena.temMalha();
      this.vista('iso');
    }
    this.agendarDesenho();
  }

  /** Malhas dos corpos (ficha B2/F2): sólidos recortados por vazios em cor do material, vazios em azul translúcido. */
  definirCorpos(corpos: readonly CorpoResolvido[]): void {
    if (this.destruido) return;
    const tinhaVazio = this.corpos.some((c) => c.vazio);
    this.corpos = corpos;
    this.corposCena.definir(corpos, this.materiais, this.opacidade, this.detalhe, {
      materiaisVisuais: this.materiaisVisuais,
      texturas: this.texturas,
      materiaisProjeto: this.materiaisProjeto,
    });
    if (this.pecas.length > 0 && (tinhaVazio || corpos.some((c) => c.vazio))) {
      // Os vazios recortam os sólidos: a malha precisa ser montada de novo mesmo com a mesma lista de peças.
      this.assinaturaPecas = null;
      this.definirPecas(this.pecas);
    }
    this.esfera = this.esferaAtual();
    this.atualizarVisibilidadePecas();
    if (!this.enquadrou && (this.visuais.length > 0 || this.corposCena.temMalha())) {
      this.enquadrou = true;
      this.vista('iso');
    } else if (this.enquadrouSemCorpos && this.corposCena.temMalha()) {
      this.enquadrouSemCorpos = false;
      this.vista('iso');
    }
    this.agendarDesenho();
  }

  /** Planos de referência no 3D (F4). */
  definirPlanos(planos: readonly Plano3D[], visivel: boolean): void {
    if (this.destruido) return;
    this.planosCena.definir(planos, visivel, Math.max(0.6, this.esfera.raio * 1.2));
    this.agendarDesenho();
  }

  /** Plano de trabalho do editor de malha (chão, frente, lado ou face fixada); `null` esconde. */
  definirPlanoTrabalho(dados: DadosPlanoTrabalhoFamilia | null): void {
    if (this.destruido) return;
    this.planoTrabalhoCena.definir(dados);
    this.agendarDesenho();
  }

  /** Marcadores das ligações (ficha C2b): disco na seção e seta na direção, na cor do domínio; a selecionada fica realçada. Lista vazia limpa. */
  definirLigacoes(ligacoes: readonly LigacaoResolvida[], selecionada: string | null): void { this.ligacoesCena.definir(ligacoes, selecionada); this.agendarDesenho(); }

  /**
   * Esfera de enquadramento das PEÇAS e dos CORPOS. Os corpos podem passar das peças (pernas torneadas, almofadas e
   * capas de estofado); enquadrar só as peças cortava a cadeira inteira no editor.
   */
  private esferaAtual(): { centro: [number, number, number]; raio: number } {
    const pecas = esferaDeEnquadramento(this.pecas);
    const corpos = this.corposCena.esfera();
    if (corpos === null) return pecas;
    if (this.pecas.length === 0) return corpos;
    const min: [number, number, number] = [0, 0, 0];
    const max: [number, number, number] = [0, 0, 0];
    for (let eixo = 0; eixo < 3; eixo++) {
      min[eixo] = Math.min(pecas.centro[eixo]! - pecas.raio, corpos.centro[eixo]! - corpos.raio);
      max[eixo] = Math.max(pecas.centro[eixo]! + pecas.raio, corpos.centro[eixo]! + corpos.raio);
    }
    const centro: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    return { centro, raio: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 };
  }

  /** Realça a peça de índice `indice` da lista passada a `definirPecas` (arestas azuis e brilho); `null` limpa. */
  selecionar(indice: number | null): void {
    if (this.destruido) return;
    this.selecionada = indice !== null && indice >= 0 && indice < this.visuais.length ? indice : null;
    this.selecionadas = this.selecionada === null ? new Set() : new Set([this.selecionada]);
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  private destaqueMaterial: DestaqueMaterialPecas | null = null;

  /** Destaque verde (conta-gotas) nas peças dadas por índice da lista de `definirPecas`; `[]` desliga. */
  definirDestaqueMaterial(indices: readonly number[]): void {
    if (this.destruido) return;
    this.destaqueMaterial ??= new DestaqueMaterialPecas(this.raiz, () => this.agendarDesenho());
    const malhas = indices.flatMap((i) => (this.visuais[i] ? [this.visuais[i]!.mesh] : []));
    this.destaqueMaterial.definir(malhas);
  }

  /** Realça VÁRIAS peças (índices da lista de `definirPecas`): Shift/Ctrl+clique. `[]` limpa. */
  definirSelecionadas(indices: readonly number[]): void {
    if (this.destruido) return;
    this.selecionadas = conjuntoDoRealce(indices, this.visuais.length);
    this.selecionada = this.selecionadas.size === 0 ? null : Math.min(...this.selecionadas);
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  /** Realça um grupo de peças (índices da lista de `definirPecas`) com o mesmo aspecto da seleção; peças ocultas não entram. `[]` limpa. */
  /** Alerta de geometria: peças em vermelho no 3D (índices de `definirPecas`). */
  definirAlertaPecas(indices: readonly number[]): void {
    if (!this.destruido) { this.alertaPecas = conjuntoDoRealce(indices, this.visuais.length); this.aplicarSelecao(); }
  }

  /** Atualiza o mapa id de material → `#rrggbb` ao vivo e repinta as peças existentes na cena. */
  definirMateriais(materiais: Readonly<Record<string, string>>): void {
    if (this.destruido) return;
    this.materiais = materiais;
    for (const v of this.visuais) this.aplicarCoresDaPeca(v);
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  /**
   * Atualiza a aparência completa (catálogo único) e o provedor de texturas. Como textura/escala/rugosidade entram na
   * criação do material, as peças e corpos são remontados quando já existem (raro: só quando o material muda).
   */
  definirMateriaisVisuais(
    materiaisVisuais: Readonly<Record<string, Material>>,
    texturas: TexturasProvedor3D | null = this.texturas,
    materiaisProjeto?: ReadonlySet<string>,
  ): void {
    if (this.destruido) return;
    this.materiaisVisuais = materiaisVisuais;
    this.texturas = texturas;
    if (materiaisProjeto !== undefined) this.materiaisProjeto = materiaisProjeto;
    this.atualizarAparencia();
  }

  /** Remonta peças e corpos para aplicar textura/rugosidade que chegou depois (provedor 3D). */
  atualizarAparencia(): void {
    if (this.destruido) return;
    if (this.pecas.length > 0) this.definirPecas(this.pecas);
    if (this.corpos.length > 0) this.definirCorpos(this.corpos);
  }

  /** Refaz só os materiais da peça (geometria/arestas reaproveitadas) quando a aparência ou o mapeamento muda. */
  private remontarAparencia(visual: PecaNaCena): void {
    const antigos = materiaisDaPeca(visual);
    const novos = criarMateriaisPeca(visual.peca, this.materiais, this.opacidade, this.raioX, {
      materiaisVisuais: this.materiaisVisuais,
      texturas: this.texturas,
      materiaisProjeto: this.materiaisProjeto,
    }, eixoDoVeio(visual.geometria, visual.peca));
    visual.material = novos[0]!;
    visual.materiais = novos;
    visual.mesh.material = visual.geometria.groups.length > 0 ? novos : visual.material;
    for (const antigo of antigos) {
      if (!novos.includes(antigo)) antigo.dispose();
    }
  }

  /** Repinta o material único ou as faces da peça a partir do mapa id→cor atual. */
  private aplicarCoresDaPeca(visual: PecaNaCena): void {
    const ctx = { materiaisVisuais: this.materiaisVisuais, texturas: this.texturas, materiaisProjeto: this.materiaisProjeto };
    if (visual.materiais !== undefined) {
      visual.materiais.forEach((material, i) => {
        const face = ORDEM_FACES[i];
        if (face === undefined) return;
        const ap = resolverAparenciaPeca(visual.peca, face, ctx);
        material.color.set(ap.visual?.color ?? `#${corDaFace(ap.id === null ? visual.peca : { ...visual.peca, material: ap.id }, face, this.materiais).toString(16).padStart(6, '0')}`);
      });
    } else {
      const ap = resolverAparenciaPeca(visual.peca, undefined, ctx);
      visual.material.color.set(ap.visual?.color ?? `#${corDaPeca(ap.id === null ? visual.peca : { ...visual.peca, material: ap.id }, this.materiais).toString(16).padStart(6, '0')}`);
    }
  }

  /** Atualiza as fitas do catálogo (cor/espessura) e refaz as faixas de borda das peças. */
  definirFitas(fitas: Readonly<Record<string, FitaVisual>>): void {
    if (this.destruido) return;
    this.fitas = fitas;
    if (this.pecas.length > 0) this.definirPecas(this.pecas);
    else this.agendarDesenho();
  }

  /** Material compartilhado por cor de fita (uma instância por cor). */
  private materialDeFita(cor: number): THREE.MeshStandardMaterial {
    let material = this.materiaisDeFita.get(cor);
    if (material === undefined) {
      material = new THREE.MeshStandardMaterial({ color: cor, metalness: 0, roughness: 0.65, side: THREE.DoubleSide });
      this.materiaisDeFita.set(cor, material);
    }
    return material;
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

  /**
   * Mouse em cima, na ferramenta Selecionar: entrega o corpo e a peça mais próximos do ponteiro (ou `null` ao sair do 3D),
   * só quando muda. A web decide o que realçar e o nome a mostrar. Devolve a função que cancela.
   */
  aoSobrevoar(cb: (sobrevoo: SobrevooParte3D | null) => void): () => void {
    this.ouvintesSobrevoo.add(cb);
    return () => {
      this.ouvintesSobrevoo.delete(cb);
    };
  }

  /** Realce por corpo (índices da lista de `definirCorpos`): `selecionados` em azul com contorno, `sobrevoados` em azul claro. */
  definirRealceCorpos(selecionados: readonly number[], sobrevoados: readonly number[]): void {
    if (this.destruido) return;
    this.corposCena.definirRealce(selecionados, sobrevoados);
    this.agendarDesenho();
  }

  /** Realce de peças pelo mouse em cima (índices da lista de `definirPecas`); `[]` limpa. */
  definirRealcePecasSobrevoadas(indices: readonly number[]): void {
    if (this.destruido) return;
    this.hoverPecas = conjuntoDoRealce(indices, this.visuais.length);
    this.aplicarSelecao();
    this.agendarDesenho();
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
    aplicarOpacidadeNasPecas(this.visuais, this.opacidade, this.raioX);
    this.corposCena.definirOpacidade(this.opacidade);
    this.agendarDesenho();
  }

  /** Raio-X: frentes (portas e gavetas) translúcidas para ver o interior sem esconder as peças. */
  definirRaioX(ativo: boolean): void {
    if (this.destruido || this.raioX === ativo) return;
    this.raioX = ativo;
    aplicarOpacidadeNasPecas(this.visuais, this.opacidade, this.raioX);
    this.agendarDesenho();
  }

  /** Mostra só as peças com o id isolado (todas as instâncias de `repetir`); `null` mostra todas. */
  definirIsolar(id: string | null): void {
    if (this.destruido || this.isolada === id) return;
    this.isolada = id;
    this.atualizarVisibilidadePecas();
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  /** Peças ocultas no editor (ids da lista de `definirPecas`); todas as instâncias do id somem. Só visualização. */
  definirOcultas(ids: readonly string[]): void {
    if (this.destruido) return;
    const proximo = new Set(ids);
    const atual = this.pecasOcultas;
    if (proximo.size === atual.size && [...proximo].every((id) => atual.has(id))) return;
    this.pecasOcultas = proximo;
    this.atualizarVisibilidadePecas();
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  /** Id da peça visível sob o pixel (CSS), respeitando o isolamento e as ocultas; `null` fora das peças. */
  idPecaNoPonto(clientX: number, clientY: number): string | null {
    if (this.destruido) return null;
    const achada = pecaSobRaycaster(this.raycaster, this.cameraVista, this.canvas, this.visuais, this.indiceDoObjeto, clientX, clientY);
    return achada === null ? null : (this.pecas[achada.indice]?.id ?? null);
  }

  /** Peça e face visíveis sob o pixel (CSS), para soltar um material da biblioteca no 3D; `null` fora das peças. */
  pecaSobrePonto(clientX: number, clientY: number): { indice: number; pecaId: string; face: FacePeca | null } | null {
    if (this.destruido) return null;
    const achada = pecaSobRaycaster(this.raycaster, this.cameraVista, this.canvas, this.visuais, this.indiceDoObjeto, clientX, clientY);
    if (achada === null) return null;
    const peca = this.pecas[achada.indice];
    return peca === undefined ? null : { indice: achada.indice, pecaId: peca.id, face: achada.face };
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
  /** Gaiola do editor de malha (arestas, vértices e seleção, em metros na família); `null` esconde. */
  definirEditorMalha(dados: DadosEditorMalha | null): void { if (!this.destruido) this.editorMalha.definir(dados); }
  /** Como `projetarPonto`, com a profundidade (NDC z, menor = mais perto da câmera) para escolher o elemento da frente. */
  projetarPontoComProfundidade(p: readonly [number, number, number]): { x: number; y: number; z: number } | null {
    this.cameraVista.updateMatrixWorld();
    const v = new THREE.Vector3(p[0], p[1], p[2]);
    this.raiz.localToWorld(v);
    v.project(this.cameraVista);
    if (!(v.z >= -1 && v.z <= 1)) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, z: v.z };
  }
  /** Posição, em pixels CSS dentro do canvas, de um ponto da família (metros); `null` se estiver atrás da câmera. */
  projetarPonto(p: readonly [number, number, number]): { x: number; y: number } | null {
    this.cameraVista.updateMatrixWorld();
    const v = new THREE.Vector3(p[0], p[1], p[2]);
    this.raiz.localToWorld(v);
    v.project(this.cameraVista);
    if (!(v.z >= -1 && v.z <= 1)) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
  }
  /** Liga/desliga o controle de órbita (desligado durante o arrasto do gizmo). */
  bloquearOrbita(bloquear: boolean): void { this.controles.enabled = !bloquear; }
  /** Preview do arrasto: soma `dM` (m) aos meshes de `indices` e ao gizmo. Não grava nada. */
  transladarGrupoPreview(indices: readonly number[], dM: [number, number, number]): void { this.gizmoAninhado.transladar(indices, dM, (i) => this.visuais[i]?.mesh); }
  /** Repõe a posição normal (explosão atual) dos meshes e do gizmo. */
  limparPreview(): void { this.definirExplodir(this.fatorExplosao); this.gizmoAninhado.limparDeslocamento(); }
  /** Guias do encaixe do arrasto (m) sobre a caixa; `caixa` null ou lista vazia escondem. */
  definirGuiasEncaixe(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void { this.gizmoAninhado.definirGuiasEncaixe(guias, caixa); }

  /** Alças dos parâmetros do gerador (posições em metros); `null` ou lista vazia esconde. */
  definirAlcasFamilia(alvo: readonly AlcaFamiliaVisual[] | null): void { this.alcasFamilia.definirAlvo(alvo); }
  /** Id da alça de parâmetro sob o pixel (CSS), ou null. */
  pickAlcaFamilia(clientX: number, clientY: number): string | null { return this.alcasFamilia.pick(clientX, clientY); }
  /** Realça a alça de parâmetro sob o pixel. */
  hoverAlcaFamilia(clientX: number, clientY: number): string | null { return this.alcasFamilia.hover(clientX, clientY); }
  /** Realça a alça de parâmetro `id` (ou nenhuma). */
  realcarAlcaFamilia(id: string | null): void { this.alcasFamilia.definirRealce(id); }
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

  private pecaVisivelNaTela(peca: PecaResolvida): boolean {
    if (this.corposCena.semFantasmas && peca.vazio) return false;
    if (this.substituirPecasPorCorpos && this.detalhe !== 'grosso' && this.corposCena.temMalha()) return false;
    return visivelComOcultas(pecaVisivel(peca, this.detalhe, this.portas), peca.id, this.isolada, this.pecasOcultas);
  }

  private atualizarVisibilidadePecas(): void {
    for (const visual of this.visuais) visual.mesh.visible = this.pecaVisivelNaTela(visual.peca);
  }

  definirSubstituirPecasPorCorpos(ativo: boolean): void {
    if (this.destruido || this.substituirPecasPorCorpos === ativo) return;
    this.substituirPecasPorCorpos = ativo;
    this.atualizarVisibilidadePecas();
    this.aplicarSelecao();
    this.agendarDesenho();
  }

  definirDetalhe(detalhe: NivelDetalhe3d, portas: boolean): void {
    if (this.destruido) return;
    this.detalhe = detalhe;
    this.portas = portas;
    this.corposCena.definirDetalhe(detalhe);
    this.atualizarVisibilidadePecas();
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
    if (this.ajustada) {
      this.vistaAjustada(this.ajustada);
      return;
    }
    const centro = posicionarVista(this.cameraVista, this.esfera, nome);
    this.controles.target.copy(centro);
    this.controles.update();
    this.agendarDesenho();
  }

  /**
   * Gira a câmera para olhar de frente um plano de normal `normal` (quadro da família), mirando `alvo` e mantendo a distância
   * atual. Usado pelo "De frente" do plano de trabalho; não esconde guias (ao contrário de `olharDe`, que é da foto).
   */
  olharDeFrente(normal: readonly [number, number, number], alvo: readonly [number, number, number]): void {
    if (this.destruido) return;
    const n = new THREE.Vector3(normal[0], normal[1], normal[2]);
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    const alvoV = new THREE.Vector3(alvo[0], alvo[1], alvo[2]);
    this.raiz.localToWorld(alvoV);
    const dist = this.cameraVista.position.distanceTo(this.controles.target) || this.esfera.raio * 3;
    this.cameraVista.position.copy(alvoV).addScaledVector(n, dist);
    // Olhando reto para baixo ou para cima, o "para cima" da tela vira Y (senão a câmera gira sem controle).
    this.cameraVista.up.set(0, 0, 1);
    if (Math.abs(n.z) > 0.999) this.cameraVista.position.y -= dist * 1e-3;
    this.controles.target.copy(alvoV);
    this.controles.update();
    this.agendarDesenho();
  }

  /** Como `vista`, mas com a caixa das peças enchendo a tela. */
  vistaAjustada(nome: 'iso' | 'frente'): void {
    if (this.destruido) return;
    this.ajustada = nome;
    // Só o que está desenhado: peças escondidas (substituídas pelos corpos) e o que não é malha não contam.
    const caixa = new THREE.Box3();
    this.raiz.updateMatrixWorld(true);
    for (const visual of this.visuais) if (visual.mesh.visible && !visual.peca.vazio) caixa.expandByObject(visual.mesh);
    if (this.corposCena.temMalha()) caixa.expandByObject(this.corposCena.grupo);
    const centro = posicionarVistaAjustada(this.cameraVista, caixa, nome);
    if (!centro) return;
    this.controles.target.copy(centro);
    this.controles.update();
    this.agendarDesenho();
  }

  /** Câmera livre (metros, z para cima): usada pela foto do móvel isolado, limpa e com luz de estúdio. */
  olharDe(olho: readonly [number, number, number], alvo: readonly [number, number, number], fov: number): void {
    if (this.destruido) return;
    // Foto limpa: sem indicador de frente, planos, ligações nem guias de edição.
    this.vaosOverlay.grupo.visible = false;
    this.planosCena.grupo.visible = false;
    this.ligacoesCena.grupo.visible = false;
    this.editorMalha.grupo.visible = false;
    const alvoV = new THREE.Vector3(alvo[0], alvo[1], alvo[2]);
    const olhoV = new THREE.Vector3(olho[0], olho[1], olho[2]);
    const dir = olhoV.clone().sub(alvoV);
    if (dir.lengthSq() < 1e-8) dir.set(0, -1, 0);
    else dir.normalize();
    const up = new THREE.Vector3(0, 0, 1);
    const direita = new THREE.Vector3().crossVectors(up, dir);
    if (direita.lengthSq() < 1e-6) direita.set(1, 0, 0);
    else direita.normalize();
    this.hemisferica.groundColor.setHex(0xb0b0b0);
    this.hemisferica.intensity = 2.6;
    this.direcional.position.copy(alvoV).addScaledVector(dir, 4).addScaledVector(direita, 2.5).addScaledVector(up, 3.5);
    this.direcional.intensity = 2.0;
    this.luzPreenchimento.position.copy(alvoV).addScaledVector(dir, 2).addScaledVector(direita, -3).addScaledVector(up, 1.5);
    this.luzPreenchimento.intensity = 1.3;
    this.luzRecorte.position.copy(alvoV).addScaledVector(dir, -3).addScaledVector(up, 3);
    this.luzRecorte.intensity = 0.8;
    this.cameraVista.fov = fov;
    this.cameraVista.position.copy(olhoV);
    this.controles.target.copy(alvoV);
    this.cameraVista.updateProjectionMatrix();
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

  /**
   * Reabertura numa instância retida: descarta as peças e os corpos guardados do móvel anterior e volta a enquadrar a
   * vista com o conteúdo novo quando ele for definido (uma vez; editar o mesmo móvel não re-enquadra).
   */
  reiniciarEnquadramento(): void {
    if (this.destruido) return;
    this.limparPecas();
    this.corpos = [];
    this.corposCena.limpar();
    this.esfera = { centro: [0, 0, 0], raio: 1 };
    this.selecionada = null;
    this.selecionadas = new Set();
    this.grupoRealce = new Set();
    this.alertaPecas = new Set();
    this.hoverPecas = new Set();
    this.enquadrou = false;
    this.enquadrouSemCorpos = false;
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
    this.editorMalha.destruir();
    this.alcasPeca.destruir();
    this.alcasFamilia.destruir();
    this.limparPecas();
    this.corposCena.destruir();
    this.ligacoesCena.destruir();
    this.vaosOverlay.destruir();
    this.raiz.remove(this.vaosOverlay.grupo);
    this.auxiliarLuz = trocarAuxiliarLuz(this.raiz, this.auxiliarLuz, null);
    this.geoDisco.dispose();
    this.geoCaixa.dispose();
    this.matMarcador.dispose();
    for (const material of this.materiaisDeFita.values()) material.dispose();
    this.materiaisDeFita.clear();
    this.ouvintes.clear();
    this.ouvintesPassarVao.clear();
    this.ouvintesClicarVao.clear();
    this.ouvintesClicarFace.clear();
    this.ouvintesSonda.clear();
    this.ouvintesSobrevoo.clear();
    this.cena.clear();
    this.renderer.dispose();
  }


  private limparPecas(): void {
    this.assinaturaPecas = null;
    for (const visual of this.visuais) {
      this.raiz.remove(visual.mesh);
      visual.arestas.geometry.dispose();
      visual.materialArestas.dispose();
      visual.geometria.dispose();
      for (const material of materiaisDaPeca(visual)) material.dispose();
    }
    this.visuais = [];
    this.pecas = [];
  }

  /** Liga/desliga as arestas azuis e o brilho conforme a peça selecionada; marcadores somem no detalhe grosso (menos na selecionada). */
  private aplicarSelecao(): void {
    aplicarSelecaoNasVisuais(this.visuais, { selecionada: this.selecionada, selecionadas: this.selecionadas, grupo: this.hoverPecas.size === 0 ? this.grupoRealce : new Set([...this.grupoRealce, ...this.hoverPecas]), alerta: this.alertaPecas, detalhe: this.detalhe });
  }

  /** Prepara o raycaster a partir da posição do ponteiro em coordenadas CSS; devolve falso se o canvas não tem área. */
  private prepararRaycaster(clientX: number, clientY: number): boolean {
    return prepararRaycasterCanvas(this.raycaster, this.cameraVista, this.canvas, clientX, clientY);
  }

  private notificar<T>(ouvintes: Set<(v: T) => void>, valor: T): void {
    for (const cb of Array.from(ouvintes)) cb(valor);
  }

  private notificarPassarVao(hover: HoverVao3D | null): void { this.notificar(this.ouvintesPassarVao, hover); }

  /** Desenha agora, sem gerar imagem: quem lê os pixels do canvas em seguida (miniatura) evita codificar um PNG que não usa. */
  desenharAgora(): boolean {
    if (this.destruido) return false;
    this.renderer.render(this.cena, this.cameraVista);
    return true;
  }

  /** Desenha agora e devolve a imagem do canvas (PNG em data URL): para miniaturas 3D com o material real. */
  capturar(): string {
    if (this.destruido) return '';
    this.renderer.render(this.cena, this.cameraVista);
    return this.canvas.toDataURL('image/png');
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
    this.alcasFamilia.atualizar();
    this.agendarDesenho();
  };

  private readonly aoPointerDown = (evento: PointerEvent): void => {
    this.inicioToque = { x: evento.clientX, y: evento.clientY };
  };

  private readonly aoPointerMove = (evento: PointerEvent): void => {
    if (this.destruido) return;
    tratarPointerMoveVisualizador({
      evento, modoInteracao: this.modoInteracao, alvoSelecao: this.alvoSelecao, raycaster: this.raycaster,
      camera: this.cameraVista, canvas: this.canvas, visuais: this.visuais, pecas: this.pecas,
      indiceDoObjeto: this.indiceDoObjeto, vaosOverlay: this.vaosOverlay,
      notificarPassarVao: (h) => this.notificarPassarVao(h), agendarDesenho: () => this.agendarDesenho(),
    });
    this.sobrevoarPartes(evento);
  };

  /** Corpo e peça sob o ponteiro, entregues aos ouvintes só quando mudam (nada roda sem ouvinte nem fora do Selecionar). */
  private sobrevoarPartes(evento: PointerEvent): void {
    if (this.ouvintesSobrevoo.size === 0 || evento.buttons !== 0) return;
    if (this.modoInteracao !== 'selecionar' || !this.prepararRaycaster(evento.clientX, evento.clientY)) return;
    const corpo = this.corposCena.corpoSobRaio(this.raycaster);
    const peca = pecaSobRaycaster(this.raycaster, this.cameraVista, this.canvas, this.visuais, this.indiceDoObjeto, evento.clientX, evento.clientY);
    const nenhum = corpo === null && peca === null;
    // Corpo e peça sobrepostos: vale o mais próximo da câmera.
    const usarCorpo = corpo !== null && (peca === null || corpo.distancia <= peca.distancia);
    const chave = nenhum ? '' : usarCorpo ? `c${corpo.indice}` : `p${peca!.indice}`;
    if (chave === this.ultimoSobrevoo) {
      if (!nenhum) this.notificar(this.ouvintesSobrevoo, { indiceCorpo: usarCorpo ? corpo.indice : null, indicePeca: usarCorpo ? null : peca!.indice, clientX: evento.clientX, clientY: evento.clientY });
      return;
    }
    this.ultimoSobrevoo = chave;
    this.notificar(this.ouvintesSobrevoo, nenhum ? null : { indiceCorpo: usarCorpo ? corpo.indice : null, indicePeca: usarCorpo ? null : peca!.indice, clientX: evento.clientX, clientY: evento.clientY });
  }

  private readonly aoPointerLeave = (): void => {
    if (this.destruido) return;
    if (this.ultimoSobrevoo !== '') {
      this.ultimoSobrevoo = '';
      this.notificar(this.ouvintesSobrevoo, null);
    }
    const { mudouHoverVao, mudouVisual } = this.vaosOverlay.limparHover();
    if (mudouHoverVao) this.notificarPassarVao(null);
    if (mudouVisual) this.agendarDesenho();
  };

  private readonly aoPointerUp = (evento: PointerEvent): void => {
    const inicio = this.inicioToque;
    this.inicioToque = null;
    if (this.destruido || inicio === null || evento.button !== 0) return;
    if (Math.hypot(evento.clientX - inicio.x, evento.clientY - inicio.y) > 4) return;
    tratarPointerUpVisualizador({
      evento, modoInteracao: this.modoInteracao, raycaster: this.raycaster, camera: this.cameraVista,
      canvas: this.canvas, visuais: this.visuais, pecas: this.pecas, indiceDoObjeto: this.indiceDoObjeto,
      vaosOverlay: this.vaosOverlay, temOuvintesSonda: this.ouvintesSonda.size > 0,
      emitirSonda: (s) => this.notificar(this.ouvintesSonda, s),
      corpoSob: (cx, cy) => (this.prepararRaycaster(cx, cy) ? this.corposCena.corpoSobRaio(this.raycaster) : null),
      selecionar: (i) => this.selecionar(i),
      emitirSelecionar: (i, somar) => { for (const cb of Array.from(this.ouvintes)) cb(i, somar); },
      selecionarVao: (id) => this.selecionarVao(id),
      notificarClicarVao: (c) => this.notificar(this.ouvintesClicarVao, c),
      notificarClicarFace: (c) => this.notificar(this.ouvintesClicarFace, c),
    });
  };

  private readonly aoPointerCancel = (): void => {
    this.inicioToque = null;
  };
}
