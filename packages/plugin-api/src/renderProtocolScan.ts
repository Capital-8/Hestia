/**
 * Leitor estrutural do campo `t` **do topo** do objeto JSON sem materializar o quadro inteiro,
 * espelhando `scan_message_type` do Rust (`PROTOCOLO §1.3/§1.7`).
 */

/**
 * Lê o `t` **do topo** do objeto sem materializar o JSON inteiro, como `scan_message_type` do
 * Rust. Devolve `null` quando o prefixo não é um objeto com `t` textual.
 */
export function scanTopLevelType(frame: string): string | null {
  let i = 0;
  const n = frame.length;

  const skipWs = (): void => {
    while (i < n) {
      const c = frame[i];
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t') i++;
      else break;
    }
  };

  const readString = (): string | null => {
    if (frame[i] !== '"') return null;
    i++;
    let out = '';
    while (i < n) {
      const c = frame[i];
      if (c === '"') {
        i++;
        return out;
      }
      if (c === '\\') {
        i++;
        if (i >= n) return null;
        const esc = frame[i]!;
        if (esc === 'u') {
          const hex = frame.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
          out += String.fromCharCode(Number.parseInt(hex, 16));
          i += 5;
        } else {
          const map: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
          const decoded = map[esc];
          if (decoded === undefined) return null;
          out += decoded;
          i++;
        }
        continue;
      }
      out += c;
      i++;
    }
    return null;
  };

  const skipContainer = (): boolean => {
    let depth = 0;
    let inString = false;
    while (i < n) {
      const c = frame[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0) {
          i++;
          return true;
        }
      }
      i++;
    }
    return false;
  };

  const skipValue = (): boolean => {
    skipWs();
    if (i >= n) return false;
    const c = frame[i];
    if (c === '"') return readString() !== null;
    if (c === '{' || c === '[') return skipContainer();
    const start = i;
    while (i < n && !',}] \t\r\n'.includes(frame[i]!)) i++;
    return i > start;
  };

  skipWs();
  if (frame[i] !== '{') return null;
  i++;
  while (i < n) {
    skipWs();
    if (frame[i] === '}') return null;
    if (frame[i] !== '"') return null;
    const key = readString();
    if (key === null) return null;
    skipWs();
    if (frame[i] !== ':') return null;
    i++;
    skipWs();
    if (key === 't') return frame[i] === '"' ? readString() : null;
    if (!skipValue()) return null;
    skipWs();
    if (frame[i] === ',') {
      i++;
      continue;
    }
    if (frame[i] === '}') return null;
    return null;
  }
  return null;
}
