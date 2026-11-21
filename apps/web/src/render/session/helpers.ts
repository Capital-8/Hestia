/**
 * Pequenos utilitários da sessão (F1.12): cópia defensiva de câmera, rascunho de captura e
 * validação de pose. Sem estado e sem I/O.
 */

import type { RenderCamera } from '@hestia/plugin-api';
import type { RenderCaptureDraft } from './types.ts';

export function copiarCamera(camera: RenderCamera): RenderCamera {
  return { ...camera, position: { ...camera.position }, target: { ...camera.target }, up: { ...camera.up } };
}

/** Compara a pose completa (sem os campos de cópia defensiva). */
export function camerasIguais(a: RenderCamera, b: RenderCamera): boolean {
  const ponto = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }): boolean => p.x === q.x && p.y === q.y && p.z === q.z;
  return (
    a.projection === b.projection &&
    ponto(a.position, b.position) &&
    ponto(a.target, b.target) &&
    ponto(a.up, b.up) &&
    a.fovY === b.fovY &&
    a.orthoHeight === b.orthoHeight &&
    a.near === b.near &&
    a.far === b.far
  );
}

/** Captura padrão da sessão (a F1.15/F1.16 sobrepõe com `Project.render.output`). */
export function rascunhoPadrao(): RenderCaptureDraft {
  return { width: 1920, height: 1080, formats: ['png'], samples: 32, alpha: false };
}

/**
 * Normaliza lexicalmente um caminho de saída absoluto (`/a/./b/../c` → `/a/c`).
 *
 * O backend canonicaliza `output.dir` e exige caminho absoluto sob uma raiz do `welcome`
 * (`render-service/src/job/output.rs`); aqui resolvemos `.`/`..` e barras repetidas **antes** do
 * fio. `null` = vazio, relativo, com `..` acima da raiz ou com NUL: é `bad_output`, não há
 * como adivinhar a base de um caminho relativo no render.
 */
export function normalizarCaminhoSaida(caminho: string): string | null {
  const bruto = caminho.trim();
  if (!bruto || bruto.includes('\0')) return null;

  let prefixo: string;
  let resto: string;
  let separador = '/';
  const unidade = /^([A-Za-z]:)(.*)$/.exec(bruto);
  if (unidade) {
    // `C:foo` é relativo ao cwd da unidade; só `C:\foo`/`C:/foo` são absolutos.
    if (!/^[\\/]/.test(unidade[2]!)) return null;
    prefixo = `${unidade[1]!.toUpperCase()}\\`;
    resto = unidade[2]!;
    separador = '\\';
  } else if (/^[\\/]{2}/.test(bruto)) {
    prefixo = '\\\\';
    resto = bruto.slice(2);
    separador = '\\';
  } else if (/^[\\/]/.test(bruto)) {
    prefixo = '/';
    resto = bruto;
  } else {
    return null;
  }

  const partes: string[] = [];
  for (const parte of resto.split(/[\\/]+/)) {
    if (!parte || parte === '.') continue;
    if (parte === '..') {
      if (partes.length === 0) return null;
      partes.pop();
      continue;
    }
    partes.push(parte);
  }
  if (prefixo === '/') return `/${partes.join('/')}`;
  return prefixo + partes.join(separador);
}

/** `true` quando o caminho normalizado é a raiz ou está abaixo dela (separador de fronteira). */
export function pastaDentroDaRaiz(pasta: string, raiz: string): boolean {
  const alvo = normalizarCaminhoSaida(pasta);
  const base = normalizarCaminhoSaida(raiz);
  if (!alvo || !base) return false;
  const windows = /^[A-Za-z]:\\/.test(alvo) || alvo.startsWith('\\\\');
  const a = windows ? alvo.toLowerCase() : alvo;
  const b = windows ? base.toLowerCase() : base;
  const separador = windows ? '\\' : '/';
  return a === b || a.startsWith(b.endsWith(separador) ? b : b + separador);
}

/** Rejeita pose com `NaN`/`Inf` ou FOV inválido antes de enviar ao backend. */
export function cameraValida(camera: RenderCamera): boolean {
  const finito = (v: { x: number; y: number; z: number }): boolean => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  return finito(camera.position) && finito(camera.target) && finito(camera.up) && Number.isFinite(camera.fovY) && camera.fovY > 0;
}
