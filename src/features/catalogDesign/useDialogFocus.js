import { useEffect } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Foco de un diálogo modal: entra al abrir, Tab no sale del diálogo y al cerrar vuelve al botón que lo abrió.
// `enabled = false` cuando el mismo contenido se muestra incrustado en la página (no es un modal).
export default function useDialogFocus(dialogRef, enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    dialog?.focus();
    const handleKeyDown = (event) => {
      if (event.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll(FOCUSABLE)).filter((element) => element.offsetParent !== null);
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (opener && document.contains(opener)) opener.focus?.();
    };
  }, [dialogRef, enabled]);
}
