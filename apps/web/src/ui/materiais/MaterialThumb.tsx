import { memo, useEffect, type DragEvent, type ReactElement } from 'react';
import { formaMiniaturaDoMaterial, hashMiniaturaMaterial, type Material } from '@hestia/model';
import { CHAVE_ESFERA } from '../../render/materiais/filaEsferas.ts';
import { MaterialSphereThumb } from '../render/panel/MaterialSphereThumb.tsx';
import { solicitarMiniatura, useMiniaturasMateriais, type EstudioMiniatura } from './miniaturasMateriais.ts';
import './materiaisPro.css';

export interface MaterialThumbProps {
  material: Material;
  size?: 96 | 256;
  studio?: EstudioMiniatura;
  yawDeg?: number;
  selected?: boolean;
  draggable?: boolean;
  hoverZoom?: boolean;
  onClick?: () => void;
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void;
}

/**
 * Miniatura única de material, a mesma no gerenciador, nos componentes, no editor de móveis e no Render: esfera
 * (material comum), pano dobrado (tecido) ou placa com relevo (piso e revestimento), renderizada pelo motor com luz de
 * estúdio e guardada por material e versão. Sem motor conectado, desenha a mesma forma em CSS com os dados do material.
 */
export const MaterialThumb = memo(function MaterialThumb({
  material,
  size = 96,
  studio,
  yawDeg = 0,
  selected,
  draggable,
  hoverZoom,
  onClick,
  onDragStart,
}: MaterialThumbProps): ReactElement {
  const hash = hashMiniaturaMaterial(material, studio, yawDeg);
  const url = useMiniaturasMateriais((s) => s.urls.get(CHAVE_ESFERA(hash, size)) ?? null);
  useEffect(() => {
    if (!url) solicitarMiniatura(material, size, studio, yawDeg);
  }, [url, material, size, studio, yawDeg]);
  return (
    <MaterialSphereThumb
      material={material}
      size={size}
      url={url}
      studio={studio === 'exterior' ? undefined : studio}
      forma={formaMiniaturaDoMaterial(material)}
      selected={selected}
      draggable={draggable}
      hoverZoom={hoverZoom}
      onClick={onClick}
      onDragStart={onDragStart}
    />
  );
});
