# Referência de nuvens: three-geospatial / clouds (takram)

Pesquisa de 2026-11-25 para a leva W28 (nuvens realistas). Fonte: repositório `takram-design-engineering/three-geospatial`,
pacote `packages/clouds` (Three.js). **Licença MIT** (permissiva): ideias e trechos podem ser usados **com o aviso de
copyright e a licença** preservados; o próprio pacote reúne avisos MIT de terceiros (Sébastien Hillaire 2017, MJP 2019,
vtHawk 2019, GLM). Qualquer trecho portado para o Hestia deve citar a origem e a licença no cabeçalho do arquivo.

## Técnicas que o pacote declara usar
- ray marching volumétrico com níveis low/medium/high/ultra;
- texturas 3D tileáveis de forma, detalhe e turbulência (ruído "Tileable Volume Noise", de sebh) + mapa de clima tileável;
- fase Henyey-Greenstein de dois lobos e termo "Beer-Powder" (Guerrilla);
- espalhamento múltiplo aproximado por oitavas;
- Beer shadow maps (sombra da nuvem nos objetos) com TAA, e cascaded shadow maps;
- temporal upscaling (marcha em 1/16 dos texels, reconstrução temporal), amostragem com blue noise espaço-temporal;
- light shafts (raios crepusculares) e névoa aproximada;
- atmosfera por Precomputed Atmospheric Scattering (Bruneton), a mesma base do céu do Hestia, com perspectiva aérea
  ponderada pela profundidade média das nuvens.

## Referências que eles creditam
"The Real-time Volumetric Cloudscapes of Horizon Zero Dawn" e "Nubis" (Guerrilla/Decima); "Physically Based Sky,
Atmosphere and Cloud Rendering in Frostbite" e "Physically Based and Scalable Atmospheres in Unreal Engine" (Hillaire);
"Convincing Cloud Rendering"; "Oz: The Great and Volumetric" (Wrenninge, oitavas de espalhamento); "Real-Time Volumetric
Rendering"; "Spatiotemporal Blue Noise Masks" (NVIDIA); "Temporal Reprojection Anti-Aliasing in INSIDE".

## O que adotar no Hestia (leva W28)
N1 texturas tileáveis Perlin-Worley; N2 oitavas + Beer-Powder + fase dupla + ambiente do céu; N3 mapa de clima e tipos;
N4 deslocamento pelo vento/tempo. Para depois: sombra de nuvem por Beer shadow map, raios crepusculares, blue noise.
