"""Bake cloud opacity and sunlight through a volume for the bay's daylight sky."""
import numpy as np


def bake_sky(width=1536, height=512):
    rng=np.random.default_rng(3207)
    size, layers=192,40
    z,y,x=np.mgrid[0:layers,0:size,0:size].astype(np.float32)

    def noise(x,y,z,cells):
        grid=rng.uniform(0,1,(32,cells,cells)).astype(np.float32)
        x,y,z=x*cells/size,y*cells/size,z*cells/size
        ix,iy,iz=np.floor(x).astype(int),np.floor(y).astype(int),np.floor(z).astype(int)
        def smooth(a): return a*a*(3-2*a)
        fx,fy,fz=smooth(x-ix),smooth(y-iy),smooth(z-iz)
        def level(k):
            return ((1-fx)*grid[k%32,iy%cells,ix%cells]+fx*grid[k%32,iy%cells,(ix+1)%cells])*(1-fy)+(
                (1-fx)*grid[k%32,(iy+1)%cells,ix%cells]+fx*grid[k%32,(iy+1)%cells,(ix+1)%cells])*fy
        return ((1-fz)*level(iz)+fz*level(iz+1)).astype(np.float32)

    warp=(noise(x,y,z*.32,6)-.5)*15
    nx=x+warp+z*.16
    ny=y-warp*.7-z*.13
    shape=noise(nx,ny,z*.44,8)*.54+noise(nx,ny,z*.62,16)*.28
    shape+=noise(nx,ny,z*.71,32)*.13+noise(nx,ny,z*.85,64)*.05
    h=z/(layers-1)
    # A low flat base and irregular rounded towers.
    threshold=.516+.19*np.abs((h-.27)/.75)**1.6+.075*np.exp(-h*15)
    density=np.clip((shape-threshold)*5.4,0,1).astype(np.float32)
    light=np.ones_like(density)
    column=np.zeros((size,size),np.float32)
    for i in range(layers-1,-1,-1):
        # Integrate extinction along the same sun direction used by the game.
        column=(.55*np.roll(column,1,axis=1)+.45*column)
        column=(.64*np.roll(column,-1,axis=0)+.36*column)
        light[i]=np.exp(-column*.42)
        column+=density[i]
    def plane(field,idx,xx,yy):
        x0=np.floor(xx).astype(np.int32);y0=np.floor(yy).astype(np.int32)
        a=xx-x0;b=yy-y0
        image=field[idx]
        return (image[y0%size,x0%size]*(1-a)+image[y0%size,(x0+1)%size]*a)*(1-b)+(
            image[(y0+1)%size,x0%size]*(1-a)+image[(y0+1)%size,(x0+1)%size]*a)*b
    az=np.arange(width)*(2*np.pi/width)-np.pi
    elev=(np.arange(height)+.5)*np.pi/(2*height)
    slope=np.maximum(.02,np.sin(elev))[:,None]
    dx=np.cos(az)[None,:]*np.cos(elev)[:,None]
    dy=np.sin(az)[None,:]*np.cos(elev)[:,None]
    clear=np.ones((height,width),np.float32)
    illuminated=np.zeros_like(clear)
    for i in range(layers):
        distance=(1510+i*27)/slope
        xx=43+dx*distance/62
        yy=88+dy*distance/62
        d=plane(density,i,xx,yy)
        scatter=plane(light,i,xx,yy)
        air=np.exp(-distance/25000)
        alpha=1-np.exp(-d*.37*air/np.maximum(.16,slope))
        illuminated+=clear*alpha*(.09+.91*scatter)
        clear*=1-alpha
    horizon=np.clip((slope-.017)/.115,0,1)
    horizon=horizon*horizon*(3-2*horizon)
    coverage=(1-clear)*horizon
    result=np.stack((coverage,illuminated*horizon,np.zeros_like(coverage)),axis=2)
    return np.clip(result[::-1]*255+.5,0,255).astype(np.uint8)
