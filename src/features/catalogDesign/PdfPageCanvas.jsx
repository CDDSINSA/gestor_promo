import React, { useEffect, useRef, useState } from "react";
import { renderPdfPage } from "./pdfRender";

// Dibuja una página de un PDF ya abierto en un lienzo del ancho de su contenedor.
// Se vuelve a dibujar (con un breve retardo) cuando cambia el ancho, por ejemplo al hacer zoom.
// lazy: solo dibuja cuando el lienzo entra en pantalla (lista de muchas hojas).
export default function PdfPageCanvas({ doc, pageNumber = 1, className = "", alt = "", lazy = false, onState }) {
  const canvasRef = useRef(null);
  const [state, setState] = useState("loading");
  const onStateRef = useRef(onState);
  onStateRef.current = onState;

  useEffect(() => { onStateRef.current?.(state); }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!doc || !canvas || !container) return undefined;
    let cancelled = false;
    let task = null;
    let timer = 0;
    let lastWidth = 0;
    let visible = !lazy;
    const pagePromise = doc.getPage(Math.min(Math.max(1, pageNumber), doc.numPages));
    setState("loading");

    const draw = async () => {
      const width = Math.round(container.clientWidth);
      if (!visible || !width || width === lastWidth) return;
      lastWidth = width;
      try {
        const page = await pagePromise;
        if (cancelled) return;
        task?.cancel();
        // Se dibuja en un lienzo aparte y se copia al final para no dejar en blanco el visor al hacer zoom.
        const buffer = document.createElement("canvas");
        task = renderPdfPage(page, buffer, width, window.devicePixelRatio || 1);
        await task.promise;
        if (cancelled) return;
        canvas.width = buffer.width;
        canvas.height = buffer.height;
        canvas.dataset.aspect = buffer.dataset.aspect;
        canvas.getContext("2d").drawImage(buffer, 0, 0);
        setState("ready");
      } catch (error) {
        if (!cancelled && error?.name !== "RenderingCancelledException") {
          lastWidth = 0;
          setState("error");
        }
      }
    };

    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(draw, lastWidth ? 140 : 0);
    };
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(container);
    let intersectionObserver = null;
    if (lazy) {
      intersectionObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          visible = true;
          intersectionObserver.disconnect();
          schedule();
        }
      }, { rootMargin: "400px 0px" });
      intersectionObserver.observe(container);
    }
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      task?.cancel();
    };
  }, [doc, pageNumber, lazy]);

  return <canvas ref={canvasRef} className={className} role="img" aria-label={alt} hidden={state !== "ready"}/>;
}
