// Effects on live video, drawn on the graphics card: the desk's filters and framing (video.js), and hetu.effects in a sealed card, whose page gets this file
// whole (src/custom/extras.js), so it imports nothing. An effect is a line or more of GLSL that answers a colour for the point `v`, with:
//   c the picture's colour here · k the amount, 0 to 1 · px one pixel's size · size the picture in pixels
//   at(p) the picture elsewhere · last(p) what this effect gave out one frame ago · luma(c) how light a colour is
const VERTEX = 'attribute vec2 p; varying vec2 v; void main() { v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
const fragment = (glsl) => `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v; uniform sampler2D now, before; uniform vec2 px, size, off, across, up; uniform vec3 tone; uniform float k, ring;
vec3 at(vec2 p) { return texture2D(now, p).rgb; }
vec3 last(vec2 p) { return texture2D(before, p).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 look(vec3 c) {
#line 1
${glsl}
}
void main() { gl_FragColor = vec4(clamp(look(at(v)), 0.0, 1.0), 1.0); }`;

/**
 * Runs effects on the graphics card. All of the desk's own filter cards share one canvas, since browsers allow only a few. Throws when
 * there's no WebGL. texture(source): a picture from a <video> or a <canvas>. pass(target, input, glsl, amount): one effect, into a
 * target from target(). show({ tex, w, h }, context): draw a picture onto a card's own canvas.
 */
export function makeGpu(canvas = document.createElement('canvas')) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error('no WebGL');
  const programs = new Map();
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const vertex = shader(gl.VERTEX_SHADER, VERTEX);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  function program(glsl) {
    if (!programs.has(glsl)) {
      const p = gl.createProgram();
      gl.attachShader(p, vertex);
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fragment(glsl)));
      gl.bindAttribLocation(p, 0, 'p');
      gl.linkProgram(p);
      programs.set(glsl, {
        p,
        at: Object.fromEntries(
          ['now', 'before', 'px', 'size', 'k', 'off', 'across', 'up', 'tone', 'ring'].map((n) => [
            n,
            gl.getUniformLocation(p, n),
          ]),
        ),
      });
    }
    return programs.get(glsl);
  }
  function blank() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  function draw(glsl, input, before, amount, w, h, frame, plan) {
    const { p, at } = program(glsl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, before);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.uniform1i(at.now, 0);
    gl.uniform1i(at.before, 1);
    gl.uniform2f(at.px, 1 / w, 1 / h);
    gl.uniform2f(at.size, w, h);
    gl.uniform1f(at.k, amount);
    if (plan) {
      gl.uniform2f(at.off, ...plan.off);
      gl.uniform2f(at.across, ...plan.across);
      gl.uniform2f(at.up, ...plan.up);
      gl.uniform3f(at.tone, ...plan.tone);
      gl.uniform1f(at.ring, plan.round ? 1 : 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const side = (w, h) => {
    const tex = blank();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, frame };
  };
  const drop = (t) => {
    for (const s of t?.sides || []) {
      gl.deleteTexture(s.tex);
      gl.deleteFramebuffer(s.frame);
    }
  };
  return {
    canvas,
    lost: () => gl.isContextLost(),
    /** The video's picture now, in a texture kept from frame to frame. */
    texture(video, have) {
      const tex = have || blank();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      return tex;
    },
    /** Somewhere for a filter to draw: two sides, so it can look at its last frame while drawing the next. */
    target(w, h, have) {
      if (have?.w === w && have.h === h) return have;
      drop(have);
      return { w, h, sides: [side(w, h), side(w, h)] };
    },
    pass(target, input, glsl, amount) {
      const [old, now] = target.sides;
      draw(glsl, input, old.tex, amount, target.w, target.h, now.frame);
      target.sides = [now, old];
      return now.tex;
    },
    /** A webcam's picture as its card frames it (glsl and plan: framing.js), into a target of that size. */
    framed(target, input, glsl, plan) {
      draw(glsl, input, input, 0, target.w, target.h, target.sides[0].frame, plan);
      return target.sides[0].tex;
    },
    show({ tex, w, h }, ctx) {
      // Setting a canvas's size, even to what it is, clears it.
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      draw('return c;', tex, tex, 0, w, h, null);
      if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
        ctx.canvas.width = w;
        ctx.canvas.height = h;
      }
      ctx.drawImage(canvas, 0, 0);
    },
    drop,
    dropTexture: (t) => gl.deleteTexture(t),
  };
}

const UPRIGHT = 'return at(vec2(v.x, 1.0 - v.y));'; // a picture as it comes stands on its head here, and only a canvas can be turned on its way in

/** hetu.effects(canvas): effects on the pictures that come into a sealed card, drawn on that canvas. draw(picture, glsl, amount): the next one. */
export function makeEffects(canvas) {
  const context = canvas.getContext('2d', { alpha: false });
  let gpu = null,
    tex = null,
    turned = null,
    target = null;
  return {
    draw(picture, glsl, amount = 0) {
      const { width: w, height: h } = picture;
      if (gpu?.lost()) gpu = tex = turned = target = null;
      gpu ||= makeGpu();
      tex = gpu.texture(picture, tex);
      turned = gpu.target(w, h, turned);
      target = gpu.target(w, h, target);
      const upright = picture instanceof ImageBitmap ? gpu.pass(turned, tex, UPRIGHT, 0) : tex;
      gpu.show({ tex: gpu.pass(target, upright, glsl, amount), w, h }, context);
    },
  };
}
