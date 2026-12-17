import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({
  remove: vi.fn(),
  error: vi.fn(),
  transition: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useTransition: () => [false, mocks.transition],
}));
vi.mock("@/app/actions/user", () => ({ deleteAccount: mocks.remove }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));
import { SettingsView } from "@/app/dashboard/settings/SettingsView";
it("passes successful server redirects through without a failure toast", async () => {
  const redirect = { digest: "NEXT_REDIRECT;replace;/;303;" };
  mocks.remove.mockRejectedValueOnce(redirect);
  render(<SettingsView />);
  fireEvent.click(screen.getByRole("button", { name: /^Delete Account$/ }));
  fireEvent.click(
    screen.getByRole("button", { name: "Yes, Delete My Account" }),
  );
  const action = mocks.transition.mock.calls[0][0] as () => Promise<void>;
  await expect(action()).rejects.toBe(redirect);
  expect(mocks.error).not.toHaveBeenCalled();
});
