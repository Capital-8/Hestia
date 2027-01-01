import subprocess,re
t=subprocess.run(['python3','planta.py'],capture_output=True,text=True).stdout
p='/home/user/s_gente/obra/packages/model/src/familia/biblioteca/pessoasPlanta.gerado.ts'
o=open(p).read(); o=o[:o.index('export const PLANTA_')]
n=lambda s:f'{max(0,float(s)):.3f}'.rstrip('0').rstrip('.')
cur=None
for l in t.split('\n'):
    m=re.match(r'\s+(\w+): ombros \[(.*?)\] giro (\S+) cabeca \[(.*?)\]',l)
    if m:
        if cur: o+='  ],\n};\n\n'
        cur=m[1]; o+=f"export const PLANTA_{cur}: PlantaFigura = {{\n  ombros: [{', '.join(n(x) for x in m[2].split(', '))}, {round(float(m[3]))}],\n  cabeca: [{', '.join(n(x) for x in m[4].split(', '))}],\n  membros: [\n"
    elif 'pe ' in l: o+='    ['+', '.join('['+', '.join(n(x) for x in q.split(', '))+']' for q in re.findall(r'\[(.*?)\]',l))+'],\n'
o+='  ],\n};\n'; open(p,'w').write(o)
