/** Shard de dicionário: packages-tools. Paridade PT/EN garantida pelo tipo. */
export const PT_PACKAGES_TOOLS = {
  tl_3d_vertical_button: 'Vertical',
  tl_3d_vertical_toggle_tip: 'Trava o traçado no eixo Z (tecla V)',
  tl_3d_raise_lower: 'Subir/Descer (m)',
} as const;

type Chave = keyof typeof PT_PACKAGES_TOOLS;

export const EN_PACKAGES_TOOLS: Record<Chave, string> = {
  tl_3d_vertical_button: 'Vertical',
  tl_3d_vertical_toggle_tip: 'Locks tracing to the Z axis (V key)',
  tl_3d_raise_lower: 'Raise/Lower (m)',
};

export const ES_PACKAGES_TOOLS: Record<Chave, string> = {
  tl_3d_vertical_button: 'Vertical',
  tl_3d_vertical_toggle_tip: 'Bloquea el trazado en el eje Z (tecla V)',
  tl_3d_raise_lower: 'Subir/Bajar (m)',
};

export const DE_PACKAGES_TOOLS: Record<Chave, string> = {
  tl_3d_vertical_button: 'Vertikal',
  tl_3d_vertical_toggle_tip: 'Sperrt das Zeichnen auf der Z-Achse (Taste V)',
  tl_3d_raise_lower: 'Steigen/Sinken (m)',
};

export const FR_PACKAGES_TOOLS: Record<Chave, string> = {
  tl_3d_vertical_button: 'Vertical',
  tl_3d_vertical_toggle_tip: 'Verrouille le tracé sur l’axe Z (touche V)',
  tl_3d_raise_lower: 'Monter/Descendre (m)',
};

export const IT_PACKAGES_TOOLS: Record<Chave, string> = {
  tl_3d_vertical_button: 'Verticale',
  tl_3d_vertical_toggle_tip: 'Blocca il tracciato sull’asse Z (tasto V)',
  tl_3d_raise_lower: 'Salire/Scendere (m)',
};

export const PL_PACKAGES_TOOLS: Record<Chave, string> = {
  tl_3d_vertical_button: 'Pionowa',
  tl_3d_vertical_toggle_tip: 'Blokuje trasowanie na osi Z (klawisz V)',
  tl_3d_raise_lower: 'Podnieś/Obniż (m)',
};
