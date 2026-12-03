import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs';

const $ = (id) => document.getElementById(id);
const fileInput = $('fileInput');
const dropZone = $('dropZone');
const workspace = $('workspace');
const status = $('status');
let sourceBytes = null;
let pdf = null;
let pages = [];
let selected = 0;
let renderToken = 0;
let activeTool = 'replace';
let pendingImage = null;
let zoomScale = 1;

function say(message, error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
}

function safeName(name) {
  return (name || 'documento').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '-');
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function formatBytes(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function colorRgb(hex) {
  const raw = hex.replace('#', '');
  return [0, 2, 4].map((index) => parseInt(raw.slice(index, index + 2), 16) / 255);
}

function boxBetween(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

function drawLine(ctx, viewport, x1, y1, x2, y2) {
  const a = viewport.convertToViewportPoint(x1, y1);
  const b = viewport.convertToViewportPoint(x2, y2);
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

async function drawAnnotation(ctx, viewport, mark, scale) {
  const [r, g, b] = colorRgb(mark.color || '#245d45');
  const color = `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, (mark.thickness || 1.5) * scale);
  if (mark.type === 'text') {
    const point = viewport.convertToViewportPoint(mark.x, mark.y);
    ctx.font = `${mark.size * scale}px Arial, sans-serif`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(mark.text, point[0], point[1]);
  } else if (['replace', 'highlight', 'rect', 'ellipse', 'image'].includes(mark.type)) {
    const coords = viewport.convertToViewportRectangle([mark.x, mark.y, mark.x + mark.w, mark.y + mark.h]);
    const x = Math.min(coords[0], coords[2]);
    const y = Math.min(coords[1], coords[3]);
    const w = Math.abs(coords[2] - coords[0]);
    const h = Math.abs(coords[3] - coords[1]);
    if (mark.type === 'replace') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, w, h);
      if (mark.text) {
        const pt = viewport.convertToViewportPoint(mark.x + 4, mark.y + Math.max(4, mark.h / 2));
        ctx.fillStyle = color;
        ctx.font = `${mark.size * scale}px Arial, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(mark.text, pt[0], pt[1]);
      }
    } else if (mark.type === 'highlight') {
      ctx.globalAlpha = 0.32;
      ctx.fillRect(x, y, w, h);
    } else if (mark.type === 'rect') {
      ctx.strokeRect(x, y, w, h);
    } else if (mark.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (mark.type === 'image' && mark.dataUrl) {
      const image = new Image();
      image.src = mark.dataUrl;
      await image.decode();
      const [a, bb, c, d, e, f] = viewport.transform;
      ctx.setTransform(a, bb, c, d, e, f);
      ctx.translate(mark.x, mark.y + mark.h);
      ctx.scale(1, -1);
      ctx.drawImage(image, 0, 0, mark.w, mark.h);
    }
  } else if (mark.type === 'underline') {
    drawLine(ctx, viewport, mark.x, mark.y, mark.x + mark.w, mark.y + mark.h);
  } else if (mark.type === 'arrow') {
    const start = viewport.convertToViewportPoint(mark.x, mark.y);
    const end = viewport.convertToViewportPoint(mark.x + mark.w, mark.y + mark.h);
    ctx.beginPath();
    ctx.moveTo(start[0], start[1]);
    ctx.lineTo(end[0], end[1]);
    ctx.stroke();
    const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
    const head = 9 * scale;
    ctx.beginPath();
    ctx.moveTo(end[0], end[1]);
    ctx.lineTo(end[0] - head * Math.cos(angle - Math.PI / 6), end[1] - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(end[0], end[1]);
    ctx.lineTo(end[0] - head * Math.cos(angle + Math.PI / 6), end[1] - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  }
  ctx.restore();
}

async function paintPage(item, scale) {
  const page = await pdf.getPage(item.source);
  const rotation = (page.rotate + item.rotation) % 360;
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  for (const mark of item.annotations) await drawAnnotation(context, viewport, mark, scale);
  return { canvas, viewport };
}

function pdfPointFromEvent(event, canvas, viewport) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * canvas.width / rect.width;
  const y = (event.clientY - rect.top) * canvas.height / rect.height;
  const [pdfX, pdfY] = viewport.convertToPdfPoint(x, y);
  return { x: pdfX, y: pdfY };
}

function makeMark(type, start, end, text = '') {
  const size = Math.max(6, Math.min(72, Number($('textSize').value) || 14));
  const color = $('markColor').value;
  if (type === 'text') return { type, x: start.x, y: start.y, text, size, color };
  const box = boxBetween(start, end);
  if (type === 'underline' || type === 'arrow') {
    return { type, x: start.x, y: start.y, w: end.x - start.x, h: end.y - start.y, color, thickness: 1.5 };
  }
  return { type, ...box, text: type === 'replace' ? text : '', size, color };
}

async function openFile(file) {
  if (!file) return;
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    say('Elige un archivo PDF para comenzar.', true);
    return;
  }
  say('Abriendo el PDF…');
  try {
    sourceBytes = new Uint8Array(await file.arrayBuffer());
    pdf = await pdfjsLib.getDocument({ data: sourceBytes.slice() }).promise;
    pages = Array.from({ length: pdf.numPages }, (_, i) => ({ source: i + 1, rotation: 0, annotations: [] }));
    selected = 0;
    $('fileName').textContent = file.name;
    $('fileMeta').textContent = `${pdf.numPages} ${pdf.numPages === 1 ? 'página' : 'páginas'} · ${formatBytes(file.size)}`;
    dropZone.hidden = true;
    workspace.hidden = false;
    say('PDF listo. Selecciona una herramienta y marca la página.');
    await renderAll();
  } catch (err) {
    console.error(err);
    say('No se pudo abrir este PDF. Comprueba que no esté protegido con contraseña o dañado.', true);
  }
}

function createMarkFromGesture(type, start, end) {
  const text = $('overlayText').value.trim();
  if (type === 'text' && !text) {
    say('Escribe el texto antes de colocarlo en la página.', true);
    return null;
  }
  if (type === 'replace' && !text) say('Área cubierta. Si escribes texto, se colocará encima.');
  if (type === 'image' && !pendingImage) {
    say('Primero elige una imagen para insertarla.', true);
    return null;
  }
  if (type === 'image') return { type, ...boxBetween(start, end), dataUrl: pendingImage.dataUrl, mime: pendingImage.mime };
  return makeMark(type, start, end, text);
}

function bindAnnotationLayer(layer, pageCanvas, viewport, scale) {
  let start = null;
  let previewMark = null;
  const ctx = layer.getContext('2d');
  const clear = () => ctx.clearRect(0, 0, layer.width, layer.height);
  layer.addEventListener('pointerdown', (event) => {
    if (!pages.length) return;
    start = pdfPointFromEvent(event, layer, viewport);
    if (activeTool === 'text') {
      const mark = createMarkFromGesture('text', start, start);
      if (mark) { pages[selected].annotations.push(mark); renderAll(); }
      start = null;
      return;
    }
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', (event) => {
    if (!start) return;
    const end = pdfPointFromEvent(event, layer, viewport);
    previewMark = createMarkFromGesture(activeTool, start, end);
    clear();
    if (previewMark && activeTool === 'image') {
      const coords = viewport.convertToViewportRectangle([previewMark.x, previewMark.y, previewMark.x + previewMark.w, previewMark.y + previewMark.h]);
      ctx.save();
      ctx.strokeStyle = $('markColor').value;
      ctx.lineWidth = 2 * scale;
      ctx.setLineDash([7 * scale, 5 * scale]);
      ctx.strokeRect(Math.min(coords[0], coords[2]), Math.min(coords[1], coords[3]), Math.abs(coords[2] - coords[0]), Math.abs(coords[3] - coords[1]));
      ctx.restore();
    } else if (previewMark) {
      drawAnnotation(ctx, viewport, previewMark, scale);
    }
  });
  layer.addEventListener('pointerup', (event) => {
    if (!start) return;
    const end = pdfPointFromEvent(event, layer, viewport);
    const mark = createMarkFromGesture(activeTool, start, end);
    if (mark && (activeTool === 'text' || Math.abs(end.x - start.x) > 2 || Math.abs(end.y - start.y) > 2)) {
      pages[selected].annotations.push(mark);
      say(activeTool === 'replace' ? 'Área cubierta y texto añadido. Descarga el PDF para conservarlo.' : 'Marca añadida. Descarga el PDF para conservarla.');
      if (activeTool === 'image') pendingImage = null;
      renderAll();
    }
    start = null;
    previewMark = null;
    clear();
  });
  layer.addEventListener('pointercancel', () => { start = null; previewMark = null; clear(); });
}

async function renderAll() {
  const token = ++renderToken;
  $('pageCount').textContent = pages.length;
  $('pageList').replaceChildren();
  for (let i = 0; i < pages.length; i++) {
    if (token !== renderToken) return;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `page-card${i === selected ? ' selected' : ''}`;
    card.setAttribute('aria-label', `Seleccionar página ${i + 1}`);
    const { canvas } = await paintPage(pages[i], 0.32);
    canvas.setAttribute('aria-hidden', 'true');
    const label = document.createElement('div');
    label.className = 'page-number';
    label.textContent = `Página ${i + 1}`;
    card.append(canvas, label);
    card.addEventListener('click', () => { selected = i; renderAll(); });
    $('pageList').append(card);
  }
  await renderPreview(token);
  $('rotatePage').disabled = pages.length === 0;
  $('moveUp').disabled = selected === 0 || pages.length === 0;
  $('moveDown').disabled = selected >= pages.length - 1 || pages.length === 0;
  $('deletePage').disabled = pages.length === 0;
  $('undoMark').disabled = pages.length === 0 || pages[selected]?.annotations.length === 0;
  $('downloadPdf').disabled = pages.length === 0;
  $('convertImages').disabled = pages.length === 0;
  $('zoomOut').disabled = pages.length === 0 || zoomScale <= 0.5;
  $('zoomIn').disabled = pages.length === 0 || zoomScale >= 3;
  $('fitPage').disabled = pages.length === 0 || zoomScale === 1;
}

async function renderPreview(token = renderToken) {
  if (!pages.length) {
    $('preview').innerHTML = '<div class="preview-placeholder">No quedan páginas en el documento</div>';
    $('selectedLabel').textContent = 'Sin páginas';
    $('zoomValue').textContent = `${Math.round(zoomScale * 100)}%`;
    return;
  }
  $('selectedLabel').textContent = `Página ${selected + 1} de ${pages.length}`;
  const renderScale = 1.25 * zoomScale;
  const { canvas, viewport } = await paintPage(pages[selected], renderScale);
  if (token !== renderToken) return;
  const preview = $('preview');
  const stack = document.createElement('div');
  stack.className = 'page-stack';
  const availableWidth = Math.max(1, preview.clientWidth - 40);
  const availableHeight = Math.max(1, preview.clientHeight - 40);
  const baseWidth = canvas.width / zoomScale;
  const baseHeight = canvas.height / zoomScale;
  const fit = Math.min(availableWidth / baseWidth, availableHeight / baseHeight, 1);
  const cssWidth = Math.max(1, canvas.width * fit);
  const cssHeight = Math.max(1, canvas.height * fit);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  const layer = document.createElement('canvas');
  layer.className = 'annotation-layer';
  layer.width = canvas.width;
  layer.height = canvas.height;
  layer.style.width = `${cssWidth}px`;
  layer.style.height = `${cssHeight}px`;
  layer.setAttribute('aria-label', `Lienzo de edición, página ${selected + 1}`);
  stack.style.width = `${cssWidth}px`;
  stack.style.height = `${cssHeight}px`;
  stack.append(canvas, layer);
  preview.replaceChildren(stack);
  $('zoomValue').textContent = `${Math.round(zoomScale * 100)}%`;
  bindAnnotationLayer(layer, canvas, viewport, renderScale);
}

function changeZoom(next) {
  zoomScale = Math.max(0.5, Math.min(3, Math.round(next * 100) / 100));
  $('zoomOut').disabled = pages.length === 0 || zoomScale <= 0.5;
  $('zoomIn').disabled = pages.length === 0 || zoomScale >= 3;
  $('fitPage').disabled = pages.length === 0 || zoomScale === 1;
  renderPreview(++renderToken);
}

$('zoomOut').addEventListener('click', () => changeZoom(zoomScale - 0.25));
$('zoomIn').addEventListener('click', () => changeZoom(zoomScale + 0.25));
$('fitPage').addEventListener('click', () => changeZoom(1));
window.addEventListener('resize', () => {
  if (pages.length) renderPreview(++renderToken);
});

$('chooseFile').addEventListener('click', () => fileInput.click());
$('changeFile').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (event) => openFile(event.target.files[0]));
for (const type of ['dragenter', 'dragover']) dropZone.addEventListener(type, (event) => { event.preventDefault(); dropZone.classList.add('dragging'); });
for (const type of ['dragleave', 'drop']) dropZone.addEventListener(type, (event) => { event.preventDefault(); dropZone.classList.remove('dragging'); });
dropZone.addEventListener('drop', (event) => openFile(event.dataTransfer.files[0]));

document.querySelectorAll('.annot-tool[data-tool]').forEach((button) => button.addEventListener('click', () => {
  activeTool = button.dataset.tool;
  $('chooseImage').classList.remove('active');
  document.querySelectorAll('.annot-tool[data-tool]').forEach((item) => item.classList.toggle('active', item === button));
  say(activeTool === 'text' ? 'Haz clic en la página para colocar el texto.' : 'Arrastra sobre la página para colocar la marca.');
}));

$('chooseImage').addEventListener('click', () => $('imageInput').click());
$('imageInput').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (!['image/png', 'image/jpeg'].includes(file.type)) { say('Elige una imagen PNG o JPG.', true); return; }
  if (file.size > 12 * 1024 * 1024) { say('Elige una imagen de menos de 12 MB.', true); return; }
  pendingImage = { dataUrl: await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); }), mime: file.type };
  activeTool = 'image';
  $('chooseImage').classList.add('active');
  document.querySelectorAll('.annot-tool[data-tool]').forEach((item) => item.classList.remove('active'));
  say('Imagen lista. Arrastra sobre la página para definir su tamaño y posición.');
  event.target.value = '';
});

$('rotatePage').addEventListener('click', () => { if (pages.length) { pages[selected].rotation = (pages[selected].rotation + 90) % 360; renderAll(); } });
$('moveUp').addEventListener('click', () => { if (selected > 0) { [pages[selected - 1], pages[selected]] = [pages[selected], pages[selected - 1]]; selected--; renderAll(); } });
$('moveDown').addEventListener('click', () => { if (selected < pages.length - 1) { [pages[selected + 1], pages[selected]] = [pages[selected], pages[selected + 1]]; selected++; renderAll(); } });
$('deletePage').addEventListener('click', () => {
  if (!pages.length) return;
  pages.splice(selected, 1);
  selected = Math.max(0, Math.min(selected, pages.length - 1));
  say(pages.length ? 'Página quitada. Descarga el PDF para guardar los cambios.' : 'El documento ya no tiene páginas.');
  renderAll();
});
$('undoMark').addEventListener('click', () => {
  if (!pages[selected]?.annotations.length) return;
  pages[selected].annotations.pop();
  say('Se quitó la última marca de esta página.');
  renderAll();
});

async function exportPdf() {
  if (!pages.length) { say('El PDF necesita al menos una página.', true); return; }
  const button = $('downloadPdf');
  button.disabled = true;
  say('Preparando el PDF editado…');
  try {
    const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
    const original = await PDFDocument.load(sourceBytes);
    const output = await PDFDocument.create();
    const sourceIndices = pages.map((page) => page.source - 1);
    const copied = await output.copyPages(original, sourceIndices);
    for (let i = 0; i < copied.length; i++) {
      const page = copied[i];
      const item = pages[i];
      if (item.rotation) page.setRotation(degrees((page.getRotation().angle + item.rotation) % 360));
      const font = await output.embedFont(StandardFonts.Helvetica);
      for (const mark of item.annotations) {
        const [r, g, b] = colorRgb(mark.color || '#245d45');
        const color = rgb(r, g, b);
        if (mark.type === 'text') {
          page.drawText(mark.text, { x: mark.x, y: mark.y, size: mark.size, font, color });
        } else if (mark.type === 'replace') {
          page.drawRectangle({ x: mark.x, y: mark.y, width: mark.w, height: mark.h, color: rgb(1, 1, 1), opacity: 1, borderWidth: 0 });
          if (mark.text) page.drawText(mark.text, { x: mark.x + 4, y: mark.y + Math.max(4, mark.h / 2), size: mark.size, font, color });
        } else if (mark.type === 'highlight') {
          page.drawRectangle({ x: mark.x, y: mark.y, width: mark.w, height: mark.h, color, opacity: 0.32, borderWidth: 0 });
        } else if (mark.type === 'rect') {
          page.drawRectangle({ x: mark.x, y: mark.y, width: mark.w, height: mark.h, borderColor: color, borderWidth: 1.5 });
        } else if (mark.type === 'ellipse') {
          page.drawEllipse({ x: mark.x + mark.w / 2, y: mark.y + mark.h / 2, xScale: Math.max(1, mark.w / 2), yScale: Math.max(1, mark.h / 2), borderColor: color, borderWidth: 1.5 });
        } else if (mark.type === 'underline') {
          page.drawLine({ start: { x: mark.x, y: mark.y }, end: { x: mark.x + mark.w, y: mark.y + mark.h }, thickness: 1.5, color });
        } else if (mark.type === 'arrow') {
          const x2 = mark.x + mark.w;
          const y2 = mark.y + mark.h;
          const angle = Math.atan2(mark.h, mark.w);
          const head = 8;
          page.drawLine({ start: { x: mark.x, y: mark.y }, end: { x: x2, y: y2 }, thickness: 1.5, color });
          for (const offset of [-Math.PI / 6, Math.PI / 6]) {
            page.drawLine({ start: { x: x2, y: y2 }, end: { x: x2 - head * Math.cos(angle + offset), y: y2 - head * Math.sin(angle + offset) }, thickness: 1.5, color });
          }
        } else if (mark.type === 'image') {
          const bytes = Uint8Array.from(atob(mark.dataUrl.split(',')[1]), (char) => char.charCodeAt(0));
          const image = mark.mime === 'image/png' ? await output.embedPng(bytes) : await output.embedJpg(bytes);
          page.drawImage(image, { x: mark.x, y: mark.y, width: mark.w, height: mark.h });
        }
      }
      output.addPage(page);
    }
    const bytes = await output.save();
    download(new Blob([bytes], { type: 'application/pdf' }), `${safeName($('fileName').textContent)}-editado.pdf`);
    say('PDF editado descargado.');
  } catch (err) {
    console.error(err);
    say('No se pudo guardar el PDF. Revisa el texto o la imagen e inténtalo de nuevo.', true);
  } finally { button.disabled = false; }
}

$('downloadPdf').addEventListener('click', exportPdf);
$('convertImages').addEventListener('click', async () => {
  const button = $('convertImages');
  const format = $('imageFormat').value;
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  button.disabled = true;
  try {
    for (let i = 0; i < pages.length; i++) {
      say(`Convirtiendo página ${i + 1} de ${pages.length}…`);
      const { canvas } = await paintPage(pages[i], 2);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.92));
      if (!blob) throw new Error('No se pudo crear la imagen');
      download(blob, `${safeName($('fileName').textContent)}-pagina-${String(i + 1).padStart(2, '0')}.${ext}`);
      canvas.width = 1;
      canvas.height = 1;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    say(`${pages.length} ${pages.length === 1 ? 'imagen descargada' : 'imágenes descargadas'} en ${ext.toUpperCase()}.`);
  } catch (err) {
    console.error(err);
    say('Ocurrió un problema al convertir las páginas. Intenta con un PDF más pequeño.', true);
  } finally { button.disabled = false; }
});
