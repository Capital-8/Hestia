/**
 * Seletor de arquivo para importadores de suplemento e para `ctx.fs` (`io.file`): abre o diálogo do navegador/desktop
 * e lê os bytes. Só a interface chama isto; o handler do suplemento nunca vê o `File` nem o sistema de arquivos.
 */
import { PLUGIN_IO_MAX_BYTES } from '@hestia/io';

export interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

export interface PickFileOptions {
  /** Extensões aceitas, sem ponto (ex.: `['csv', 'json']`). Ausente/vazio = qualquer arquivo. */
  extensions?: readonly string[];
  /** Título opcional passado ao `aria-label` do input (o seletor nativo não permite título próprio). */
  title?: string;
  /** Teto de leitura em bytes (padrão: `PLUGIN_IO_MAX_BYTES`, 64 MiB). */
  maxBytes?: number;
  /**
   * Acima do teto: `stub` (padrão do importador) devolve um `Uint8Array` falso só com `byteLength` para o host
   * recusar pela checagem de tamanho; `reject` rejeita a promessa com erro (usado por `ctx.fs`).
   */
  overLimit?: 'stub' | 'reject';
}

/** Abre o seletor com as opções dadas. `null` se o usuário cancelar. */
export function pickFile(opts: PickFileOptions = {}): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('seletor de arquivo indisponível'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    const exts = (opts.extensions ?? []).map((e) => e.trim().replace(/^\.+/, '')).filter(Boolean);
    if (exts.length > 0) input.accept = exts.map((e) => `.${e}`).join(',');
    if (opts.title) input.setAttribute('aria-label', opts.title);
    input.style.display = 'none';
    let done = false;
    const end = (v: PickedFile | null): void => {
      if (done) return;
      done = true;
      input.remove();
      resolve(v);
    };
    const fail = (e: Error): void => {
      if (done) return;
      done = true;
      input.remove();
      reject(e);
    };
    const maxBytes = opts.maxBytes ?? PLUGIN_IO_MAX_BYTES;
    input.addEventListener('cancel', () => end(null));
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (!f) return end(null);
      if (f.size > maxBytes) {
        if (opts.overLimit === 'reject') {
          return fail(new Error(`arquivo acima de ${Math.floor(maxBytes / (1024 * 1024))} MiB`));
        }
        // Acima de 64 MiB nem lê o arquivo: o host recusa pelo tamanho (bytes vazios + tamanho real na checagem).
        return end({ name: f.name, bytes: { byteLength: f.size } as unknown as Uint8Array });
      }
      void f.arrayBuffer().then((b) => end({ name: f.name, bytes: new Uint8Array(b) }), () => end(null));
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Abre o seletor restrito às extensões do importador. `null` se o usuário cancelar. */
export function pickFileForImport(extensions: readonly string[]): Promise<PickedFile | null> {
  return pickFile({ extensions });
}
