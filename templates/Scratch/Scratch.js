// https://studio-ui.teads.tv/studio/6753877077408238/editor/code/js

const hoverConfig = {
  screen: Screen1,

  autoRevealAt: false, // Percentage (10-100) of canvas area that must be revealed to trigger autoReveal, false if auto reveal not needed

  ui: {
    container: CanvasBox, // Studio HTML element
    brushImage: BrushImage, // Studio image element
    frontElement: FrontElement, // Image that gets "scratched off"
    backElement: BackElement, // Image revealed underneath
    instructionsElement: Instructions, // Optional "scratch here" element (hides while scratching), false if unused
    pointerElement: Pointer, // Custom cursor image that scratches the front image
  },

  effects: {
    container: Effects, // Studio group containing effect icons, false to disable effects
    duration: 1000, // Animation duration for each effect icon in milliseconds, 
    timeToSpawn: 300, // Delay between spawning new effect icons (in ms), lower = more icons
    maxSpawnDistance: 250, // Distance traveled by effect icons from the scratch point (in pixels)
    animation: "scatterFromCenter", // "scatter" or "scatterFromCenter"
    rotate: 90, // Degrees each icon rotates during animation (0 for no rotation)
  },

  preview: {
    duration: 2000, // Preview animation duration in milliseconds, 0 to deactivate preview
    delay: 2000, // Milliseconds of inactivity before preview starts
    animation: "random-curve", // "swipeRight", "swipeLeft", "curveUpLeft", "curveDownLeft", "curveUpRight", "curveDownRight", "random-curve"
    easing: "easeInOut", // Movement feel: "linear", "easeIn", "easeOut", "easeInOut", "easeInOut2", "easeInOut3",
  },
};

hoverConfig.screen.onshow.addObserver(function () {
  if (isVertical(hoverConfig.ui.container.htmlElement)) return displayErrorMessage();

  initHover(hoverConfig);
  hoverConfig.screen.onshow.removeObserver(arguments.callee);
});

async function initHover(config) {
  const { autoRevealAt, ui, effects, preview } = config;
  const { container, brushImage, frontElement, backElement, instructionsElement, pointerElement } = ui;
  let raf;

  const canvas = createCanvas(container);
  const ctx = canvas.getContext('2d');
  const canvasSize = getSize(canvas);

  const effectsCanvas = createCanvas(container);
  effectsCanvas.style.pointerEvents = "none";
  const effectsCtx = effectsCanvas.getContext('2d');

  const events = getEventsType();
  const getUserCoords = getPageXY({ element: container, events, scaleCoords: getScaledCoords() });
  const getPercent = getHoverPercent();
  const trackHover = getHoverTracking();

  if (instructionsElement)
    toggleInstructions({ container, canvas, events, instructionsElement, hintDelay: 0 });

  const effectElements = effects.container ? effects.container.eos.map(eos => eos.element) : [];
  const [brush, front, ...effectsImages] = await loadImages([brushImage, frontElement, ...effectElements]);

  frontElement.hide();
  
  const pointerPos = getCenterPos(pointerElement.htmlElement);
  const pointerSize = getSize(pointerElement.htmlElement);
  const previewPathGen = preview.duration
    ? new PathGenerator({
      ...preview,
      points: getPoints({ canvasSize, startingCoords: pointerPos, elementSize: pointerSize, ...preview }),
    })
    : null;

  let getCoords = previewPathGen ? previewPathGen.getPathCoords : () => false;

  const stopScratch = () => { if (getCoords === getUserCoords) getCoords = () => false; };
  canvas.addEventListener(events.start, () => { previewPathGen?.stop(); getCoords = getUserCoords; });
  canvas.addEventListener(events.up, stopScratch);
  canvas.addEventListener(events.cancel, stopScratch);

  const spawnSmoke = createSmokeSpawner({ ctx, brush, previewPathGen });
  const spawnEffect = effectsImages.length
    ? createEffectSpawner({ effects, effectsImages, effectsCtx, canvasSize })
    : null;

  function onScratchEnd(percent) {
    if (autoRevealAt && percent >= autoRevealAt) {
      pointerElement.hide();
      if (instructionsElement)
        instructionsElement.hide();
      container.hide();
    }
  }
  container.onhideAnimationEnd.addObserver(() => {
    bnt.cancelAnimFrame(raf);
    if (backElement instanceof bnt.Video) backElement.play();
  });

  function loop() {
    raf = bnt.requestAnimFrame(loop);

    drawFrontImage({ ctx, image: front, canvasSize });
    effectsCtx.clearRect(0, 0, canvasSize.width, canvasSize.height);

    const coords = getCoords();
    const userIsInteracting = getCoords === getUserCoords;

    if (coordsExist(coords)) {
      spawnSmoke(coords, userIsInteracting);
      movePointerElement(pointerElement, coords, pointerSize);
      spawnEffect?.(coords);
    }

    if (!userIsInteracting) return;    

    const percent = getPercent(canvas, coords);
    if (!percent) return;

    trackHover(percent);
    onScratchEnd(percent);
  }

  loop();
}

function coordsExist(coords) {
  return coords?.x != null && coords?.y != null;
}

function createSmokeSpawner({ ctx, brush, previewPathGen }) {
  const smokeSize = getSize(brush);

  return (coords, userIsInteracting) => {
    const spawnProgress = previewPathGen?.getProgress() || 0;
    const spawnPoint = previewPathGen?.getCurrentPoint();
    const getAlpha = () => (userIsInteracting || previewPathGen?.getProgress() >= spawnProgress ? 1 : 0);
    const isFinished = () => !userIsInteracting && previewPathGen?.getCurrentPoint() !== spawnPoint;

    new Smoke({
      alphaDuration: 0,
      smokeSize,
      img: brush,
      ctx,
      getCoords: () => coords,
      getAlpha,
      isFinished,
    }).update();
  };
}


function createEffectSpawner({ effects, effectsImages, effectsCtx, canvasSize }) {
  const effectsSizes = effectsImages.map(getSize);
  let lastSpawnTime = 0;

  return (coords) => {
    const now = Date.now();
    if (now - lastSpawnTime <= effects.timeToSpawn) return;
    lastSpawnTime = now;

    const index = Math.floor(Math.random() * effectsImages.length);
    const effectPathGen = new PathGenerator({
      duration: effects.duration,
      points: getPoints({ canvasSize, startingCoords: coords, elementSize: effectsSizes[index], ...effects }),
    });

    new Smoke({
      img: effectsImages[index],
      smokeSize: effectsSizes[index],
      alphaDuration: effects.duration,
      ctx: effectsCtx,
      rotate: effects.rotate,
      getCoords: effectPathGen.getPathCoords,
    }).update();
  };
}

function drawFrontImage(config) {
  const { ctx, image, canvasSize } = config;
  ctx.clearRect(0, 0, canvasSize.width, canvasSize.height);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(image, 0, 0, canvasSize.width, canvasSize.height);
  ctx.globalCompositeOperation = "destination-out";
}

function movePointerElement(el, coords, pointerSize) {
  const posX = coords.x - pointerSize.width / 2;
  const posY = coords.y - pointerSize.height / 2;

  el.htmlElement.style.left = bnt.px(posX);
  el.htmlElement.style.top = bnt.px(posY);
}

function toggleInstructions(config) {
  const { container, canvas, events, instructionsElement, hintDelay } = config;
  let instTimeout;

  canvas.addEventListener(events.start, () => {
    clearTimeout(instTimeout);
    instructionsElement.hide();
  });
  const showInstructions = () => { instTimeout = setTimeout(instructionsElement.show, hintDelay) };
  canvas.addEventListener(events.up, showInstructions);
  canvas.addEventListener(events.cancel, showInstructions);

  container.onhideAnimationStart.addObserver(() => {
    canvas.removeEventListener(events.up, showInstructions);
    canvas.removeEventListener(events.cancel, showInstructions);
    clearTimeout(instTimeout);
  });
}

function getPageXY(config) {
  const { element, events, scaleCoords } = config;
  const offsetLeft = element.htmlElement.offsetLeft;
  const offsetTop = element.htmlElement.offsetTop;
  let coords = {};

  const updateCoords = (e) => {
    e.preventDefault();
    const { x, y } = scaleCoords(e);
    coords = { x: x - offsetLeft, y: y - offsetTop };
  };

  element.htmlElement.addEventListener(events.start, updateCoords, { passive: false });
  element.htmlElement.addEventListener(events.move, updateCoords, { passive: false });

  element.htmlElement.addEventListener(events.up, () => coords = { x: null, y: null });
  element.htmlElement.addEventListener(events.cancel, () => coords = { x: null, y: null });

  return () => coords;
}

function getHoverPercent() {
  const gridCols = 3;
  const gridRows = 3;
  const tracking = new Map();
  const totalCells = gridCols * gridRows;

  return (canvas, coords) => {
    if (!coordsExist(coords)) return null;

    const x = Math.floor(coords.x / (canvas.offsetWidth / gridCols));
    const y = Math.floor(coords.y / (canvas.offsetHeight / gridRows));
    const key = '' + x + y;

    if (tracking.has(key)) return null;
    tracking.set(key, true);

    const values = tracking.size;
    const percent = values / totalCells;
    return Math.floor(percent * 10) * 10;
  };
}

function getHoverTracking() {
  let lastPercent = null;

  return (percent) => {
    if (!percent || percent === lastPercent) return;
    lastPercent = percent;

    trackEvent('#seen: ' + percent + '%', false, true);
  };
}

function createCanvas(element) {
  const parent = element.htmlElement.querySelector('.animation > div');

  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.position = "absolute";
  canvas.style.zIndex = parent.children.length + 1;

  canvas.width = element.htmlElement.offsetWidth;
  canvas.height = element.htmlElement.offsetHeight;

  parent.appendChild(canvas);
  return canvas;
}

function isVertical(canvas) {
  const screenIsVertical = creative.canvases[0].getAspectRatio() < 0.8;
  const canvasIsVertical = (canvas.offsetWidth / canvas.offsetHeight) < 0.8;

  return screenIsVertical && canvasIsVertical;
}

function loadImages(studioImages) {
  const imgElements = studioImages.map(img => img.htmlElement.querySelector("img"));

  const loadImage = async (img) => {
    return new Promise((resolve, reject) => {
      if (img.complete) resolve(img);
      else img.onload = () => resolve(img);
      img.onerror = reject;
    });
  };
  return Promise.all(imgElements.map(loadImage));
}

function getSize(element) {
  return { width: element.offsetWidth, height: element.offsetHeight };
}

function getCenterPos(element) {
  const { width, height } = getSize(element);
  return { x: element.offsetLeft + width / 2, y: element.offsetTop + height / 2 };
}


function getPoints(config) {
  const { animation, startingCoords, canvasSize, elementSize, maxSpawnDistance } = config;
  const { width: canvasWidth, height: canvasHeight } = canvasSize;
  const { width: elementWidth, height: elementHeight } = elementSize;

  const thirdWidth = canvasWidth / 3;
  const thirdHeight = canvasHeight / 3;
  const halfWidth = canvasWidth / 2;

  const halfElemWidth = elementWidth/2;
  const halfElemHeight = elementHeight/2;

  const clampToCanvas = (coords) => {
    const xLimit = canvasWidth - halfElemWidth;
    const yLimit = canvasHeight - halfElemHeight;
    return {
      x: clamp(coords.x, halfElemWidth, xLimit),
      y: clamp(coords.y, halfElemHeight, yLimit),
    };
  };

  const randomSign = () => (Math.random() < 0.5 ? -1 : 1);
  const randomOffset = () => Math.floor(Math.random() * maxSpawnDistance);

  const randomCoords = () => ({
    x: startingCoords.x + randomOffset() * randomSign(),
    y: startingCoords.y + Math.max(randomOffset(), maxSpawnDistance / 2) * randomSign(),
  });

  const makePath = (start, end, backAndForth = false) => ({
    start: clampToCanvas(start),
    end: clampToCanvas(end),
    backAndForth,
  });

  const { x, y } = startingCoords;

  const points = new Map([
    ['curveDownRight', () => makePath(startingCoords, { x: x + thirdWidth, y: y + thirdHeight }, true)],
    ['curveUpLeft', () => makePath(startingCoords, { x: x - thirdWidth, y: y - thirdHeight }, true)],
    ['curveDownLeft', () => makePath(startingCoords, { x: x - thirdWidth, y: y + thirdHeight }, true)],
    ['curveUpRight', () => makePath(startingCoords, { x: x + thirdWidth, y: y - thirdHeight }, true)],
    ['swipeRight', () => makePath(startingCoords, { x: x + halfWidth, y }, true)],
    ['swipeLeft', () => makePath(startingCoords, { x: x - halfWidth, y }, true)],
    ['scatter', () => makePath(randomCoords(), randomCoords())],
    ['scatterFromCenter', () => makePath(startingCoords, randomCoords())],
  ]);

  if (animation === 'random-curve') return [...points.entries()].filter(([key]) => key.includes('curve')).map(([, fn]) => fn);

  return [points.get(animation)];
}

const getEasing = (easing) => {
  return {
    linear: t => t,
    easeIn: t => t * t,
    easeOut: t => t * (2 - t),
    easeInOut: t => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
    easeInOut2: t => t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1,
    easeInOut3: t => -(Math.cos(Math.PI * t) - 1) / 2,
  }[easing];
};

function PathGenerator(config) {
  const { delay = 0, duration, points, easing = 'easeInOut' } = config;
  let elapsedTime = 0;

  const stopwatch = new bnt.Stopwatch();
  stopwatch.play();

  const easeFn = getEasing(easing) || (t => t);
  const getRandomPoint = () => points[Math.floor(Math.random() * points.length)]();

  let currentPoint = getRandomPoint();

  this.getCurrentPoint = () => currentPoint;

  this.reset = () => {
    stopwatch.stop();
    stopwatch.play();
    currentPoint = getRandomPoint();
  };

  this.stop = () => {
    stopwatch.stop();
    currentPoint = null;
  };

  this.getProgress = () => {
    const linearProgress = Math.max(0, Math.min(1, elapsedTime / duration));
    const progress = currentPoint?.backAndForth ? 1 - Math.abs(2 * linearProgress - 1) : linearProgress;
    return easeFn(progress);
  };

  this.getPathCoords = () => {
    if (!currentPoint) return null;
    
    elapsedTime = stopwatch.getTime() - delay;

    if (elapsedTime < 0) return null;
    if (elapsedTime > duration) {
      this.reset();
      return null;
    }

    const easedProgress = this.getProgress();
    const totalDistanceX = currentPoint.end.x - currentPoint.start.x;
    const totalDistanceY = currentPoint.end.y - currentPoint.start.y;
    const curveFactor = 2 - easedProgress;

    return {
      x: currentPoint.start.x + totalDistanceX * easedProgress,
      y: currentPoint.start.y + totalDistanceY * easedProgress * curveFactor,
    };
  };
}

function Smoke(config) {
  const { smokeSize, alphaDuration, ctx, getCoords, img, isFinished, rotate = 0 } = config;

  const smokeAnimated = alphaDuration !== 0;
  const initialAngle = Math.random() * 360;

  const sw = new bnt.Stopwatch();
  sw.play();

  const degToRad = (deg) => (deg * Math.PI) / 180;

  this.getPercent = () => smokeAnimated ? Math.max(sw.getTime(), 0) / alphaDuration : 1;
  const getAlpha = config.getAlpha || (() => 1 - this.getPercent());

  this.getRotation = () => degToRad(initialAngle + this.getPercent() * rotate);

  this.hasFinished = () => {
    if (isFinished?.()) return true;
    return smokeAnimated && sw.getTime() - alphaDuration > 0;
  };

  this.update = () => {
    if (this.hasFinished()) return sw.stop();

    bnt.requestAnimFrame(this.update);

    const coords = getCoords();
    if (!coordsExist(coords)) return;

    const currentAlpha = getAlpha();
    if (currentAlpha <= 0) return;

    ctx.save();
    ctx.translate(coords.x, coords.y);
    if (rotate) ctx.rotate(this.getRotation());

    ctx.globalAlpha = currentAlpha;
    ctx.drawImage(img, -smokeSize.width / 2, -smokeSize.height / 2, smokeSize.width, smokeSize.height);
    ctx.restore();
  };
}


function getScaledCoords() {
  return (evt) => {
    const scale = creative.canvases[0].config.width / window.innerWidth;
    const x = evt.touches?.[0]?.pageX ? evt.changedTouches[0].pageX : evt.pageX;
    const y = evt.touches?.[0]?.pageY ? evt.changedTouches[0].pageY : evt.pageY;

    return { x: x * scale, y: y * scale };
  };
}

function getEventsType() {
  if (DeviceContext.isTablet() || DeviceContext.isMobile()) {
    return {
      start: "touchstart",
      up: "touchend",
      move: "touchmove",
      cancel: "touchcancel"
    };
  }

  return {
    start: "mousedown",
    up: "mouseup",
    move: "mousemove",
    cancel: "mouseleave"
  };
}

function clamp(num, min, max) {
  return num <= min ? min : num >= max ? max : num;
}

const trackEvent = (() => {
  const trackedActions = [];
  return (actionName, engagement, trackOnce) => {
    if (trackOnce && trackedActions.includes(actionName)) return;

    bntTracking.trackEvent(actionName, null);
    if (engagement) adController.interaction.update(actionName);
    if (trackOnce) trackedActions.push(actionName);
  };
})();

function displayErrorMessage() {
  const errorContainer = document.createElement("div");
  errorContainer.textContent = "Hover Cannot Be Displayed on Vertical Demos";
  errorContainer.classList.add("errorMessage");

  document.body.firstChild.appendChild(errorContainer);
}
