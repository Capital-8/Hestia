import type { ModelPort, PluginDataPort } from './modelPort.ts';
import type { ActionPort, CapturePort, SessionPort } from './actionPorts.ts';
import type { MaterialId, SceneCamera, SceneEntity, SceneMaterial, SceneTexture, ViewMaterialOverride } from './scene.ts';

/**
 * Portas que o host do Hestia oferece à sessão de um plugin. São a ÚNICA superfície por onde a sessão toca o editor:
 * a sessão nunca importa store, componente React nem estrutura mutável (aqui só entram dados copiados).
 * O aplicativo implementa as portas sobre o editor real; os testes implementam sobre memória.
 * A plataforma (docs/plugins/11) usa `PluginSceneSource` para expor a cena tesselada a suplementos de script.
 */
export interface SceneContent {
  projectName: string;
  entities: SceneEntity[];
  materials: SceneMaterial[];
  textures: SceneTexture[];
}

/** Conteúdo da cena entregue aos suplementos (`scene.read`): `SceneContent` + id estável do projeto. */
export interface PluginSceneContent extends SceneContent {
  projectId: string;
}

/** Bytes de uma textura referenciada por `SceneTexture.id` (o contrato de cena só trafega a referência). */
export interface SceneTextureData {
  mime: string;
  bytes: Uint8Array;
}

/** Fonte de cena para o runtime de script e para o exportador (opcional; sem ela as portas ficam `unavailable`). */
export interface PluginSceneSource {
  read(): PluginSceneContent | Promise<PluginSceneContent>;
  /** Devolve os bytes da textura (`id` de `SceneTexture.id`) ou `null` se não existir/indisponível. */
  texture?(id: string): SceneTextureData | null | Promise<SceneTextureData | null>;
}

export interface ScenePort {
  /** ID estável do projeto (persistido no arquivo). */
  projectId(): string;
  /** Retrato imutável (cópia) do conteúdo atual. */
  read(): SceneContent;
  /** Avisa que o modelo mudou (já agrupado por quadro/lote); devolve o cancelamento. */
  subscribe(cb: () => void): () => void;
}

export interface CameraPort {
  /** null = não há vista 3D aberta. */
  read(): SceneCamera | null;
  /** Aplica a câmera na vista 3D do Hestia. false se não houver vista para aplicar. */
  write(c: SceneCamera): boolean;
  /** Avisa mudança de câmera (inclusive as causadas por `write`: a sessão filtra o eco). */
  subscribe(cb: () => void): () => void;
}

export interface OverridesPort {
  read(pluginId: string): Record<MaterialId, ViewMaterialOverride>;
  /** Grava no espaço do plugin; nunca toca no material de origem. Lança se o material de origem não existir. */
  set(pluginId: string, materialId: MaterialId, o: ViewMaterialOverride): void;
  clear(pluginId: string, materialId: MaterialId): void;
  subscribe(cb: () => void): () => void;
}

export interface HostPorts {
  scene: ScenePort;
  camera: CameraPort;
  overrides: OverridesPort;
  /** SUPLEMENTOS: leitura/escrita do modelo e espaço de dados (opcionais: o renderizador não os usa). */
  model?: ModelPort;
  data?: PluginDataPort;
  /**
   * AÇÕES COMO CAPACIDADE (ADR 0060): catálogo, sessões próprias e captura. Opcionais; o protocolo 1.2 as transporta
   * por RPC (`request`/`response`) e o app as preenche em `apps/web/src/plugins/appPorts.ts`.
   */
  actions?: ActionPort;
  session?: SessionPort;
  capture?: CapturePort;
}
