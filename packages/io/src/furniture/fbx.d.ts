import { type ReaderContext } from './fmtCommon.ts';
import type { ImportedModel, ImportFn, ImportOptions } from './types.ts';
export declare function readFbx(file: {
    name: string;
    bytes: Uint8Array;
}, opts: ImportOptions | undefined, ctx: ReaderContext): Promise<ImportedModel>;
/** `ImportFn` do FBX. */
export declare const importFbx: ImportFn;
