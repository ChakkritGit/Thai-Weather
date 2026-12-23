#version 300 es
precision highp float;
// Clay models under one warm light: the weather pictures and the app icon's columns, ray-marched. Drawn by render.mjs.
uniform vec2 uRes, uShift;
uniform float uZoom; // 1 fills the picture, less stands further back
uniform int uDark, uSun, uMoon, uCloud, uBack, uDrops, uBolt, uFog, uIcon, uSnow;
uniform vec3 uCloudAt, uBackAt, uSunAt; // xy, scale
uniform float uSunR;
out vec4 o;

const float INF = 1e3;
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sphere(vec3 p, float r) { return length(p) - r; }
float capsule(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)) - r; }
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float cloud(vec3 p) {
  float d = sphere(p - vec3(-.02, .17, 0.), .43);
  d = smin(d, sphere(p - vec3(-.47, -.08, .04), .29), .09);
  d = smin(d, sphere(p - vec3(.43, .02, .03), .34), .1);
  d = smin(d, capsule(p, vec3(-.5, -.17, .05), vec3(.53, -.17, .05), .2), .12);
  return d;
}
float drop(vec3 p, float s) {
  p /= s; p.xy *= rot(-.32);
  float t = clamp((p.y + .16) / .5, 0., 1.);
  float d = length(vec3(p.x, p.y - clamp(p.y, -.12, .3), p.z)) - mix(.15, .025, smoothstep(0., 1., t));
  return d * s * .75;
}
float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
float bolt(vec3 p) {
  vec2 v[7]; v[0] = vec2(.1, .5); v[1] = vec2(-.24, -.03); v[2] = vec2(-.02, -.03); v[3] = vec2(-.13, -.5); v[4] = vec2(.27, .1); v[5] = vec2(.04, .1); v[6] = vec2(.2, .5);
  float d = dot(p.xy - v[0], p.xy - v[0]), s = 1.;
  for (int i = 0, j = 6; i < 7; j = i, i++) {
    vec2 e = v[j] - v[i], w = p.xy - v[i], b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  float f = s * sqrt(d);
  vec2 q = vec2(f + .05, abs(p.z) - .09);
  return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - .05;
}

// the app icon: a 3 x 3 field of columns, one lit
float H(int i) { float h[9]; h[0] = .95; h[1] = .7; h[2] = .46; h[3] = .62; h[4] = 1.3; h[5] = .3; h[6] = .34; h[7] = .42; h[8] = .18; return h[i]; }
const int LIT = 4;

// material: 1 cloud, 2 far cloud, 3 sun, 4 moon, 5 water, 6 bolt, 7 fog, 8 column, 9 lit column, 10 ground, 11 snow
vec2 near(vec2 a, float d, float m) { return d < a.x ? vec2(d, m) : a; }
vec2 map(vec3 p) {
  vec2 r = vec2(INF, 0.);
  if (uIcon == 1) {
    r = near(r, p.y, 10.);
    for (int i = 0; i < 9; i++) {
      vec3 c = vec3(float(i % 3) - 1., 0., float(i / 3) - 1.) * .72;
      float h = H(i);
      r = near(r, box(p - c - vec3(0., h * .5 - .1, 0.), vec3(.29, h * .5 + .1, .29), .085), i == LIT ? 9. : 8.);
    }
    return r;
  }
  if (uSun == 1) {
    vec3 q = p - vec3(uSunAt.xy, -.35);
    r = near(r, sphere(q, uSunR), 3.);
    float a = atan(q.y, q.x), n = 6.2831853 / 8.;
    a = mod(a + n * .5, n) - n * .5;
    vec3 w = vec3(length(q.xy) * cos(a), length(q.xy) * sin(a), q.z);
    r = near(r, capsule(w, vec3(uSunR * 1.42, 0., 0.), vec3(uSunR * 1.78, 0., 0.), uSunR * .135), 3.);
  }
  if (uMoon == 1) {
    vec3 q = p - vec3(uSunAt.xy, -.3);
    float d = sphere(q, uSunR * 1.35);
    d = smax(d, -(length(q.xy - vec2(.5, .34) * uSunR * 1.35) - uSunR * 1.08), .06);
    r = near(r, d, 4.);
  }
  if (uBack == 1) r = near(r, cloud((p - vec3(uBackAt.xy, -.55)) / uBackAt.z) * uBackAt.z, 2.);
  if (uCloud == 1) r = near(r, cloud((p - vec3(uCloudAt.xy, 0.)) / uCloudAt.z) * uCloudAt.z, 1.);
  if (uDrops > 0) {
    float w = uDrops > 3 ? .3 : .36, s = uDrops > 3 ? 1.05 : .95;
    for (int i = 0; i < uDrops; i++) {
      float x = (float(i) - float(uDrops - 1) * .5) * w - .1;
      if (uBolt == 1) x = i == 0 ? -.52 : .4;
      r = near(r, drop(p - vec3(x, -.62 - .1 * float((i + uDrops) % 2), .05), s), 5.);
    }
  }
  if (uBolt == 1) r = near(r, bolt((p - vec3(-.05, -.5, .3)) / .82) * .82, 6.);
  if (uFog == 1) {
    r = near(r, capsule(p, vec3(-.5, .42, 0.), vec3(.34, .42, 0.), .13), 7.);
    r = near(r, capsule(p, vec3(-.62, .02, .1), vec3(.62, .02, .1), .14), 7.);
    r = near(r, capsule(p, vec3(-.3, -.4, 0.), vec3(.52, -.4, 0.), .13), 7.);
  }
  return r;
}
vec3 normal(vec3 p) { vec2 e = vec2(.0012, -.0012); return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x); }
float shadow(vec3 p, vec3 l, float k) { float r = 1., t = .02; for (int i = 0; i < 48; i++) { float h = map(p + l * t).x; r = min(r, k * h / t); t += clamp(h, .012, .12); if (r < .002 || t > 4.) break; } return clamp(r, 0., 1.); }
float ao(vec3 p, vec3 n) { float a = 0., w = 1.; for (int i = 1; i < 7; i++) { float d = .05 * float(i); a += (d - map(p + n * d).x) * w; w *= .72; } return clamp(1. - 1.5 * a, 0., 1.); }

vec3 albedo(float m, vec3 n) {
  if (m < 1.5) return vec3(1., .985, .965);
  if (m < 2.5) return vec3(.70, .69, .70);
  if (m < 3.5) return vec3(1., .56, .13);
  if (m < 4.5) return vec3(1., .86, .55);
  if (m < 5.5) return vec3(.16, .53, .93);
  if (m < 6.5) return vec3(1., .62, .1);
  if (m < 7.5) return vec3(.86, .82, .775);
  if (m < 8.5) return uDark == 1 ? vec3(.34, .31, .285) : vec3(.95, .915, .87);
  if (m < 9.5) return vec3(1., .47, .16);
  return uDark == 1 ? vec3(.115, .1, .09) : vec3(.70, .625, .55);
}

vec4 shade(vec2 uv) {
  vec3 ro, rd;
  if (uIcon == 1) {
    vec3 dir = normalize(vec3(-.78, -.86, -.95));
    vec3 right = normalize(cross(dir, vec3(0., 1., 0.))), up = cross(right, dir);
    vec3 c = vec3(0., .3, 0.);
    ro = c - dir * 6. + (right * uv.x + up * uv.y) * 1.52; rd = dir;
  } else { ro = vec3(uv * 1.02 + vec2(0., -.02), 4.); rd = normalize(vec3(0., -.0, -1.)); }
  float t = 0.; vec2 h = vec2(0.);
  bool hit = false;
  for (int i = 0; i < 160; i++) { h = map(ro + rd * t); if (h.x < .0008) { hit = true; break; } t += h.x * .8; if (t > 14.) break; }
  if (!hit) return vec4(0.);
  vec3 p = ro + rd * t, n = normal(p), v = -rd;
  vec3 l = uIcon == 1 ? normalize(vec3(-.75, .95, .3)) : normalize(vec3(-.55, .8, .75));
  float m = h.y, sh = shadow(p + n * .004, l, uIcon == 1 ? 9. : 7.), a = ao(p, n);
  vec3 c = albedo(m, n);
  float d = max(dot(n, l), 0.), sky = .5 + .5 * n.y, wrap = max((dot(n, l) + .45) / 1.45, 0.);
  vec3 key = vec3(1.2, 1.13, 1.04), fill = vec3(.86, .9, 1.), bounce = vec3(.72, .62, .56);
  if (uIcon == 1) { key = vec3(1.18, 1.08, .96); fill = vec3(.70, .72, .80); bounce = vec3(.62, .45, .33); }
  vec3 col = c * (key * mix(wrap * .55, d, .55) * mix(.42, 1., sh) + (fill * sky + bounce * (1. - sky)) * (uIcon == 1 ? .5 : .62) * mix(.55, 1., a));
  vec3 hv = normalize(l + v);
  float gloss = m > 4.5 && m < 6.5 ? 60. : m == 3. || m == 4. || m == 9. ? 28. : 14.;
  float ks = m > 4.5 && m < 6.5 ? .55 : m == 3. || m == 9. ? .22 : .1;
  col += key * pow(max(dot(n, hv), 0.), gloss) * ks * sh;
  float fr = pow(1. - max(dot(n, v), 0.), 3.);
  col += fr * vec3(1., .94, .86) * .16 * a;
  if (m == 3.) col = mix(col, vec3(1., .66, .2), .3) + vec3(.1, .03, 0.);
  if (m == 6.) col += vec3(.16, .07, 0.);
  if (uIcon == 1) {
    // the lit column is a lamp: it glows, and warms its neighbours and the ground
    vec3 lamp = vec3(float(LIT % 3) - 1., 0., float(LIT / 3) - 1.) * .72 + vec3(0., .8, 0.);
    if (m == 9.) col = mix(col, vec3(1.1, .42, .12), .3) + vec3(.34, .15, .04) * smoothstep(.1, 1.3, p.y) + vec3(.25, .22, .1) * smoothstep(.6, 1., n.y);
    else { vec3 q = lamp - p; q.y = p.y < 1.15 ? 0. : q.y; float r2 = dot(q, q); col += c * vec3(1.5, .44, .1) * (uDark == 1 ? 3.2 : 1.) * max(dot(n, normalize(q + 1e-4)), 0.) * .19 / (r2 + .06) * smoothstep(1.5, .2, p.y * .8) * a; }
    
  }
  return vec4(col, 1.);
}
vec3 tone(vec3 c) { c = max(c, 0.); c = c / (1. + max(max(c.r, max(c.g, c.b)) - .86, 0.) * .9); return pow(c, vec3(.94)); }
void main() {
  vec4 s = vec4(0.);
  const int N = 4;
  for (int i = 0; i < N; i++) for (int j = 0; j < N; j++) {
    vec2 f = gl_FragCoord.xy + (vec2(i, j) + .5) / float(N) - .5;
    vec4 c = shade((f * 2. - uRes) / uRes.y / uZoom - uShift);
    s += vec4(tone(c.rgb) * c.a, c.a);
  }
  s /= float(N * N);
  o = s; // premultiplied
}
