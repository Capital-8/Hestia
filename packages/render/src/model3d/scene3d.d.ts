import * as THREE from 'three';
import { type ResolvedLevel } from '@hestia/engine';
import { type Apresentacao, type GraphicsCategory, type Id, type Project, type SubelementoCortina, type Tone, type View3DSettings } from '@hestia/model';
import { OrbitCamera } from './orbit.ts';
import { SombrasDaCena } from './sombras3d.ts';
import { type Faixa3D } from './faixas3d.ts';
import { type DiagnosticoOrigem, type DiagnosticoProfundidade } from './precisao3d.ts';
import { type FonteTerreno } from './terreno3d.ts';
import { PisoAntiderrapante3d } from './pisoAntiderrapante3d.ts';
import { MoveisDaCena } from './furnitureCena.ts';
import type { OpcoesMoveis } from './furnitureSolids.ts';
import { CamadaSobreposicoesPlugin, type FonteSobreposicoesPlugin } from './pluginOverlay.ts';
import { CamadaArmaduras, type DadosArmadurasProjeto, type ModoArmaduras } from './armaduraOverlay.ts';
import type { TexturasProvedor3D } from './texturas3d.ts';
import { EixosDaOrigem3d } from './eixosOrigem3d.ts';
/** O mínimo do renderer que o gancho de quadro da cena lê (o three chama `scene.onBeforeRender` com o renderer real). */
export interface RendererDeQuadro {
    shadowMap: {
        autoUpdate: boolean;
        needsUpdate: boolean;
        enabled?: boolean;
    };
    /** Tamanho da área de desenho em px CSS (o three fornece; sem ele a sombra fica no tamanho configurado). */
    getSize?(alvo: THREE.Vector2): THREE.Vector2;
}
/** Geometria do modelo em coordenadas de mundo, para a etapa "papel" da prancha (decisão 0040). */
export interface VetoresDaCena {
    /** Triângulos de face: 9 números por triângulo (x, y, z de cada vértice). */
    trianglePositions: Float32Array;
    /** Índices dos triângulos (3 por triângulo); hoje é a sequência 0,1,2…, mas o BVH usa a forma indexada. */
    triangleIndices: Uint32Array;
    /** Arestas: 6 números por segmento (dois pontos). */
    edges: Float32Array;
    /** Caixa do modelo (sem datum, chão ou grade). */
    box: THREE.Box3;
    /** Caixa da edificação sem o terreno (evita que um terreno vasto encolha o edifício no enquadramento 3D). */
    boxEdificacao?: THREE.Box3;
    /** Eixos de tubos e conexões, desenhados por cima no isométrico das instalações. */
    eixos?: EixoDeRede[];
}
/** Um segmento unifilar de rede: pontos na cena, cor do sistema e, nos tubos, o diâmetro nominal. */
export interface EixoDeRede {
    elementId: Id;
    cor: string;
    dn: number | null;
    a: [number, number, number];
    b: [number, number, number];
}
/**
 * Opções herdadas. A vista 3D lê arestas e sombras de `view3dOf(p)` (decisão 0015 §2.2): `edges` e `shadows` são
 * ignorados e ficam só por compatibilidade. `dark` vem do tema.
 */
export interface Scene3DOptions {
    edges: boolean;
    shadows: boolean;
    dark: boolean;
    /** Elementos ocultos na vista 3D (Hide in View + temporário). */
    hidden?: ReadonlySet<Id>;
    /** Elementos que o modo Reveal mostra com borda azul. */
    revealed?: ReadonlySet<Id>;
    /** Tom por categoria da disciplina de trabalho (`visibilityOf`): oculto some e meio-tom fica atenuado e não seleciona. */
    toneCategories?: Partial<Record<GraphicsCategory, Tone>>;
    /**
     * Apresentação da disciplina de trabalho por categoria (plano de UX de 2026-11-23): tom, clareamento e opacidade.
     * `halftone` continua fora do picking; `normal` com opacidade é desenhado translúcido e selecionável.
     */
    apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
    /**
     * Níveis cuja resolução ainda é a anterior à edição (a montagem os mantém na tela enquanto o novo não chega). Eles
     * entram na cena, mas **não** no cache de malha: a chave do nível vem do projeto atual, e a malha foi montada com
     * outro conteúdo — guardada, ela seria devolvida para sempre quando o nível correto chegasse (ver `montagem3dProgressiva`).
     */
    provisorios?: ReadonlySet<Id>;
    /**
     * Não monta linhas de aresta (nenhum estilo). Para quem só lê as malhas sólidas (a extração do render): as arestas por
     * ângulo custam a quinta parte da montagem de um nível e nunca chegam ao contrato de cena.
     */
    semArestas?: boolean;
}
/** Direção unitária do sol, de alvo para luz: azimute em graus (0 = leste, anti-horário) e elevação acima do horizonte. */
export declare function sunDirection(azimuth: number, elevation: number): THREE.Vector3;
/**
 * Vista efetiva com o tom e a apresentação das categorias: `hidden` desliga a categoria, `halftone` liga a atenuação do
 * material e a opacidade da apresentação é combinada com a transparência da vista (multiplicada, sem apagar a do usuário).
 * `normal` opaco não altera nada. A vista original não é modificada (o `overrides` só é copiado quando algo age).
 */
export declare function viewComTons(view: View3DSettings, toneCategories?: Partial<Record<GraphicsCategory, Tone>>, apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>): View3DSettings;
/** Cena 3D do modelo: paredes e pisos por camada com material, esquadrias, luz e chão. */
export declare class ModelScene {
    readonly scene: THREE.Scene;
    readonly orbit: OrbitCamera;
    private model;
    /** Sobreposições de realce, fora do modelo: não entram nas malhas do modelo nem no picking por faixas. */
    private realces;
    /** Sobreposições efêmeras de plugins (`view.overlay`): à parte, fora do modelo/picking/enquadramento/exportação. */
    private readonly sobreposicoesPlugin;
    private fonteSobreposicoes;
    /** Visualização nativa das armaduras: à parte, fora do modelo/picking/enquadramento/exportação. */
    private readonly armaduras;
    private modoArmaduras;
    /** Valores originais dos materiais de preenchimento do modelo enquanto o modo `sobrepor` os deixa translúcidos. */
    private materiaisTranslucidos;
    private translucidezArmadurasAtiva;
    /** Realce das paredes cortina: as instâncias e as arestas delas (nunca a caixa de picking; ver `realceCortina3d.ts`). */
    private realceCortina;
    /** Desenhos de realce dos níveis com cortina (na ordem de `cortinaNaCena`). */
    private grupoRealceCortina;
    /** Realce do subelemento de cortina (Tab ou clique, ADR 0056 fase 2): traços sobre o modelo. */
    private realceSub;
    /** Setas da direção da armadura das lajes selecionadas (planta e 3D seguem o mesmo dado). */
    private setasDirecao;
    private conjuntoDaSelecao;
    /** Malhas só de picking no wireframe (fora do modelo; ver `buildPickLayer`). */
    private pickLayer;
    /** Linhas de nível e rótulos: um grupo só, fora dos níveis (o picking lê `userData.levelId` de cada peça). */
    private niveis3d;
    /** Eixos X/Y/Z da origem (só na tela de edição; fora do modelo, do picking e do enquadramento). Desligados por padrão. */
    readonly eixosOrigem: EixosDaOrigem3d;
    /** Grupo devolvido por `buildLevels` (o que `disposeLevels` libera); null quando a vista esconde os níveis. */
    private niveis;
    /** Nível selecionado no 3D (o plano azul do datum); preservado quando o projeto é remontado. */
    private selectedLevel;
    /** Assinatura do datum montado (ver `assinaturaDosNiveis`): igual = o datum continua válido, não refaz nada. */
    private niveisAssinatura;
    /** Caixa do "Enquadrar": modelo + datum dos níveis (com a margem do texto/bolha em X). */
    private caixaEnquadramento;
    /**
     * Prepara a seleção 3D em fatias (ver `prepararPicking`): o primeiro raio sobre o modelo não paga a construção das
     * estruturas de picking. Chamada repetida até `feitas === total`; cada chamada gasta no máximo ~`orcamentoMs`.
     */
    prepararSelecao(orcamentoMs: number): {
        feitas: number;
        total: number;
    };
    /** Peças de picking do nível que se monta agora (no wireframe a malha não entra na cena: vai para cá). */
    private picks;
    private caixaUnitaria;
    /** Paredes retas e esquadrias como caixas instanciadas (padrão); falso: tudo como geometria, o caminho de referência. */
    private readonly instanciar;
    /** Lotes globais por categoria/material, divididos em faixas verticais de níveis (culling por frustum, Fase 2.3). */
    private lotes;
    /** Faixas que podem projetar sombra (o orçamento liga/desliga `castShadow` por faixa). */
    private faixasDeSombra;
    /** Direção do sol no mundo (do alvo para a luz), guardada para o enquadramento da câmera do sol. */
    private direcaoSol;
    /** Teto de triângulos do passe de sombra (ver `sombras3d.ts`). */
    readonly sombraMaxTriangulos: number;
    /** Projeto da atualização corrente (o gestor resolve os materiais por id). */
    private projeto;
    /** Elementos ocultos (Hide in View + temporário) e revelados (Reveal) da atualização corrente. */
    private ocultos;
    private revelados;
    /** Categorias em meio-tom nesta atualização: desenhadas, mas fora do picking (modelo e camada de picking). */
    private halftoneCats;
    /** Projeto sem os elementos ocultos: genéricos e CAD não têm construtor por id (ver `montarNivel`). */
    private semOcultos;
    /** Projeto só com os elementos revelados: os genéricos do Reveal saem daqui (idem). */
    private soRevelados;
    /** Materiais por chave (ver `Materiais3D`). */
    private mats;
    /** Texturas por imagem dos materiais (provedor do app). Trocar ou mudar a versão dele refaz os níveis na próxima atualização. */
    set texturas(p: TexturasProvedor3D | null);
    get texturas(): TexturasProvedor3D | null;
    set texturasProgressivas(v: boolean);
    get texturasProgressivas(): boolean;
    get temTexturasPendentes(): boolean;
    avancarTexturas(maxPorQuadro?: number, renderer?: {
        initTexture?: (tex: THREE.Texture) => void;
    }): boolean;
    acordarTexturas(): boolean;
    /** Móveis importados: instâncias compartilhando geometria, versão leve em fatias (ver `furnitureCena.ts`). */
    readonly moveis: MoveisDaCena;
    /** Placas de sinalização: camada própria com geometria compartilhada por parâmetros (ver `placas3d.ts`). */
    private readonly placas;
    /** Piso antiderrapante: película verde própria, com malha por elemento reaproveitada (ver `pisoAntiderrapante3d.ts`). */
    readonly pisoAntiderrapante: PisoAntiderrapante3d;
    /** Última atualização (a cena se refaz sozinha quando uma versão leve de móvel fica pronta). */
    private ultimaAtualizacao;
    /** Plano de LOD simples dos componentes por nível (câmera, repetição e seleção) e sua assinatura na chave do cache. */
    /** Callback opcional da vista para adiar revisão de LOD enquanto a câmera se move. */
    cameraEmMovimento: (() => boolean) | null;
    private lodPlanos;
    private lodAssinatura;
    private selecionadosLod;
    private lodTimer;
    private lodDistancia;
    /** Níveis que a cena mostra agora, e o cache de malhas por nível (ver `update`). */
    private cenaNiveis;
    /** Malhas montadas com resolução provisória: levam a chave do projeto atual, mas não valem para ela. */
    private readonly entradasProvisorias;
    /** Lote 3D dos guarda-corpos, um grupo por nível, com chave própria (fora das entradas de nível e do cache por nível). */
    private guardaCorpoNaCena;
    /** Lote 3D das paredes cortina (instâncias do kernel), um grupo por nível, com chave própria por hash das cortinas. */
    private cortinaNaCena;
    /** Terrenos (malha do kernel, categoria `site`), um grupo por terreno: editar um terreno só refaz o grupo dele. */
    private terrenoNaCena;
    /** Linhas de divisa dos lotes (categoria `lot`), finas e acompanhando a superfície do terreno; fora do render. */
    private readonly lote3d;
    /** Fonte da malha do terreno (o serviço do kernel; os testes trocam). */
    fonteTerreno: FonteTerreno;
    /** Lote 3D das massas, um grupo por nível, com chave de geometria e chave de cor próprias; o cache de peças por massa fica em `massas`. */
    private massaNaCena;
    /** Vegetação instanciada (0.3.0): plantas, espalhamentos e trepadeiras, com assinatura própria. */
    private readonly vegetacao;
    private readonly massas;
    private cache;
    private sequencia;
    private frame;
    private sun;
    private ground;
    private grid;
    private boxCache;
    /** Reuso do tamanho da tela no gancho de quadro (evita alocar por quadro). */
    private readonly tamanhoTela;
    /** Sombra sob demanda + orçamento e enquadramento do passe de sombra (ver `sombras3d.ts`). */
    readonly sombras: SombrasDaCena;
    /** Sombra sob demanda (atalho do app: `sombra.aplicar(renderer)` antes de desenhar). */
    get sombra(): SombrasDaCena['sobDemanda'];
    /** Junção sobre os níveis que tocam a faixa de cada nível (`projetoDaJuncao`), como a planta. Falso: projeto inteiro (referência). */
    private readonly reduzirJuncao;
    /** Pula montagem da vegetação instanciada (ex.: vista vetorial de linhas ocultas em prancha). */
    private readonly semVegetacao;
    /**
     * `tetoMalhasBytes`: teto do cache de malhas por nível (padrão `TETO_MALHAS_BYTES`). `reduzirJuncao` (padrão verdadeiro):
     * a junção de cada nível usa o conjunto reduzido da planta; falso usa o projeto inteiro (referência para testes).
     * `instanciar` (padrão verdadeiro): paredes retas e esquadrias viram caixas instanciadas; falso mantém a geometria de sempre.
     * `faixas`: níveis por faixa vertical (culling por frustum) e o teto de faixas; `sombraMaxTriangulos`: orçamento do passe
     * de sombra.
     */
    constructor(opcoes?: {
        tetoMalhasBytes?: number;
        reduzirJuncao?: boolean;
        instanciar?: boolean;
        semVegetacao?: boolean;
        niveisPorFaixa?: number;
        faixasMax?: number;
        sombraMaxTriangulos?: number;
        /** Móveis importados: qualidade padrão, meta da versão leve, modo síncrono (render offscreen). */
        moveis?: OpcoesMoveis;
    });
    /**
     * Desenha uma peça: a malha, quando o estilo tem faces, e as arestas, quando `edges`. A malha leva `userData.kind`
     * (categoria) e `userData.ranges` (faixas dos elementos, decisão 0016), que é o que o picking lê. No wireframe não há
     * faces na cena (decisão 0015): a geometria vai para a lista de picking, montada à parte no fim (`buildPickLayer`).
     */
    private draw;
    /**
     * Malhas só de picking no wireframe: sem cor nem profundidade (não aparecem), na transformação do grupo de origem. Fora do
     * modelo (`pickLayer`), para o modelo continuar sem malhas nesse estilo. As peças vêm dos níveis da cena.
     */
    private buildPickLayer;
    /**
     * Zera as faixas de elemento das malhas de categorias em meio-tom dentro do grupo. A malha (caixa instanciada de
     * picking, massa ou peça desenhada) continua na cena, mas sem id: o BVH, o ID por GPU, a seleção por caixa e o realce
     * não a alcançam. É o "meio-tom não seleciona no 3D" sem tirar o desenho.
     */
    private limparFaixasDeMeioTom;
    /** Tira da cena o modelo e as malhas de picking. Não libera nada: as geometrias são dos níveis (ver `update`). */
    private detach;
    /**
     * Realce na vista 3D (decisão 0016 §4): a seleção (preenchimento 0,35, arestas firmes) e o elemento sob o cursor
     * (0,15, se não for da seleção). Só refaz a sobreposição que mudou; a malha do modelo não é reconstruída.
     * `aviso` (decisão 0044) é a parede em conflito, em amarelo, por cima dos dois.
     */
    highlight(selection: readonly Id[], hover: Id | null, aviso?: readonly Id[]): void;
    /** Realce do subelemento da parede cortina selecionada (linha, segmento ou célula; `null` tira). ADR 0056, fase 2. */
    highlightSubelemento(p: Project, sub: SubelementoCortina | null): void;
    /**
     * Sobreposições efêmeras de plugins (`view.overlay`, docs/plugins/11): colora elementos/faces e desenha
     * malhas/linhas/pontos numa camada própria, fora do modelo (não altera materiais nem o projeto, não entra no
     * picking, no enquadramento nem em `exportarVetores`). `null`/vazio limpa a camada.
     */
    setPluginOverlays(fonte: FonteSobreposicoesPlugin | null | undefined): void;
    /** Limpa a camada de sobreposições de plugins. */
    clearPluginOverlays(): void;
    /**
     * Visualização nativa das armaduras (fora do modelo, do picking, do enquadramento e da exportação). `dados` vem de
     * `coletarArmadurasDoProjeto`; `modo` é `off`, `sobrepor` (barras por cima do modelo) ou `isolar` (modelo oculto só
     * durante o render — ver `renderizarComArmaduras`). `null`/`off` limpa a camada.
     */
    setArmaduras(dados: DadosArmadurasProjeto | null | undefined, modo?: ModoArmaduras): void;
    /** Limpa a camada de armaduras e volta ao modo desligado. */
    clearArmaduras(): void;
    /**
     * No modo `sobrepor`, mantém o estilo padrão do modelo (cores, iluminação e arestas) mas deixa os preenchimentos das
     * malhas quase transparentes (`OPACIDADE_MODELO_ARMADURAS`) para ver as barras dentro do concreto. Guarda os valores
     * originais de cada material e restaura exatamente ao sair (`off`/`isolar`/`dispose`). Materiais novos criados por
     * uma remontagem enquanto ativo entram no mapa na próxima chamada; materiais já ajustados não são alterados de novo.
     */
    private definirTranslucidezDoModelo;
    /** Camada nativa de armaduras (diagnóstico/teste: objetos, barras, segmentos, papéis, truncamento). */
    get camadaArmaduras(): CamadaArmaduras;
    get modoArmadurasAtual(): ModoArmaduras;
    /**
     * Executa o desenho do quadro respeitando o modo `isolar`: oculta temporariamente o modelo e os auxiliares (datumes,
     * grade, realces, chão, sobreposições de plugins) só durante o render e restaura a visibilidade exata anterior ao
     * final. Nada no modelo, no projeto, no picking, no `bounds()` ou no `exportarVetores()` é alterado de forma
     * permanente; em `sobrepor`/`off` é só `render()`.
     */
    renderizarComArmaduras(render: () => void): void;
    /** Camada de sobreposições de plugins (diagnóstico/teste: contagem de objetos, face ignorada, truncamento). */
    get camadaSobreposicoes(): CamadaSobreposicoesPlugin;
    /** `selection` tem `id`? Com seleção grande o conjunto é montado uma vez por referência do array, não a cada quadro. */
    private naSelecao;
    /** Câmera da decisão de LOD (posição no mundo, campo de visão vertical e altura da tela em px). */
    private cameraLod;
    /** Recalcula os planos de LOD de todos os níveis dados e a assinatura que entra na chave do cache. */
    private recalcularPlanosLod;
    /** Assinatura dos planos de LOD para a câmera/seleção atuais, sem alterar os planos em uso. */
    private assinaturaDosPlanosLod;
    /** Depois que a câmera para (zoom/órbita) ou a seleção muda, refaz os níveis só se o plano de LOD mudou de verdade. */
    private agendarRevisaoLod;
    /**
     * Atualiza a cena. Cada nível tem a malha montada com a chave do seu conteúdo (ver `chaveNivel3d.ts`): nível com a mesma
     * chave é reaproveitado; o que mudou (o nível editado e os vizinhos por cota, pois a chave deles entra na dele) é montado
     * de novo. O cache guarda as malhas até o teto de bytes (LRU, `cacheMalhas3d.ts`); o que sai da cena e não está no
     * cache é liberado.
     */
    update(p: Project, levels: ResolvedLevel[], opt: Scene3DOptions): void;
    /**
     * Edição só de esquadrias (janela/porta adicionada, removida, movida, trocada) em paredes de UM nível: troca no nível
     * já montado apenas as caixas e os prismas da parede hospedeira e das esquadrias dela, sem remontar o nível nem os
     * vizinhos. `lv` é o nível resolvido com o projeto novo. Devolve falso (nada foi alterado) quando o caso não está
     * provado como independente do resto: wireframe/arestas, parede oculta ou revelada, estrutura parcial, categoria
     * escondida, parede que não vira só caixas, ou piso/laje na faixa de cota do vão (o corte deles por parede mudaria).
     * Provas: pisos e lajes só leem o contorno bruto das paredes (nunca as esquadrias); parede não é cortada por parede
     * (`pairCuts`); logo as demais peças do nível e dos vizinhos ficam iguais, e a chave deles só é renovada.
     */
    atualizarAberturas(p: Project, pAnt: Project, levelId: Id, wallIds: readonly Id[], lv: ResolvedLevel, opt: Scene3DOptions): boolean;
    /**
     * Lote 3D dos guarda-corpos (decisão 0055): um grupo por nível com guarda-corpo, com a chave própria de `chavesDeGuardaCorpo`. Mudar uma
     * parede, laje ou escada não toca nele; ligar, editar ou ocultar um guarda-corpo só refaz este lote (as paredes, lajes e escadas dos níveis
     * ficam como estão). A malha vem do kernel Rust; sem kernel pronto não há o que desenhar (nunca TypeScript no lugar), e a marca `gc0`/`gc1`
     * na chave refaz o lote quando o kernel chega.
     */
    private atualizarGuardaCorpo;
    private montarGuardaCorpo;
    /**
     * Lote 3D das paredes cortina (decisão 0056): um grupo por nível com cortina, com a chave de `chavesDeCortina` (hash das cortinas do nível). A malha vem
     * do kernel por INSTÂNCIAS (`cortina_malha`): montantes e painéis sólidos no grupo opaco, vidro em lote posterior. Sem o kernel pronto desenha só o
     * eixo (e o aviso `cortina-sem-kernel` sai pelos avisos do projeto); nunca TypeScript no lugar.
     */
    private atualizarCortina;
    private montarCortina;
    /**
     * Esquadrias das células das cortinas do nível (ADR 0056 §7.6): `Opening` virtual no vão do kernel, desenhada com o mesmo código das esquadrias comuns
     * (folha, batente, ferragens, vidro, giro e "abrir vãos"). A folha simples do kernel (papéis 3 e 4) não é desenhada (ver `avulsosDaCortina`). O picking
     * leva o id da esquadria virtual (`idEsquadriaCortina`).
     */
    private esquadriasDaCortina;
    private liberarCortina;
    /**
     * Terreno 3D (PLANO A.8 item 6): um grupo por terreno, com a chave de `chaveDoTerreno` (fontes, regiões, material e vista). Editar um terreno só refaz o grupo dele;
     * se todos os terrenos casam com o cache, a malha nem é pedida. A malha vem do kernel (superfície proposta, saia e base); sem kernel (ou com o kernel recusando os
     * dados) desenha só a borda tracejada de reserva. Categoria `site` desligada, terreno oculto ou nível fora da cena: some.
     */
    private atualizarTerreno;
    private malhasPorTerreno;
    private montarTerreno;
    private liberarTerreno;
    /**
     * Linhas de divisa dos lotes na vista 3D de trabalho (categoria `lot`): finas, de cor de anotação, acompanhando a
     * superfície do terreno (sem terreno, na cota do nível). Não são malha nem sólido: ficam num grupo só de
     * `LineSegments`, fora do export de cena do render. Categoria desligada, lote oculto ou nível fora da cena: some.
     */
    private atualizarLote3d;
    /** Material do contorno azul do Reveal (um por cena, do cache de materiais). */
    private materialDoReveal;
    /**
     * Massa conceitual (ficha V1): um grupo por nível com massa. A geometria vem do kernel por nível (`servicoMassa().malha`) e é montada a partir das peças
     * por massa (`CacheDeMassas3d`): editar UMA massa refaz só a peça dela. Mudar só a cor troca só os materiais (chave de cor). Sem kernel, ou com a malha
     * nula, desenha a reserva: o contorno da base. Nunca TypeScript no lugar da malha (A.5).
     */
    private atualizarMassa;
    private montarMassa;
    /** Só a cor (ou a vista da categoria) mudou: troca os materiais do lote e deixa a geometria como está. */
    private recolorirMassa;
    private liberarMassa;
    private liberarGuardaCorpo;
    /** Motivo (número do teste) da última recusa de `atualizarAberturas`; diagnóstico. */
    ultimaRecusa: number;
    /** Uma versão leve de móvel ficou pronta: refaz só os níveis com móveis (a chave deles mudou) e avisa o app. */
    private recarregarMoveis;
    private recusar;
    /** Textura carregada (ou removida): entra na marca dos níveis para os materiais serem refeitos. Sem provedor, 0 (marca de sempre). */
    private versaoTexturas;
    /** Chaves de conteúdo dos níveis do projeto, com a marca da vista e a visibilidade desta atualização. */
    private chavesPara;
    /**
     * Geometria do modelo em coordenadas de mundo, para a etapa "papel" da prancha (decisão 0040). Lê `this.model`, o
     * mesmo grupo que a GPU desenha: as malhas viram triângulos e as `LineSegments` viram as arestas que a vista 3D mostra.
     * Ficam de fora o datum dos níveis, o chão, a grade, a camada de picking e os realces, que não são o modelo.
     * Nada é recalculado: a montagem é a mesma de `update`.
     */
    exportarVetores(): VetoresDaCena;
    /** Objeto pertence a um grupo de terreno (`site`)? Usado para enquadrar a edificação sem encolhê-la. */
    private pertenceATerreno;
    /** O objeto e todos os seus ancestrais até o modelo estão visíveis? (o que a GPU desenharia) */
    private visivelNaCena;
    /** Vegetação (plantas/trepadeiras instanciadas) fica fora da exportação vetorial de linhas ocultas. */
    private pertenceAVegetacao;
    /**
     * Gancho de quadro (`scene.onBeforeRender`, chamado pelo three antes da lista de desenho e antes do passe de sombra):
     * quando o mapa de sombra vai ser refeito, aplica o orçamento de triângulos por faixa e enquadra a câmera do sol na
     * caixa das faixas escolhidas. Fora disso é só uma leitura de dois campos — nada muda com a câmera ou o realce.
     */
    private antesDeDesenhar;
    /** Névoa pela câmera atual e a caixa de enquadramento (`faixaDaNevoa`). Só escreve quando a faixa muda. */
    private atualizarNevoa;
    /**
     * Seleciona um nível no 3D (o plano azul do datum) ou limpa (`null`). O datum é refeito só quando o que ele desenha
     * muda (nível selecionado, níveis, caixa da obra, tema ou visibilidade — ver `assinaturaDosNiveis`). É chamado no
     * clique do 3D e também a cada quadro da vista, então o caminho sem mudança tem de ser barato.
     */
    selecionarNivel(p: Project, levelId: Id | null): void;
    /**
     * Refaz o datum dos níveis só quando a assinatura muda. Sem isso, cada fatia da montagem (e cada atualização do
     * projeto) refaria as linhas, as bolhas, os textos e o plano de seleção de todos os níveis.
     */
    private atualizarNiveis;
    /**
     * Assinatura barata do que o datum desenha: ids, nomes e cotas dos níveis, a caixa das linhas do datum (`levelProjectBox` com `LEVEL_LINE_OFFSET`), o
     * nível selecionado, o tema e o mostrar/ocultar níveis. Tudo o mais que `update` recebe fica de fora.
     */
    private assinaturaDosNiveis;
    /**
     * Refaz o datum dos níveis para o projeto e o nível selecionado guardados. `showLevels` desligado deixa o grupo vazio
     * (nada é adicionado); o picking e o toggle acham o grupo por `userData.levels`.
     */
    private reconstruirNiveis;
    /** Libera geometrias, materiais e texturas do datum anterior; o grupo contêiner continua na cena (vazio). */
    private liberarNiveis;
    /**
     * Recalcula o datum para a câmera atual. Roda a cada quadro (no `antesDeDesenhar`) para a bolha ficar sempre à
     * esquerda e o conjunto atrás/à esquerda da obra; a escolha do lado e da ponta tem histerese (ver `layoutLevels`).
     */
    private layoutNiveis;
    /** Faixas verticais da cena (culling por frustum) e quantas existem agora. */
    get faixas(): readonly Faixa3D[];
    /** Último orçamento de sombra aplicado (null antes do primeiro passe de sombra). */
    get orcamentoDeSombra(): import("./sombras3d.ts").EscolhaDeSombra | null;
    /** Enquadramento atual da câmera do sol (nitidez da sombra: metros por texel). */
    get enquadramentoSombra(): import("./sombras3d.ts").EnquadramentoSombra | null;
    /** Diagnóstico de precisão da câmera ativa: planos, resolução de profundidade e profundidade reversa. */
    get precisao(): DiagnosticoProfundidade;
    /** Diagnóstico de rebase de origem (RTC) para o modelo atual. */
    get origem(): DiagnosticoOrigem;
    /** Atualiza a camada de placas: geometrias locais compartilhadas por resolução e só a instância alterada refeita. */
    private atualizarPlacas;
    /**
     * Monta as malhas de um nível: pisos, lajes, telhados, beirais, paredes, escadas e esquadrias. O grupo e as peças de
     * picking ficam na entrada, com as chaves de material que o nível usou (para o reuso as marcar de novo).
     */
    private montarNivel;
    /**
     * Arestas azuis de uma esquadria revelada (Reveal): as caixas e os prismas da mesma montagem normal, só o contorno.
     * A geometria dos prismas é desta chamada (as caixas vão por matriz) e é liberada aqui.
     */
    private bordasDaAbertura;
    /**
     * Desenha lotes do nível juntados por categoria e material (ver `lotesMalha3d.ts`): uma malha por grupo, com as faixas de
     * elemento deslocadas (picking e realce continuam por triângulo). As arestas de todos os lotes saem numa linha só, com o
     * mesmo ângulo de antes, e só quando `edges`.
     */
    private desenharLotes;
    bounds(): THREE.Box3;
    /** Bytes estimados das malhas guardadas no cache por nível (conta contra o teto). */
    get memoriaMalhas(): number;
    /** Bytes estimados dos buffers globais na GPU (lotes, instâncias e arestas das faixas). */
    get memoriaGpu(): number;
    /** Orçamento de VRAM contábil da cena (teto e usado; um só para todas as faixas). */
    get orcamentoVram(): {
        usado: number;
        teto: number;
        excedido: boolean;
    };
    /** Caixa delimitadora (mundo) dos elementos dados (seleção), ou null se vazia/não encontrada. */
    selectionBounds(ids: readonly Id[]): THREE.Box3 | null;
    /**
     * Modo de apresentação do render ao vivo: esconde o que é de edição (datum dos níveis, grade, picking, realces e
     * eixos da origem) e deixa só a construção do usuário. O chão e o modelo continuam. `false` devolve a visibilidade.
     */
    modoApresentacao(ligado: boolean): void;
    /** Enquadra a câmera orbital pela caixa das cotas e da extensão do projeto antes da primeira montagem de malhas. */
    enquadrarProjeto(p: Project): void;
    fit(): void;
    dispose(): void;
}
