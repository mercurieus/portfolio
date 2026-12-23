// The native terminal remains the only source of input, layout and accessibility.
const panel = document.querySelector("#console");
const screen = document.querySelector("#console-scroll");
const svgDisplacement = document.querySelector("#crt-displacement");

function updateDisplacement() {
  const scale = Math.min(16, Math.max(7, screen.clientWidth * 0.015));
  svgDisplacement.setAttribute("scale", scale.toFixed(1));
  return scale;
}


const vertexSource = `
  attribute vec2 position;
  varying vec2 uv;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
    uv = position * vec2(0.5, -0.5) + 0.5;
  }
`;

const fragmentSource = `
  precision highp float;
  varying vec2 uv;
  uniform sampler2D terminal;
  uniform vec2 displacement;
  void main() {
    vec2 center = 2.0 * uv - 1.0;
    float radiusSquared = dot(center, center) * 0.5;
    gl_FragColor = texture2D(terminal, uv + displacement * center * radiusSquared);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const message = gl.getShaderInfoLog(shader);
  gl.deleteShader(shader);
  throw new Error(message);
}

function prepareRenderer(gl) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  return {
    displacement: gl.getUniformLocation(program, "displacement"),
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

function resolveRenderer(name) {
  panel.dataset.crtRenderer = name;
  panel.dispatchEvent(new Event("crt-renderer-ready"));
}

function startWebGL() {
  const canvas = document.createElement("canvas");
  if (new URLSearchParams(location.search).get("crt-renderer") === "svg" ||
      typeof canvas.requestPaint !== "function" ||
      typeof canvas.getElementImageDefaultSize !== "function" ||
      typeof canvas.updateElementGeometry !== "function") return;

  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!gl || typeof gl.texElementSubImage2D !== "function") return;
  const renderer = prepareRenderer(gl);
  const geometry = { canvasTransform: new DOMMatrix() };
  const textureLimit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let textureWidth = 0;
  let textureHeight = 0;
  let firstFrame = true;

  function fallback() {
    clearTimeout(startupTimeout);
    resizeObserver.disconnect();
    modeObserver.disconnect();
    canvas.removeEventListener("paint", paint);
    canvas.removeEventListener("wheel", scrollFromWheel);
    screen.removeEventListener("scroll", requestPaint);
    canvas.removeEventListener("webglcontextlost", fallback);
    const focused = screen.contains(document.activeElement) ? document.activeElement : null;
    const scrollTop = screen.scrollTop;
    screen.removeAttribute("drawable");
    screen.style.removeProperty("width");
    screen.style.removeProperty("height");
    canvas.replaceWith(screen);
    screen.scrollTop = scrollTop;
    focused?.focus({ preventScroll: true });
    resolveRenderer("svg");
    renderer.dispose();
  }

  function paint() {
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    if (!cssWidth || !cssHeight) return;
    const size = canvas.getElementImageDefaultSize(screen);
    if (!size?.width || !size?.height) return;
    const width = Math.ceil(size.width);
    const height = Math.ceil(size.height);
    const resized = width !== textureWidth || height !== textureHeight;

    try {
      if (width > textureLimit || height > textureLimit) throw new Error("CRT texture exceeds device limits");
      if (resized) {
        textureWidth = width;
        textureHeight = height;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, screen);
      // Keep the browser's native hit targets aligned with the canvas frame.
      // The small non-linear warp is visual, just like the SVG filter.
      if (firstFrame || resized) canvas.updateElementGeometry(screen, geometry);

      const svgScale = Number(svgDisplacement.getAttribute("scale"));
      const warp = panel.dataset.crt === "on" ? svgScale * 122 / 255 : 0;
      gl.uniform2f(renderer.displacement, warp / cssWidth, warp / cssHeight);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if ((firstFrame || resized) && gl.getError() !== gl.NO_ERROR) throw new Error("CRT texture upload failed");
      if (firstFrame) {
        firstFrame = false;
        clearTimeout(startupTimeout);
        resolveRenderer("webgl");
      }
    } catch {
      fallback();
    }
  }

  function requestPaint() {
    canvas.requestPaint();
  }

  function scrollFromWheel(event) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY) return;
    // Chromium hit-tests the drawable, but does not always route wheel scrolling to it.
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? screen.clientHeight :
      event.deltaMode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(screen).lineHeight) : 1;
    const previous = screen.scrollTop;
    screen.scrollTop += event.deltaY * unit;
    if (screen.scrollTop !== previous) event.preventDefault();
  }

  function resize() {
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    if (!cssWidth || !cssHeight) return;
    // Drawable children otherwise lay out at their intrinsic size inside the canvas.
    screen.style.width = cssWidth + "px";
    screen.style.height = cssHeight + "px";
    updateDisplacement();
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const width = Math.round(cssWidth * ratio);
    const height = Math.round(cssHeight * ratio);
    if (width !== canvas.width) canvas.width = width;
    if (height !== canvas.height) canvas.height = height;
    canvas.requestPaint();
  }

  const resizeObserver = new ResizeObserver(resize);
  const modeObserver = new MutationObserver(requestPaint);
  const startupTimeout = setTimeout(fallback, 1800);
  canvas.className = "console-canvas";
  canvas.setAttribute("content", "drawable");
  canvas.addEventListener("paint", paint);
  canvas.addEventListener("wheel", scrollFromWheel, { passive: false });
  canvas.addEventListener("webglcontextlost", fallback, { once: true });

  // Move existing nodes once; commands and their event handlers are shared by both renderers.
  panel.dataset.crtRenderer = "pending";
  screen.setAttribute("drawable", "");
  screen.before(canvas);
  canvas.append(screen);
  resizeObserver.observe(canvas, { box: "device-pixel-content-box" });
  modeObserver.observe(panel, { attributes: true, attributeFilter: ["data-crt"] });
  screen.addEventListener("scroll", requestPaint, { passive: true });
  resize();
  canvas.requestPaint();
}

panel.dataset.crtRenderer = "svg";
window.addEventListener("resize", updateDisplacement);
updateDisplacement();
try {
  startWebGL();
} catch {
  resolveRenderer("svg");
}
