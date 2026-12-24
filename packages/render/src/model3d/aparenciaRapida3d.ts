import { apresentacaoDe, type Apresentacao, type GraphicsCategory, type Tone } from '@hestia/model';

/**
 * Separação entre chave de GEOMETRIA e aparência visual na cena 3D.
 *
 * Mudanças de tema (`dark`), estilo sem alteração de arestas/sombras, meio-tom,
 * clareamento e opacidade por categoria não exigem remontar as malhas de nenhum
 * pavimento; apenas categorias efetivamente ocultas (`hidden`) alteram a geometria.
 */

export function assinaturaOcultasDeAparencia(
  toneCategories?: Partial<Record<GraphicsCategory, Tone>>,
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>,
): string {
  const ocultas = new Set<GraphicsCategory>();
  if (toneCategories) {
    for (const [cat, tom] of Object.entries(toneCategories) as Array<[GraphicsCategory, Tone | undefined]>) {
      if (tom === 'hidden') ocultas.add(cat);
    }
  }
  if (apresentacoes) {
    for (const [cat, ap] of Object.entries(apresentacoes) as Array<[GraphicsCategory, Apresentacao | undefined]>) {
      if (!ap) continue;
      const eff = apresentacaoDe(ap).tone;
      if (eff === 'hidden') ocultas.add(cat);
      else ocultas.delete(cat);
    }
  }
  if (ocultas.size === 0) return '';
  return [...ocultas].sort().join(',');
}

/**
 * Indica se o estilo visual exige reconstrução de geometria/arestas (por exemplo,
 * transição para/de linha oculta ou aramado), ou se muda apenas a aparência dos materiais.
 */
export function estiloExigeReconstrucao3d(style: string): string {
  if (style === 'wireframe') return 'wire';
  if (style === 'hiddenLine') return 'hl';
  return 'solid';
}

/** Assinatura apenas dos parâmetros visuais que atualizam materiais sem remontar geometria. */
export function assinaturaAparenciaVisual3d(
  dark: boolean,
  style: string,
  toneCategories?: Partial<Record<GraphicsCategory, Tone>>,
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>,
): string {
  const tons = toneCategories
    ? Object.entries(toneCategories)
        .filter(([, t]) => t !== undefined && t !== 'normal')
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([c, t]) => `${c}:${t}`)
        .join(',')
    : '';
  const aps = apresentacoes
    ? Object.entries(apresentacoes)
        .filter(([, a]) => a !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([c, a]) => {
          const eff = apresentacaoDe(a!);
          return `${c}:${eff.tone}:${eff.clareamento ?? ''}:${eff.opacidade ?? ''}`;
        })
        .join(',')
    : '';
  return `${dark ? 'd' : 'l'}|${style}|${tons}|${aps}`;
}
