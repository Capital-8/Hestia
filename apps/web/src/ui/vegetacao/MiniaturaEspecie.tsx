import type { ReactElement } from 'react';
import { obterEspecieVegetacao } from '@hestia/render';
import { vars } from '../kit/vars.ts';
import { silhuetaPropria } from './miniaturaNovas.tsx';
import './vegetacao.css';

/**
 * Miniatura da espécie: silhueta desenhada pelo porte (árvore, palmeira, arbusto, forração, vaso) com as cores da própria
 * espécie (folha, casca e flor/destaque do catálogo). Leve (SVG), igual na lista, na barra e no painel; a imagem do
 * render completo fica no catálogo de estudo.
 */
export function MiniaturaEspecie({ especieId, tamanho = 36 }: { especieId: string; tamanho?: number }): ReactElement {
  const sp = obterEspecieVegetacao(especieId);
  const destaque = sp.corSimbolo2d;
  const propria = silhuetaPropria(sp.id);
  if (propria) {
    return (
      <svg className="veg-mini" viewBox="0 0 40 40" width={tamanho} height={tamanho} role="img" aria-label={especieId}>
        <rect className="veg-chao" x="2" y="35" width="36" height="3" rx="1.5" />
        {propria}
      </svg>
    );
  }
  return (
    <svg className={`veg-mini veg-mini-${sp.grupo}`} viewBox="0 0 40 40" width={tamanho} height={tamanho} role="img" aria-label={especieId} style={vars({ '--veg-destaque': destaque, '--veg-casca': sp.corCascaTint })}>
      <rect className="veg-chao" x="2" y="35" width="36" height="3" rx="1.5" />
      {sp.grupo === 'arvores' && (
        <>
          <rect className="veg-casca" x="18" y="21" width="4" height="15" rx="1" />
          <circle className="veg-folha" cx="20" cy="16" r="11" />
          <circle className="veg-folha claro" cx="14" cy="19" r="7" />
          <circle className="veg-folha claro" cx="26.5" cy="18" r="7" />
          <circle className="veg-destaque" cx="15" cy="12" r="1.8" />
          <circle className="veg-destaque" cx="24" cy="10" r="1.8" />
          <circle className="veg-destaque" cx="27" cy="18" r="1.8" />
          <circle className="veg-destaque" cx="19" cy="18" r="1.8" />
        </>
      )}
      {sp.grupo === 'palmeiras' && (
        <>
          <rect className="veg-casca" x="18.5" y="14" width="3" height="22" rx="1.2" />
          {[-70, -40, -12, 12, 40, 70].map((a) => (
            <path key={a} className="veg-fronde" d="M20 12 Q 20 5 20 4" transform={`rotate(${a} 20 12)`} />
          ))}
          <circle className="veg-folha" cx="20" cy="12" r="2" />
        </>
      )}
      {sp.grupo === 'arbustos' && (
        <>
          <ellipse className="veg-folha" cx="20" cy="27" rx="15" ry="9" />
          <ellipse className="veg-folha claro" cx="13" cy="26" rx="8" ry="6" />
          <ellipse className="veg-folha claro" cx="27" cy="25" rx="8" ry="6" />
          <circle className="veg-destaque" cx="14" cy="24" r="1.8" />
          <circle className="veg-destaque" cx="24" cy="21" r="1.8" />
          <circle className="veg-destaque" cx="29" cy="27" r="1.8" />
        </>
      )}
      {sp.grupo === 'forracoes' && (
        <>
          <path className="veg-folha" d="M3 35 Q 8 24 12 35 Q 16 22 20 35 Q 25 23 29 35 Q 33 26 37 35 Z" />
          <circle className="veg-destaque" cx="12" cy="31" r="1.5" />
          <circle className="veg-destaque" cx="25" cy="30" r="1.5" />
        </>
      )}
      {sp.grupo === 'vasos' && (
        <>
          <path className="veg-vaso" d="M12 26 L28 26 L25 36 L15 36 Z" />
          <path className="veg-fronde" d="M20 26 Q 12 18 9 9" />
          <path className="veg-fronde" d="M20 26 Q 20 16 20 6" />
          <path className="veg-fronde" d="M20 26 Q 28 18 31 9" />
        </>
      )}
    </svg>
  );
}
