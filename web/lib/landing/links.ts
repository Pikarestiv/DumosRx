export const SALES_WHATSAPP_DISPLAY = "0913 741 5823";
export const SALES_WHATSAPP_URL = process.env.NEXT_PUBLIC_SALES_WHATSAPP_URL || "https://wa.me/2349137415823";

export const REGISTER_PATH = "/register/";
export const LOGIN_PATH = "/login/";
export const SUPPORT_PATH = "/support/";

export const registerForPlan = (plan: string) => `${REGISTER_PATH}?plan=${plan}`;

export const guidePath = (slug: string) => `/guides/${slug}/`;

export const storefrontPath = (slug: string) => `/s/${slug}/`;
