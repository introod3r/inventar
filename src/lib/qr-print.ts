import QRCode from "qrcode";
import { THERMAL_LABEL_DIMENSIONS, type ThermalLabelSize } from "./thermal/types";

export interface QrItem {
  code: string | null | undefined;
  name: string | null | undefined;
  serial?: string | null | undefined;
}

export type QrLayout =
  | "a4_24"
  | "a4_40"
  | "thermal_single"
  | "thermal_custom"
  | `thermal_${ThermalLabelSize}`;

export interface QrPrintOptions {
  layout?: QrLayout;
  customWidthMm?: number;
  customHeightMm?: number;
  safeMarginMm?: number;
  showCode?: boolean;
  showName?: boolean;
  showSerial?: boolean;
  showCompany?: boolean;
  companyName?: string;
  codeType?: "qr" | "barcode" | "both";
}

function escapeHtml(s: string | null | undefined): string {
  if (s == null) return "";
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function clampNumber(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || Number.isNaN(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

/**
 * Generates a high-resolution monochrome QR data URL suitable for 300 DPI thermal print heads (e.g. Brother QL).
 */
export async function generateQrDataUrl(text: string | null | undefined, widthPx = 480): Promise<string> {
  const cleanText = text?.trim() || "BEZ-SIFRE";
  return QRCode.toDataURL(cleanText, {
    margin: 1,
    width: widthPx,
    errorCorrectionLevel: "M",
    color: {
      dark: "#000000",
      light: "#ffffff",
    },
  });
}

function resolveThermalSpec(options: QrPrintOptions): {
  widthMm: number;
  heightMm: number;
  safeMarginMm: number;
} {
  const layout = options.layout ?? "a4_24";
  if (layout === "thermal_custom") {
    const widthMm = clampNumber(options.customWidthMm, 15, 105, 62);
    const heightMm = clampNumber(options.customHeightMm, 15, 300, 29);
    const safeMarginMm = clampNumber(options.safeMarginMm, 1.5, 6, 2);
    return { widthMm, heightMm, safeMarginMm };
  }

  const sizeKey = layout.replace(/^thermal_/, "") as ThermalLabelSize;
  const preset = THERMAL_LABEL_DIMENSIONS[sizeKey];
  if (preset) {
    return {
      widthMm: preset.widthMm,
      heightMm: preset.heightMm,
      safeMarginMm: clampNumber(options.safeMarginMm ?? preset.safeMarginMm, 1.5, 6, 2),
    };
  }

  // Legacy fallback for thermal_single
  return {
    widthMm: 58,
    heightMm: 40,
    safeMarginMm: clampNumber(options.safeMarginMm, 1.5, 6, 2),
  };
}

function openSafePrintDocument(html: string): void {
  const w = window.open("", "_blank", "width=900,height=1200");
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    return;
  }

  // Fallback when mobile/Safari/browser popup blocker prevents window.open
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
  }

  setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 60000);
}

/**
 * Open a print window (with hidden iframe fallback) with safe layout options for QR labels.
 */
export async function printQrSheet(items: QrItem[], options: QrPrintOptions = {}) {
  if (!items.length) return;

  const {
    layout = "a4_24",
    showCode = true,
    showName = true,
    showSerial = true,
    showCompany = false,
    companyName = "INVENTAR",
  } = options;

  const isThermal = layout.startsWith("thermal_");
  const dataUrls = await Promise.all(
    items.map((i) => generateQrDataUrl(i.code, isThermal ? 480 : 320)),
  );

  let gridStyle = "";
  let cellStyle = "";
  let pageStyle = "";
  let thermalWidth = 58;
  let thermalHeight = 40;
  let safeMargin = 2;
  let isVerticalThermal = false;
  let qrBoxMm = 20;

  if (isThermal) {
    const spec = resolveThermalSpec(options);
    thermalWidth = spec.widthMm;
    thermalHeight = spec.heightMm;
    safeMargin = spec.safeMarginMm;
    isVerticalThermal = thermalHeight > thermalWidth * 1.15;

    const innerWidth = Math.max(10, thermalWidth - safeMargin * 2);
    const innerHeight = Math.max(10, thermalHeight - safeMargin * 2);
    qrBoxMm = isVerticalThermal
      ? Math.min(innerWidth - 2, innerHeight * 0.48, 42)
      : Math.min(innerHeight - 1, innerWidth * 0.42, 40);
    qrBoxMm = Math.max(12, Math.round(qrBoxMm * 10) / 10);

    pageStyle = `@page { size: ${thermalWidth}mm ${thermalHeight}mm; margin: 0; }`;
    gridStyle = `display: flex; flex-direction: column; gap: 0; width: ${thermalWidth}mm;`;
    cellStyle = `
      width: ${thermalWidth}mm;
      height: ${thermalHeight}mm;
      padding: ${safeMargin}mm;
      box-sizing: border-box;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
      display: flex;
      flex-direction: ${isVerticalThermal ? "column" : "row"};
      align-items: center;
      justify-content: ${isVerticalThermal ? "center" : "flex-start"};
      text-align: ${isVerticalThermal ? "center" : "left"};
      gap: ${thermalHeight >= 40 ? "2.5mm" : "1.8mm"};
      border: none;
      background: #ffffff;
      color: #000000;
    `;
  } else if (layout === "a4_40") {
    pageStyle = `@page { size: A4 portrait; margin: 6mm; }`;
    gridStyle = `display: grid; grid-template-columns: repeat(4, 1fr); gap: 2.5mm;`;
    cellStyle = `
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 2.5mm;
      display: flex;
      align-items: center;
      gap: 2mm;
      page-break-inside: avoid;
      min-height: 24mm;
    `;
  } else {
    // Default: a4_24 (3 columns x 8 rows)
    pageStyle = `@page { size: A4 portrait; margin: 8mm; }`;
    gridStyle = `display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm;`;
    cellStyle = `
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 4mm;
      display: flex;
      align-items: center;
      gap: 3mm;
      page-break-inside: avoid;
      min-height: 30mm;
    `;
  }

  const cells = items
    .map(
      (it, idx) => `
      <div class="cell">
        <img src="${dataUrls[idx]}" alt="${escapeHtml(it.code || 'QR')}" />
        <div class="meta">
          ${showCompany ? `<div class="company">${escapeHtml(companyName)}</div>` : ""}
          ${showCode ? `<div class="code">${escapeHtml(it.code || "BEZ-ŠIFRE")}</div>` : ""}
          ${showName ? `<div class="name">${escapeHtml(it.name || "Bez naziva")}</div>` : ""}
          ${showSerial && it.serial ? `<div class="sn">S/N: ${escapeHtml(it.serial)}</div>` : ""}
        </div>
      </div>`,
    )
    .join("");

  const html = `<!doctype html>
<html><head><meta charset="utf-8"/><title>QR Nalepnice (${items.length})</title>
<style>
  ${pageStyle}
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    color: #0f172a;
    ${isThermal ? `width: ${thermalWidth}mm;` : ""}
  }
  .grid { ${gridStyle} }
  .cell { ${cellStyle} }
  ${isThermal ? `.cell:not(:last-child) { break-after: page; page-break-after: always; }` : ""}
  .cell img {
    width: ${isThermal ? `${qrBoxMm}mm` : layout === "a4_40" ? "20mm" : "26mm"};
    height: ${isThermal ? `${qrBoxMm}mm` : layout === "a4_40" ? "20mm" : "26mm"};
    flex-shrink: 0;
    display: block;
    ${isThermal ? "image-rendering: pixelated;" : ""}
  }
  .meta {
    font-size: ${isThermal ? (thermalHeight >= 50 ? "9pt" : thermalHeight > 30 ? "8pt" : "7pt") : layout === "a4_40" ? "8pt" : "9pt"};
    line-height: 1.2;
    min-width: 0;
    ${isVerticalThermal ? "width: 100%;" : "flex: 1;"}
    overflow: hidden;
  }
  .company {
    font-size: ${isThermal ? (thermalHeight >= 50 ? "7.5pt" : "6.5pt") : "7pt"};
    font-weight: 700;
    text-transform: uppercase;
    color: ${isThermal ? "#000000" : "#64748b"};
    margin-bottom: 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-weight: 700;
    color: ${isThermal ? "#000000" : "#0284c7"};
    font-size: ${isThermal ? (thermalHeight >= 50 ? "11pt" : thermalHeight > 30 ? "9.5pt" : "8.5pt") : "inherit"};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .name {
    margin-top: 1px;
    font-weight: 600;
    color: ${isThermal ? "#000000" : "#0f172a"};
    word-break: break-word;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: ${isThermal && thermalHeight >= 55 ? 3 : 2};
    -webkit-box-orient: vertical;
  }
  .sn {
    color: ${isThermal ? "#000000" : "#64748b"};
    font-size: ${isThermal ? (thermalHeight >= 50 ? "7.5pt" : "6.5pt") : "7.5pt"};
    margin-top: 1px;
    font-family: monospace;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style></head>
<body>
  <div class="grid">${cells}</div>
  <script>
    (function() {
      var printed = false;
      function triggerPrint() {
        if (printed) return;
        printed = true;
        try {
          window.focus();
          window.print();
        } catch (e) {}
      }
      window.addEventListener("afterprint", function() {
        if (window.opener) {
          setTimeout(function() { window.close(); }, 300);
        }
      });
      window.onload = function() {
        var imgs = Array.prototype.slice.call(document.images || []);
        var waitImgs = Promise.all(imgs.map(function(img) {
          if (img.complete) return Promise.resolve();
          return new Promise(function(res) {
            img.onload = res;
            img.onerror = res;
          });
        }));
        var waitFonts = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
        Promise.all([waitImgs, waitFonts]).then(function() {
          requestAnimationFrame(function() {
            requestAnimationFrame(triggerPrint);
          });
        });
      };
    })();
  </script>
</body></html>`;

  openSafePrintDocument(html);
}
