export interface StorefrontExamples {
  whatsapp: string;
  payment: string;
  delivery: string;
}

const NIGERIA: StorefrontExamples = {
  whatsapp: "+234 803 000 0000",
  payment: "Bank transfer: Example Bank 0123456789 (Your Store Name)",
  delivery: "Delivery within Lagos, ₦1,500",
};

const CAMEROON: StorefrontExamples = {
  whatsapp: "+237 6 00 00 00 00",
  payment: "MTN MoMo 677 000 000 (Your Store Name)\nOrange Money 699 000 000",
  delivery: "Delivery within Douala, 1,000 FCFA",
};

const GENERIC: StorefrontExamples = {
  whatsapp: "+00 000 000 0000",
  payment: "Bank transfer or mobile money details (Your Store Name)",
  delivery: "Delivery area and fee",
};

export function storefrontExamplesFor(currency?: string | null): StorefrontExamples {
  switch ((currency ?? "").toUpperCase()) {
    case "NGN":
      return NIGERIA;
    case "XAF":
      return CAMEROON;
    default:
      return GENERIC;
  }
}
