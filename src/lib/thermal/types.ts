/**
 * Thermal Printer Engine Types & Constants
 * Supports both ESC/POS (receipt/slip) and TSPL (label) thermal printers.
 */

/**
 * Receipt/revers paper width in mm:
 * - 58 / 80: POS thermal receipt rolls
 * - 210: Standard A4 sheet (210 × 297 mm) for laser/Wi-Fi/inkjet printers
 */
export type ThermalRollWidth = 58 | 80 | 210;

export type ThermalLabelSize =
  | "50x30"
  | "58x40"
  | "60x40"
  | "40x25"
  | "80x50"
  | "dk_11209"
  | "dk_11201"
  | "dk_22205"
  | "dk_11202";

export interface LabelDimension {
  id: ThermalLabelSize;
  name: string;
  widthMm: number;
  heightMm: number;
  description: string;
  brand?: "generic" | "brother_dk";
  dkCode?: string;
  safeMarginMm?: number;
}

export const THERMAL_LABEL_DIMENSIONS: Record<ThermalLabelSize, LabelDimension> = {
  dk_11209: {
    id: "dk_11209",
    name: "DK-11209 (62 × 29 mm)",
    widthMm: 62,
    heightMm: 29,
    description: "Brother QL mali format za opremu, kablove i manje uređaje (800/rolni)",
    brand: "brother_dk",
    dkCode: "DK-11209",
    safeMarginMm: 2,
  },
  dk_11201: {
    id: "dk_11201",
    name: "DK-11201 (90 × 29 mm)",
    widthMm: 90,
    heightMm: 29,
    description: "Brother QL standardni adresni format za miksete, zvučnike i kofere (400/rolni)",
    brand: "brother_dk",
    dkCode: "DK-11201",
    safeMarginMm: 2,
  },
  dk_22205: {
    id: "dk_22205",
    name: "DK-22205 (62 × 40 mm)",
    widthMm: 62,
    heightMm: 40,
    description: "Brother QL kontinualna traka 62 mm sa automatskim sečenjem na 40 mm",
    brand: "brother_dk",
    dkCode: "DK-22205",
    safeMarginMm: 2,
  },
  dk_11202: {
    id: "dk_11202",
    name: "DK-11202 (100 × 62 mm)",
    widthMm: 100,
    heightMm: 62,
    description: "Brother QL velika etiketa za flight case sanduke i rek ormane (300/rolni)",
    brand: "brother_dk",
    dkCode: "DK-11202",
    safeMarginMm: 2.5,
  },
  "50x30": {
    id: "50x30",
    name: "50 × 30 mm",
    widthMm: 50,
    heightMm: 30,
    description: "Industrijski standard za opremu i magacin",
    brand: "generic",
    safeMarginMm: 2,
  },
  "58x40": {
    id: "58x40",
    name: "58 × 40 mm",
    widthMm: 58,
    heightMm: 40,
    description: "Standardna artikl nalepnica",
    brand: "generic",
    safeMarginMm: 2,
  },
  "60x40": {
    id: "60x40",
    name: "60 × 40 mm",
    widthMm: 60,
    heightMm: 40,
    description: "Koferi, rek ormani i zvučnički kabineti",
    brand: "generic",
    safeMarginMm: 2,
  },
  "40x25": {
    id: "40x25",
    name: "40 × 25 mm",
    widthMm: 40,
    heightMm: 25,
    description: "Kompaktna etiketa za kablove i mikrofone",
    brand: "generic",
    safeMarginMm: 1.5,
  },
  "80x50": {
    id: "80x50",
    name: "80 × 50 mm",
    widthMm: 80,
    heightMm: 50,
    description: "Velika detaljna etiketa sa opisom i logotipom",
    brand: "generic",
    safeMarginMm: 2.5,
  },
};

export type ThermalConnectionMode = "browser" | "serial" | "bluetooth";

export interface ThermalReceiptItem {
  code: string;
  name: string;
  serialNumber?: string | null;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
}

export interface ThermalReceiptData {
  reversCode: string;
  eventName?: string | null;
  clientName?: string | null;
  checkedOutTo: string;
  checkedOutAt: string;
  expectedReturnAt?: string | null;
  conditionOut?: string | null;
  notes?: string | null;
  items: ThermalReceiptItem[];
  signatureDataUrl?: string | null;
  company: {
    name: string;
    pib?: string;
    mb?: string;
    phone?: string;
    address?: string;
    city?: string;
    disclaimer?: string;
  };
}

export interface ThermalPrintResult {
  success: boolean;
  message?: string;
  bytesSent?: number;
}
