// src/utils/orderOptions.js
//
// Tax / CD Flag / Price options shared by:
//   - the END USER's Cart Checkout page (where these are chosen), and
//   - Marketing Review (Checker / Approver), where they are VIEW-ONLY.
// The Tax codes must match AllocationController::TAX_TEMPLATE_CODES on the server.

export const TAX_TEMPLATES = [
    { code: "301", remark: "Domestic within TN" },
    { code: "302", remark: "Domestic Outside TN" },
    { code: "307", remark: "Domestic within TN without Discount Primary Qty" },
    { code: "308", remark: "Domestic Outside TN without Discount" },
    { code: "341", remark: "Domestic within TN with insurance no CD" },
    { code: "342", remark: "Domestic Outside TN without insurance no CD" },
    { code: "344", remark: "Domestic within TN with insurance and with CD" },
    { code: "345", remark: "Domestic Outside TN without insurance and with CD" },
    { code: "401", remark: "Domestic within TN without insurance and no CD" },
    { code: "408", remark: "Domestic Outside TN without insurance and no CD" },
    { code: "444", remark: "Domestic within TN with insurance and 2% CD" },
    { code: "445", remark: "Domestic Outside TN with insurance and 2% CD" },
    { code: "446", remark: "Domestic within TN with insurance and 1.5% CD" },
    { code: "447", remark: "Domestic within TN without insurance WITH CD 3%" },
];

// Payment method codes (code + long description). The end user picks one per garment type.
export const PAYMENT_METHODS = [
    { code: "001", remark: "100 % Advance Payment" },
    { code: "01",  remark: "100% Advance Payment" },
    { code: "09",  remark: "35 Days Credit" },
    { code: "010", remark: "45 Days Credit" },
    { code: "014", remark: "15 Days Credit" },
    { code: "015", remark: "35 Days Credit" },
    { code: "109", remark: "30 Days Credit" },
    { code: "110", remark: "60 Days Credit" },
    { code: "041", remark: "90 days credit from the date of invoice" },
    { code: "051", remark: "30 days from the date of invoice (Direct)" },
    { code: "052", remark: "60 days from the date of invoice (Direct)" },
    { code: "C07", remark: "7 Days Credit" },
    { code: "S12", remark: "120 Days Credit" },
    { code: "053", remark: "45 Days Credit - Direct" },
    { code: "B00", remark: "100% Advance payment" },
    { code: "Y61", remark: "60 Days From the Date of Invoice" },
    { code: "003", remark: "15 Days from the date of Invoice" },
    { code: "112", remark: "105 Days Credit" },
    { code: "R10", remark: "110 Days Credit" },
    { code: "D25", remark: "25 days 3% CD is Eligible" },
];

export const paymentRemark = (code) =>
    PAYMENT_METHODS.find((p) => p.code === String(code))?.remark || "";

export const taxRemark = (code) =>
    TAX_TEMPLATES.find((t) => t.code === String(code))?.remark || "";

// Fallback Price codes if the server can't reach Oracle PRICELIST.
export const DEFAULT_PRICE_OPTIONS = ["TLODOM", "DOMESTIC"];

// ── Per-type defaults + type lookup (used by Product Selection and Cart Checkout) ──
export const DEFAULT_CD_FLAG = "No";
export const DEFAULT_PRICE = "DOMESTIC";

// The garment types that each get their OWN Tax / CD Flag / Price.
export const OPTION_TYPES = ["Dhoti", "Blouse", "Uniform Shirting", "Uniform Suiting"];

const DHOTI_FAMILY = new Set(["dhoti", "dothi", "cotton dhoti grey", "cotton dhoti fabric", "bo grey - dhothies", "bo fabric - dhothies"]);

// A product's SubType -> one of OPTION_TYPES (or "Others").
export function optionTypeOf(subType) {
    const s = String(subType || "").trim().toLowerCase();
    if (DHOTI_FAMILY.has(s)) return "Dhoti";
    if (s === "blouse") return "Blouse";
    if (s === "uniform shirting") return "Uniform Shirting";
    if (s === "uniform suiting") return "Uniform Suiting";
    return "Others";
}

export const blankTypeOptions = () => ({ taxTemplate: "", paymentMethod: "", cdFlag: DEFAULT_CD_FLAG, priceListCode: DEFAULT_PRICE });

// Default metres per piece (own "Default Mtr" dropdown on Product Selection). Add more presets here later.
export const MTR_PRESETS = [
    { value: "14", label: "Blouse : 14 Mtr", mtr: 14, type: "Blouse" },
];