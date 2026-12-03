# papel. — Editor y convertidor de PDF

Una página web estática en español para organizar páginas de PDF, girarlas, añadir una nota de texto y convertir cada página a PNG o JPG. Los archivos se procesan localmente en el navegador.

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
- Escribe una nota y pulsa **Añadir** para colocarla en la parte inferior de la página.
- Pulsa **Descargar PDF** para guardar el documento editado.
- Elige PNG o JPG y pulsa **Convertir páginas**. Cada página se descarga como una imagen independiente.

La página usa PDF.js 6.5.438 para mostrar y convertir documentos y pdf-lib 1.17.1 para guardar los cambios. Estas bibliotecas se cargan desde jsDelivr, por lo que hace falta conexión a internet para usarlas.

## Límites

La herramienta permite reorganizar, girar, quitar páginas y añadir una nota sencilla. No modifica el texto original de un PDF ni hace OCR. La conversión genera un archivo por página; la cantidad de memoria disponible en el navegador limita el tamaño práctico del documento.
