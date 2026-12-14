"use strict";

// The visible disk and its lighting only change with resolution. Reuse
// them while a moving camera changes the texture projection each frame.
class Globe {
  constructor(redraw) {
    this.surface=document.createElement("canvas");
    this.context=this.surface.getContext("2d");
    const image=new Image();
    image.onload=()=>{
      const map=document.createElement("canvas");
      map.width=image.width;
      map.height=image.height;
      const source=map.getContext("2d");
      source.drawImage(image,0,0);
      this.mosaic=map;
      this.texture=source.getImageData(0,0,map.width,map.height);
      redraw();
    };
    image.src=earthTextureUrl;
  }

  prepareDisk(size) {
    this.surface.width=this.surface.height=size;
    this.pixels=this.context.createImageData(size,size);
    this.map=new Int32Array(size*size).fill(-1);
    this.depth=new Float32Array(size*size).fill(-1);
    this.light=new Float32Array(size*size);
    this.rim=new Float32Array(size*size);
    for (let y=0;y<size;y++) {
      const v=1-2*(y+.5)/size;
      for (let x=0;x<size;x++) {
        const u=2*(x+.5)/size-1;
        const depth=1-u*u-v*v;
        if (depth<0) continue;
        const z=Math.sqrt(depth), index=y*size+x;
        this.depth[index]=z;
        this.light[index]=.13+1.02*Math.max(0,-.6*u+.5*v+.62*z);
        this.rim[index]=(1-z)**3;
      }
    }
  }
  project(size,axes) {
    if (!this.pixels || this.surface.width!==size) this.prepareDisk(size);
    const {width,height}=this.texture;
    const [right,up,front]=axes;
    for (let y=0;y<size;y++) {
      const v=1-2*(y+.5)/size;
      for (let x=0;x<size;x++) {
        const index=y*size+x, z=this.depth[index];
        if (z<0) continue;
        const u=2*(x+.5)/size-1;
        const X=u*right[0]+v*up[0]+z*front[0];
        const Y=u*right[1]+v*up[1]+z*front[1];
        const Z=u*right[2]+v*up[2]+z*front[2];
        const lon=Math.atan2(Y,X), lat=Math.asin(Math.max(-1,Math.min(1,Z)));
        const row=Math.min(height-1,Math.floor((.5-lat/Math.PI)*height));
        this.map[index]=row*width+Math.floor((lon/Orbit.TAU+.5)*width)%width;
      }
    }
    this.offset=null;
  }

  draw(ctx,center,radius,axes,epoch,time,dragging,tracking) {
    if (!this.texture || radius<4) return;
    const size=Math.min(dragging?224:tracking?352:640,Math.ceil(radius*2*Math.min(devicePixelRatio,1.5)));
    const camera=[size,...axes.flat()].join(",");
    if (camera!==this.camera) {
      this.project(size,axes);
      this.camera=camera;
    }
    const {width,data}=this.texture;
    const offset=Math.round(Orbit.ground([1,0,0],epoch,time)[0]*width/360);
    if (offset!==this.offset) {
      const pixels=this.pixels.data;
      for (let i=0;i<this.map.length;i++) {
        const point=this.map[i];
        if (point<0) continue;
        const column=point%width;
        const source=4*(point-column+(column+width+offset)%width);
        const light=this.light[i], edge=this.rim[i];
        pixels[4*i]=data[source]*light*.93+edge*62+2;
        pixels[4*i+1]=data[source+1]*light+edge*144+8;
        pixels[4*i+2]=data[source+2]*light*1.16+edge*220+24;
        pixels[4*i+3]=255;
      }
      this.context.putImageData(this.pixels,0,0);
      this.offset=offset;
    }
    ctx.drawImage(this.surface,center[0]-radius,center[1]-radius,2*radius,2*radius);
  }
}
