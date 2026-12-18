/**
 * Ligações do carregador (fase D) com o registro de contribuições (fase B) e com as portas de escrita (fase C).
 * Tudo aqui é dado e função pura: nenhum código de suplemento roda neste arquivo.
 */
import {
  CAP_SCENE_READ,
  ContributionRegistry,
  PermissionDeniedError,
  isCapabilityV2,
  pluginDataApi,
  pluginGeometryApi,
  pluginModelApi,
  validateManifestAny,
  type ActionContribution,
  type CapabilityV2,
  type EventsPort,
  type GeometryLayerTarget,
  type GeometryMultiPolygon,
  type GeometryPort,
  type GeometryRaycastOptions,
  type GeometryVec3,
  type ModelEventKind,
  isModelEventKind,
  type ModelPort,
  type OverlayPort,
  pluginOverlayApi,
  type PluginDataPort,
  type ScriptPorts,
} from '@hestia/plugin-api';
import { pluginFsApi, type FsPort } from '@hestia/plugin-api/src/fsPort.ts';
import type { ManifestValidator } from './installer.ts';
import type { ContributionSink, PortsFactory } from './loader.ts';
import type { PluginInfo } from './appModelPort.ts';

/** Resumo curto (códigos técnicos, sem dados do usuário) dos problemas de um manifesto recusado. */
function resumoDosProblemas(issues: ReadonlyArray<{ code: string; field?: string; path?: string }>): string {
  return issues.slice(0, 5).map((i) => [i.code, i.field ?? i.path].filter(Boolean).join(':')).join('; ').slice(0, 300);
}

/** Validador do instalador: o manifesto é dado não confiável; recusa 2.0 inválido e API que o host não aceita. */
export const validateManifestForInstall: ManifestValidator = (raw) => {
  const r = validateManifestAny(raw);
  return r.ok ? null : resumoDosProblemas(r.issues as ReadonlyArray<{ code: string }>);
};

/**
 * Ponte `ContributionSink` -> `ContributionRegistry`. Revalida o manifesto na ativação (o pacote pode ter sido gravado
 * por uma versão antiga). Lançar aqui faz o carregador marcar o suplemento como `failed`, sem afetar o app.
 * `onInfo` informa nome, `dataSchema` e versão para o passo de desfazer e para o espaço de dados (fase C).
 * `onActions` (ADR 0060) publica `contributes.actions[]` no catálogo do host quando `actions.contribute` foi concedida;
 * a função devolvida retira essas ações junto com as demais contribuições.
 */
export function registrySink(
  registry: ContributionRegistry,
  onInfo: (pluginId: string, info: PluginInfo | null) => void,
  onActions?: (pluginId: string, actions: readonly ActionContribution[]) => () => void,
): ContributionSink {
  return {
    register(pluginId, raw, grants) {
      const r = validateManifestAny(raw);
      if (!r.ok) throw new Error(`manifesto inválido: ${resumoDosProblemas(r.issues as ReadonlyArray<{ code: string }>)}`);
      const m = r.manifest;
      const acoes = m.contributes.actions ?? [];
      // Publica as ações ANTES do registro de contribuições: se o catálogo recusar, nada fica pela metade.
      const semAcoes = grants.includes('actions.contribute') && acoes.length > 0 && onActions ? onActions(pluginId, acoes) : () => undefined;
      try {
        registry.register(m, grants.filter((g): g is CapabilityV2 => isCapabilityV2(g)));
        onInfo(pluginId, { name: m.name, dataSchema: m.dataSchema, version: m.version });
      } catch (e) {
        semAcoes();
        throw e;
      }
      return () => {
        semAcoes();
        registry.unregister(pluginId);
        onInfo(pluginId, null);
      };
    },
  };
}

/** Fonte opcional da cena tesselada (`scene.read`): o app injeta `hostPorts.scene` + id do projeto. */
export interface ScriptSceneSource {
  read(): unknown | Promise<unknown>;
  texture?(id: string): unknown | Promise<unknown>;
}

/** Dependências extras das portas de script (além de modelo/dados). */
export interface ScriptPortsExtra {
  scene?: ScriptSceneSource;
  /** Porta de arquivos (`io.file` / `ctx.fs`); sem ela `fs.*` fica `unavailable`. */
  fs?: FsPort;
  /** Broker de eventos do modelo (`events.model` / `ctx.events`); sem ele `events.*` fica `unavailable`. */
  events?: Pick<EventsPort, 'subscribe'>;
  /** Porta de sobreposição efêmera (`view.overlay` / `ctx.overlay`); sem ela `overlay.*` fica `unavailable`. */
  overlays?: OverlayPort;
  /** Porta de geometria/consultas espaciais e kernel 2D (`geometry.query` / `ctx.geometry`); sem ela `ctx.geometry` não existe. */
  geometry?: GeometryPort;
}

/**
 * Portas do script: cada chamada passa pelo portão de permissões de `plugindata`/`model` (`pluginModelApi` e
 * `pluginDataApi`, constantes da tabela V2) ALÉM da conferência que o `ScriptHost` já faz. O `pluginId` é fixado aqui:
 * o script nunca escolhe de quem é o espaço de dados nem quem emite os ids. A cena (`scene.read`) é conferida aqui e de
 * novo no `ScriptHost`; sem a fonte injetada a porta fica ausente (`unavailable`).
 */
export function scriptPortsFactory(model: ModelPort, data: PluginDataPort, extra?: ScriptPortsExtra): PortsFactory {
  return (pluginId, grants): ScriptPorts => {
    const granted = (): readonly string[] => grants;
    const m = pluginModelApi(model, pluginId, granted);
    const d = pluginDataApi(data, pluginId, granted);
    const needScene = (): void => {
      if (!grants.includes(CAP_SCENE_READ)) throw new PermissionDeniedError(CAP_SCENE_READ);
    };
    const scene = extra?.scene;
    const fs = extra?.fs;
    const f = fs ? pluginFsApi(fs, pluginId, granted) : null;
    const ev = extra?.events;
    const geom = extra?.geometry ? pluginGeometryApi(extra.geometry, granted) : null;
    const geomKernel = geom?.kernel;
    const ov = extra?.overlays ? pluginOverlayApi(extra.overlays, pluginId, granted) : null;
    return {
      ...(ov
        ? {
            overlaySet: (overlay: unknown) => ov.set(overlay as Parameters<typeof ov.set>[0]),
            overlayUpdate: (patch: unknown) => ov.update(patch as Parameters<typeof ov.update>[0]),
            overlayClear: () => ov.clear(),
          }
        : {}),
      ...(geom
        ? {
            geometryBbox: (ids: string[] | undefined) => geom.bbox(ids),
            geometryMesh: (id: string) => geom.mesh(id),
            geometryInBox: (min: GeometryVec3, max: GeometryVec3) => geom.inBox(min, max),
            geometryRaycast: (origin: GeometryVec3, direction: GeometryVec3, opts: GeometryRaycastOptions | undefined) =>
              geom.raycast(origin, direction, opts),
            geometryFaceList: (id: string) => geom.faceList(id),
            geometryFace: (id: string, face: string, layer: GeometryLayerTarget) => geom.face(id, face, layer),
          }
        : {}),
      ...(geomKernel
        ? {
            geometryKernelUnion: (a: GeometryMultiPolygon, b: GeometryMultiPolygon) => geomKernel.union(a, b),
            geometryKernelDifference: (a: GeometryMultiPolygon, b: GeometryMultiPolygon) => geomKernel.difference(a, b),
            geometryKernelIntersection: (a: GeometryMultiPolygon, b: GeometryMultiPolygon) => geomKernel.intersection(a, b),
            geometryKernelOffset: (m: GeometryMultiPolygon, delta: number) => geomKernel.offset(m, delta),
            geometryKernelCloseGaps: (m: GeometryMultiPolygon, eps: number | undefined) => geomKernel.closeGaps(m, eps),
            geometryKernelArea: (m: GeometryMultiPolygon) => geomKernel.area(m),
          }
        : {}),
      ...(ev
        ? {
            eventsSubscribe: (kind: string) => {
              if (!grants.includes('events.model')) throw new PermissionDeniedError('events.model');
              if (!grants.includes('model.read')) throw new PermissionDeniedError('model.read');
              if (!isModelEventKind(kind)) throw new Error('evento de modelo inválido');
              return ev.subscribe(pluginId, kind as ModelEventKind);
            },
          }
        : {}),
      ...(scene
        ? {
            sceneRead: () => {
              needScene();
              return scene.read();
            },
            ...(scene.texture
              ? {
                  sceneTexture: (id: string) => {
                    needScene();
                    return scene.texture!(id);
                  },
                }
              : {}),
          }
        : {}),
      ...(f && fs
        ? {
            fsPick: (opts: Parameters<typeof f.pick>[0]) => f.pick(opts),
            fsSaveBegin: (opts: Parameters<typeof f.saveBegin>[0]) => f.saveBegin(opts),
            fsSaveChunk: (id: string, bytes: Uint8Array) => f.saveChunk(id, bytes),
            fsSaveEnd: (id: string) => f.saveEnd(id),
            fsSaveAbort: (id: string) => f.saveAbort(id),
            release: () => fs.release?.(pluginId),
          }
        : {}),
      modelRead: () => m.read(),
      modelApply: (label, commands) => m.apply(label, commands),
      newId: (prefix) => m.newId(prefix),
      dataGet: (key) => d.get(key),
      dataSet: (key, value) => d.set(key, value),
      dataDelete: (key) => d.delete(key),
      dataElementGet: (elementId, key) => d.element.get(elementId, key),
      dataElementKeys: (elementId) => d.element.keys(elementId),
      dataElementSet: (elementId, key, value) => d.element.set(elementId, key, value),
      dataElementDelete: (elementId, key) => d.element.delete(elementId, key),
    };
  };
}
