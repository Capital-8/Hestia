# v.sh modulo cena  : gera e mostra 4 vistas
cd ./ger && python3 $1.py || exit 1; cd ../ferr
PT_ORTO=1 python3 folha.py ../out/$2_o.png 2 900 480 ${3:-16} "$2|lado|90|0|1.5" "$2|frente|0|0|1.5" "$2|tras|180|0|1.5" "$2|topo|90|89|1.5" &
python3 folha.py ../out/$2_p.png 2 900 520 ${3:-24} "$2|3/4|35|14|1.5" "$2|tras|140|16|1.5"; wait
