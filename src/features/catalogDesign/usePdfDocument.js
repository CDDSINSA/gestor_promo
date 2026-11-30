import { useEffect, useRef, useState } from "react";
import { closePdfDocument, openPdfDocument } from "./pdfRender";

// Abre un PDF desde una URL firmada. `sourceKey` identifica el archivo (ruta en Storage):
// si solo se renueva la URL firmada, no se vuelve a descargar.
export default function usePdfDocument(url, sourceKey = "") {
  const [doc, setDoc] = useState(null);
  const [status, setStatus] = useState(url ? "loading" : "idle");
  const [retry, setRetry] = useState(0);
  const urlRef = useRef(url);
  urlRef.current = url;
  const key = url ? sourceKey || url : "";

  useEffect(() => {
    let cancelled = false;
    let loaded = null;
    setDoc(null);
    if (!key) {
      setStatus("idle");
      return undefined;
    }
    setStatus("loading");
    openPdfDocument(urlRef.current)
      .then((pdf) => {
        loaded = pdf;
        if (cancelled) { closePdfDocument(pdf); return; }
        setDoc(pdf);
        setStatus("ready");
      })
      .catch(() => { if (!cancelled) setStatus("error"); });
    return () => {
      cancelled = true;
      closePdfDocument(loaded);
    };
  }, [key, retry]);

  return { doc, status, retry: () => setRetry((value) => value + 1) };
}
