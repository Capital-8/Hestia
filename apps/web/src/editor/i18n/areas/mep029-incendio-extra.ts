/*
 * Textos do preventivo de incêndio para abrigo de gás, ventilação permanente e suporte de extintor (0.3.0), nos sete idiomas.
 * Chaves compartilhadas com o shard de incêndio; a paridade é garantida pelo tipo.
 */
export const PT_MEP029_INCENDIO_EXTRA = {
  m94_titulo_abrigoGas: 'Conferir abrigo de gás',
  m94_titulo_ventilacao: 'Conferir ventilação permanente',
  m94_titulo_suporteExtintor: 'Conferir suporte de extintor',
  m99_abrigo_gas_porta: 'Abrigo de gás a {mm} mm da porta, abaixo do afastamento mínimo de {limite} mm.',
  m99_abrigo_gas_janela: 'Abrigo de gás a {mm} mm da janela, abaixo do afastamento mínimo de {limite} mm.',
  m99_abrigo_gas_ralo: 'Abrigo de gás a {mm} mm do ralo, abaixo do afastamento mínimo de {limite} mm.',
  m99_ventilacao_insuficiente: 'Ambiente com aparelho ou botijão a gás com {area} cm² de ventilação permanente, abaixo do mínimo de {limite} cm²: {ambientes}.',
  m99_suporte_min: 'Extintor apoiado a {mm} mm, abaixo da altura mínima de {limite} mm.',
  m99_suporte_max: 'Extintor apoiado a {mm} mm, acima da altura máxima de {limite} mm.',
};

export const EN_MEP029_INCENDIO_EXTRA: Record<keyof typeof PT_MEP029_INCENDIO_EXTRA, string> = {
  m94_titulo_abrigoGas: 'Check gas shelter',
  m94_titulo_ventilacao: 'Check permanent ventilation',
  m94_titulo_suporteExtintor: 'Check extinguisher support',
  m99_abrigo_gas_porta: 'Gas shelter {mm} mm from the door, below the minimum clearance of {limite} mm.',
  m99_abrigo_gas_janela: 'Gas shelter {mm} mm from the window, below the minimum clearance of {limite} mm.',
  m99_abrigo_gas_ralo: 'Gas shelter {mm} mm from the floor drain, below the minimum clearance of {limite} mm.',
  m99_ventilacao_insuficiente: 'Room with a gas appliance or cylinder has {area} cm² of permanent ventilation, below the minimum of {limite} cm²: {ambientes}.',
  m99_suporte_min: 'Supported extinguisher at {mm} mm, below the minimum height of {limite} mm.',
  m99_suporte_max: 'Supported extinguisher at {mm} mm, above the maximum height of {limite} mm.',
};

export const ES_MEP029_INCENDIO_EXTRA: Record<keyof typeof PT_MEP029_INCENDIO_EXTRA, string> = {
  m94_titulo_abrigoGas: 'Comprobar abrigo de gas',
  m94_titulo_ventilacao: 'Comprobar ventilación permanente',
  m94_titulo_suporteExtintor: 'Comprobar soporte de extintor',
  m99_abrigo_gas_porta: 'Abrigo de gas a {mm} mm de la puerta, por debajo del distanciamiento mínimo de {limite} mm.',
  m99_abrigo_gas_janela: 'Abrigo de gas a {mm} mm de la ventana, por debajo del distanciamiento mínimo de {limite} mm.',
  m99_abrigo_gas_ralo: 'Abrigo de gas a {mm} mm del desagüe de piso, por debajo del distanciamiento mínimo de {limite} mm.',
  m99_ventilacao_insuficiente: 'Ambiente con aparato o bombona de gas con {area} cm² de ventilación permanente, por debajo del mínimo de {limite} cm²: {ambientes}.',
  m99_suporte_min: 'Extintor apoyado a {mm} mm, por debajo de la altura mínima de {limite} mm.',
  m99_suporte_max: 'Extintor apoyado a {mm} mm, por encima de la altura máxima de {limite} mm.',
};

export const DE_MEP029_INCENDIO_EXTRA: Record<keyof typeof PT_MEP029_INCENDIO_EXTRA, string> = {
  m94_titulo_abrigoGas: 'Gasflaschenschrank prüfen',
  m94_titulo_ventilacao: 'Dauerbelüftung prüfen',
  m94_titulo_suporteExtintor: 'Feuerlöscherhalterung prüfen',
  m99_abrigo_gas_porta: 'Gasflaschenschrank {mm} mm von der Tür entfernt, unter dem Mindestabstand von {limite} mm.',
  m99_abrigo_gas_janela: 'Gasflaschenschrank {mm} mm vom Fenster entfernt, unter dem Mindestabstand von {limite} mm.',
  m99_abrigo_gas_ralo: 'Gasflaschenschrank {mm} mm vom Bodenablauf entfernt, unter dem Mindestabstand von {limite} mm.',
  m99_ventilacao_insuficiente: 'Raum mit Gasgerät oder Gasflasche hat {area} cm² Dauerbelüftung, unter dem Mindestwert von {limite} cm²: {ambientes}.',
  m99_suporte_min: 'Abgestützter Feuerlöscher bei {mm} mm, unter der Mindesthöhe von {limite} mm.',
  m99_suporte_max: 'Abgestützter Feuerlöscher bei {mm} mm, über der Höchsthöhe von {limite} mm.',
};

export const FR_MEP029_INCENDIO_EXTRA: Record<keyof typeof PT_MEP029_INCENDIO_EXTRA, string> = {
  m94_titulo_abrigoGas: 'Vérifier l’abri à gaz',
  m94_titulo_ventilacao: 'Vérifier la ventilation permanente',
  m94_titulo_suporteExtintor: 'Vérifier le support d’extincteur',
  m99_abrigo_gas_porta: 'Abri à gaz à {mm} mm de la porte, sous l’éloignement minimal de {limite} mm.',
  m99_abrigo_gas_janela: 'Abri à gaz à {mm} mm de la fenêtre, sous l’éloignement minimal de {limite} mm.',
  m99_abrigo_gas_ralo: 'Abri à gaz à {mm} mm du siphon de sol, sous l’éloignement minimal de {limite} mm.',
  m99_ventilacao_insuficiente: 'Pièce avec appareil ou bouteille à gaz avec {area} cm² de ventilation permanente, sous le minimum de {limite} cm² : {ambientes}.',
  m99_suporte_min: 'Extincteur supporté à {mm} mm, sous la hauteur minimale de {limite} mm.',
  m99_suporte_max: 'Extincteur supporté à {mm} mm, au-dessus de la hauteur maximale de {limite} mm.',
};

export const IT_MEP029_INCENDIO_EXTRA: Record<keyof typeof PT_MEP029_INCENDIO_EXTRA, string> = {
  m94_titulo_abrigoGas: 'Verificare l’abrigo del gas',
  m94_titulo_ventilacao: 'Verificare la ventilazione permanente',
  m94_titulo_suporteExtintor: 'Verificare il supporto dell’estintore',
  m99_abrigo_gas_porta: 'Abrigo del gas a {mm} mm dalla porta, sotto la distanza minima di {limite} mm.',
  m99_abrigo_gas_janela: 'Abrigo del gas a {mm} mm dalla finestra, sotto la distanza minima di {limite} mm.',
  m99_abrigo_gas_ralo: 'Abrigo del gas a {mm} mm dalla bocchetta di scarico a pavimento, sotto la distanza minima di {limite} mm.',
  m99_ventilacao_insuficiente: 'Ambiente con apparecchio o bombola a gas con {area} cm² di ventilazione permanente, sotto il minimo di {limite} cm²: {ambientes}.',
  m99_suporte_min: 'Estintore appoggiato a {mm} mm, sotto l’altezza minima di {limite} mm.',
  m99_suporte_max: 'Estintore appoggiato a {mm} mm, sopra l’altezza massima di {limite} mm.',
};

export const PL_MEP029_INCENDIO_EXTRA: Record<keyof typeof PT_MEP029_INCENDIO_EXTRA, string> = {
  m94_titulo_abrigoGas: 'Sprawdź szafę na gaz',
  m94_titulo_ventilacao: 'Sprawdź wentylację stałą',
  m94_titulo_suporteExtintor: 'Sprawdź uchwyt gaśnicy',
  m99_abrigo_gas_porta: 'Szafa na gaz w odległości {mm} mm od drzwi, poniżej minimalnego odstępu {limite} mm.',
  m99_abrigo_gas_janela: 'Szafa na gaz w odległości {mm} mm od okna, poniżej minimalnego odstępu {limite} mm.',
  m99_abrigo_gas_ralo: 'Szafa na gaz w odległości {mm} mm od wpustu podłogowego, poniżej minimalnego odstępu {limite} mm.',
  m99_ventilacao_insuficiente: 'Pomieszczenie z urządzeniem lub butlą gazową ma {area} cm² wentylacji stałej, poniżej minimum {limite} cm²: {ambientes}.',
  m99_suporte_min: 'Gaśnica na uchwycie na wysokości {mm} mm, poniżej minimalnej wysokości {limite} mm.',
  m99_suporte_max: 'Gaśnica na uchwycie na wysokości {mm} mm, powyżej maksymalnej wysokości {limite} mm.',
};
