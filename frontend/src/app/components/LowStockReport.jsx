import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import logo from "../../img/Logotipo Mister Total con Aro Azul.png";
import { A4PageStyle } from "./A4BusinessHeader.jsx";

const formatDate = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short",
  timeZone: "America/Argentina/Cordoba",
});
const formatQuantity = new Intl.NumberFormat("es-AR");

export function LowStockReport({ groups, productCount, date, onAfterPrint }) {
  const logoRef = useRef(null);

  useEffect(() => {
    let active = true;
    window.addEventListener("afterprint", onAfterPrint, { once: true });

    logoRef.current.decode().catch(() => {}).then(() => {
      if (active) window.print();
    });

    return () => {
      active = false;
      window.removeEventListener("afterprint", onAfterPrint);
    };
  }, [onAfterPrint]);

  return createPortal(
    <>
      <A4PageStyle />
      <article className="print-document a4-ticket low-stock-report">
        <header className="low-stock-report__header">
          <img ref={logoRef} src={logo} alt="Mr. Total Limpieza" />
          <div>
            <h1>Detalle de stock bajo</h1>
            <p>{formatDate.format(date)} · {productCount} {productCount === 1 ? "producto" : "productos"}</p>
          </div>
        </header>

        <div className="low-stock-report__columns">
          {groups.map(({ category, products }) => (
            <table key={category} className="low-stock-report__table">
              <thead>
                <tr>
                  <th scope="col">{category}</th>
                  <th scope="col">Stock (u.)</th>
                </tr>
              </thead>
              <tbody>
                {products.map(({ id, name, stock }) => (
                  <tr key={id}>
                    <td>{name}</td>
                    <td>{formatQuantity.format(stock)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      </article>
    </>,
    document.body
  );
}
