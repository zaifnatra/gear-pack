import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { SearchDialog } from "../SearchDialog";
import { GlobalSearchTrigger } from "../GlobalSearchTrigger";
const mocks = vi.hoisted(() => ({ search: vi.fn(), push: vi.fn() }));
vi.mock("@/app/actions/search", () => ({ searchGlobal: mocks.search }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("use-debounce", () => ({ useDebounce: (value: string) => [value] }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.search.mockResolvedValue({ success: true, results: [] });
});
it("clears private results on account changes and ignores the previous session response", async () => {
  let finish!: (value: unknown) => void;
  mocks.search.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const props = { isOpen: true, onClose: vi.fn() };
  const page = render(<SearchDialog {...props} currentUserId="old" />);
  await userEvent.type(
    screen.getByLabelText("Search gear, trips, and people"),
    "tent",
  );
  page.rerender(<SearchDialog {...props} currentUserId="new" />);
  expect(screen.getByLabelText("Search gear, trips, and people")).toHaveValue(
    "",
  );
  await act(async () =>
    finish({
      success: true,
      results: [
        { id: "private", type: "gear", title: "Old private gear", url: "/old" },
      ],
    }),
  );
  expect(screen.queryByText("Old private gear")).not.toBeInTheDocument();
});
it("clears search state when a dialog closes and reopens", async () => {
  const props = { onClose: vi.fn(), currentUserId: "owner" };
  const page = render(<SearchDialog {...props} isOpen />);
  await userEvent.type(
    screen.getByLabelText("Search gear, trips, and people"),
    "tent",
  );
  page.rerender(<SearchDialog {...props} isOpen={false} />);
  page.rerender(<SearchDialog {...props} isOpen />);
  expect(screen.getByLabelText("Search gear, trips, and people")).toHaveValue(
    "",
  );
});
it("closes the global search dialog on account transition", async () => {
  const page = render(<GlobalSearchTrigger currentUserId="old" />);
  await userEvent.click(
    screen.getByRole("button", { name: "Search gear, trips, and people" }),
  );
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  page.rerender(<GlobalSearchTrigger currentUserId="new" />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
});
