import type { ReactElement } from 'react';
import { useFamilia } from './familiaStore.ts';
import { FamiliaAninhado } from './FamiliaAninhado.tsx';
import { FamiliaArquivo } from './FamiliaArquivo.tsx';
import { FamiliaCatalogo } from './FamiliaCatalogo.tsx';
import { FamiliaCatalogoMep } from './FamiliaCatalogoMep.tsx';
import { FamiliaLista } from './FamiliaLista.tsx';
import { DialogoLuz } from './FamiliaLuz.tsx';
import { FamiliaNovo } from './FamiliaNovo.tsx';
import { DialogoEncaixe } from './FamiliaEncaixe.tsx';
import { FamiliaEstofadoDialogo } from './FamiliaEstofadoDialogo.tsx';
import { FamiliaExportar } from './FamiliaExportar.tsx';
import { DialogoParametros } from './FamiliaParametros.tsx';
import { DialogoTipos } from './FamiliaTipos.tsx';
import { FamiliaTrocarPeca } from './FamiliaTrocarPeca.tsx';

/** Roteia o diálogo aberto do editor de famílias (cada um vive no seu arquivo). */
export function FamiliaDialogos(): ReactElement | null {
  const d = useFamilia((s) => s.dialogo);
  const aninhadoSel = useFamilia((s) => s.aninhadoEmEdicao);
  if (d === 'parametros') return <DialogoParametros />;
  if (d === 'tipos') return <DialogoTipos />;
  if (d === 'encaixe') return <DialogoEncaixe />;
  if (d === 'aninhado') return <FamiliaAninhado key={aninhadoSel ?? 'novo'} />;
  if (d === 'pecas') return <FamiliaLista />;
  if (d === 'trocarPeca') return <FamiliaTrocarPeca />;
  if (d === 'luz') return <DialogoLuz />;
  if (d === 'catalogo') return <FamiliaCatalogo />;
  if (d === 'catalogoMep') return <FamiliaCatalogoMep />;
  if (d === 'novo') return <FamiliaNovo />;
  if (d === 'arquivo') return <FamiliaArquivo />;
  if (d === 'estofado') return <FamiliaEstofadoDialogo />;
  if (d === 'exportar') return <FamiliaExportar />;
  return null;
}
