import React, { useEffect, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import PdfPageCanvas from "./PdfPageCanvas";
import usePdfDocument from "./usePdfDocument";

// Muestra la primera página de un PDF en un lienzo que ocupa el ancho del contenedor.
// Reemplaza a <img> dentro del visor: las marcas usan coordenadas relativas (0–1), por eso
// funcionan igual sobre la imagen o sobre el PDF.
// sourceKey identifica el archivo (ruta en Storage): al renovarse la URL firmada no se vuelve a abrir.
// onReadyChange(true) cuando la página ya está dibujada: el visor espera eso para mostrar las marcas.
export default function DesignPdfCanvas({ url, sourceKey = "", alt = "", className = "", onReadyChange }) {
  const { doc, status, retry } = usePdfDocument(url, sourceKey);
  const [pageState, setPageState] = useState("loading");
  useEffect(() => { setPageState("loading"); }, [doc]);
  const failed = status === "error" || pageState === "error";
  const loading = !failed && (status !== "ready" || pageState !== "ready");
  const ready = !loading && !failed;
  useEffect(() => { onReadyChange?.(ready); }, [ready, onReadyChange]);

  return (
    <>
      {doc && <PdfPageCanvas doc={doc} pageNumber={1} alt={alt} className={className} onState={setPageState}/>}
      {loading && (
        <div className="catalog-design-pdf-status" role="status">
          <RefreshCw size={22} className="catalog-design-spin" aria-hidden="true"/>
          <span>Abriendo PDF...</span>
        </div>
      )}
      {failed && (
        <div className="catalog-design-pdf-status is-error" role="alert">
          <AlertCircle size={22} aria-hidden="true"/>
          <span>No se pudo mostrar el PDF.</span>
          <button type="button" className="btn btn-outline" onClick={() => { setPageState("loading"); retry(); }}>Reintentar</button>
        </div>
      )}
    </>
  );
}
