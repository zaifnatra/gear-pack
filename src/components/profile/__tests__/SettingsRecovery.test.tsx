import { expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsView } from "@/app/dashboard/settings/SettingsView";
const mocks = vi.hoisted(() => ({ remove: vi.fn(), error: vi.fn() }));
vi.mock("@/app/actions/user", () => ({ deleteAccount: mocks.remove }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));
it("recovers from an interrupted deletion action and allows retry", async () => {
  mocks.remove
    .mockRejectedValueOnce(new Error("Disconnected"))
    .mockResolvedValueOnce({ error: "Retry failed safely" });
  render(<SettingsView />);
  await userEvent.click(
    screen.getByRole("button", { name: /^Delete Account$/ }),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Yes, Delete My Account" }),
  );
  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith(
      "Could not finish account deletion. Please try again.",
    ),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Yes, Delete My Account" }),
  );
  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith("Retry failed safely"),
  );
});

it("starts only one deletion and keeps confirmation visible while pending", async () => {
  let finish!: (value: unknown) => void;
  mocks.remove.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { fireEvent, act } = await import("@testing-library/react");
  mocks.remove.mockClear();
  render(<SettingsView />);
  await userEvent.click(
    screen.getByRole("button", { name: /^Delete Account$/ }),
  );
  const confirm = screen.getByRole("button", {
    name: "Yes, Delete My Account",
  });
  const cancel = screen.getByRole("button", { name: "Cancel" });
  act(() => {
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(cancel);
  });
  expect(mocks.remove).toHaveBeenCalledTimes(1);
  expect(cancel).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Deleting..." }),
  ).toBeInTheDocument();
  await act(async () => finish({ error: "Try again" }));
  expect(cancel).not.toBeDisabled();
});

it.each(["account", "unmount"])("ignores late deletion failure after %s changes", async change => {
  let finish!: (value: unknown) => void;
  mocks.remove.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  mocks.error.mockClear();
  const view = render(<SettingsView actorId="first" />);
  await userEvent.click(screen.getByRole("button", { name: /^Delete Account$/ }));
  await userEvent.click(screen.getByRole("button", { name: "Yes, Delete My Account" }));
  if (change === "unmount") view.unmount();
  else view.rerender(<SettingsView actorId="second" />);
  const { act } = await import("@testing-library/react");
  await act(async () => finish({ error: "Old private failure" }));
  expect(mocks.error).not.toHaveBeenCalled();
  if (change === "account") {
    expect(screen.queryByRole("button", { name: "Yes, Delete My Account" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Delete Account$/ })).toBeEnabled();
  }
});
