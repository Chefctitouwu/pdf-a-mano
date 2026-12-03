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
    pages = Array.from({ length: pdf.numPages }, (_, i) => ({ source: i + 1, rotation: 0, note: '' }));
    selected = 0;
    $('fileName').textContent = file.name;
    $('fileMeta').textContent = `${pdf.numPages} ${pdf.numPages === 1 ? 'página' : 'páginas'} · ${formatBytes(file.size)}`;
    dropZone.hidden = true;
    workspace.hidden = false;
    say('PDF listo. Selecciona una página para editarla.');
    await renderAll();
  } catch (err) {
    console.error(err);
    say('No se pudo abrir este PDF. Comprueba que no esté protegido con contraseña o dañado.', true);
  }
}

function formatBytes(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function paintPage(item, scale) {
  const page = await pdf.getPage(item.source);
  const viewport = page.getViewport({ scale, rotation: (page.rotate + item.rotation) % 360 });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  if (item.note) {
    const fontSize = Math.max(10, Math.round(canvas.width * 0.026));
    context.font = `600 ${fontSize}px Arial, sans-serif`;
    const pad = Math.round(fontSize * 0.55);
    const width = context.measureText(item.note).width + pad * 2;
    const height = fontSize + pad * 2;
    context.fillStyle = 'rgba(255,255,255,.86)';
    context.fillRect(pad, canvas.height - height - pad, width, height);
    context.fillStyle = '#245d45';
    context.fillText(item.note, pad * 2, canvas.height - pad * 1.5);
  }
  return canvas;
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
    const canvas = await paintPage(pages[i], 0.32);
    canvas.setAttribute('aria-hidden', 'true');
    const label = document.createElement('div');
    label.className = 'page-number';
    label.textContent = `Página ${i + 1}`;
    card.append(canvas, label);
    card.addEventListener('click', () => { selected = i; renderAll(); });
    $('pageList').append(card);
  }
  if (pages.length) {
    $('selectedLabel').textContent = `Página ${selected + 1} de ${pages.length}`;
    const canvas = await paintPage(pages[selected], 1.25);
    if (token === renderToken) $('preview').replaceChildren(canvas);
  } else {
    $('preview').innerHTML = '<div class="preview-placeholder">No quedan páginas en el documento</div>';
  }
  $('rotatePage').disabled = pages.length === 0;
  $('moveUp').disabled = selected === 0 || pages.length === 0;
  $('moveDown').disabled = selected >= pages.length - 1 || pages.length === 0;
  $('deletePage').disabled = pages.length === 0;
  $('addNote').disabled = pages.length === 0;
  $('downloadPdf').disabled = pages.length === 0;
  $('convertImages').disabled = pages.length === 0;
}

$('chooseFile').addEventListener('click', () => fileInput.click());
$('changeFile').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (event) => openFile(event.target.files[0]));
for (const type of ['dragenter', 'dragover']) dropZone.addEventListener(type, (event) => { event.preventDefault(); dropZone.classList.add('dragging'); });
for (const type of ['dragleave', 'drop']) dropZone.addEventListener(type, (event) => { event.preventDefault(); dropZone.classList.remove('dragging'); });
dropZone.addEventListener('drop', (event) => openFile(event.dataTransfer.files[0]));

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
$('addNote').addEventListener('click', () => {
  const text = $('noteText').value.trim();
  if (!pages.length || !text) { say('Escribe el texto que quieres añadir a esta página.', true); return; }
  pages[selected].note = text;
  $('noteText').value = '';
  say(`Texto añadido a la página ${selected + 1}.`);
  renderAll();
});

async function exportPdf() {
  if (!pages.length) { say('El PDF necesita al menos una página.', true); return; }
  const button = $('downloadPdf');
  button.disabled = true;
  say('Preparando el PDF…');
  try {
    const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
    const original = await PDFDocument.load(sourceBytes);
    const output = await PDFDocument.create();
    const font = await output.embedFont(StandardFonts.Helvetica);
    const sourceIndices = pages.map((p) => p.source - 1);
    const copied = await output.copyPages(original, sourceIndices);
    copied.forEach((page, i) => {
      const item = pages[i];
      if (item.rotation) page.setRotation(degrees((page.getRotation().angle + item.rotation) % 360));
      if (item.note) {
        const size = Math.max(9, Math.min(16, page.getWidth() * 0.025));
        page.drawText(item.note, { x: 24, y: 22, size, font, color: rgb(0.14, 0.36, 0.27), opacity: 0.95 });
      }
      output.addPage(page);
    });
    const bytes = await output.save();
    download(new Blob([bytes], { type: 'application/pdf' }), `${safeName($('fileName').textContent)}-editado.pdf`);
    say('PDF editado descargado.');
  } catch (err) {
    console.error(err);
    say('No se pudo guardar el PDF. Prueba con otro archivo o revisa si tiene restricciones.', true);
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
      const canvas = await paintPage(pages[i], 2);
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
