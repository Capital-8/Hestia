# ad2.py saida larg alt spp "Col1,Col2,.." item... ; item = rotulo|celula;celula;.. ; celula = cena:az:el:zoom[:x,y,z[:modo]] ou vazia
import sys,subprocess,os
from PIL import Image,ImageDraw,ImageFont
s,w,h,spp,cols=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5].split(',')
T=f'/tmp/ad2_{os.getpid()}.ppm'; it=[a.split('|') for a in sys.argv[6:]]; n=max(len(cols),max(len(a[1].split(';')) for a in it))
B=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',24); F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',21)
top=44 if any(cols) else 0
im=Image.new('RGB',(n*w+(n-1)*10,top+len(it)*(h+42)),'white'); d=ImageDraw.Draw(im)
for i,c in enumerate(cols): d.text((i*(w+10)+8,8),c,fill='#222',font=B)
for r,a in enumerate(it):
    y=top+r*(h+42); rot=a[0].split(';')
    for i,c in enumerate(a[1].split(';')):
        if not c: continue
        q=c.split(':')+['']*4; cmd=['/tmp/oficina/ferr/pt',q[0],T,str(w),str(h),spp,q[1],q[2],q[3]]
        cmd+=(q[4].split(',') if q[4] else ['nan']*3)+([q[5]] if q[5] else [])
        x=subprocess.run(cmd,capture_output=True,text=True)
        if x.stderr: print(c,x.stderr[:200]); continue
        im.paste(Image.open(T),(i*(w+10),y))
        if i and i<len(rot): d.text((i*(w+10)+8,y+h+7),rot[i],fill='#333',font=F)
    d.text((8,y+h+7),rot[0],fill='#333',font=F)
im.save(s,quality=90)
