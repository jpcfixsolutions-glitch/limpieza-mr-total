import { useEffect } from "react";
import { toast } from "sonner";

const MM_PER_CSS_PIXEL = 25.4 / 96;

export function usePrintJob(job, clearJob, format = "thermal") {
  useEffect(() => {
    if (!job) return;

    let active = true;
    let pageStyle;
    const finish = () => {
      active = false;
      pageStyle?.remove();
      clearJob(null);
    };

    async function print() {
      const receipt = document.querySelector(format === "thermal" ? "body > .sale-ticket" : "body > .a4-ticket");
      if (!receipt) throw new Error("Falta el comprobante");
      await Promise.all([
        document.fonts.ready,
        ...Array.from(receipt.querySelectorAll("img"), (img) => img.decode().catch(() => {})),
      ]);
      if (!active) return;

      if (format === "thermal") {
        const height = receipt.getBoundingClientRect().height;
        if (!Number.isFinite(height) || height <= 0) {
          throw new Error("No se pudo medir el ticket");
        }
        // Evitar que el controlador complete una página de varios metros en blanco.
        // Un milímetro extra absorbe el redondeo de la página al imprimir.
        const length = Math.ceil(height * MM_PER_CSS_PIXEL) + 1;
        pageStyle = document.createElement("style");
        pageStyle.media = "print";
        pageStyle.textContent = `@page thermal { size: 58mm ${length}mm; margin: 0; }`;
        document.head.append(pageStyle);
      }

      window.addEventListener("afterprint", finish, { once: true });
      window.print();
    }

    print().catch(() => {
      if (!active) return;
      finish();
      toast.error("No se pudo preparar el comprobante para imprimir");
    });

    return () => {
      active = false;
      pageStyle?.remove();
      window.removeEventListener("afterprint", finish);
    };
  }, [job, clearJob, format]);
}
