# W15 — névoa de altura e perspectiva aérea (`render-atmosphere`)

Módulos novos e isolados (nada ligado ao frame graph): `src/fog.rs` (constantes, uniforme e passe de
compute), `src/fog_cpu.rs` (referência em CPU com a mesma matemática) e `src/shaders/fog.wgsl`.
A ligação fica para o coordenador.

## Entradas

| Campo | Onde | Unidade | Observação |
|---|---|---|---|
| `density` | `atmosphere.fog.density` | m⁻¹, 0…1 | 0 desliga: saída exata `(0,0,0,1)` |
| `height` | `atmosphere.fog.height` | m, 1…500 | altura de escala exponencial |
| `steps` | `atmosphere.fog.steps` | 0 = auto | 0 vira 32; faixa efetiva 1…128 |
| profundidade | `FogInputs::depth` | reverse-Z | `Depth32Float`, `0` = céu |
| câmera / sol | `FogUniform` | mundo Z-up, m | direção do sol normalizada + irradiância (lx) |

## Modelo

Densidade exponencial ancorada no chão (`base = 0`, o contrato não expõe `fog_base`):

```
ρ(h) = density · exp(−max(h, 0) / height)
τ    = Σ ρ(h_i) · Δt                         (ponto médio, Δt = distância / passos)
T    = exp(−τ)                               (Beer–Lambert)
L    = Σ E_sol · P_HG(μ, g=0,8) · ρ(h_i) · Δt · exp(−(τ_i + ρ·Δt/2))
```

`μ = dot(direção_de_visão, direção_do_sol)`; saída `rgba32float` com `rgb` = radiância (cd/m²
linear) e `a` = transmitância. O ligador compõe `cena · a + rgb`. Não há jitter (determinismo bit a
bit) nem atenuação do sol dentro da névoa; só o espalhamento simples direcional do sol.

## API de GPU

```rust
let pass = FogGpu::new(&device, width, height);
let frame = FogUniform::new(width, height, inv_view_proj, camera_pos, &params, sun_dir, sun_irradiance);
pass.set_frame(&queue, &frame);
pass.encode(&mut encoder, &FogInputs { depth: &depth_view }, &pass.outputs());
// pass.result() -> Rgba32Float (rgb = radiância, a = transmitância)
```

A GPU reconstrói a posição de mundo da profundidade reverse-Z com `inv_view_proj`, tira a distância
linear e chama a mesma marcha da CPU; céu (`depth = 0`) e distância inválida saem identidade.

## Testes

`src/fog_cpu.rs` (8, literais): identidade com densidade 0 bit a bit; `T = e⁻¹ = 0,36787944` com
ρ = 0,01 m⁻¹ e 100 m; `T = exp(−e⁻¹) = 0,69220063` a 50 m com H = 50 m; `L = 2,2636150` para o sol
à frente e razão frente/trás = 729; monotonia em densidade e altura; determinismo (3 execuções, mesmo
hash); borda (NaN/∞/≤0, passos 0 = 32, altura 0 = 1 m); limites de energia no caso extremo.
`tests/fog_naga.rs` valida o WGSL por naga (uniforme de 144 B, `cs_fog` e literais).
`tests/fog_gpu.rs` é `#[ignore]` (janela de GPU, tolerância 1e-4 na radiância e 1e-5 na
transmitância). A profundidade é a do frame graph (`gbuffer.depth`, `Depth32Float`); como
`Queue::write_texture` é proibido nesse formato, o teste preenche a textura por um passe de
renderização (`readback::fill_depth_texture`, `frag_depth`), nunca por upload.

## Decisões e riscos

- Laje `[base, base+height]` do Enscape vira exponencial sem teto rígido (a densidade já decai).
- O contrato não tem `fog_base`: a camada nasce no chão (y = 0).
- Sem sombra solar dentro da névoa (uma marcha só); risco de halo em contraluz fica para o dono.
- Custo: um compute full-res com até 128 passos; a ligação deve considerar meia-resolução (como o
  `aerial_fog` do Enscape) se o orçamento de GPU apertar.
