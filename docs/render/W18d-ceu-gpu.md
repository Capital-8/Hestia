# W18d — céu da GPU × referência em CPU (ΔE00 10,6 no zênite)

**Diagnóstico (sem GPU, por emulação em CPU):** a referência `sky_radiance_cpu` já somava o múltiplo (ordens 2..=4); o erro estava na tabela de espalhamento simples da GPU.
1. **Fase dentro da LUT:** `cs_inscatter` guardava a radiância já multiplicada por `P_R`/`P_M` e `fs_sky` interpolava em ν com 8 nodos. O lobo frontal de Mie (g = 0,8) não cabe nessa grade: a 30° do sol a fase interpolada valia ~2,2 sr⁻¹ contra 0,22 sr⁻¹ exatos. A consulta emulada dava [1480, 2441, 3878] cd/m² contra [578, 1399, 2927] (R 2,56×).
2. **Horizonte sem resolução:** μ com 16 nodos uniformes; o céu troca de ramo em μ ≈ 0 (raio até o topo × raio que atinge o solo). A 2° de elevação a interpolação errava −40 %.
3. O múltiplo da GPU já batia com a CPU (2,5 % no zênite); altitude (50 m), unidades (cd/m²) e o mapeamento μ = dir.z, ν = dir·sol estavam corretos.

**Correção:** tabela sem fase (Rayleigh RGB e Mie RGB em `Rgba16Float`, filtráveis, guardados como `L/30,6` — o máximo físico ~1,03e5 cd/m² não cabe no f16), fase exata por pixel em `fs_sky` (§2.4/§8.3 da spec) e eixo μ com warp quártico de 65 nodos (nodo exato em μ = 0, vizinhos a 9,5e-7). O múltiplo espalhamento não mudou.
**Valores esperados** (CPU, cd/m²): zênite sol 60° [668,7; 1721,0; 4060,7]; horizonte [4767,6; 9019,5; 11461,9]; pôr do sol zênite [245,8; 496,7; 979,0]; pôr do sol horizonte [4641,5; 4902,4; 2728,7]. Emulação da GPU: ΔE00 ≤ 1,8; o teste mantém ≤ 6 (meio-dia) e ≤ 10 (pôr do sol).
**Não verificado sem GPU:** shaders reais, custo de boot (32×65×8×400 passos) e a interpolação f16/hardware.
