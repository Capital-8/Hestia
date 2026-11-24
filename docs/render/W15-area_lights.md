# W15 — luz de área (retângulo/disco) em `render-raster`

**Estado:** módulo novo e isolado, **não ligado** no frame graph. Fonte da verdade:
`SPEC-ILUMINACAO-ARTIFICIAL §2.2–§2.3/§8.1/§8.6`, `CONTRATO-CENA §3.6`.

## Arquivos
- `area_lights.rs`: registro GPU (64 B), empacotamento de `SceneLight` (`kind = area`, `width`/`height`,
  `direction`, `intensity` em cd/m²) e `AreaLightsGpu` (buffer de storage + uniform de contagem + bind group).
- `area_lights_cpu.rs`: referência em CPU com a mesma matemática do WGSL (testes literais).
- `shaders/area_lights.wgsl`: structs e funções puras, sem bindings (o chamador declara o grupo).
- `tests/area_lights_naga.rs`: parse/validação naga, layout e constantes espelhadas.
- `tests/area_lights_gpu.rs`: teste de GPU escrito e **ignorado** (só na janela de validação).

## Entradas
`GpuAreaLight` (4 × `vec4`, 64 B): `pos_halfw` (xyz posição, w metade da largura/raio),
`dir_halfh` (xyz eixo unitário de emissão, w metade da altura), `color_radiance` (rgb linear,
a radiância cd/m² de uma face), `info` (x forma `0` retângulo/`1` disco, y flags). Contagem em
`AreaLightsCount` (x luzes, y capacidade). O contrato 1.3 só modela **retângulo**; o disco existe
na API do módulo/shader para a extensão futura.

## Saídas
`area_light_sample(p, n, v, albedo, f0, roughness, light)` devolve:
`diffuse = albedo/π · L_e · cor · E/L_e`, `specular = f_GGX · L_e · cor · E/L_e`,
`irradiance = E/L_e` (sr) e `l` (direção representativa). O chamador soma no HDR direto; nada de
sombra nesta ficha. `area_light_irradiance` devolve `E` em lux para o difuso puro.

## Matemática (sem tabela inventada)
A spec **não traz** os valores das tabelas LTC de Heitz et al. (só diz 64×64, geradas no build),
então usamos a rota analítica documentada na §2.2, com a energia do §8.1 (`radiance = Φ/(π·A)`,
sem o `1/(4πA)` do Enscape):
- **Retângulo:** integral exata de irradiância de polígono (Lambert / ângulo sólido), 4 arestas,
  `E/L_e = ½ Σ θᵢ · (n · (rᵢ × rᵢ₊₁)/|…|)`.
- **Disco:** o mesmo polígono com 32 lados inscritos (erro de área < 0,7 %); horizonte cortado por
  `dot(dir, p − centro) > 0`.
- **Especular:** ponto mais próximo da área como direção representativa (é o "nearest point" da
  §2.2), GGX + Smith correlacionado + Schlick, `α = r²`, rugosidade clampada em 1,4e-3 (retângulo)
  ou 3,2e-3 (disco) como a §2.3. A contribuição é limitada a 65.504 (alvo `Rgba16Float`).
- **Determinismo:** base ortonormal fixa (referência +z, trocada para +y perto do eixo), sem
  aleatoriedade; 3 execuções dão o mesmo hash.

## O que fica para a ligação
O grafo/passe direto (grupo do bind group, reconstrução de `p`/`n`/`v`), a sombra local e o caminho
LTC com tabela 64×64 gerada no build (§8.6). Janela de GPU:
`~/hestia-tools/pesado.sh cargo test -p render-raster --test area_lights_gpu -- --ignored --test-threads=1`.

## Riscos
O disco de 32 lados é uma aproximação (~0,5 % abaixo do disco exato); a integração analítica é mais
cara que o LTC de tabela (fica como fallback/referência até a tabela existir). Nenhum pixel trafega
no protocolo (`render-core` intocado).
