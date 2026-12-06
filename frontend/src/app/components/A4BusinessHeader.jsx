import logo from '../../img/Logotipo Mister Total con Aro Azul.png';
export function A4PageStyle() {return <style className="print-document">{`@media print {
  @page remito {size:A4 portrait;margin:10mm;
    @top-left {content:"";} @top-center {content:"";} @top-right {content:"";}
    @bottom-left {content:"";} @bottom-center {content:"";}
    @bottom-right {content:counter(page) "/" counter(pages);font:9px Arial,sans-serif;}
  }
}`}</style>;}
export function A4BusinessHeader({number}) {return (        <header className="a4-ticket__header">
          <div className="a4-ticket__brand">
            <img src={logo} alt="Mr. Total Limpieza" />
            <div>
              <p><strong>DOMICILIO:</strong> AV. ARTURO CAPDEVILA 2023</p>
              <p><strong>PROVINCIA:</strong> CÓRDOBA - CAPITAL</p>
              <p><strong>E-MAIL:</strong> mistertotal.limpieza@gmail.com</p>
            </div>
          </div>
          <div className="a4-ticket__title-block">
            <h1>REMITO</h1>
            <p>N.º: {String(number).padStart(6, "0")}</p>
            <div className="a4-ticket__tax-data">
              <p><strong>CONDICIÓN DE IVA:</strong> MONOTRIBUTO</p>
              <p><strong>CUIT:</strong> 20240730996</p>
              <p><strong>TEL:</strong> 3516108050</p>
            </div>
          </div>
        </header>);}
