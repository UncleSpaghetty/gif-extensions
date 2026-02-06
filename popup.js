const IMAGE_EL = document.getElementById("image");
const PIP_BTN = document.getElementById("pip");

const API_URL = "https://cataas.com/cat/gif";
const POLL_INTERVAL_MS = 1000 * 5; // 5 secondi
const PIP_FPS = 30;
const DEFAULT_GIF_FRAME_US = 100000;

let currentObjectUrl = null;
let isFetching = false;
let intervalId = null;
let pipVideo = null;
let pipCanvas = null;
let pipCtx = null;
let pipStream = null;
let pipRafId = null;
let latestImageBlob = null;
let gifDecoder = null;
let gifFrameIndex = 0;
let gifTimerId = null;

function clearObjectUrl() {
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
}

function normalizeImageValue(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:") || trimmed.startsWith("http")) {
    return trimmed;
  }
  return `data:image/png;base64,${trimmed}`;
}

function applyImage(src, isObjectUrl = false) {
  clearObjectUrl();
  if (isObjectUrl) {
    currentObjectUrl = src;
  }
  IMAGE_EL.src = src;
  IMAGE_EL.classList.remove("loaded");
}

function isGifBlob(blob) {
  return blob && blob.type === "image/gif";
}

function isImageDecoderSupported() {
  return typeof ImageDecoder !== "undefined";
}

async function fetchImage() {
  if (isFetching) return;
  isFetching = true;

  try {
    const response = await fetch(API_URL, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const data = await response.json();
      const candidate =
        data.imageUrl ||
        data.url ||
        data.image ||
        data.data ||
        data.src ||
        null;
      const normalized = normalizeImageValue(candidate);
      if (!normalized) {
        throw new Error("JSON senza URL immagine valido");
      }
      latestImageBlob = null;
      applyImage(normalized, false);
      if (document.pictureInPictureElement) {
        await refreshPiPSource();
      }
      return;
    }

    if (contentType.startsWith("image/")) {
      const blob = await response.blob();
      latestImageBlob = blob;
      const objectUrl = URL.createObjectURL(blob);
      applyImage(objectUrl, true);
      if (document.pictureInPictureElement) {
        await refreshPiPSource();
      }
      return;
    }

    const text = await response.text();
    latestImageBlob = null;
    const normalized = normalizeImageValue(text);
    if (!normalized) {
      throw new Error("Risposta non riconosciuta");
    }
    applyImage(normalized, false);
  } catch (error) {
    console.error("Errore fetch immagine:", error);
  } finally {
    isFetching = false;
  }
}

function startPolling() {
  fetchImage();
  intervalId = setInterval(fetchImage, POLL_INTERVAL_MS);
}

function stopPolling() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  clearObjectUrl();
}

IMAGE_EL.addEventListener("load", () => {
  IMAGE_EL.classList.add("loaded");
  syncCanvasSize();
  if (isPiPSupported()) {
    PIP_BTN.disabled = false;
  }
});

IMAGE_EL.addEventListener("error", () => {
  IMAGE_EL.classList.remove("loaded");
});

function isPiPSupported() {
  return (
    typeof document !== "undefined" &&
    document.pictureInPictureEnabled &&
    typeof HTMLVideoElement !== "undefined" &&
    "requestPictureInPicture" in HTMLVideoElement.prototype
  );
}

function ensureCanvas() {
  if (!pipCanvas) {
    pipCanvas = document.createElement("canvas");
    pipCtx = pipCanvas.getContext("2d");
  }
}

function syncCanvasSize() {
  ensureCanvas();
  const width = IMAGE_EL.naturalWidth || IMAGE_EL.clientWidth || 320;
  const height = IMAGE_EL.naturalHeight || IMAGE_EL.clientHeight || 220;
  if (pipCanvas.width !== width) pipCanvas.width = width;
  if (pipCanvas.height !== height) pipCanvas.height = height;
}

function startDrawLoop() {
  if (pipRafId) return;
  const draw = () => {
    if (!pipCtx || !pipCanvas) return;
    pipCtx.clearRect(0, 0, pipCanvas.width, pipCanvas.height);
    if (IMAGE_EL.complete && IMAGE_EL.naturalWidth) {
      pipCtx.drawImage(
        IMAGE_EL,
        0,
        0,
        pipCanvas.width,
        pipCanvas.height
      );
    }
    pipRafId = requestAnimationFrame(draw);
  };
  pipRafId = requestAnimationFrame(draw);
}

function stopDrawLoop() {
  if (pipRafId) {
    cancelAnimationFrame(pipRafId);
    pipRafId = null;
  }
}

function stopGifAnimation() {
  if (gifTimerId) {
    clearTimeout(gifTimerId);
    gifTimerId = null;
  }
  if (gifDecoder) {
    try {
      gifDecoder.close();
    } catch {
      // ignore
    }
    gifDecoder = null;
  }
  gifFrameIndex = 0;
}

function stopPiPRendering() {
  stopDrawLoop();
  stopGifAnimation();
}

function syncCanvasSizeToFrame(frame) {
  ensureCanvas();
  const width = frame.displayWidth || frame.codedWidth || pipCanvas.width;
  const height = frame.displayHeight || frame.codedHeight || pipCanvas.height;
  if (pipCanvas.width !== width) pipCanvas.width = width;
  if (pipCanvas.height !== height) pipCanvas.height = height;
}

function renderGifFrame(result) {
  if (!pipCtx || !pipCanvas || !gifDecoder) return;
  syncCanvasSizeToFrame(result.image);
  pipCtx.clearRect(0, 0, pipCanvas.width, pipCanvas.height);
  pipCtx.drawImage(result.image, 0, 0, pipCanvas.width, pipCanvas.height);

  const durationUs =
    typeof result.image.duration === "number" && result.image.duration > 0
      ? result.image.duration
      : DEFAULT_GIF_FRAME_US;
  const delayMs = Math.max(10, durationUs / 1000);

  result.image.close();

  const track = gifDecoder.tracks.selectedTrack;
  const frameCount = track?.frameCount ?? 0;
  if (frameCount <= 1) return;
  if (gifFrameIndex + 1 >= frameCount) gifFrameIndex = 0;

  gifTimerId = setTimeout(async () => {
    try {
      const nextResult = await gifDecoder.decode({
        frameIndex: ++gifFrameIndex,
      });
      renderGifFrame(nextResult);
    } catch (error) {
      if (error instanceof RangeError) {
        gifFrameIndex = 0;
        const firstResult = await gifDecoder.decode({
          frameIndex: gifFrameIndex,
        });
        renderGifFrame(firstResult);
      } else {
        console.error("Errore GIF decoder:", error);
      }
    }
  }, delayMs);
}

async function startGifAnimation(blob) {
  if (!isImageDecoderSupported() || !isGifBlob(blob)) return false;
  stopGifAnimation();

  try {
    const buffer = await blob.arrayBuffer();
    gifDecoder = new ImageDecoder({
      data: buffer,
      type: blob.type,
      preferAnimation: true,
    });
    await gifDecoder.tracks.ready;
    const track = gifDecoder.tracks.selectedTrack;
    const frameCount = track?.frameCount ?? 0;
    if (frameCount <= 1) return false;

    gifFrameIndex = 0;
    const result = await gifDecoder.decode({ frameIndex: gifFrameIndex });
    renderGifFrame(result);
    return true;
  } catch (error) {
    console.error("Errore avvio GIF decoder:", error);
    stopGifAnimation();
    return false;
  }
}

async function refreshPiPSource() {
  stopPiPRendering();
  syncCanvasSize();

  if (latestImageBlob && isGifBlob(latestImageBlob)) {
    const started = await startGifAnimation(latestImageBlob);
    if (started) return;
  }

  startDrawLoop();
}

async function startPiP() {
  if (!isPiPSupported()) {
    PIP_BTN.textContent = "PiP non supportato";
    PIP_BTN.disabled = true;
    return;
  }

  syncCanvasSize();

  if (!pipVideo) {
    pipVideo = document.createElement("video");
    pipVideo.muted = true;
    pipVideo.playsInline = true;
    pipVideo.autoplay = true;
    pipVideo.addEventListener("enterpictureinpicture", () => {
      PIP_BTN.textContent = "Esci Picture in Picture";
    });
    pipVideo.addEventListener("leavepictureinpicture", () => {
      PIP_BTN.textContent = "Picture in Picture";
    });
  }

  if (!pipStream) {
    pipStream = pipCanvas.captureStream(PIP_FPS);
    pipVideo.srcObject = pipStream;
    await pipVideo.play();
  }

  await refreshPiPSource();
  await pipVideo.requestPictureInPicture();
}

async function stopPiP() {
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture();
  }
  stopPiPRendering();
}

if (!isPiPSupported()) {
  PIP_BTN.textContent = "PiP non supportato";
  PIP_BTN.disabled = true;
}

PIP_BTN.addEventListener("click", async () => {
  try {
    if (document.pictureInPictureElement) {
      await stopPiP();
      return;
    }
    await startPiP();
  } catch (error) {
    console.error("Errore Picture in Picture:", error);
  }
});

window.addEventListener("unload", () => {
  stopPolling();
  stopPiPRendering();
});

startPolling();
