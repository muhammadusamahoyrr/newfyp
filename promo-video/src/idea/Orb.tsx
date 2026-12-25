import React, { useLayoutEffect, useRef } from "react";
import { useVideoConfig } from "remotion";

// One full-screen fragment shader, no 3D library: background light, side flares and the glass orb.
// Everything is a pure function of the uniforms, so frames can render in any order.
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uT, uMode, uFlare, uR, uEnergy, uAlpha, uGlow, uSpin; uniform vec2 uC;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
const vec3 TEAL=vec3(.02,.56,.50); const vec3 CYAN=vec3(.25,.94,.86); const vec3 ICE=vec3(.86,1.,.98);

vec3 ribbons(vec2 q){
  vec3 col=vec3(0.);
  for(int i=0;i<5;i++){
    float k=float(i);
    float y=.34*sin(q.x*1.7+uT*.9+k*.55)+.12*sin(q.x*3.1-uT*1.3+k*1.1)+(k-2.)*.035*sin(q.x*2.+uT);
    float d=abs(q.y-y);
    float body=exp(-d*d*260.);
    float halo=.020/(d+.030);
    float run=.45+.55*pow(.5+.5*sin(q.x*2.4-uT*3.2+k*1.7),2.);
    col+=mix(TEAL,CYAN,k/4.)*halo*run*.55+ICE*body*run*.42;
  }
  return col;
}
void main(){
  vec2 px=vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y);
  float h=uRes.y;
  float grain=(hash(px+fract(uT)*91.7)-.5);
  if(uMode<.5){
    vec2 u=(px-uRes*.5)/h;
    vec3 col=vec3(.012,.034,.044);
    float a=noise(u*1.6+vec2(uT*.10,-uT*.06)), b=noise(u*2.3-vec2(uT*.08,uT*.05)+9.);
    vec2 p1=u-vec2(-.55+.25*sin(uT*.35),.42), p2=u-vec2(.62,-.40+.1*cos(uT*.4));
    col+=TEAL*(exp(-dot(p1,p1)*2.6)*.80*a+exp(-dot(p2,p2)*3.2)*.62*b)*uGlow;
    // slow light shafts keep the dark from going flat
    float shaft=pow(noise(vec2(u.x*2.1-u.y*.9+uT*.05,3.)),3.)*(1.-smoothstep(-.5,.55,u.y));
    col+=TEAL*shaft*.34*uGlow;
    col*=1.-.30*dot(u,u);
    // two white-hot cusps closing in from the sides
    if(uFlare>0.){
      float ax=abs(u.x)/(.5*uRes.x/h);
      float tip=1.-uFlare*1.15;
      float s=max(0.,(ax-tip)/max(.001,1.-tip));
      float w=.62*pow(s,2.1)*min(1.,uFlare*1.6);
      float d=abs(u.y)-w;
      float on=smoothstep(tip-.01,tip+.06,ax);
      float halo=exp(-max(d,0.)*7.)*smoothstep(tip-.12,tip+.35,ax);
      col=mix(col,TEAL*1.5,halo*.75);
      col=mix(col,CYAN*1.15,(1.-smoothstep(-.02,.09,d))*on*.8);
      col=mix(col,vec3(1.),(1.-smoothstep(-.05,.035,d))*on);
      col=mix(col,vec3(1.),smoothstep(.82,1.,uFlare));
    }
    gl_FragColor=vec4(col+grain*.022,1.); return;
  }
  vec2 p=(px-uC)/uR; float r=length(p); float aa=1.5/uR;
  float inside=1.-smoothstep(1.-aa,1.+aa,r);
  vec3 col=vec3(0.); float alpha=0.;
  if(inside>0.){
    float z=sqrt(max(0.,1.-r*r));
    vec2 n=p;
    float lens=mix(1.75,.92,z);             // light bends hardest near the rim
    vec2 q=rot(uSpin)*(p*lens);
    float ca=.035*(1.-z);
    vec3 e=vec3(ribbons(q*(1.+ca)).r, ribbons(q).g, ribbons(q*(1.-ca)).b);
    col=vec3(.004,.030,.030)+TEAL*.16*(1.-z);
    col+=e*uEnergy*(1.-smoothstep(.55,1.02,r));
    // light gathering at the bottom of the glass
    float pool=exp(-pow(abs(r-.80)/.13,2.))*smoothstep(.1,1.,dot(normalize(n+1e-4),normalize(vec2(.25,1.))));
    col+=mix(TEAL,CYAN,.55)*pool*1.05*uEnergy;
    // fresnel rim, uneven like a studio softbox reflection
    float ang=atan(n.y,n.x);
    float f=pow(1.-z,2.6);
    float box=.10+.95*pow(.5+.5*cos(ang+2.25),3.)+.60*pow(.5+.5*cos(ang-.75),6.);
    col+=mix(TEAL*1.2,ICE,min(1.,box))*f*(.22+box)*.85;
    col+=ICE*.55*exp(-pow(abs(r-.915)/.012,2.))*box;
    // two soft window highlights
    vec2 s1=rot(.65)*(n-vec2(-.50,-.56)); col+=ICE*.62*exp(-(s1.x*s1.x*16.+s1.y*s1.y*150.));
    vec2 s2=rot(.70)*(n-vec2(.55,.60)); col+=CYAN*.28*exp(-(s2.x*s2.x*22.+s2.y*s2.y*190.));
    alpha=inside*.97; col=min(col,vec3(1.))*inside;
  }
  float around=exp(-max(r-1.,0.)*4.2)*(1.-inside);
  col+=mix(TEAL,CYAN,.35)*around*.42*uGlow;   // added light only, so type behind it stays readable
  col+=grain*.02*inside;
  gl_FragColor=vec4(col*uAlpha,alpha*uAlpha);
}`;
const VERT = "attribute vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }";

export type ShaderProps = {
  t: number;
  mode: 0 | 1;
  flare?: number;
  x?: number;
  y?: number;
  r?: number;
  energy?: number;
  alpha?: number;
  glow?: number;
  spin?: number;
};

const setup = (canvas: HTMLCanvasElement) => {
  const g = canvas.getContext("webgl", { preserveDrawingBuffer: true, premultipliedAlpha: true, antialias: false });
  if (!g) throw new Error("WebGL is not available; render with --gl=swangle");
  const prog = g.createProgram()!;
  for (const [type, src] of [[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, FRAG]] as const) {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? "shader");
    g.attachShader(prog, s);
  }
  g.linkProgram(prog);
  g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const a = g.getAttribLocation(prog, "a");
  g.enableVertexAttribArray(a);
  g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
  return { g, u: (n: string) => g.getUniformLocation(prog, n) };
};

export const ShaderLayer: React.FC<ShaderProps> = ({ t, mode, flare = 0, x = 0, y = 0, r = 100, energy = 1, alpha = 1, glow = 1, spin = 0 }) => {
  const { width, height } = useVideoConfig();
  const ref = useRef<HTMLCanvasElement>(null);
  const gl = useRef<ReturnType<typeof setup> | null>(null);
  useLayoutEffect(() => {
    gl.current ??= setup(ref.current!);
    const { g, u } = gl.current;
    g.viewport(0, 0, width, height);
    g.uniform2f(u("uRes"), width, height);
    g.uniform2f(u("uC"), x, y);
    const f: Record<string, number> = { uT: t, uMode: mode, uFlare: flare, uR: r, uEnergy: energy, uAlpha: alpha, uGlow: glow, uSpin: spin };
    for (const k in f) g.uniform1f(u(k), f[k]);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.finish();
  });
  return <canvas ref={ref} width={width} height={height} style={{ position: "absolute", inset: 0 }} />;
};
