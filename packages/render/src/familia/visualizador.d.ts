import { type CorpoResolvido, type LigacaoResolvida, type PecaResolvida } from '@hestia/engine';
import type { FacePeca, Material } from '@hestia/model';
import * as THREE from 'three';
import type { TexturasProvedor3D } from '../model3d/texturas3d.ts';
import { type DadosAuxiliarLuz } from './auxiliarLuz.ts';
import { type NivelDetalhe3d } from './logica.ts';
import { type Plano3D } from './visualizadorPlanos.ts';
import type { AlvoSelecao3D, CliqueFace3D, CliqueVao3D, HoverVao3D, ModoInteracao3DFamilia, SobrevooParte3D, SondaClique3D, VaoResolvido } from './tiposVisualizador.ts';
import { type GradeFachada, type RetanguloFachadaMm } from './fachadaOverlay.ts';
import { type AlvoAlcasPeca, type IdAlcaPeca } from './alcasPeca.ts';
import { type AlcaFamiliaVisual } from './alcasFamilia.ts';
import { type DadosEditorMalha } from './editorMalha.ts';
import { type AlvoComponente3D, type CaixaVisual, type GuiaVisual } from './gizmoAninhado.ts';
export interface OpcoesVisualizador {
    /** Mapa id de material do projeto → "#rrggbb" (opcional). */
    materiais?: Readonly<Record<string, string>>;
    /** Aparência completa do catálogo único por id (textura, escala/veio e rugosidade) — opcional. */
    materiaisVisuais?: Readonly<Record<string, Material>>;
    /** Provedor de texturas do 3D (opcional; sem ele o material fica na cor/rugosidade). */
    texturas?: TexturasProvedor3D | null;
    /** Fitas do catálogo por id (cor e espessura) para desenhar a faixa de borda no 3D (opcional). */
    fitas?: Readonly<Record<string, FitaVisual>>;
}
export interface CortePlano {
    ativo: boolean;
    eixo: 'x' | 'y' | 'z';
    /** Posição do plano de corte em metros, no sistema da família. Fica visível o lado de MENOR coordenada. */
    posicao: number;
}
import type { FitaVisual } from './fitasVisual.ts';
export declare class VisualizadorFamilia {
    private readonly canvas;
    private materiais;
    private materiaisVisuais;
    private materiaisProjeto;
    private texturas;
    private fitas;
    private readonly materiaisDeFita;
    private readonly renderer;
    private readonly cena;
    private readonly cameraVista;
    private readonly controles;
    private readonly gizmoAninhado;
    private readonly editorMalha;
    private readonly alcasPeca;
    private readonly alcasFamilia;
    private readonly raiz;
    private readonly raycaster;
    private readonly geoDisco;
    private readonly geoCaixa;
    private readonly matMarcador;
    private readonly ouvintes;
    private readonly ouvintesPassarVao;
    private readonly ouvintesClicarVao;
    private readonly ouvintesClicarFace;
    private readonly ouvintesSonda;
    private readonly ouvintesSobrevoo;
    private ultimoSobrevoo;
    /** Peças realçadas pelo mouse em cima (nome da parte); além do grupo e da seleção. */
    private hoverPecas;
    /** Alvo do clique na ferramenta Selecionar (muda o que bloqueia o hover do espaço). */
    private alvoSelecao;
    private readonly indiceDoObjeto;
    private readonly vaosOverlay;
    private auxiliarLuz;
    private readonly corposCena;
    private readonly ligacoesCena;
    private readonly planosCena;
    private visuais;
    private pecas;
    private corpos;
    private esfera;
    private selecionada;
    /** Várias peças selecionadas (Shift/Ctrl): além da selecionada principal. */
    private selecionadas;
    /** Assinatura da última geometria montada; igual = só a aparência mudou. */
    private assinaturaPecas;
    /** Peças realçadas como grupo (módulo aninhado selecionado), além da `selecionada`. */
    private grupoRealce;
    private alertaPecas;
    private modoInteracao;
    private fatorExplosao;
    private opacidade;
    private raioX;
    private isolada;
    /** Peças ocultas pelo Hide do editor de famílias (só visualização; não altera a lista de peças). */
    private pecasOcultas;
    private detalhe;
    private portas;
    private substituirPecasPorCorpos;
    private inicioToque;
    private quadro;
    private enquadrou;
    /** Enquadrou só com as peças (corpos ainda não tinham malha): reenquadra uma vez quando os corpos chegam. */
    private enquadrouSemCorpos;
    private destruido;
    /** Cria renderer (antialias, fundo transparente), cena, câmera em perspectiva (fov 40°), luzes (hemisférica + direcional) e controles de órbita. Não inicia o laço de desenho sozinho: desenha sob demanda (`requestAnimationFrame` só quando algo muda). */
    constructor(canvas: HTMLCanvasElement, opcoes?: OpcoesVisualizador);
    /** Recria as malhas (uma `Mesh` por peça para poder realçar e explodir; vazias em azul translúcido). Mantém a câmera e a seleção quando possível. */
    definirPecas(pecas: readonly PecaResolvida[]): void;
    /** Malhas dos corpos (ficha B2/F2): sólidos recortados por vazios em cor do material, vazios em azul translúcido. */
    definirCorpos(corpos: readonly CorpoResolvido[]): void;
    /** Planos de referência no 3D (F4). */
    definirPlanos(planos: readonly Plano3D[], visivel: boolean): void;
    /** Marcadores das ligações (ficha C2b): disco na seção e seta na direção, na cor do domínio; a selecionada fica realçada. Lista vazia limpa. */
    definirLigacoes(ligacoes: readonly LigacaoResolvida[], selecionada: string | null): void;
    /**
     * Esfera de enquadramento das PEÇAS e dos CORPOS. Os corpos podem passar das peças (pernas torneadas, almofadas e
     * capas de estofado); enquadrar só as peças cortava a cadeira inteira no editor.
     */
    private esferaAtual;
    /** Realça a peça de índice `indice` da lista passada a `definirPecas` (arestas azuis e brilho); `null` limpa. */
    selecionar(indice: number | null): void;
    private destaqueMaterial;
    /** Destaque verde (conta-gotas) nas peças dadas por índice da lista de `definirPecas`; `[]` desliga. */
    definirDestaqueMaterial(indices: readonly number[]): void;
    /** Realça VÁRIAS peças (índices da lista de `definirPecas`): Shift/Ctrl+clique. `[]` limpa. */
    definirSelecionadas(indices: readonly number[]): void;
    /** Realça um grupo de peças (índices da lista de `definirPecas`) com o mesmo aspecto da seleção; peças ocultas não entram. `[]` limpa. */
    /** Alerta de geometria: peças em vermelho no 3D (índices de `definirPecas`). */
    definirAlertaPecas(indices: readonly number[]): void;
    /** Atualiza o mapa id de material → `#rrggbb` ao vivo e repinta as peças existentes na cena. */
    definirMateriais(materiais: Readonly<Record<string, string>>): void;
    /**
     * Atualiza a aparência completa (catálogo único) e o provedor de texturas. Como textura/escala/rugosidade entram na
     * criação do material, as peças e corpos são remontados quando já existem (raro: só quando o material muda).
     */
    definirMateriaisVisuais(materiaisVisuais: Readonly<Record<string, Material>>, texturas?: TexturasProvedor3D | null, materiaisProjeto?: ReadonlySet<string>): void;
    /** Remonta peças e corpos para aplicar textura/rugosidade que chegou depois (provedor 3D). */
    atualizarAparencia(): void;
    /** Refaz só os materiais da peça (geometria/arestas reaproveitadas) quando a aparência ou o mapeamento muda. */
    private remontarAparencia;
    /** Repinta o material único ou as faces da peça a partir do mapa id→cor atual. */
    private aplicarCoresDaPeca;
    /** Atualiza as fitas do catálogo (cor/espessura) e refaz as faixas de borda das peças. */
    definirFitas(fitas: Readonly<Record<string, FitaVisual>>): void;
    /** Material compartilhado por cor de fita (uma instância por cor). */
    private materialDeFita;
    definirRealceGrupo(indices: readonly number[]): void;
    /** `cb` recebe o índice da peça clicada (clique sem arrasto) ou `null` ao clicar no vazio, e `somar` (Shift ou Ctrl/Cmd no clique). Devolve a função que cancela. */
    aoSelecionar(cb: (indice: number | null, somar: boolean) => void): () => void;
    /**
     * Ferramenta Selecionar: cada clique sem arrasto entrega uma `SondaClique3D` (peça, espaço e ponto da fachada sob o
     * clique) em vez de decidir aqui; a web escolhe o alvo. Com ouvintes de sonda, `aoSelecionar` e `aoClicarVao` não
     * disparam no modo Selecionar. Devolve a função que cancela.
     */
    aoSondar(cb: (sonda: SondaClique3D) => void): () => void;
    /**
     * Mouse em cima, na ferramenta Selecionar: entrega o corpo e a peça mais próximos do ponteiro (ou `null` ao sair do 3D),
     * só quando muda. A web decide o que realçar e o nome a mostrar. Devolve a função que cancela.
     */
    aoSobrevoar(cb: (sobrevoo: SobrevooParte3D | null) => void): () => void;
    /** Realce por corpo (índices da lista de `definirCorpos`): `selecionados` em azul com contorno, `sobrevoados` em azul claro. */
    definirRealceCorpos(selecionados: readonly number[], sobrevoados: readonly number[]): void;
    /** Realce de peças pelo mouse em cima (índices da lista de `definirPecas`); `[]` limpa. */
    definirRealcePecasSobrevoadas(indices: readonly number[]): void;
    /** Alvo do Selecionar: com `espaco` o hover do espaço nunca é bloqueado por peça; com `fachada` não há hover de espaço. */
    definirAlvoSelecao(alvo: AlvoSelecao3D): void;
    /** Linhas da grade da fachada (mm); só aparecem nas ferramentas da fachada. `null` limpa. */
    definirGradeFachada(grade: GradeFachada | null): void;
    /** Fantasma do retângulo que está sendo desenhado (mm), verde se vale e vermelho se não. */
    definirFantasmaFachada(retangulo: RetanguloFachadaMm | null, valido?: boolean): void;
    /** Realce da parte da fachada selecionada (mm). */
    definirParteFachadaSelecionada(retangulo: RetanguloFachadaMm | null): void;
    /** Guia do corte sob o mouse na ferramenta Dividir. */
    definirGuiaFachada(eixo: 'x' | 'z' | null, posMm: number | null): void;
    /** Ponto (mm) do plano da fachada sob o ponteiro (x da esquerda, z do início da grade); `null` fora do plano. */
    pontoNaFachada(clientX: number, clientY: number): {
        xMm: number;
        zMm: number;
    } | null;
    /** Define os vãos resolvidos da caixaria para picking, destaque e chapa fantasma no 3D. */
    definirVaos(vaos: readonly VaoResolvido[]): void;
    /** Define o auxiliar 3D da fonte de luz da família (cone/forma/raio) ou `null` para removê-lo. Só do editor. */
    definirAuxiliarLuz(dados: DadosAuxiliarLuz | null): void;
    /** Define o modo de interação 3D (seleção, inserção em vãos ou faces externas) e a espessura padrão (mm) para a chapa fantasma. */
    definirModoInteracao(modo: ModoInteracao3DFamilia, espessuraPadraoMm?: number): void;
    /** Define se `porta` no 3D aplica no módulo inteiro (cobrindo divisórias) ou só no sub-vão clicado. */
    definirAlvoPorta(alvo: 'inteiro' | 'vao'): void;
    /** Grade de frentes (mm) do modo Frente no 3D; usada para desenhar a frente fantasma. */
    definirGradeFrentes(grade: {
        xs: number[];
        zs: number[];
    } | null): void;
    /** Vãos marcados no modo Frente (ids na ordem da marcação): realce azul de cada um e a frente que os cobre. */
    definirVaosMarcados(ids: readonly string[]): void;
    /** Realça o vão com `vaoId` (ou limpa o destaque quando `null`). */
    selecionarVao(vaoId: string | null): void;
    /** Registra ouvinte de hover sobre vãos no 3D. Devolve a função que cancela. */
    aoPassarVao(cb: (hover: HoverVao3D | null) => void): () => void;
    /** Registra ouvinte de clique em vão no 3D (clique sem arrasto). Devolve a função que cancela. */
    aoClicarVao(cb: (clique: CliqueVao3D) => void): () => void;
    /** Registra ouvinte de clique em face externa (modos tampo, tamponamento e recorte). Devolve a função que cancela. */
    aoClicarFaceExterna(cb: (clique: CliqueFace3D) => void): () => void;
    definirExplodir(fator: number): void;
    /** Opacidade 0.1..1 das peças sólidas (1 = opaco). */
    definirOpacidade(opacidade: number): void;
    /** Raio-X: frentes (portas e gavetas) translúcidas para ver o interior sem esconder as peças. */
    definirRaioX(ativo: boolean): void;
    /** Mostra só as peças com o id isolado (todas as instâncias de `repetir`); `null` mostra todas. */
    definirIsolar(id: string | null): void;
    /** Peças ocultas no editor (ids da lista de `definirPecas`); todas as instâncias do id somem. Só visualização. */
    definirOcultas(ids: readonly string[]): void;
    /** Id da peça visível sob o pixel (CSS), respeitando o isolamento e as ocultas; `null` fora das peças. */
    idPecaNoPonto(clientX: number, clientY: number): string | null;
    /** Peça e face visíveis sob o pixel (CSS), para soltar um material da biblioteca no 3D; `null` fora das peças. */
    pecaSobrePonto(clientX: number, clientY: number): {
        indice: number;
        pecaId: string;
        face: FacePeca | null;
    } | null;
    /** Gizmo de mover do módulo aninhado (só modo mover); `null` oculta. Não inicia arrasto: quem decide é a web. */
    definirGizmoAninhado(alvo: AlvoComponente3D | null): void;
    /** Id da alça de mover sob o pixel (CSS), ou null. Não altera nada. */
    pickGizmo(clientX: number, clientY: number): string | null;
    /** Realça a alça de mover sob o pixel (ou tira o realce). */
    hoverGizmo(clientX: number, clientY: number): void;
    /** NDC da câmera desta vista para o pixel (CSS). */
    ndcDoPonteiro(clientX: number, clientY: number): {
        x: number;
        y: number;
    };
    camera(): THREE.Camera;
    /** Gaiola do editor de malha (arestas, vértices e seleção, em metros na família); `null` esconde. */
    definirEditorMalha(dados: DadosEditorMalha | null): void;
    /** Como `projetarPonto`, com a profundidade (NDC z, menor = mais perto da câmera) para escolher o elemento da frente. */
    projetarPontoComProfundidade(p: readonly [number, number, number]): {
        x: number;
        y: number;
        z: number;
    } | null;
    /** Posição, em pixels CSS dentro do canvas, de um ponto da família (metros); `null` se estiver atrás da câmera. */
    projetarPonto(p: readonly [number, number, number]): {
        x: number;
        y: number;
    } | null;
    /** Liga/desliga o controle de órbita (desligado durante o arrasto do gizmo). */
    bloquearOrbita(bloquear: boolean): void;
    /** Preview do arrasto: soma `dM` (m) aos meshes de `indices` e ao gizmo. Não grava nada. */
    transladarGrupoPreview(indices: readonly number[], dM: [number, number, number]): void;
    /** Repõe a posição normal (explosão atual) dos meshes e do gizmo. */
    limparPreview(): void;
    /** Guias do encaixe do arrasto (m) sobre a caixa; `caixa` null ou lista vazia escondem. */
    definirGuiasEncaixe(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void;
    /** Alças dos parâmetros do gerador (posições em metros); `null` ou lista vazia esconde. */
    definirAlcasFamilia(alvo: readonly AlcaFamiliaVisual[] | null): void;
    /** Id da alça de parâmetro sob o pixel (CSS), ou null. */
    pickAlcaFamilia(clientX: number, clientY: number): string | null;
    /** Realça a alça de parâmetro sob o pixel. */
    hoverAlcaFamilia(clientX: number, clientY: number): string | null;
    /** Realça a alça de parâmetro `id` (ou nenhuma). */
    realcarAlcaFamilia(id: string | null): void;
    /** Alças de redimensionar da peça selecionada (caixa em metros); `null` esconde. Não inicia arrasto: quem decide é a web. */
    definirAlcasPeca(alvo: AlvoAlcasPeca | null): void;
    /** Id da alça da peça sob o pixel (CSS), ou null. Não altera nada. */
    pickAlcaPeca(clientX: number, clientY: number): IdAlcaPeca | null;
    /** Realça a alça da peça sob o pixel e devolve o id dela. */
    hoverAlcaPeca(clientX: number, clientY: number): IdAlcaPeca | null;
    /** Realça a alça `id` (ou nenhuma). */
    realcarAlcaPeca(id: IdAlcaPeca | null): void;
    /** Prévia do arrasto de uma face: estica a peça `indice` no `eixo` para [`minM`, `maxM`] (m), face oposta fixa. Só visual. */
    previewFacePeca(indice: number, eixo: 0 | 1 | 2, minM: number, maxM: number): void;
    /** Prévia do arrasto de mover: soma `dM` (m) à posição do mesh da peça `indice`. */
    previewMoverPeca(indice: number, dM: [number, number, number]): void;
    /** Volta escala e posição normais dos meshes (fim ou cancelamento de uma prévia de peça). */
    limparPreviewPeca(): void;
    private pecaVisivelNaTela;
    private atualizarVisibilidadePecas;
    definirSubstituirPecasPorCorpos(ativo: boolean): void;
    definirDetalhe(detalhe: NivelDetalhe3d, portas: boolean): void;
    definirCorte(corte: CortePlano): void;
    /** Vistas rápidas: 'iso' (3/4 frontal), 'frente', 'lateral', 'planta'. Enquadra a esfera das peças. */
    vista(nome: 'iso' | 'frente' | 'lateral' | 'planta'): void;
    redimensionar(largura: number, altura: number): void;
    /**
     * Reabertura numa instância retida: descarta as peças e os corpos guardados do móvel anterior e volta a enquadrar a
     * vista com o conteúdo novo quando ele for definido (uma vez; editar o mesmo móvel não re-enquadra).
     */
    reiniciarEnquadramento(): void;
    /** Libera geometrias, materiais, controles, listeners e o renderer. Idempotente. */
    destruir(): void;
    private limparPecas;
    /** Liga/desliga as arestas azuis e o brilho conforme a peça selecionada; marcadores somem no detalhe grosso (menos na selecionada). */
    private aplicarSelecao;
    /** Prepara o raycaster a partir da posição do ponteiro em coordenadas CSS; devolve falso se o canvas não tem área. */
    private prepararRaycaster;
    private notificar;
    private notificarPassarVao;
    /** Desenha agora, sem gerar imagem: quem lê os pixels do canvas em seguida (miniatura) evita codificar um PNG que não usa. */
    desenharAgora(): boolean;
    /** Desenha agora e devolve a imagem do canvas (PNG em data URL): para miniaturas 3D com o material real. */
    capturar(): string;
    private agendarDesenho;
    private readonly aoMudarControles;
    private readonly aoPointerDown;
    private readonly aoPointerMove;
    /** Corpo e peça sob o ponteiro, entregues aos ouvintes só quando mudam (nada roda sem ouvinte nem fora do Selecionar). */
    private sobrevoarPartes;
    private readonly aoPointerLeave;
    private readonly aoPointerUp;
    private readonly aoPointerCancel;
}
