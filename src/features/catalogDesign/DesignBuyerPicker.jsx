import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getPageBuyerIds } from "./pageBuyers";

// Selector de compradores de una página (ADMIN / MARK). Los cambios se guardan al cerrar el menú.
// Sin el script SQL de varios compradores (multiBuyerReady = false) funciona como selección única.
export default function DesignBuyerPicker({ page, buyers = [], buyerById = {}, multiBuyerReady = true, onChange }) {
  const detailsRef = useRef(null);
  const savedIds = getPageBuyerIds(page);
  const [draft, setDraft] = useState(savedIds);
  const [menuPosition, setMenuPosition] = useState(null);
  const savedKey = savedIds.join(",");

  useEffect(() => { setDraft(savedKey ? savedKey.split(",") : []); }, [savedKey]);

  const options = buyers.filter((buyer) => buyer.activo !== false || savedIds.includes(buyer.id));
  const label = draft.length
    ? draft.map((id) => buyerById[id]?.comprador || "Comprador no disponible").join(", ")
    : "Sin asignar";

  const commit = (ids) => {
    if (ids.join(",") !== savedKey) onChange(ids);
  };

  const toggle = (buyerId) => {
    if (!multiBuyerReady) {
      const next = draft[0] === buyerId ? [] : [buyerId];
      setDraft(next);
      if (detailsRef.current) detailsRef.current.open = false;
      commit(next);
      return;
    }
    setDraft((current) => current.includes(buyerId) ? current.filter((id) => id !== buyerId) : [...current, buyerId]);
  };

  // El menú usa posición fija para no quedar recortado por el scroll de la tabla.
  const handleToggle = (event) => {
    const details = event.currentTarget;
    if (details.open) {
      const rect = details.querySelector("summary")?.getBoundingClientRect();
      if (rect) {
        const below = window.innerHeight - rect.bottom;
        setMenuPosition(below < 280 && rect.top > below
          ? { left: rect.left, bottom: window.innerHeight - rect.top + 4 }
          : { left: rect.left, top: rect.bottom + 4 });
      }
      return;
    }
    if (multiBuyerReady) commit(draft);
  };

  // Cierra (y guarda) al hacer clic fuera o con Escape.
  useEffect(() => {
    const close = (event) => {
      const details = detailsRef.current;
      if (!details?.open) return;
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "mousedown" && details.contains(event.target)) return;
      details.open = false;
    };
    // Al desplazar la página el menú fijo quedaría fuera de lugar: se cierra y guarda.
    const closeOnScroll = (event) => {
      const details = detailsRef.current;
      if (details?.open && !details.contains(event.target)) details.open = false;
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", closeOnScroll, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", closeOnScroll, true);
    };
  }, []);

  return (
    <details ref={detailsRef} className="catalog-design-buyer-picker" onToggle={handleToggle}>
      <summary title={label} aria-label={`Compradores de la página ${page.numero_pagina}: ${label}`}>
        <span>{label}</span>
        {draft.length > 1 && <small>({draft.length})</small>}
        <ChevronDown size={13} aria-hidden="true"/>
      </summary>
      <div className="catalog-design-buyer-picker-menu" role="group" aria-label="Compradores asignados" style={menuPosition || undefined}>
        {multiBuyerReady
          ? <div className="catalog-design-buyer-picker-hint">Puede marcar varios. Todos deben aprobar la página.</div>
          : <div className="catalog-design-buyer-picker-hint">Un comprador por página hasta instalar el script de varios compradores.</div>}
        {!multiBuyerReady && (
          <label>
            <input type="radio" name={`buyers-${page.id}`} checked={!draft.length} onChange={() => toggle(draft[0])}/>
            <span>Sin asignar</span>
          </label>
        )}
        {options.map((buyer) => (
          <label key={buyer.id}>
            <input
              type={multiBuyerReady ? "checkbox" : "radio"}
              name={`buyers-${page.id}`}
              checked={draft.includes(buyer.id)}
              onChange={() => toggle(buyer.id)}
            />
            <span>{buyer.comprador}</span>
            {buyer.division && <small>{buyer.division}</small>}
          </label>
        ))}
      </div>
    </details>
  );
}
