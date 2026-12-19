/**
 * Extensões que um suplemento nunca pode usar em arquivos que gera (exportador do manifesto e `ctx.fs`): executáveis,
 * scripts e atalhos de inicialização. O usuário ainda escolhe o destino, mas o nome vem do suplemento (dado não
 * confiável) e um arquivo com esse tipo pode ser executado por engano depois.
 */
export const PLUGIN_BLOCKED_OUTPUT_EXT: readonly string[] = [
  'exe', 'dll', 'so', 'dylib', 'bat', 'cmd', 'com', 'scr', 'msi', 'msp', 'app', 'sh', 'bash', 'zsh', 'csh', 'ps1', 'psm1',
  'vbs', 'vbe', 'wsf', 'wsh', 'jse', 'jar', 'desktop', 'lnk', 'reg', 'pif', 'cpl', 'hta', 'appimage', 'command', 'run',
];

/** Extensão (sem ponto, minúscula) do último segmento do nome, ou `''` sem extensão. */
export function outputExtensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).trim().toLowerCase();
}

/** `true` quando o nome (ou só a extensão) é de um tipo bloqueado. */
export function isBlockedOutputExtension(nameOrExt: string): boolean {
  const ext = nameOrExt.includes('.') ? outputExtensionOf(nameOrExt) : nameOrExt.trim().toLowerCase();
  return PLUGIN_BLOCKED_OUTPUT_EXT.includes(ext);
}
