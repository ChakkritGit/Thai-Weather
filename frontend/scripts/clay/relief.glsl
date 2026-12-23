#version 300 es
precision highp float;
// Thailand, or one province of it, as a clay model under scene.glsl's light. Drawn by relief.mjs.
// Lengths are half picture widths, measured from uCentre; uUnits turns them into zoom-0 world units.
uniform sampler2D uHeights, uMask; // metres; land (r, thinner on a border) and the lit province (g)
uniform vec2 uRes, uTile, uCentre, uAt, uSrc0, uSrcSize, uMask0, uMaskSize;
uniform float uUnits, uLow, uRange, uRelief, uPlinth, uLift, uTurn;
uniform int uLook; // 0 light page, 1 dark page (both transparent), 2 share card (opaque)
out vec4 o;

// B-spline in four taps: a small province shows few height cells, and straight interpolation leaves facets
float metres(vec2 p) {
  vec2 n = vec2(textureSize(uHeights, 0)), q = (uCentre + p * uUnits - uSrc0) / uSrcSize * n - .5, f = fract(q), i = q - f;
  vec2 a = (1. - f) * (1. - f) * (1. - f) / 6., b = (4. - 6. * f * f + 3. * f * f * f) / 6., d = f * f * f / 6., c = 1. - a - b - d;
  vec2 g = a + b, h = c + d, u = (i - .5 + b / g) / n, v = (i + 1.5 + d / h) / n;
  return mix(mix(texture(uHeights, vec2(v.x, v.y)).r, texture(uHeights, vec2(u.x, v.y)).r, g.x), mix(texture(uHeights, vec2(v.x, u.y)).r, texture(uHeights, vec2(u.x, u.y)).r, g.x), g.y);
}
vec2 mask(vec2 p) { return texture(uMask, (uCentre + p * uUnits - uMask0) / uMaskSize).rg; }
float H(vec2 p) {
  vec2 m = mask(p);
  float land = smoothstep(.3, .55, m.r);
  if (land <= 0.) return -.02;
  float rise = clamp((metres(p) - uLow) / uRange, 0., 1.3) * uRelief;
  return mix(-.02, uPlinth + rise + uLift * smoothstep(.35, .65, m.g) - .006 * (1. - smoothstep(.72, .98, m.r)), land);
}
vec3 N(vec2 p, float e) { return normalize(vec3(H(p - vec2(e, 0.)) - H(p + vec2(e, 0.)), 2. * e, H(p - vec2(0., e)) - H(p + vec2(0., e)))); }
const vec3 L = normalize(vec3(-.62, .66, -.42));
float ceil_() { return uPlinth + uRelief * 1.3 + uLift; }
float shade(vec3 p) {
  float r = 1., t = .008, top = ceil_();
  for (int i = 0; i < 70; i++) { vec3 q = p + L * t; if (q.y > top) break; r = min(r, .5 + 9. * (q.y - max(H(q.xz), 0.)) / t); if (r < 0.) break; t += .006; }
  return smoothstep(0., 1., clamp(r, 0., 1.));
}
float open(vec3 p) { float a = 0.; for (int i = 0; i < 12; i++) { float w = float(i) * 2.399963, r = .008 + .01 * float(i); a += clamp((max(H(p.xz + vec2(cos(w), sin(w)) * r), 0.) - p.y) / r, 0., 1.); } return 1. - a / 12.; }

vec4 ray(vec2 uv) {
  vec3 dir = normalize(vec3(0., -.92, -.62)), right = vec3(1., 0., 0.), up = cross(right, dir);
  vec2 s0 = uv - uAt;
  vec3 ro = -dir * 4. + right * s0.x + up * s0.y;
  float ca = cos(uTurn), sa = sin(uTurn); mat2 R = mat2(ca, sa, -sa, ca);
  ro.xz = R * ro.xz; dir.xz = R * dir.xz;
  float t = (ceil_() - ro.y) / dir.y, end = -ro.y / dir.y, dt = (end - t) / 220.;
  bool hit = false;
  for (int i = 0; i < 220; i++) { vec3 p = ro + dir * t; if (p.y < H(p.xz)) { hit = true; break; } t += dt; }
  vec3 ground = vec3(19., 17., 15.) / 255.; // #13110f, the cards' own ground
  float fade = uLook == 2 ? 1. - smoothstep(.55, .98, length(uv)) : 1.;
  if (!hit) {
    vec3 p = ro + dir * end;
    float s = 1. - shade(p) * mix(.55, 1., open(p));
    if (uLook == 2) return vec4(ground * (1. - .55 * s * fade), 1.);
    return vec4(uLook == 1 ? vec3(0.) : vec3(.16, .1, .05) * s * .4, s * (uLook == 1 ? .7 : .4));
  }
  float a = t - dt, b = t;
  for (int i = 0; i < 9; i++) { float m = (a + b) * .5; vec3 p = ro + dir * m; if (p.y < H(p.xz)) b = m; else a = m; }
  vec3 p = ro + dir * b;
  vec2 m = mask(p.xz);
  bool lit = m.g > .4;
  vec3 n = N(p.xz, .0032);
  bool side = n.y < .3;
  float k = clamp((metres(p.xz) - uLow) / uRange, 0., 1.);
  vec3 c = lit ? mix(vec3(.95, .36, .08), vec3(1., .54, .2), k) : uLook == 0 ? mix(vec3(.93, .885, .83), vec3(1., .975, .945), sqrt(k)) : uLook == 1 ? mix(vec3(.33, .3, .27), vec3(.52, .47, .415), sqrt(k)) : mix(vec3(.17, .155, .14), vec3(.27, .245, .22), sqrt(k));
  if (side) c *= lit ? .82 : .86;
  c *= mix(.78, 1., smoothstep(.7, .97, m.r));
  float d = max(dot(n, L), 0.), s = shade(p + n * .006), v = open(p + n * .003);
  vec3 col = c * (vec3(1., .93, .84) * d * mix(.12, 1., s) + vec3(.36, .37, .41) * (.4 + .6 * n.y) * v + vec3(.17, .11, .07) * (1. - n.y));
  if (lit) col += c * vec3(.1, .05, .02);
  col = min(col, 1.);
  return uLook == 2 ? vec4(mix(ground, col, lit ? 1. : fade), 1.) : vec4(col, 1.);
}
void main() {
  vec4 s = vec4(0.);
  for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) s += ray(((gl_FragCoord.xy + (vec2(i, j) + .5) * .5 - .5) * 2. - uRes) / uRes.x);
  o = s / 4.;
}
