import { type Id, type Project } from '@hestia/model';
import { type DxfNotes } from './dxfNotes.ts';
/** Anotações da vista de corte/elevação para o DXF; `undefined` quando a vista não tem nenhuma. */
export declare function sectionNotesDxfOf(p: Project, sectionId: Id, scale: number): DxfNotes | undefined;
