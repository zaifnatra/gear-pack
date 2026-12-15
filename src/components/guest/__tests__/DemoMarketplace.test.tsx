import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DemoMarketplace } from "../DemoMarketplace";

it("keeps demo reservations across browsing, lets you cancel, and opens demo chat", async () => {
  const onChat = vi.fn();
  render(<DemoMarketplace onChat={onChat} />);
  expect(
    screen.getByText("Sample listings · local pickup"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Live marketplace" }),
  ).toHaveAttribute("href", "/marketplace");
  await userEvent.click(
    screen.getByRole("button", { name: "Open Two-person tent" }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Reserve item" }));
  expect(screen.getByRole("status")).toHaveTextContent(
    "Reserved in this demo.",
  );
  await userEvent.click(screen.getByRole("button", { name: "All listings" }));
  await userEvent.click(
    screen.getByRole("button", { name: "Open Pocket stove" }),
  );
  expect(
    screen.getByRole("button", { name: "Reserve item" }),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "All listings" }));
  await userEvent.click(
    screen.getByRole("button", { name: "Open Two-person tent" }),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Cancel reservation" }),
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "Demo reservation cancelled.",
  );
  expect(
    screen.getByRole("button", { name: "Reserve item" }),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Contact seller" }));
  expect(onChat).toHaveBeenCalledTimes(1);
  expect(onChat).toHaveBeenCalledWith("Alex", "Two-person tent");
});
