import { screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { request, storeRow } from "./admin-stores";

export const minted: Array<[string, unknown]> = [];
export const responses = new Map<string, () => Promise<unknown>>();

export function wireSignInEndpoints() {
  const list = request.getMockImplementation();
  request.mockImplementation(((url: string, options?: unknown) => {
    const respond = responses.get(url);
    if (respond) {
      minted.push([url, options]);
      return respond();
    }
    return list ? list(url, options as never) : Promise.reject({ response: { status: 404 } });
  }) as never);
}

export const zobia = () =>
  storeRow({ owner_id: "owner-1", owner_has_email: true, owner_whatsapp: "2348000000011", owner_phone: "0800 000 0011" });

export async function openHelp(user: ReturnType<typeof userEvent.setup>, storeName = "Zobia Pharmacy") {
  const [trigger] = await screen.findAllByRole("button", { name: `Actions for ${storeName}` });
  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "Help them sign in" }));
  return screen.findByRole("dialog", { name: "Help them sign in" });
}
