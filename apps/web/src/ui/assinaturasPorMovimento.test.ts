import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Auditoria de desempenho da interação (lag-ui): cada movimento do mouse na planta sobe `cursor` e `previewTick` no `useUi`, e todo
 * componente que os assina SEM condição re-renderiza a cada movimento (a barra de status com os botões, os painéis de suplemento, as
 * sobreposições de colaboração, de agente, de cotas e de móveis eram redesenhados 60 vezes por segundo mesmo sem uso). Este guarda
 * lista quem ainda assina de forma incondicional e por quê; um assinante novo precisa ser adicionado aqui de propósito (ou assinar
 * só quando tem o que mostrar: `useUi((s) => (temAlgo ? s.previewTick : 0))`).
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const p = path.join(dir, nome);
    if (statSync(p).isDirectory()) return arquivos(p);
    return /\.(ts|tsx)$/.test(nome) && !/\.test\.(ts|tsx)$/.test(nome) ? [p] : [];
  });
}

const INCONDICIONAL = /useUi\(\(s\) => s\.(previewTick|cursor|snapKind)\)/g;

/** Assinantes incondicionais permitidos: arquivo (relativo a `src`) → nº de assinaturas e o motivo de ser aceitável. */
const PERMITIDOS: Record<string, { n: number; motivo: string }> = {
  'ui/StatusBar.tsx': { n: 2, motivo: 'folha CursorNaBarra: só as coordenadas e o snap mudam por movimento' },
  'ui/useCotaDoTerreno.ts': { n: 1, motivo: 'usado só pela folha CursorNaBarra' },
  'ui/CotasEsquadria3DOverlay.tsx': { n: 1, motivo: 'só montado na vista 3D' },
  'ui/StairOptionsBar.tsx': { n: 1, motivo: 'barra da ferramenta de escada' },
  'ui/dims/TempDimsOverlay.tsx': { n: 1, motivo: 'só o cursor das cotas temporárias, condicionado ao previewTick' },
  'ui/ribbon/DrawGalleryPanel.tsx': { n: 1, motivo: 'galeria de desenho, só com ferramenta de desenho' },
};

describe('assinantes por movimento do mouse (cursor / previewTick)', () => {
  const achados: Record<string, number> = {};
  for (const arq of arquivos(RAIZ)) {
    const n = (readFileSync(arq, 'utf8').match(INCONDICIONAL) ?? []).length;
    if (n > 0) achados[path.relative(RAIZ, arq).split(path.sep).join('/')] = n;
  }

  it('ninguém novo assina cursor/previewTick sem condição', () => {
    const esperado = Object.fromEntries(Object.entries(PERMITIDOS).map(([k, v]) => [k, v.n]));
    expect(achados).toEqual(esperado);
  });

  it('a barra de status não assina o cursor fora da folha CursorNaBarra (os botões não re-renderizam por movimento)', () => {
    const fonte = readFileSync(path.join(RAIZ, 'ui/StatusBar.tsx'), 'utf8');
    const corpo = fonte.slice(fonte.indexOf('function EditorStatusBar'));
    expect(corpo).not.toMatch(/s\.cursor|s\.snapKind|useCotaDoTerreno/);
    expect(fonte).toMatch(/function CursorNaBarra/);
  });

  it('os assinantes condicionais só pedem o previewTick quando têm o que mostrar', () => {
    const casos: Array<[string, RegExp]> = [
      ['ui/PluginPanel.tsx', /pluginRegistry\.panels\(\)\.length > 0 \? s\.previewTick : 0/],
      ['ui/collab/CollabPresenceOverlay.tsx', /mode === 'off' \? 0 : s\.previewTick/],
      ['ui/dims/DimValueEditor.tsx', /s\.dimEditId \? s\.previewTick : 0/],
      ['ui/FurniturePlanOverlay.tsx', /items\.length > 0 \? s\.previewTick : 0/],
      ['ui/agent/AgentCursors.tsx', /lista\.length > 0 \? s\.previewTick : 0/],
      ['ui/Saidas3DOverlay.tsx', /selecao\.length === 1 \|\| estadoDaPuxada\(\) \? s\.previewTick : 0/],
    ];
    for (const [arq, re] of casos) expect(readFileSync(path.join(RAIZ, arq), 'utf8'), arq).toMatch(re);
  });
});
