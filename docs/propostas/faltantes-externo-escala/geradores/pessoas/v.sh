#!/bin/bash
# v.sh cena saida [spp]: folha padrão
cd /home/user/s_gente/ferr; PT_ORTO=1 python3 folha.py ../out/$2a.png 4 380 860 ${3:-32} "$1|Frente|0|0|1.95" "$1|3/4|35|0|1.95" "$1|Lateral|90|0|1.95" "$1|Costas|180|0|1.95"
