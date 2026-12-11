"""Build the Bayside miniature set. Run with Blender 4.5 in background mode."""
from collections import defaultdict
from math import cos, sin, pi
from pathlib import Path
import struct
import tempfile
import zlib
import random

import bpy
import numpy as np
from mathutils import Vector, noise
import sys
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from coastal_sky import bake_sky


ROOT = Path(__file__).resolve().parents[1]
R = random.Random(1989)
GRADE = 8.0
blocks = defaultdict(list)
solids = []
footprints = []
district = "Quay"
palette = {}


def srgb(c):
    v = c / 255
    return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4


def color(hexcolor):
    if hexcolor not in palette:
        palette[hexcolor] = tuple(srgb(int(hexcolor[i:i+2], 16)) for i in (0, 2, 4)) + (1,)
    return palette[hexcolor]


# Coordinates are easting, northing, elevation in metres. Blender's Y-up
# glTF conversion maps north to negative Z in the Three.js scene.
def polygon(points, tint, surface="Paint"):
    blocks[district].append((points, tint, surface))


FACES = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
         (2, 3, 7, 6), (3, 0, 4, 7)]


def box(x, y, z, w, d, h, tint, wall=None, lid=None):
    pts = [(x+sx*w/2, y+sy*d/2, z+sz*h/2)
           for sz in (-1, 1) for sx, sy in [(-1,-1), (1,-1), (1,1), (-1,1)]]
    for i, f in enumerate(FACES):
        surface=(wall if i>=2 else lid if i==1 else None) or "Paint"
        polygon([pts[k] for k in f], tint, surface)


def beam(a, b, w, tint, depth=None):
    a, b = Vector(a), Vector(b)
    axis = (b-a).normalized()
    reference = Vector((0, 0, 1)) if abs(axis.z) < .97 else Vector((0, 1, 0))
    u = axis.cross(reference).normalized()
    v = axis.cross(u).normalized() * ((depth or w)/2)
    u *= w/2
    corners = [p+u*s+v*t for p in (a, b) for s, t in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    for f in FACES:
        polygon([tuple(corners[k]) for k in f], tint)


def drum(x, y, z, radius, height, tint, top_radius=None, n=24):
    rt = radius if top_radius is None else top_radius
    ring = lambda r, h: [(x+r*cos(i*2*pi/n), y+r*sin(i*2*pi/n), h) for i in range(n)]
    low, high = ring(radius, z), ring(rt, z+height)
    for i in range(n):
        j = (i+1) % n
        polygon([low[i], low[j], high[j], high[i]], tint)
    polygon(high, tint)


def solid(x, y, w, d, top):
    solids.append([round(x-w/2,2), round(y-d/2,2), round(x+w/2,2), round(y+d/2,2), round(top,2)])


concrete, trim, tar, steel = "acaaa1", "dad5c3", "505962", "545f64"
oxide, cream, safety, rubber = "b74f3b", "dccfb4", "e2ad51", "303940"
cargo = ["ad5947", "70838b", "788069", "385967", "b99567", "984e41", "abb0a4"]


def platform():
    global district
    district = "Seawall and working quays"
    box(-757,366,6.65,1146,1788,2.7,"988f7e",lid="Port apron")
    box(-180,366,1,11,1788,15,"827d70")
    box(-180,366,8.44,12,1788,.86,trim)
    for y in range(-505,1250,25):
        box(-174,y,3.2,1.9,4.5,6.8,rubber)
        drum(-182,y+4,8.87,.98,1.2,steel,n=10)
    box(-135,691,1,206,32,8.3,"958d80")
    box(-135,691,5.38,206,33,.9,trim)
    drum(-45,691,5.83,4.3,10.1,"f2e7cf",3.3)
    drum(-45,691,15.93,3.5,4.1,oxide)
    drum(-45,691,20.03,3.9,1.2,steel)
    for x in (-307,-336):
        box(x,366,8.09,1.2,1760,.12,safety)


def container(x,y,z,tint):
    if z==GRADE: footprints.append((x,y,4.5,18))
    box(x,y,z+2.0,4.5,18,4,tint,"Ribbed")
    box(x,y,z+4.08,4.64,18.15,.21,tint)
    for side in (-1,1):
        box(x+side*1.03,y-9.05,z+2,.13,.13,3.75,trim)


def crane(y):
    global district
    district = "Gantry %04d" % (y+1000)
    red, pale = oxide, cream
    for side in (-1,1):
        yy = y+side*15
        for x,topx in [(-220,-213),(-186,-191)]:
            box(x,yy,9.4,7.4,8,2.8,steel)
            beam((x,yy,10.8),(topx,yy,51),3.6,red,3)
        beam((-218,yy,17),(-189,yy,46),1.5,red)
        beam((-188,yy,17),(-213,yy,46),1.5,red)
        beam((-244,yy,49),(-121,yy,49),2.0,red)
        beam((-244,yy,55),(-121,yy,55),1.6,pale)
        for k in range(12):
            a = -244 + k*10.2
            beam((a,yy,49 if k%2==0 else 55),(a+10.2,yy,55 if k%2==0 else 49),1.25,red)
        beam((-213,yy,52),(-206,yy,85),2.4,red)
        beam((-191,yy,52),(-206,yy,85),2.4,pale)
        for x in (-242,-125,-157):
            beam((-206,yy,84),(x,yy,55),.85,steel)
    for x in (-235,-208,-191,-159,-124):
        beam((x,y-16,50),(x,y+16,50),1.6,red)
    box(-225,y,54.5,19,22,8,cream,"Ribbed")
    box(-225,y,59,21,23,.9,red)
    box(-153,y,48.4,6.5,29,3.2,steel)
    box(-153,y-10,44.8,5.5,5,4.1,"44616b")
    for dx in (-1.7,1.7):
        for dy in (-4,4):
            beam((-153+dx,y+dy,47),(-153+dx,y+dy,27),.24,rubber)
    box(-153,y,26.5,5.8,11,1.7,safety)
    solid(-201,y,37,34,55)


def warehouse(x,y,w,d):
    b=GRADE
    body=R.choice(["aca9a1","a7b0aa","93a2a3","b3a79a"])
    height=R.choice([14,16,18])
    box(x,y,b+height/2,w,d,height,body,"Ribbed")
    roof=b+height
    for i in range(4):
        yy=y-d/2+i*d/4
        polygon([(x-w/2-1,yy,roof+.2),(x+w/2+1,yy,roof+.2),
                 (x+w/2+1,yy+d/4,roof+4),(x-w/2-1,yy+d/4,roof+4)],"738686")
        box(x,yy+d/4,roof+2,w+2,.65,4,"617883")
    for i in range(3):
        yy=y+(i-1)*d*.27
        box(x+w/2+.18,yy,b+4.4,.52,10.4,8.8,"586369","Ribbed")
        box(x+w/2+2.1,yy,b+9.6,5,12,.65,trim)
    solid(x,y,w,d,roof+4)


def tower(x,y,w,d,h,style):
    base=GRADE
    facade=["Ribbon","Office","Estate"][style]
    box(x,y,base+1,w+4,d+4,2,tar)
    podium=min(13,h*.24)
    box(x,y,base+2+podium/2,w+2,d+2,podium,concrete,facade)
    box(x,y,base+2+podium,w+4,d+4,1.2,trim)
    box(x,y,base+2+podium+(h-podium)/2,w,d,h-podium,concrete,facade)
    top=base+h+2
    if style==0:
        for sx in (-1,1):
            for sy in (-1,1):
                box(x+sx*(w/2-.62),y+sy*(d/2-.62),base+h*.51,1.45,1.45,h*.98,trim)
    if style==2:
        for i in range(2, int(h/4), 2):
            box(x,y,base+i*4,w+1.5,d+1.5,.57,"b7b5ab")
    box(x,y,top+.43,w+1.8,d+1.8,.86,trim)
    box(x,y,top+.89,w-2,d-2,.16,tar,lid="Quay slab")
    box(x-w*.14,y+d*.12,top+2.6,w*.42,d*.31,4.7,"a2a49e","Ribbed")
    for i in range(2):
        box(x+w*.21,y+(i-.5)*d*.33,top+1.65,4.4,6,1.6,"8b9390")
        drum(x+w*.21,y+(i-.5)*d*.33,top+2.45,1.65,.24,steel,n=12)
    solid(x,y,w+3,d+3,top+5)
    return top


def roads():
    global district
    district="Street grid"
    for x in (-1265,-1104,-951,-805,-654,-521,-386):
        box(x,366,8.12,17,1788,.20,tar)
        for y in range(-509,1250,27):
            box(x,y,8.245,.28,8,.05,"c8bb99")
    for y in range(-472,1240,154):
        box(-817,y,8.24,966,17,.18,tar)
        for x in range(-1286,-344,24):
            box(x,y,8.36,7,.27,.05,"c8bb99")
        for x in (-951,-654,-521):
            for k in range(6):
                box(x+(k-2.5)*2.1,y+13.5,8.25,1.1,4.0,.06,cream)


def tank(x,y,r,h):
    drum(x,y,GRADE,r+1.2,1.4,"81827b",n=32)
    drum(x,y,GRADE+1.4,r,h,"cecbc0",n=36)
    for f in (.23,.62,.96):
        drum(x,y,GRADE+h*f+1.4,r+.18,.35,"9b9d96",n=36)
    drum(x,y,GRADE+h+1.4,r,2.5,"a8b0a9",r*.19,n=36)
    drum(x,y,GRADE+h+3.9,r*.2,.9,steel,n=20)
    for s in (-1,1):
        beam((x+s*.65,y-r-.4,GRADE),(x+s*.65,y-r-.4,GRADE+h+2),.16,steel)
    for k in range(1,int(h),2):
        beam((x-.7,y-r-.4,GRADE+k),(x+.7,y-r-.4,GRADE+k),.16,steel)
    solid(x,y,2*r,2*r,GRADE+h+4)


def mast(x,y,z,size):
    for k in range(6):
        r=size*(1-k/6)*.13+.6
        rt=size*(1-(k+1)/6)*.13+.6
        bottom=z+size*k/6
        top=z+size*(k+1)/6
        col=oxide if k%2==0 else cream
        for s,t in [(-1,-1),(1,-1),(1,1),(-1,1)]:
            beam((x+s*r,y+t*r,bottom),(x+s*rt,y+t*rt,top),max(.38,r*.16),col)
            if s==1: beam((x+r,y+t*r,bottom),(x-rt,y+t*rt,top),max(.26,r*.1),col)
            if t==1: beam((x+s*r,y+r,bottom),(x+s*rt,y-rt,top),max(.26,r*.1),col)
    drum(x,y,z+size,.65,7,oxide,n=8)


def cargo_ship(x,y):
    global district
    district="Coastal freighter"
    hull=[(0,-77),(8,-74),(11,-56),(11,52),(7,65),(0,78),(-7,65),(-11,52),(-11,-56),(-8,-74)]
    level=lambda z,s:[(x+a*s,y+b*s,z) for a,b in hull]
    for bottom,top,s1,s2,c in [(-3,1.5,.87,.96,oxide),(1.5,7.5,.96,1,"455760")]:
        a,b=level(bottom,s1),level(top,s2)
        for i in range(len(a)):
            j=(i+1)%len(a)
            polygon([a[i],a[j],b[j],b[i]],c)
    polygon(level(7.5,1),"8a8070")
    for i in range(3):
        for j in range(5):
            for k in range(1+(i+j)%2):
                container(x+(i-1)*5.2,y-27+j*18.3,7.6+4.2*k,R.choice(cargo))
    for z,w,d,c in [(9.8,18,16,trim),(14.4,15,13,cream),(18.3,17,13,"516c75")]:
        box(x,y-54,z,w,d,4.5,c)
    box(x,y-54,21,18,14,1,cream)
    drum(x-3,y-56,21.5,1.9,5,oxide,n=10)
    mast(x+3,y-52,21.5,9)
    solid(x,y,22,146,20)


def crossing():
    global district
    district="Bay crossing and tied arches"
    y=1070
    # Low approach viaducts lift the road deck to navigation height.
    spans=[(-520,10),(-396,17),(-274,24),(-150,32),(-22,39),(110,45),
           (330,45),(550,45),(760,45),(970,45),(1170,45),(1350,39),(1510,33),
           (1690,25),(1860,17),(2010,10)]
    for (x,h),(end,ht) in zip(spans,spans[1:]):
        beam((x,y,h),(end,y,ht),18,concrete,3.3)
        for side in (-1,1):
            beam((x,y+side*8.2,h+2),(end,y+side*8.2,ht+2),.66,trim,1.3)
        if x>-400:
            for side in (-1,1):
                drum(x,y+side*6,-18,3.7,h+15,"918f86",3.1,n=12)
            box(x,y,h-2.9,6.5,23,2.4,concrete)
    for start in (110,330,550,760):
        length=220 if start<550 else 210
        for side in (-1,1):
            for i in range(10):
                a=i/10
                b=(i+1)/10
                xx=start+length*a
                p=(xx,y+side*10,46+44*4*a*(1-a))
                q=(start+length*b,y+side*10,46+44*4*b*(1-b))
                beam(p,q,2.4,"637e80",3.1)
                if i:
                    beam((xx,p[1],46),p,.62,"6c7c7b")
                    if side==-1 and i in (2,4,6,8):
                        beam(p,(xx,y+10,p[2]),1.05,"7d9090")
    solid(110,y,3,23,48)


def service_pier():
    global district
    district="Airfield service pier"
    x,y=5,-1300
    box(x,y,4.9,98,205,12.3,"807c71")
    box(x,y,11.23,100,206,.6,concrete)
    for yy in (-1360,-1311):
        for xx in (-20,17):
            tank(xx,yy,13,18)
    mast(10,-1231,11.6,45)
    for yy in range(-1388,-1199,18):
        box(-44.5,yy,4,1.7,4,7,rubber)
    beam((40,-1379,11),(197,-1418,26),7.2,concrete,2.5)


def island_revetment():
    global district
    district="Airbase reclaimed sea embankment"
    yaw=-.2422321
    def ring(extra,h):
        a,b=103+extra,234+extra
        corner=17+extra*.42
        poly=[(-a+corner,-b),(a-corner,-b),(a,-b+corner),(a,b-corner),
              (a-corner,b),(-a+corner,b),(-a,b-corner),(-a,-b+corner)]
        return [(324+(s-52)*cos(yaw)+along*sin(yaw),-1446-(s-52)*sin(yaw)+along*cos(yaw),h)
                for s,along in poly]
    crest=ring(0,26.04)
    polygon(crest,"8e9085","Quay slab")
    for r1,h1,r2,h2,paint in [(0,26.04,1.3,24.1,trim),(1.3,24.1,18,5.4,"89918d"),
                              (18,5.4,20.6,5.35,concrete),(20.6,5.35,34,-10,"646f69")]:
        high,low=ring(r1,h1),ring(r2,h2)
        for i in range(8):
            j=(i+1)%8
            polygon([low[i],low[j],high[j],high[i]],paint,"Quay slab")


def yard_detail():
    global district
    grass=["617151","75815f","475f51","84906d"]
    for row in range(11):
        y=-395+row*154
        district=f"Street furniture {row:02d}"
        for j in range(7):
            x=-1265+151*j
            box(x+14,y,8.27,5.5,130,.48,"b8b6ab")
            for k in range(3):
                yy=y-47+k*44
                box(x+14,yy,8.6,4.8,6,.28,"6f7566")
                beam((x+14,yy,8.74),(x+14,yy,14),.57,"65615a")
                # Offset foliage plates model clipped street trees and hedges.
                for tier in range(3):
                    radius=3.7-tier*.66
                    drum(x+14+(tier%2)*.55,yy+sin(j+k)*.65,12+tier*1.55,
                         radius*.74,1.25,grass[(j+k+tier)%4],radius,n=7)
                    drum(x+14+(tier%2)*.55,yy+sin(j+k)*.65,13.25+tier*1.55,
                         radius,1.37,grass[(j+k+tier+1)%4],radius*.27,n=7)
            xx=x+(-4 if j%2 else 4)
            yy=y+23-(j%3)*18
            box(xx,yy,9.07,2.3,5.3,1.32,cargo[(j+row)%len(cargo)])
            box(xx,yy-.11,10.05,2.12,2.7,.72,"6b8084")
        district=f"Dock markings {row:02d}"
        for col in range(6):
            xx=-355+col*22
            box(xx,y-49,8.07,9,.38,.08,cream)
            for side in (-1,1):
                box(xx+side*4.4,y-45,8.07,.35,8,.08,cream)
        # Tractors and trailers occupy service alleys between cargo stacks.
        for j in range(3):
            xx=-363+22*j
            yy=y+58+(j%2)*5
            box(xx,yy,9.4,3.1,12.1,1.7,steel)
            box(xx,yy+4.2,11.4,3.05,3.7,2.8,cream if j%2 else oxide)
            box(xx,yy+6.07,11.69,2.56,.1,1.15,"536b72")
            box(xx,yy-2.3,10.65,3.05,8.1,.96,cargo[(j+row)%len(cargo)])
        for stripe in range(5):
            xx=-200-stripe*2.5
            beam((xx,y-55,8.1),(xx+9,y-49,8.1),.76,safety,.09)


def build():
    global district
    platform()
    roads()
    for row in range(11):
        y=-395+row*154
        district=f"City block {row:02d}"
        for col,x in enumerate((-1181,-1026,-878,-731,-587)):
            for lot in (-1,1):
                xx=x+R.uniform(-18,18)
                yy=y+lot*34+R.uniform(-8,8)
                w=R.uniform(32,64)
                d=R.uniform(27,45)
                rise=R.uniform(17,47)+max(0,1-abs(row-5)/5)*R.uniform(9,55)
                if (row,col,lot) in [(4,2,1),(6,1,-1),(4,3,-1),(7,2,1)]:
                    rise+=R.uniform(52,95)
                top=tower(xx,yy,w,d,rise,R.randrange(3))
                if (row,col,lot)==(4,2,1): mast(xx,yy,top+4,39)
        district=f"Transit sheds {row:02d}"
        if row<7:
            warehouse(-453,y,81,101)
        else:
            for yy in (-30,30): tank(-456,y+yy,22,17+row)
        district=f"Container stacks {row:02d}"
        for col in range(6):
            for lane in range(5):
                if R.random()<.20: continue
                for k in range(R.choice((1,1,2,2,3))):
                    container(-355+col*22, y+(lane-2)*20, GRADE+k*4.2, R.choice(cargo))
        if row%2==0:
            for xx in (-365,-240):
                beam((xx,y-59,GRADE),(xx,y-59,26),.65,steel)
                box(xx,y-59,26.4,5,.9,1,cream)
    for y in (-363,-124,203,529,949):
        crane(y)
    cargo_ship(-153,-124)
    crossing()
    service_pier()
    island_revetment()
    yard_detail()
    district="Coastal generating station"
    for i in range(2):
        x=-553-i*76
        for j in range(6):
            drum(x,1188,8+j*12.0,6.4-j*.59,12,oxide if j%2==1 else trim,5.81-j*.59,n=20)
        solid(x,1188,13,13,80)
    # A navigation light on the seaward side of the airfield is visible on takeoff.
    district="Approach trestle and approach lamps"
    for j in range(7):
        along=239+j*16
        x,y=324+sin(-.2422321)*along,-1446+cos(-.2422321)*along
        height=max(3,24-j*3)
        for s in (-1,1):
            beam((x+s*4,y,-8),(x+s*4,y,height),.66,steel)
        box(x,y,height,15,.85,.83,cream)
        for s in (-1,0,1):
            box(x+s*6.4,y,height+.67,1.8,1.1,.75,safety)


def write_png(path, rgb):
    h,w,_=rgb.shape
    chunk=lambda k,v: struct.pack(">I",len(v))+k+v+struct.pack(">I",zlib.crc32(k+v)&0xffffffff)
    raw=b"".join(b"\0"+row.tobytes() for row in rgb.astype(np.uint8))
    path.write_bytes(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",w,h,8,2,0,0,0))
                     +chunk(b"IDAT",zlib.compress(raw,8))+chunk(b"IEND",b""))


def apron_texture():
    # The main casting has a unique UV layout. Bake dirt and soft contact
    # darkening around actual buildings, stacked freight and loading pads.
    w,h=1024,1536
    x=np.linspace(-1330,-184,w)[None,:]
    y=np.linspace(1260,-528,h)[:,None]
    rng=np.random.default_rng(513)
    seam=np.minimum(np.abs((x+7)%13-6.5),np.abs((y+13)%21-10.5))
    pour=rng.uniform(-6,6,(100,100))[np.floor((1260-y)/21).astype(int),np.floor((x+1330)/13).astype(int)]
    tone=174+pour+4*np.sin(.017*x+.029*y)+3*np.cos(.043*x-.021*y)-16*np.exp(-seam*2.2)
    tone+=rng.normal(0,3.7,(h,w))
    mask=np.zeros((h,w))
    bases=list(footprints)
    bases.extend(((a+c)/2,(b+d)/2,c-a,d-b) for a,b,c,d,_ in solids)
    for cx,cy,dx,dy in bases:
        pad=14
        l=max(0,int((cx-dx/2-pad+1330)/1146*w));r=min(w,int((cx+dx/2+pad+1330)/1146*w)+1)
        t=max(0,int((1260-cy-dy/2-pad)/1788*h));b=min(h,int((1260-cy+dy/2+pad)/1788*h)+1)
        if r<=l or b<=t: continue
        gap=np.hypot(np.maximum(0,np.abs(x[:,l:r]-cx)-dx/2),np.maximum(0,np.abs(y[t:b]-cy)-dy/2))
        patch=mask[t:b,l:r]
        np.maximum(patch,np.exp(-gap/3.7)*.36,out=patch)
    tone*=1-mask
    return np.clip(np.stack((tone*1.015,tone,tone*.948),axis=2),0,255)


def material_set(folder):
    rng=np.random.default_rng(804)
    yy,xx=np.mgrid[0:256,0:256]
    mats={}
    for kind in ("Paint","Ribbed","Quay slab","Port apron","Office","Estate","Ribbon"):
        facade=kind in ("Office","Estate","Ribbon")
        relief=None
        if facade:
            # One tile covers four bays and four storeys. Alternate blind and
            # glazing values to keep distant office blocks from moire-flashing.
            u,v=xx%64,yy%64
            frame={"Office":[187,185,171],"Estate":[198,188,167],"Ribbon":[148,162,166]}[kind]
            pixels=np.broadcast_to(frame,(256,256,3)).astype(float).copy()
            lit=rng.uniform(-16,16,(4,4))[yy//64,xx//64]
            if kind=="Ribbon": glass=(u>2)&(u<62)&(v>9)&(v<52)
            elif kind=="Estate": glass=(u>12)&(u<52)&(v>13)&(v<47)
            else: glass=(u>7)&(u<57)&(v>9)&(v<51)
            tint=np.array([85,104,111] if kind!="Estate" else [96,108,112])
            pixels[glass]=(tint+lit[...,None]+(50-v[...,None])*.19)[glass]
            pixels[(u==32)&glass]*=.74
            pixels[(v>47)&(v<51)&glass]*=.68
            pixels[v<3]*=.72
            if kind=="Estate": pixels[(v>47)&(v<55)]*=.82
        elif kind=="Port apron":
            pixels=apron_texture()
        elif kind=="Quay slab":
            from mathutils.noise import fractal
            # Four expansion-jointed concrete pours; patched areas and paired
            # dark tire tracks are baked into the tile at real-world scale.
            field=np.array([[fractal(Vector((x/40,y/40,7)),1.1,2,4) for x in range(64)] for y in range(64)])
            field=np.repeat(np.repeat(field,4,axis=0),4,axis=1)
            u,v=xx%64,yy%96
            seams=np.minimum(np.minimum(u,64-u),np.minimum(v,96-v))
            track=np.exp(-((abs((xx+7*np.sin(yy/100))%128-54)-6)/2.4)**2)
            patches=((xx>77)&(xx<116)&(yy>106)&(yy<159))|((xx<45)&(yy>199))
            tone=209+field*23-30*np.exp(-seams*1.8)-10*track-15*patches
            tone+=rng.uniform(-7,7,(4,4))[yy//64,xx//64]
            pixels=np.stack((tone+3,tone+2,tone),axis=2)
            relief=tone+rng.normal(0,2.6,tone.shape)
        else:
            tone=231.0+3.8*np.sin(xx*2*pi/256)*np.cos(yy*4*pi/256)
            if kind=="Ribbed":
                tone-=30*(xx%16<4)+10*(xx%16==4)
                tone-=8*np.exp(-yy/56)*(1+np.sin(xx*2*pi/31))
                relief=tone
            pixels=np.repeat(tone[...,None],3,axis=2)
        if kind!="Port apron": pixels+=rng.normal(0,3.1,(256,256,1))
        path=folder/(kind+".png")
        write_png(path,np.clip(pixels,0,255))
        material=bpy.data.materials.new(kind)
        material.use_nodes=True
        nodes=material.node_tree.nodes
        links=material.node_tree.links
        bsdf=nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value=.56 if facade else .82
        bsdf.inputs["Metallic"].default_value=.12 if kind in ("Ribbon","Ribbed") else .025
        tex=nodes.new("ShaderNodeTexImage")
        tex.image=bpy.data.images.load(str(path))
        tex.image.pack()
        if relief is not None:
            nx=(np.roll(relief,-1,axis=1)-np.roll(relief,1,axis=1))*.026
            ny=(np.roll(relief,-1,axis=0)-np.roll(relief,1,axis=0))*.026
            length=np.sqrt(nx*nx+ny*ny+1)
            npath=folder/(kind+" normal.png")
            write_png(npath,(np.stack((-nx/length,ny/length,1/length),axis=2)*.5+.5)*255)
            nt=nodes.new("ShaderNodeTexImage")
            nt.image=bpy.data.images.load(str(npath))
            nt.image.colorspace_settings.name="Non-Color"
            nt.image.pack()
            normal=nodes.new("ShaderNodeNormalMap")
            normal.inputs["Strength"].default_value=.68
            links.new(nt.outputs["Color"],normal.inputs["Color"])
            links.new(normal.outputs["Normal"],bsdf.inputs["Normal"])
        if facade or kind=="Port apron":
            links.new(tex.outputs["Color"],bsdf.inputs["Base Color"])
        else:
            paint=nodes.new("ShaderNodeVertexColor")
            paint.layer_name="Paint"
            mix=nodes.new("ShaderNodeMixRGB")
            mix.blend_type="MULTIPLY"
            mix.inputs[0].default_value=1
            links.new(paint.outputs["Color"],mix.inputs[1])
            links.new(tex.outputs["Color"],mix.inputs[2])
            links.new(mix.outputs[0],bsdf.inputs["Base Color"])
        mats[kind]=material
    return mats


def assemble(materials):
    for name,faces in blocks.items():
        verts,inds,uv,colors,indices=[],[],[],[],[]
        kinds=list(dict.fromkeys(f[2] for f in faces))
        for points,tint,kind in faces:
            n=(Vector(points[1])-Vector(points[0])).cross(Vector(points[2])-Vector(points[0]))
            component=max(range(3),key=lambda k:abs(n[k]))
            indices.append(kinds.index(kind))
            inds.append(tuple(range(len(verts),len(verts)+len(points))))
            verts.extend(points)
            color4=color(tint) if kind in ("Paint","Ribbed","Quay slab") else (1,1,1,1)
            colors.extend(color4*len(points))
            for x,y,z in points:
                if kind=="Port apron":
                    uv.extend(((x+1330)/1146,(y+528)/1788))
                    continue
                if component==2: a,b=x,y
                elif component==1: a,b=x,z
                else: a,b=y,z
                scale=(32.,32.) if kind=="Quay slab" else (7.2,7.2) if kind in ("Paint","Ribbed") else (15.,15.)
                uv.extend((a/scale[0],b/scale[1]))
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(verts,[],inds)
        for k in kinds: mesh.materials.append(materials[k])
        mesh.polygons.foreach_set("material_index",indices)
        mesh.uv_layers.new(name="Set UV").data.foreach_set("uv",uv)
        attr=mesh.color_attributes.new(name="Paint",type="BYTE_COLOR",domain="POINT")
        attr.data.foreach_set("color",colors)
        mesh.update()
        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)


def setup_studio(scene):
    """Editable render setup for the .blend. The game animates its own sea and sky."""
    studio=bpy.data.collections.new("Studio — sea, cyclorama and camera")
    scene.collection.children.link(studio)
    camera_data=bpy.data.cameras.new("Waterfront lens")
    camera=bpy.data.objects.new("Waterfront lens",camera_data)
    studio.objects.link(camera)
    camera.location=(465,-610,113)
    camera.rotation_euler=(Vector((-462,310,57))-camera.location).to_track_quat("-Z","Y").to_euler()
    camera_data.lens=36
    camera_data.clip_end=18000
    scene.camera=camera
    scene.world=bpy.data.worlds.new("Marine daylight")
    scene.world.use_nodes=True
    world=scene.world.node_tree
    sky=world.nodes.new("ShaderNodeTexSky")
    sky.sky_type="NISHITA"
    sky.sun_elevation=.47
    sky.sun_rotation=-2.51
    sky.sun_disc=False
    sky.air_density=1.2
    sky.dust_density=1.6
    bg=world.nodes.get("Background")
    bg.inputs["Strength"].default_value=.23
    world.links.new(sky.outputs["Color"],bg.inputs[0])
    light=bpy.data.lights.new("Afternoon key","SUN")
    light.energy=2.5
    light.color=(1,.91,.78)
    light.angle=.038
    sun=bpy.data.objects.new("Afternoon key",light)
    studio.objects.link(sun)
    sun.rotation_euler=Vector((.71,.52,-.47)).to_track_quat("-Z","Y").to_euler()
    def studio_mesh(name,verts,faces,mat):
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(verts,[],faces);mesh.update()
        mesh.materials.append(mat)
        obj=bpy.data.objects.new(name,mesh)
        studio.objects.link(obj)
        return mesh
    sea=bpy.data.materials.new("Harbor water — rippled surface")
    sea.use_nodes=True
    nodes,links=sea.node_tree.nodes,sea.node_tree.links
    p=nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(.027,.097,.115,1)
    p.inputs["Roughness"].default_value=.19
    p.inputs["IOR"].default_value=1.333
    tex=nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value=.39
    tex.inputs["Detail"].default_value=3.5
    coord=nodes.new("ShaderNodeTexCoord")
    links.new(coord.outputs["Object"],tex.inputs["Vector"])
    bump=nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value=.35
    bump.inputs["Distance"].default_value=.22
    links.new(tex.outputs["Fac"],bump.inputs["Height"])
    links.new(bump.outputs["Normal"],p.inputs["Normal"])
    studio_mesh("Bay water",[(x,y,0) for x,y in [(-8000,-8000),(8000,-8000),(8000,8000),(-8000,8000)]],[(0,1,2,3)],sea)
    hill=bpy.data.materials.new("Coastal hills")
    hill.diffuse_color=(.105,.143,.104,1)
    verts=[];faces=[]
    for j in range(95):
        y=-4600+j*105
        for i in range(39):
            x=-1350-i*99
            broad=noise.fractal(Vector((x*.0014,y*.0015,4.3)),1.0,2.0,4)
            rise=min(1,(i/14)**1.35)
            verts.append((x,y,-6+rise*(205+210*broad)+16*sin(y*.002+i*.21)))
            if i and j:
                k=j*39+i
                faces.append((k,k-39,k-40,k-1))
    mesh=studio_mesh("Headland backdrop",verts,faces,hill)
    for face in mesh.polygons: face.use_smooth=True
    scene.render.engine="CYCLES"
    scene.cycles.samples=24
    scene.cycles.use_denoising=True
    scene.render.resolution_x=1600;scene.render.resolution_y=900
    scene.render.resolution_percentage=100


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    write_png(ROOT/"assets"/"bay-clouds.png",bake_sky())
    with tempfile.TemporaryDirectory() as tmp:
        assemble(material_set(Path(tmp)))
    scene=bpy.context.scene
    scene.name="Bayside miniature stage"
    anchor=bpy.data.objects.new("Bayside port",None)
    scene.collection.objects.link(anchor)
    for obj in list(scene.objects):
        if obj.type=="MESH": obj.parent=anchor
    # The game reads the exact building envelopes from the authored set.
    anchor["buildingBounds"]=[v for bounds in solids for v in bounds]
    anchor["stackOutlets"]=[-553,80,1188,-629,80,1188]
    bpy.ops.export_scene.gltf(filepath=str(ROOT/"assets"/"harbor.glb"),export_format="GLB",
                              export_extras=True,export_yup=True,export_cameras=False,export_lights=False,
                              export_vertex_color="NAME",export_vertex_color_name="Paint",export_all_vertex_colors=False)
    setup_studio(scene)
    for area in bpy.context.screen.areas:
        if area.type=="VIEW_3D":
            space=area.spaces.active
            space.region_3d.view_location=(-690,240,34)
            space.region_3d.view_distance=1700
            space.region_3d.view_perspective="CAMERA"
            space.shading.color_type="MATERIAL"
            space.shading.type="MATERIAL"
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"blender"/"harbor.blend"),compress=True)
    print("Harbor exported:",len(blocks),"district objects,",len(solids),"building envelopes")


if __name__=="__main__":
    main()
