import { describe, it, expect } from "vitest";
import { isInAppBrowser, isIosDevice, isIosSafari, recommendedBrowser } from "@/lib/utils/platform";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iphoneFacebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.107;FBBV/1;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/80]",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556; 658330515)",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36",
  androidWebView:
    "Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36",
  androidWhatsApp:
    "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 WhatsApp/2.24.25.78",
  androidTikTok:
    "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36 musical_ly_2023607030 BytedanceWebview/d8a21c6",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
};

describe("isInAppBrowser", () => {
  it.each([
    ["Facebook on iPhone", UA.iphoneFacebook],
    ["Instagram on iPhone", UA.iphoneInstagram],
    ["a bare Android WebView", UA.androidWebView],
    ["WhatsApp on Android", UA.androidWhatsApp],
    ["TikTok on Android", UA.androidTikTok],
  ])("flags %s", (_label, ua) => {
    expect(isInAppBrowser(ua)).toBe(true);
  });

  it.each([
    ["Safari on iPhone", UA.iphoneSafari],
    ["Chrome on iPhone", UA.iphoneChrome],
    ["Chrome on Android", UA.androidChrome],
    ["Edge on Windows", UA.windowsEdge],
    ["Safari on a Mac", UA.macSafari],
  ])("leaves %s alone", (_label, ua) => {
    expect(isInAppBrowser(ua)).toBe(false);
  });
});

describe("iOS detection", () => {
  it("treats an iPad reporting a Mac user agent with touch as iOS, but not a real Mac", () => {
    expect(isIosDevice(UA.macSafari, 5)).toBe(true);
    expect(isIosDevice(UA.macSafari, 0)).toBe(false);
    expect(isIosDevice(UA.iphoneChrome, 5)).toBe(true);
  });

  it("only counts real Safari as iOS Safari", () => {
    expect(isIosSafari(UA.iphoneSafari)).toBe(true);
    expect(isIosSafari(UA.iphoneChrome)).toBe(false);
    expect(isIosSafari(UA.iphoneFacebook)).toBe(false);
  });
});

describe("recommendedBrowser", () => {
  it("recommends Safari on iOS, Chrome on Android and Edge on desktop", () => {
    expect(recommendedBrowser(UA.iphoneFacebook, 5)).toBe("safari");
    expect(recommendedBrowser(UA.androidWhatsApp, 5)).toBe("chrome");
    expect(recommendedBrowser(UA.windowsEdge, 0)).toBe("edge");
  });
});
