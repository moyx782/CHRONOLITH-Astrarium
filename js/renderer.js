/* CHRONOLITH / ASTRARIUM · The Event-Horizon Observatory
 * Offline render graph: Schwarzschild geodesic LUT → linear-light scene →
 * instanced orbiters → dual-scale bloom → optical response / filmic display.
 * The null paths use u'' = 3/2 Rₛ u² − u, u = 1/r. Plasma and instruments
 * are art-directed; colours and apparent brightness are not scientific data.
 */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const DISTANCE = 21.5;
  const FOCAL = 2.84;
  const RADIAL_MAX = 5.0;
  const ARC_STEP = 0.03125;
  const ARC_ROWS = 278;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const QUAD = `#version 300 es
  precision highp float;
  out vec2 vUv;
  void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const SCENE = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 frag;
  uniform vec2 uResolution;
  uniform vec2 uFrame;
  uniform vec3 uCamU, uCamX, uCamY;
  uniform float uFocal, uDistance, uTime, uFlow, uRs, uArcStep, uRadialMax, uLensWidth;
  uniform vec3 uPrimary, uSecondary;
  uniform vec3 uAudio;
  uniform float uNebula, uInstrument, uCustomBg, uHasField;
  uniform sampler2D uField, uTurbulence, uPaths;
  const float PI = 3.141592653589793;
  const float TAU = 6.283185307179586;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 lin(vec3 c) { return pow(clamp(c, .006, 1.), vec3(2.05)); }
  mat2 turn(float a) { float s=sin(a), c=cos(a); return mat2(c,s,-s,c); }
  float sq(float x) { return x*x; }

  // Procedural stars at infinity: three scales, varied PSFs and a few diffraction crosses.
  vec3 stars(vec2 sky, float scale, float occ, float size, float gain, vec2 footprint, bool crossStar) {
    vec2 g = sky * scale + vec2(37.1, 7.7 + scale * .71);
    vec2 id = floor(g);
    float h = hash(id + 14.7);
    if (h < occ) return vec3(0.);
    vec2 d = fract(g) - .5 - (vec2(hash(id + 91.13), hash(id + 8.1))-.5)*.51;
    float mag = pow(clamp((h-occ)/(1.-occ),0.,1.), 2.5);
    float sd = size * (.46 + mag * .9);
    vec2 px = min(vec2(.17), footprint*scale*.50);
    vec2 basis = vec2(sd*sd) + px*px;
    float core = exp(-.5*dot(d*d, 1./basis))*sd*sd*inversesqrt(basis.x*basis.y);
    float halo = exp(-length(d)/(sd*2.15)) * .13;
    if (crossStar) {
      vec2 z = abs(d);
      halo += .115*(exp(-z.x*95.-z.y*9.5) + exp(-z.y*95.-z.x*9.5));
    }
    vec3 tint = mix(vec3(.52,.70,1.), vec3(1.,.79,.54), hash(id-14.2));
    return tint * (core+halo) * gain * (.16 + .84*mag) * (.87+.13*sin(uTime*.77+h*94.));
  }

  vec3 deepField(vec3 d, float lensBlur) {
    vec2 sky = vec2(d.x, d.y) / max(.34,-d.z);
    vec2 plate = sky*vec2(.68,1.08) + vec2(.505,.51);
    vec3 p = textureLod(uField, plate, clamp(lensBlur,0.,3.)).rgb;
    float z = smoothstep(.18,.79,-d.z);
    vec2 e = abs(plate-.5);
    p *= (1.-smoothstep(.40,.50,max(e.x,e.y)))*z*uHasField;
    vec3 root = vec3(.00062,.00080,.00145);
    vec3 cool = mix(vec3(.023,.035,.064), lin(uSecondary)*.071, .54);
    vec3 warm = mix(vec3(.047,.025,.018), lin(uPrimary)*.049,.48);
    vec3 mist = (cool * pow(p.g,1.37) + warm * p.r*p.r*.93
       + vec3(.025,.029,.040)*p.b*p.b*.38) * uNebula;
    vec2 uv = vec2(atan(d.x, -d.z), asin(clamp(d.y,-1.,1.)));
    vec2 pix = vec2(2.0 / (max(min(uResolution.x,uResolution.y),1.) * uFocal));
    pix *= 1. + lensBlur * 1.2;
    vec3 st = stars(uv, 245., .864,.021,.89,pix,false)
            + stars(uv, 97.,  .937,.025,1.67,pix,false)
            + stars(uv, 36.,  .980,.030,3.40,pix,true);
    return (root + mist + st*(1.-.30*p.g)) * mix(1., .42, uCustomBg);
  }

  // 2D path table. The first row holds escape angle and minimum radius.
  // All remaining rows hold inverse radius and its angular derivative.
  vec2 orbitRow(int i, float column, int idx) {
    vec2 a=texelFetch(uPaths, ivec2(i,idx),0).rg;
    vec2 b=texelFetch(uPaths, ivec2(i+1,idx),0).rg;
    return mix(a,b,column-float(i));
  }
  vec2 pathAt(int i, float col, float phi) {
    float ang = phi / uArcStep;
    int j = int(ang);
    vec2 a = orbitRow(i,col,j+1);
    vec2 b = orbitRow(i,col,j+2);
    return mix(a,b,fract(ang));
  }
  vec2 fateAt(int i, float col) {
    vec2 a = texelFetch(uPaths, ivec2(i,0),0).rg;
    vec2 b = texelFetch(uPaths, ivec2(i+1,0),0).rg;
    bool boundary = (a.x<0.) != (b.x<0.);
    return boundary ? (fract(col)<.5?a:b) : mix(a,b,fract(col));
  }

  // Optical-depth approximation of a stratified, optically thin plasma. Each
  // crossing is sampled at its own geodesic radius, angle and local direction.
  vec4 disk(vec3 p, vec3 pathDir, float current, float knot, float quality) {
    float r = length(p.xz);
    if (r<2.11 || r>14.2) return vec4(0.);
    float ang = atan(p.z,p.x)/TAU;
    float shear = pow(3.15/max(r,2.),1.5);
    float twist = ang + log(r)*.569 - current*.054*shear;
    vec4 a = textureLod(uTurbulence, vec2(twist,r*.076),.65+quality);
    vec4 b = textureLod(uTurbulence, vec2(twist*2.-.21*a.r,r*.208+.10*a.g),.62+quality);
    vec4 c = textureLod(uTurbulence, vec2(twist*4.-.125*b.a+.28, r*.434+.08*a.b),.35+quality);
    float w = .55 + (a.r-.5)*.55 + (b.g-.5)*.50;
    float streak = smoothstep(.28,.76,.36*a.g+.43*b.r+.27*c.g);
    float creases = sq(.5+.5*sin(r*18.4+6.3*a.r+5.7*b.g + 1.2*c.b));
    float strands = sq(.5+.5*sin(r*36.9-4.8*b.r+5.2*a.b + c.r));
    float furrows = pow(.5+.5*sin(r*7.14 + 3.4*a.b + 1.8*b.a),4.);
    float inFlow = smoothstep(2.15,3.28,r);
    float end = 1.-smoothstep(7.0+1.35*(a.g-.5),14.14+1.2*(a.r-.5),r);
    float radial = exp(-(r-3.18)*.247) * inFlow * end;
    float band = mix(.28,1.25,streak)*(.49+.51*creases)*(.55+.45*strands);
    float column = radial * max(.020,w*.22 + band*(.68+.70*furrows));
    float oblique = 1. / (.30 + abs(pathDir.y));
    float optical = column*.56*oblique;
    float coverage = 1.-exp(-optical);
    float localEnergy = .86*column + coverage*.44;

    // Kepler-inspired velocity, gravitational redshift and asymmetric beaming.
    vec3 velocity = normalize(vec3(-p.z,0.,p.x));
    float toward = dot(velocity,-pathDir);
    float beta = min(.46,.46*sqrt(3.2/r));
    float freq = sqrt(max(.15,(1.-beta*beta)*(1.-uRs/max(r,2.1)))) / (1.-beta*toward);
    float beam = pow(freq, 2.4) * (.96 + .26*toward);
    float temp = clamp(exp(-(r-3.3)*.355) * (.67+.16*b.g+.08*a.g),.05,.96);
    float cold = smoothstep(-.46,.47,uPrimary.b-uPrimary.r);
    vec3 copper = lin(uPrimary) * mix(vec3(1.10,.66,.42),vec3(.78,1.02,1.22),cold);
    vec3 ember = mix(copper*.74,lin(uSecondary)*vec3(.79,.66,.70),.17) + vec3(.019,.003,.001);
    vec3 whiteBody = mix(vec3(1.0,.878,.697),vec3(.74,.93,1.),cold*.88);
    vec3 hot = mix(lin(uPrimary)*vec3(1.31,1.14,.94),whiteBody,.53);
    hot = mix(hot,vec3(.89,.95,1.0),.35*smoothstep(.92,1.38,freq));
    vec3 hue = mix(ember,hot,pow(temp,1.22));
    float song = 1. + uAudio.x*.37 + uAudio.y*.20*sin(r*2.85-uTime*3.3);
    float fringe = smoothstep(.58,.82,b.r*.57+c.b*.43);
    vec3 dust = mix(ember,lin(uPrimary)*.7,.57) * radial * (.008+.086*fringe);
    vec3 light = (hue*localEnergy*3.77*beam*song + dust)*knot;
    return vec4(light,coverage*.70*knot);
  }

  vec4 crossing(float phi, int i, float col, vec3 A, vec3 T, float q, float w) {
    vec2 orbit = pathAt(i,col,phi);
    if (orbit.x<.0695 || orbit.x>.50) return vec4(0.);
    float co = cos(phi), si=sin(phi);
    vec3 radialDir = co*A + si*T;
    vec3 along = -si*A + co*T;
    vec3 dir = normalize(-orbit.y*radialDir + orbit.x*sqrt(max(.08,1.-uRs*orbit.x))*along);
    return disk(radialDir/orbit.x, dir, uFlow, w, q);
  }

  // Delicately ruled brass arcs on their own un-lensed foreground scaffold.
  vec4 armilla(vec3 O, vec3 D, vec3 n, float r, float phase, float kind, float width) {
    float dn = dot(D,n);
    if (abs(dn)<.023) return vec4(0.);
    float z = -dot(O,n)/dn;
    if (z<3.) return vec4(0.);
    vec3 p = O+z*D;
    float rr = length(p);
    float f = rr-r;
    if (abs(f)>width+.22) return vec4(0.);
    vec3 X=normalize(cross(n,vec3(.0,.0,1.)));
    vec3 Y=cross(n,X);
    float a=atan(dot(p,Y),dot(p,X));
    float band = sin(a*2.+phase);
    float open = smoothstep(-.44,-.32,band);
    float hatch = smoothstep(.89,.985,sin(a*120.+.19));
    float major = smoothstep(.976,.999,cos(a*24.));
    float vernier = max(hatch*.62,major);
    float pp = z * 1.65 /(min(uResolution.x,uResolution.y)*uFocal*max(.31,abs(dn)));
    float edge = width*.62;
    float shoulder = .32 + .68*smoothstep(0.,.92,band);
    float shell = 1.-smoothstep(max(0.,edge-pp),edge+pp,abs(f));
    float rule = 1.-smoothstep(pp*.55,pp*1.25,abs(f + width*.14));
    float twin = 1.-smoothstep(pp*.53,pp*1.29,abs(f-(width+.063)));
    float scale = smoothstep(width*.73-pp,width*.73+pp,f) * (1.-smoothstep(width+.027+major*.15,width+.027+pp+major*.15,f));
    float mainShade = .13 + .13*cos(a*1.23-1.2) + .20*pow(max(0.,cos(a*2.0+.35)),11.);
    vec3 brass = mix(lin(uPrimary),vec3(.64,.41,.21),.53);
    brass = mix(brass,vec3(.88,.78,.58),.31*pow(vernier,3.));
    vec3 lit = brass*(max(.034,mainShade)*shell*.65 + rule*.050 + twin*.037 + scale*vernier*.15)*open*shoulder;
    float amount = (shell*.48 + twin*.14 + scale*vernier*.41)*open*shoulder;
    float depth = dot(p,uCamU);
    lit *= mix(.47,.93,smoothstep(-3.,3.8,depth))*kind;
    return vec4(lit,amount*kind);
  }

  // Four tapered planes and two minor bevels cut into each obsidian node.
  float shard(vec3 p) {
    vec3 q = abs(p);
    float tri = (q.x/.58 + q.z/.405 + q.y/1.16 - 1.)*.273;
    return max(tri, max(q.x-.465, q.z-.329));
  }
  vec4 sculpture(vec3 ro, vec3 rd, vec3 center, float theta) {
    vec3 local = ro-center;
    float z = -dot(local,rd);
    if (length(local+z*rd)>1.30) return vec4(0.);
    float near = max(0.,z-1.30);
    vec3 p; float hit = 0.;
    mat2 spin = turn(theta);
    for (int j=0;j<43;j++) {
      p = local + rd*near;
      p.xz = spin*p.xz;
      float k = shard(p);
      if (k<.0019) { hit=1.; break; }
      near += max(.006,k*.90);
      if (near>z+1.30) break;
    }
    if (hit==0.) return vec4(0.);
    const vec2 e=vec2(.002,0.);
    vec3 n=normalize(vec3(shard(p+e.xyy)-shard(p-e.xyy),shard(p+e.yxy)-shard(p-e.yxy),shard(p+e.yyx)-shard(p-e.yyx)));
    vec3 v=-rd; v.xz=spin*v.xz;
    vec3 l=normalize(vec3(-.52,center.y>0. ? -.79 : .80,.42)); l.xz=spin*l.xz;
    vec3 refl=reflect(-v,n);
    float key = max(0.,dot(n,l));
    float spec = pow(max(0.,dot(n,normalize(v+l))),28.);
    vec4 k = textureLod(uTurbulence, vec2(p.x*1.25 + p.z*.70, p.y*.85) + vec2(.11,.33),.3);
    float veins = pow(1.-smoothstep(.0,.058,abs(k.r+.16*k.g-.569)),3.) * smoothstep(.38,.68,k.a);
    float engraving = (1.-smoothstep(.006,.016,abs(abs(p.y)-.126)))*smoothstep(.21,.36,max(abs(p.x),abs(p.z)));
    float chisels = pow(.5+.5*sin(44.*p.y+8.9*k.r),10.) * smoothstep(.60,.76,k.b);
    float rim = pow(1.-clamp(dot(n,v),0.,1.),3.2);
    float polish = .028+.052*key + .037*sq(refl.y+.5);
    vec3 surface = mix(vec3(.017,.022,.034),lin(uSecondary)*.084,.45) * (polish*11.6 + k.r*.38);
    vec3 metal = mix(lin(uPrimary),vec3(.9,.59,.24),.37);
    surface += metal*(spec*.44 + rim*.16 + veins*.28 + engraving*.99 + chisels*.040);
    surface += vec3(.047,.064,.078)*pow(max(0.,dot(refl,normalize(vec3(.62,.48,.32)))),6.);
    return vec4(surface,.99);
  }

  void main() {
    vec2 s = (2.*vUv-1.) * uFrame;
    float rho = length(s);
    float camAngle = atan(rho,uFocal);
    vec3 T = (s.x*uCamX+s.y*uCamY)/max(rho,.00001);
    if (rho<.00001) T=uCamX;
    vec3 A = uCamU;
    vec3 D = -cos(camAngle)*A + sin(camAngle)*T;
    vec3 O = uDistance*A;
    float col = min(uLensWidth-1.001, sqrt(clamp(rho/uRadialMax,0.,1.))*(uLensWidth-1.));
    int i = int(col);
    vec2 fate = fateAt(i,col);
    bool captured = fate.x<0.;
    float e = rho>uRadialMax ? PI-camAngle : fate.x;
    vec3 infinity = cos(e)*A + sin(e)*T;
    float blur = 1.4*(1.-smoothstep(2.5,4.35,fate.y));
    vec3 base = captured ? vec3(.00006,.00007,.00011) : deepField(infinity,blur);
    float depth = 0.;

    if (rho<2.70) {
      float phi = atan(A.y,-T.y);
      // Finite photosphere: projected vertical wing on either side of a thin
      // turbulent core. Far images are resolved back-to-front, not painted rings.
      if (phi < .0) phi += PI;
      if (phi+TAU<8.59) {
        vec4 tertiary = crossing(phi+TAU,i,col,A,T,1.6,.81);
        base = base*(1.-tertiary.a)+tertiary.rgb;
        depth=max(depth,tertiary.a);
      }
      vec4 farSide = crossing(phi+PI,i,col,A,T,.61,1.0);
      base = base*(1.-farSide.a)+farSide.rgb;
      depth=max(depth,farSide.a);

      vec2 orb = pathAt(i,col,phi);
      float rootR=1./max(.014,orb.x);
      float pad = max(.07,length(vec2(A.y,T.y)));
      float span = clamp((.085 + .015*rootR)/(rootR*pad),.005,.13);
      vec4 wing1 = crossing(max(.0,phi-span*1.15),i,col,A,T,1.15,.19);
      vec4 wing2 = crossing(phi+span*1.80,i,col,A,T,1.25,.12);
      vec4 nearSide = crossing(phi,i,col,A,T,.0,1.0);
      base = base*(1.-nearSide.a*.91) + nearSide.rgb + (wing1.rgb+wing2.rgb)*.48;
      depth=max(depth,nearSide.a);

      // Faint ion corona, almost lost against the horizon's black floor.
      float halo = exp(-sq((fate.y-2.06)*2.75)) * smoothstep(.13,.32,rho)*.0013;
      if (!captured) base += vec3(.74,.48,.28)*halo;
    }

    if (uInstrument>.5 && rho<1.92) {
      vec3 n1 = normalize(vec3(.64,.64,.61) + vec3(.10*sin(uFlow*.09),.0,.065*cos(uFlow*.078)));
      vec3 n2 = normalize(vec3(-.67,.35,.46) + vec3(.05*cos(uFlow*.11),.0,.10*sin(uFlow*.074)));
      vec3 n3 = normalize(vec3(.14,.87,.30));
      vec4 g1=armilla(O,D,n1,7.81,.94+uFlow*.065,1.,.036);
      vec4 g2=armilla(O,D,n2,9.32,1.98-uFlow*.058,.72,.030);
      vec4 g3=armilla(O,D,n3,11.12,3.8+uFlow*.036,.45,.026);
      float mask = smoothstep(.322,.445,rho)*mix(1.,.47,smoothstep(.14,.64,depth));
      base = base*(1.-(g1.a+g2.a+g3.a)*.42*mask)+(g1.rgb+g2.rgb+g3.rgb)*mask;
      vec4 top=sculpture(O,D,vec3(-.16,4.88+sin(uFlow*.31)*.14+uAudio.x*.13,.80),.34+uFlow*.125);
      vec4 bot=sculpture(O,D,vec3(.19,-4.78+sin(uFlow*.29+.25)*.18-uAudio.x*.13,.73),-.31-uFlow*.098);
      base=mix(base,top.rgb,top.a);
      base=mix(base,bot.rgb,bot.a);
    }

    // Imported artwork is composited behind the astronomical foreground.
    float alpha = (1.-uCustomBg)+uCustomBg*max(depth*.84+.24,captured?1.:.39);
    frag = vec4(max(vec3(0.),base),alpha);
  }`;

  const BLOOM = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 frag;
  uniform sampler2D uInput;
  uniform vec2 uAxis;
  uniform float uKnee;
  vec3 sampleLight(vec2 p) {
    vec3 x=texture(uInput,p).rgb;
    if (uKnee > .0) {
      float l=dot(x,vec3(.36,.47,.17));
      float s=clamp((l-uKnee+.14)/.28,0.,1.);
      x *= clamp((max(l-uKnee,0.)+s*s*.105)/max(l,.0001),0.,1.);
    }
    return x;
  }
  void main() {
    vec3 c=sampleLight(vUv)*.227027027;
    c+=(sampleLight(vUv+uAxis*1.384615)+sampleLight(vUv-uAxis*1.384615))*.316216216;
    c+=(sampleLight(vUv+uAxis*3.230769)+sampleLight(vUv-uAxis*3.230769))*.07027027;
    frag=vec4(c,1.);
  }`;

  const PARTICLES_V = `#version 300 es
  precision highp float;
  layout(location=0) in vec4 aOrbit;
  uniform vec3 uCamU,uCamX,uCamY,uPrimary,uSecondary;
  uniform vec2 uFrame;
  uniform float uDistance,uFocal,uFlow,uTime,uPixels,uTreble,uShadow;
  out vec2 vSprite;
  out vec3 vLight;
  void main() {
    const vec2 corners[6]=vec2[](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
    vec2 q=corners[gl_VertexID];
    vSprite=q;
    float radius=aOrbit.x;
    float a=aOrbit.y+uFlow*.97*pow(4.5/radius,1.5);
    vec3 p=vec3(radius*cos(a), (aOrbit.z-.5)*radius*.35*sin(a+aOrbit.y*2.), radius*sin(a));
    p.y += .12*p.x;
    vec3 rel=p-uCamU*uDistance;
    float z=dot(rel,-uCamU);
    if (z<3.) { gl_Position=vec4(2.,2.,2.,1.); vLight=vec3(0.); return; }
    vec2 xy=vec2(dot(rel,uCamX),dot(rel,uCamY))*uFocal/z;
    float r=length(xy);
    float behind=mix(.025,.36,1.-smoothstep(uDistance-2.7,uDistance,z));
    float mask=mix(behind,1.,smoothstep(uShadow-.015,uShadow+.032,r));
    float dia=(.84 + pow(aOrbit.w,5.)*1.55)*clamp(19./z,.77,1.50);
    float px=max(.0008,2./uPixels);
    gl_Position=vec4((xy+q*px*dia)/uFrame,0.,1.);
    vec3 c=mix(uPrimary,uSecondary,smoothstep(.24,.81,fract(aOrbit.w*7.51))*.83);
    float twinkle=.55+.45*sin(uTime*(1.+aOrbit.w*2.)+aOrbit.y*91.);
    vLight=(.28+.72*c)*mask*twinkle*mix(.18,1.03,pow(aOrbit.w,2.6))*(1.+uTreble*.44);
  }`;
  const PARTICLES_F = `#version 300 es
  precision highp float;
  in vec2 vSprite;
  in vec3 vLight;
  out vec4 frag;
  void main() {
    float r=dot(vSprite,vSprite);
    float p=exp(-5.7*r)*(1.-smoothstep(.53,1.,r));
    frag=vec4(vLight*p,0.);
  }`;

  const FINISH = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 frag;
  uniform sampler2D uScene,uTight,uSoft;
  uniform vec2 uFrame;
  uniform float uStrength,uFilm;
  uniform vec4 uImpact;
  float hash(vec2 p) {
    vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z);
  }
  vec3 film(vec3 x) {
    vec3 y=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
    return clamp(y,0.,1.);
  }
  void main() {
    vec2 uv=vUv;
    vec2 s=(uv-.5)*2.*uFrame;
    float r=length(s);
    vec2 rip=(uv-uImpact.xy)*2.*uFrame;
    float phase=length(rip)-uImpact.z;
    float tremor = phase * exp(-phase*phase*1650.) * uImpact.w * .49;
    uv+=normalize(rip+vec2(.000001))*tremor/uFrame;
    vec2 offset=(uv-.5)*(.00055+.0005*min(r*r,3.));
    vec4 c=texture(uScene,uv);
    vec3 hdr=vec3(texture(uScene,uv+offset).r,c.g,texture(uScene,uv-offset).b);
    vec3 tight=texture(uTight,uv).rgb;
    vec3 soft=texture(uSoft,uv).rgb;
    vec2 x=vec2(.055/max(1.,uFrame.x),.0);
    vec3 streak=(texture(uSoft,uv-x).rgb+texture(uSoft,uv+x).rgb)*.16;
    hdr += (tight*.55+soft*.72+streak*vec3(.97,.71,.54))*uStrength;
    float falloff=mix(1.,.56,smoothstep(.64,2.05,r));
    hdr *= falloff * 1.04;
    // Neutral filmic shoulder, a tiny optical grain in shadows to dither sRGB.
    vec3 tone=film(hdr);
    tone=mix(tone*12.92, 1.055*pow(tone,vec3(1./2.4))-.055, step(vec3(.0031308),tone));
    float grain=(hash(gl_FragCoord.xy+uFilm)-.5)*.0051;
    tone+=grain*mix(1.,.68,max(tone.r,max(tone.g,tone.b)));
    frag=vec4(clamp(tone,0.,1.),c.a);
  }`;

  function prng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  let cachedNoise;
  function turbulence() {
    if (cachedNoise) return cachedNoise;
    const dim = 256;
    const bytes = new Uint8Array(dim * dim * 4);
    const sum = new Float32Array(bytes.length);
    const random = prng(172167);
    const bands = [[5,.40],[11,.27],[23,.17],[46,.090],[79,.043],[127,.030]];
    for (const [n, a] of bands) {
      const src = Float32Array.from({length:n*n*4}, random);
      const row = n*4;
      for (let y=0;y<dim;y++) {
        const yp=y*n/dim;
        const iy=Math.floor(yp);
        const fy=yp-iy;
        const sy=fy*fy*(3-2*fy);
        const ai=iy*row, bi=((iy+1)%n)*row;
        for (let x=0;x<dim;x++) {
          const xp=x*n/dim;
          const ix=Math.floor(xp);
          const fx=xp-ix;
          const sx=fx*fx*(3-2*fx);
          const j=ix*4, k=((ix+1)%n)*4;
          const pos=(y*dim+x)*4;
          for(let c=0;c<4;c++) {
            const v1=src[ai+j+c]+sx*(src[ai+k+c]-src[ai+j+c]);
            const v2=src[bi+j+c]+sx*(src[bi+k+c]-src[bi+j+c]);
            sum[pos+c] += a*(v1+sy*(v2-v1));
          }
        }
      }
    }
    for(let j=0;j<bytes.length;j++) bytes[j]=Math.round(clamp(.5+(sum[j]-.5)*1.56,0,1)*255);
    return (cachedNoise=bytes);
  }

  // Integrate the exact Schwarzschild orbital equation once per lens setting.
  // RK4, finite-radius observer with local launch angle. Rays are planar by
  // spherical symmetry, so the same lookup serves the entire 2D beam bundle.
  function buildGeodesics(size, rs) {
    const table = new Float32Array(size*(ARC_ROWS+1)*2);
    const stride=size*2;
    const r0=1/DISTANCE;
    const horizon=1/Math.max(1,rs);
    const ds=ARC_STEP;
    const base=1.5*rs;
    for(let x=0;x<size;x++) {
      const rho=RADIAL_MAX*(x/(size-1))**2;
      let u=r0, v=r0*Math.sqrt(1-rs*r0)*FOCAL/Math.max(.000016,rho);
      let fall=0, esc=-1, peak=u;
      const col=x*2;
      for(let j=0;j<ARC_ROWS;j++) {
        const addr=(j+1)*stride+col;
        table[addr]=u; table[addr+1]=v;
        if (fall) continue;
        const k1=base*u*u-u;
        const u2=u+v*ds*.5, v2=v+k1*ds*.5;
        const k2=base*u2*u2-u2;
        const u3=u+v2*ds*.5, v3=v+k2*ds*.5;
        const k3=base*u3*u3-u3;
        const u4=u+v3*ds, v4=v+k3*ds;
        const k4=base*u4*u4-u4;
        const nu=u+ds/6*(v+2*v2+2*v3+v4);
        v+=ds/6*(k1+2*k2+2*k3+k4);
        if(nu<=0) { esc=(j+u/(u-nu))*ds; fall=1; u=-.001; v=0; }
        else if(nu>=horizon) { fall=1; u=horizon+.12; v=0; }
        else { u=nu; peak=Math.max(peak,u); }
      }
      table[col]=esc;
      table[col+1]=fall && esc<0 ? 0 : 1/peak;
    }
    return table;
  }

  function camera(state) {
    const t=state.flow;
    const yaw=.058+Math.sin(t*.046)*.155+state.mouseX*.24;
    const tilt=clamp(.157+Math.sin(t*.052+.35)*.030+state.mouseY*.150,.043,.38);
    const portrait=Math.max(0,1-innerWidth/Math.max(1,innerHeight));
    const roll=-.140-portrait*.25+state.mouseX*.047+Math.sin(t*.039)*.025;
    const U=[Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(yaw)*Math.cos(tilt)];
    const east=[Math.cos(yaw),0,-Math.sin(yaw)];
    const north=[-Math.sin(yaw)*Math.sin(tilt),Math.cos(tilt),-Math.cos(yaw)*Math.sin(tilt)];
    const c=Math.cos(roll), s=Math.sin(roll);
    return [U, east.map((e,i)=>e*c+north[i]*s), north.map((n,i)=>n*c-east[i]*s)];
  }

  class ChronolithRenderer {
    constructor(canvas, notify=()=>{}) {
      this.canvas=canvas;
      this.notify=notify;
      this.supported=false;
      this.lastScale=0;
      this.canvas.addEventListener('webglcontextlost', (event)=>{
        event.preventDefault(); this.supported=false; this.targets=null;
        this.notify('lost');
      });
      this.canvas.addEventListener('webglcontextrestored', ()=>this.init());
      this.init();
    }

    init() {
      const opts={alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,powerPreference:'high-performance'};
      try {
        const gl=this.gl=this.canvas.getContext('webgl2',opts);
        if(!gl) { this.notify('fallback'); return; }
        this.hdr=Boolean(gl.getExtension('EXT_color_buffer_float'));
        const debug=gl.getExtension('WEBGL_debug_renderer_info');
        const renderer=debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
        this.software=/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
        this.textureLimit=gl.getParameter(gl.MAX_TEXTURE_SIZE);
        this.limit=Math.min(this.textureLimit, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
        this.lensWidth=Math.min(4096,this.textureLimit);
        this.targets=null;
        this.lastLens=-100;
        this.hasField=0;
        this.vao=gl.createVertexArray();
        this.scene=this.program(QUAD,SCENE);
        this.bloom=this.program(QUAD,BLOOM);
        this.particles=this.program(PARTICLES_V,PARTICLES_F);
        this.finish=this.program(QUAD,FINISH);
        this.noise=this.texture();
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,turbulence());
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
        this.paths=this.texture(gl.NEAREST);
        this.field=this.texture();
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
        this.fieldReady=this.loadField(this.field);
        this.orbitalVao=gl.createVertexArray();
        gl.bindVertexArray(this.orbitalVao);
        const count=this.maxParticles=2400;
        const seeds=new Float32Array(count*4);
        const random=prng(454506);
        for(let j=0;j<count;j++) {
          seeds[j*4]=3.72+Math.pow(random(),.88)*11.09;
          seeds[j*4+1]=random()*TAU;
          seeds[j*4+2]=random();
          seeds[j*4+3]=random();
        }
        this.orbitalBuffer=gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER,this.orbitalBuffer);
        gl.bufferData(gl.ARRAY_BUFFER,seeds,gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0,4,gl.FLOAT,false,16,0);
        gl.vertexAttribDivisor(0,1);
        gl.bindVertexArray(null);
        this.supported=true;
        this.notify(this.hdr?'hdr':'ldr');
      } catch (error) {
        this.supported=false;
        console.warn('[Chronolith] Rendering unavailable; switching to the offline plate.',error);
        this.notify('fallback');
      }
    }

    loadField(texture) {
      return new Promise(resolve=>{
        if(!window.ChronolithFieldTexture) {resolve(false);return;}
        const image=new Image();
        image.onload=()=>{
          const gl=this.gl;
          if(gl.isContextLost() || this.field!==texture) {resolve(false);return;}
          try {
            gl.bindTexture(gl.TEXTURE_2D,texture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
            gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
            let source=image;
            if (image.width > this.textureLimit || image.height > this.textureLimit) {
              const scale=this.textureLimit/Math.max(image.width,image.height);
              source=document.createElement('canvas');
              source.width=Math.floor(image.width*scale);source.height=Math.floor(image.height*scale);
              source.getContext('2d').drawImage(image,0,0,source.width,source.height);
            }
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,source);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
            gl.generateMipmap(gl.TEXTURE_2D);
            this.hasField=1;
            resolve(true);
          } catch(error) { console.warn('[Chronolith] Density plate unavailable:',error); resolve(false); }
        };
        image.onerror=()=>resolve(false);
        image.src=window.ChronolithFieldTexture;
      });
    }

    program(vs,fs) {
      const gl=this.gl;
      const shader=(type,code)=>{
        const s=gl.createShader(type);
        gl.shaderSource(s,code); gl.compileShader(s);
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) {
          const log=gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log);
        }
        return s;
      };
      const v=shader(gl.VERTEX_SHADER,vs);
      const f=shader(gl.FRAGMENT_SHADER,fs);
      const program=gl.createProgram();
      gl.attachShader(program,v); gl.attachShader(program,f); gl.linkProgram(program);
      gl.deleteShader(v); gl.deleteShader(f);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      const u={};
      const count=gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);
      for(let j=0;j<count;j++) {
        const info=gl.getActiveUniform(program,j);
        u[info.name]=gl.getUniformLocation(program,info.name);
      }
      return {program,u};
    }

    texture(filter) {
      const gl=this.gl;
      const tex=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter||gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter||gl.LINEAR);
      return tex;
    }

    target(w,h) {
      const gl=this.gl;
      const t=this.texture();
      gl.texImage2D(gl.TEXTURE_2D,0,this.hdr?gl.RGBA16F:gl.RGBA8,w,h,0,gl.RGBA,this.hdr?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
      const f=gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER,f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteTexture(t);gl.deleteFramebuffer(f);throw new Error('Incomplete render target');
      }
      return {w,h,t,f};
    }

    tryTargets(size) {
      const gl=this.gl;
      const [width,height,sw,sh]=size;
      this.canvas.width=width; this.canvas.height=height;
      const shapes=[[sw,sh], [.38*sw,.38*sh], [.38*sw,.38*sh], [.125*sw,.125*sh], [.125*sw,.125*sh]];
      const items=[];
      try { shapes.forEach(([w,h])=>items.push(this.target(Math.max(1,w|0),Math.max(1,h|0)))); }
      catch (e) { items.forEach(t=>this.free(t)); throw e; }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      return items;
    }

    free(target) {
      this.gl.deleteTexture(target.t); this.gl.deleteFramebuffer(target.f);
    }

    resize(scale) {
      if(!this.supported) return;
      const gl=this.gl;
      const old=this.targets;
      if(old) old.forEach(t=>this.free(t));
      this.targets=null;
      const dpr=Math.min(window.devicePixelRatio||1,2);
      const iw=Math.max(1,Math.round(window.innerWidth*dpr));
      const ih=Math.max(1,Math.round(window.innerHeight*dpr));
      const k=Math.min(1,this.limit/iw,this.limit/ih,Math.sqrt(17000000/(iw*ih)));
      const w=Math.max(1,Math.round(iw*k)),h=Math.max(1,Math.round(ih*k));
      const s=Math.min(scale,this.limit/w,this.limit/h,Math.sqrt(13000000/(w*h)));
      // Keep the output at desktop resolution except on slow software adapters.
      const out=this.software ? Math.min(1,Math.max(s,.65)) : 1;
      const size=[Math.max(1,Math.round(w*out)),Math.max(1,Math.round(h*out)), Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))];
      try {
        try { this.targets=this.tryTargets(size); }
        catch(error) {
          if(gl.isContextLost()) throw error;
          this.hdr=false;
          this.targets=this.tryTargets([size[0],size[1],Math.max(1,Math.round(size[2]*.57)),Math.max(1,Math.round(size[3]*.57))]);
          this.notify('ldr');
        }
        this.actualScale=this.targets[0].w/iw;
        this.lastScale=scale;
        this.winW=innerWidth; this.winH=innerHeight; this.dpr=dpr;
      } catch(e) {
        this.supported=false;
        this.notify(gl.isContextLost()?'lost':'fallback');
      }
    }

    setLens(value) {
      const gl=this.gl;
      const rs=value<=1 ? value : 1+(value-1)*.30;
      // Absorb a burst of slider input into the next frame. Values are quantized
      // at 1/200 of one Schwarzschild radius to avoid redundant LUT rebuilds.
      const key=Math.round(rs*200)/200;
      if(key===this.lastLens) return;
      const table=buildGeodesics(this.lensWidth,key);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D,this.paths);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,this.lensWidth,ARC_ROWS+1,0,gl.RG,gl.FLOAT,table);
      this.lastLens=key;
    }

    drawTarget(target, program) {
      const gl=this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER,target?target.f:null);
      gl.viewport(0,0,target?target.w:this.canvas.width,target?target.h:this.canvas.height);
      gl.useProgram(program.program);
    }

    bind(slot, tex, uni) {
      const gl=this.gl;
      gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(uni,slot);
    }

    render(state) {
      if(!this.supported) return false;
      const gl=this.gl;
      if(gl.isContextLost()) return false;
      const dpr=Math.min(window.devicePixelRatio||1,2);
      if(!this.targets||this.lastScale!==state.effectiveScale||this.winW!==innerWidth||this.winH!==innerHeight||this.dpr!==dpr) this.resize(state.effectiveScale);
      if(!this.targets) return false;
      this.setLens(state.lensing);
      const [input,a,b,c,d]=this.targets;
      const [U,X,Y]=camera(state);
      const minDim=Math.min(input.w,input.h);
      const frame=[innerWidth/Math.min(innerWidth,innerHeight),innerHeight/Math.min(innerWidth,innerHeight)];
      const scene=this.scene;
      this.drawTarget(input,scene);
      gl.bindVertexArray(this.vao);
      gl.disable(gl.BLEND);
      let u=scene.u;
      gl.uniform2f(u.uResolution,input.w,input.h);
      gl.uniform2fv(u.uFrame,frame);
      gl.uniform3fv(u.uCamU,U);gl.uniform3fv(u.uCamX,X);gl.uniform3fv(u.uCamY,Y);
      gl.uniform1f(u.uFocal,FOCAL);gl.uniform1f(u.uDistance,DISTANCE);
      gl.uniform1f(u.uTime,state.time); gl.uniform1f(u.uFlow,state.flow);
      gl.uniform1f(u.uRs,this.lastLens);gl.uniform1f(u.uArcStep,ARC_STEP);
      gl.uniform1f(u.uRadialMax,RADIAL_MAX);gl.uniform1f(u.uLensWidth,this.lensWidth);
      gl.uniform3fv(u.uPrimary,state.primary);gl.uniform3fv(u.uSecondary,state.secondary);
      gl.uniform3f(u.uAudio,state.bass,state.mid,state.high);
      gl.uniform1f(u.uNebula,state.nebulaDensity);gl.uniform1f(u.uInstrument,state.instrument?1:0);
      gl.uniform1f(u.uCustomBg,state.hasCustomBg?1:0);gl.uniform1f(u.uHasField,this.hasField);
      this.bind(0,this.field,u.uField); this.bind(1,this.noise,u.uTurbulence); this.bind(2,this.paths,u.uPaths);
      gl.drawArrays(gl.TRIANGLES,0,3);

      if(state.particleDensity>.0001) {
        const p=this.particles;
        gl.useProgram(p.program);
        gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
        gl.bindVertexArray(this.orbitalVao);
        u=p.u;
        gl.uniform3fv(u.uCamU,U);gl.uniform3fv(u.uCamX,X);gl.uniform3fv(u.uCamY,Y);
        gl.uniform3fv(u.uPrimary,state.primary);gl.uniform3fv(u.uSecondary,state.secondary);
        gl.uniform2fv(u.uFrame,frame);gl.uniform1f(u.uDistance,DISTANCE);gl.uniform1f(u.uFocal,FOCAL);
        gl.uniform1f(u.uFlow,state.flow);gl.uniform1f(u.uTime,state.time);gl.uniform1f(u.uPixels,minDim);
        gl.uniform1f(u.uTreble,state.high);gl.uniform1f(u.uShadow,Math.max(.141,this.lastLens*.336));
        gl.drawArraysInstanced(gl.TRIANGLES,0,6,Math.floor(this.maxParticles*state.particleDensity/1.5));
        gl.disable(gl.BLEND);gl.bindVertexArray(this.vao);
      }

      if(state.bloomStrength>0) {
        u=this.bloom.u;
        this.drawTarget(a,this.bloom); this.bind(0,input.t,u.uInput);
        gl.uniform2f(u.uAxis, .86/a.w,.36/a.h);gl.uniform1f(u.uKnee,this.hdr?.30:.22);
        gl.drawArrays(gl.TRIANGLES,0,3);
        this.drawTarget(b,this.bloom); this.bind(0,a.t,u.uInput);
        gl.uniform2f(u.uAxis, .0,1.03/b.h);gl.uniform1f(u.uKnee,0);
        gl.drawArrays(gl.TRIANGLES,0,3);
        this.drawTarget(c,this.bloom); this.bind(0,b.t,u.uInput);
        gl.uniform2f(u.uAxis,1.30/c.w,.0);
        gl.drawArrays(gl.TRIANGLES,0,3);
        this.drawTarget(d,this.bloom); this.bind(0,c.t,u.uInput);
        gl.uniform2f(u.uAxis,.0,1.14/d.h);
        gl.drawArrays(gl.TRIANGLES,0,3);
      }

      this.drawTarget(null,this.finish); u=this.finish.u;
      this.bind(0,input.t,u.uScene);this.bind(1,b.t,u.uTight);this.bind(2,d.t,u.uSoft);
      gl.uniform2fv(u.uFrame,frame);
      gl.uniform1f(u.uStrength,state.bloomStrength);
      gl.uniform1f(u.uFilm,Math.floor(state.time*11)%47);
      const p=state.impact;
      gl.uniform4f(u.uImpact,p.x,1-p.y,(state.time-p.t)*1.29,Math.max(0,1-(state.time-p.t)*1.03));
      gl.drawArrays(gl.TRIANGLES,0,3);
      return true;
    }
  }
  window.ChronolithRenderer=ChronolithRenderer;
})();
