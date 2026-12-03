# papel. — Editor y convertidor de PDF

Una página web estática en español para organizar páginas de PDF, añadir texto, cubrir y reescribir áreas, subrayar, resaltar, dibujar formas e insertar imágenes PNG/JPG. También convierte páginas a PNG o JPG. Los archivos se procesan localmente en el navegador.

## Publicar en GitHub Pages

1. Crea un repositorio nuevo en GitHub.
2. Sube los cuatro archivos de esta carpeta a la raíz del repositorio.
3. En el repositorio, abre **Settings → Pages**.
4. En **Build and deployment**, elige **Deploy from a branch**, selecciona `main` y `/ (root)`, y guarda.
5. GitHub mostrará la dirección pública de la página en esa misma sección.

## Usar la página

- Abre la página y suelta un PDF o selecciónalo desde el dispositivo.
- Selecciona una miniatura para trabajar en esa página.
- Usa **Girar**, **Subir**, **Bajar** o **Quitar** para organizar el documento.
- Elige **Texto** y haz clic en la página para colocar texto. Ajusta tamaño y color antes de colocarlo.
- Elige **Tapar / reemplazar**, escribe el texto nuevo y arrastra sobre el área que quieras cubrir.
- Usa **Resaltar**, **Subrayar**, **Rectángulo**, **Círculo** o **Flecha** y arrastra para marcarlos.
- Elige **Imagen**, carga un PNG o JPG y arrastra para colocarla y definir su tamaño.
- **Deshacer marca** quita la última marca de la página seleccionada.
- Usa **− / +** para alejar o acercar la vista previa y **Ajustar** para volver a encajar la página.
- Las marcas se previsualizan al instante mientras trabajas; arrastra las barras de desplazamiento para recorrer la página con zoom.
- Pulsa **Descargar PDF** para guardar el documento editado.
- Elige PNG o JPG y pulsa **Convertir páginas**. Cada página se descarga como una imagen independiente.

La página usa PDF.js 6.5.438 para mostrar y convertir documentos y pdf-lib 1.17.1 para guardar los cambios. Estas bibliotecas se cargan desde jsDelivr, por lo que hace falta conexión a internet para usarlas.

## Límites

La herramienta permite reorganizar, girar y quitar páginas, y superponer texto, figuras e imágenes. “Tapar / reemplazar” cubre visualmente el área con un rectángulo blanco y coloca texto encima; no elimina ni reescribe los caracteres originales de la capa de texto del PDF. No hace OCR. La conversión genera un archivo por página; la cantidad de memoria disponible en el navegador limita el tamaño práctico del documento.
