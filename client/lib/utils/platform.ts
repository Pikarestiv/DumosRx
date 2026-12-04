export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const isMatchMediaStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches;
  const isIosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const isTwa = typeof document !== "undefined" && document.referrer.startsWith("android-app://");
  return isMatchMediaStandalone || isIosStandalone || isTwa;
}

const IN_APP_BROWSER =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|LinkedInApp|Twitter|Snapchat|Pinterest|musical_ly|BytedanceWebview|TikTok|GSA\/|; wv\)/i;
const OTHER_IOS_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|mercury/i;

export function isInAppBrowser(userAgent: string): boolean {
  return IN_APP_BROWSER.test(userAgent);
}

export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  const isIpadOs = /Macintosh/.test(userAgent) && maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(userAgent) || isIpadOs;
}

export function isIosSafari(userAgent: string): boolean {
  return /Safari/.test(userAgent) && !OTHER_IOS_BROWSER.test(userAgent) && !isInAppBrowser(userAgent);
}

export function recommendedBrowser(userAgent: string, maxTouchPoints: number): "safari" | "chrome" | "edge" {
  if (isIosDevice(userAgent, maxTouchPoints)) return "safari";
  if (/Android/i.test(userAgent)) return "chrome";
  return "edge";
}
