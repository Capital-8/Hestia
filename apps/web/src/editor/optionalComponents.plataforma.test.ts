/**
 * Pacotes macOS dos Componentes opcionais: seleção por SO/arquitetura e conferência de que os
 * SHA-256 do TypeScript são os mesmos do registro Rust (evita divergência entre as duas listas).
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PACOTES_MACOS_COMPONENTES,
  pacoteMacosComponente,
  plataformaMacos,
  SHA256_FFMPEG_MACOS_PENDENTE_ARM64,
} from './optionalComponents.ts';

const RUST_REGISTRO = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../desktop/src-tauri/src/optional_components.rs',
);

/** Lê o valor de `sha256_hestia_macos_<arch>` do registro Rust do componente indicado. */
function shaRust(id: 'oidn' | 'ffmpeg', arch: 'arm64' | 'x86_64'): string {
  const fonte = readFileSync(RUST_REGISTRO, 'utf8');
  const inicio = fonte.indexOf(`id: "${id}"`);
  expect(inicio).toBeGreaterThan(-1);
  const bloco = fonte.slice(inicio, fonte.indexOf('url_env', inicio));
  const m = bloco.match(new RegExp(`sha256_hestia_macos_${arch}: "([^"]+)"`));
  const val = m?.[1];
  expect(val, `${id} ${arch} no registro Rust`).toBeTruthy();
  return val ?? '';
}

describe('plataformaMacos', () => {
  it('mapeia macOS arm64 e x86_64 (consts::ARCH do Rust)', () => {
    expect(plataformaMacos('macos', 'aarch64')).toBe('macos-aarch64');
    expect(plataformaMacos('macos', 'x86_64')).toBe('macos-x86_64');
  });

  it('nao devolve plataforma fora do macOS ou arquitetura sem build', () => {
    expect(plataformaMacos('linux', 'x86_64')).toBeNull();
    expect(plataformaMacos('windows', 'x86_64')).toBeNull();
    expect(plataformaMacos('macos', 'riscv64')).toBeNull();
  });
});

describe('pacoteMacosComponente', () => {
  it('OIDN devolve o pacote da arquitetura correta', () => {
    expect(pacoteMacosComponente('oidn', 'macos-aarch64')?.arquivo).toBe('hestia-oidn-2.3.3-macos-arm64.tar.gz');
    expect(pacoteMacosComponente('oidn', 'macos-x86_64')?.arquivo).toBe('hestia-oidn-2.3.3-macos-x86_64.tar.gz');
  });

  it('ffmpeg macOS usa o nome LGPL de 7.1 em cada arquitetura', () => {
    expect(pacoteMacosComponente('ffmpeg', 'macos-aarch64')?.arquivo).toBe('hestia-ffmpeg-7.1-lgpl-macos-arm64.tar.gz');
    expect(pacoteMacosComponente('ffmpeg', 'macos-x86_64')?.arquivo).toBe('hestia-ffmpeg-7.1-lgpl-macos-x86_64.tar.gz');
  });

  it('sem plataforma macOS, nao ha pacote', () => {
    expect(pacoteMacosComponente('oidn', null)).toBeNull();
  });

  it('SHA-256 do OIDN macOS sao hex de 64 caracteres', () => {
    for (const pacote of [PACOTES_MACOS_COMPONENTES.oidn['macos-aarch64'], PACOTES_MACOS_COMPONENTES.oidn['macos-x86_64']]) {
      expect(pacote?.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('ffmpeg macOS ainda pendente nao parece um hash valido', () => {
    expect(SHA256_FFMPEG_MACOS_PENDENTE_ARM64).not.toMatch(/^[0-9a-f]{64}$/);
    expect(PACOTES_MACOS_COMPONENTES.ffmpeg['macos-aarch64']?.sha256).toBe(SHA256_FFMPEG_MACOS_PENDENTE_ARM64);
  });

  it('SHA-256 do TypeScript batem com o registro Rust', () => {
    expect(PACOTES_MACOS_COMPONENTES.oidn['macos-aarch64']?.sha256).toBe(shaRust('oidn', 'arm64'));
    expect(PACOTES_MACOS_COMPONENTES.oidn['macos-x86_64']?.sha256).toBe(shaRust('oidn', 'x86_64'));
    expect(PACOTES_MACOS_COMPONENTES.ffmpeg['macos-aarch64']?.sha256).toBe(shaRust('ffmpeg', 'arm64'));
    expect(PACOTES_MACOS_COMPONENTES.ffmpeg['macos-x86_64']?.sha256).toBe(shaRust('ffmpeg', 'x86_64'));
  });
});
