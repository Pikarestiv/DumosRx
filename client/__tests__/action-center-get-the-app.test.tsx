import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { buildGetTheAppAlert } from "@/lib/hooks/get-the-app-alert";
import { useInstallPrompt } from "@/lib/hooks/use-install-prompt";

const { toastInfo } = vi.hoisted(() => ({ toastInfo: vi.fn() }));
vi.mock("sonner", () => ({ toast: { info: toastInfo } }));

const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const LINUX_FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
}

function renderCard() {
  return renderHook(() => {
    const { canInstall, promptInstall } = useInstallPrompt();
    return buildGetTheAppAlert(canInstall, promptInstall);
  });
}

describe("Get the App action card", () => {
  beforeEach(() => toastInfo.mockClear());

  it("falls back to the download options when there is no way to install in place", () => {
    setUserAgent(LINUX_FIREFOX);

    const { result } = renderCard();

    expect(result.current.onAction).toBeUndefined();
    expect(result.current.actionRoute).toBe("/settings/system");
  });

  it("sends iPhone Chrome to the download options, where Settings explains Safari is needed", () => {
    setUserAgent(IPHONE_CHROME);

    const { result } = renderCard();

    expect(result.current.actionRoute).toBe("/settings/system");
  });

  it("tells iPhone Safari users to use Share, then Add to Home Screen", () => {
    setUserAgent(IPHONE_SAFARI);

    const { result } = renderCard();

    expect(result.current.description).toBe("Tap Share, then Add to Home Screen.");
    expect(result.current.secondaryAction).toEqual({ label: "Desktop download", route: "/settings/system" });
    result.current.onAction?.();
    expect(toastInfo).toHaveBeenCalledWith("Tap Share, then Add to Home Screen");
  });

  it("opens the browser's own install prompt once the browser offers one", async () => {
    setUserAgent(ANDROID_CHROME);
    const { result } = renderCard();
    const prompt = vi.fn(() => Promise.resolve());

    act(() => {
      window.dispatchEvent(
        Object.assign(new Event("beforeinstallprompt"), {
          prompt,
          userChoice: Promise.resolve({ outcome: "accepted" as const }),
        }),
      );
    });
    await waitFor(() => expect(result.current.title).toBe("Install the App"));

    expect(result.current.actionRoute).toBeUndefined();
    expect(result.current.secondaryAction).toEqual({ label: "Desktop download", route: "/settings/system" });
    await act(async () => {
      result.current.onAction?.();
      await Promise.resolve();
    });
    expect(prompt).toHaveBeenCalledTimes(1);
  });
});
