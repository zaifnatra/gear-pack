import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Modal } from "../Modal";

// Model native opening focus without native restoration, so the component's
// cleanup is exercised when React removes an open dialog.
beforeEach(() => {
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
    function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
      this.querySelector<HTMLButtonElement>("button")?.focus();
    },
  );
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.removeAttribute("open");
  });
});
afterEach(() => vi.restoreAllMocks());

describe("Modal focus and dismissal", () => {
  it("restores the opener when dialog content uses React autofocus", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const view = render(
      <Modal isOpen onClose={() => {}} title="Search">
        <input aria-label="Search" autoFocus />
      </Modal>,
    );
    view.rerender(
      <Modal isOpen={false} onClose={() => {}} title="Search">
        <input aria-label="Search" autoFocus />
      </Modal>,
    );
    expect(opener).toHaveFocus();
    opener.remove();
  });
  it("captures a fresh opener on each open transition before autofocus", () => {
    const first = document.createElement("button");
    const second = document.createElement("button");
    document.body.append(first, second);
    const content = <input aria-label="Search" autoFocus />;
    const view = render(
      <Modal isOpen={false} onClose={() => {}} title="Search">
        {content}
      </Modal>,
    );
    first.focus();
    view.rerender(
      <Modal isOpen onClose={() => {}} title="Search">
        {content}
      </Modal>,
    );
    view.rerender(
      <Modal isOpen={false} onClose={() => {}} title="Search">
        {content}
      </Modal>,
    );
    expect(first).toHaveFocus();
    second.focus();
    view.rerender(
      <Modal isOpen onClose={() => {}} title="Search">
        {content}
      </Modal>,
    );
    view.rerender(
      <Modal isOpen={false} onClose={() => {}} title="Search">
        {content}
      </Modal>,
    );
    expect(second).toHaveFocus();
    first.remove();
    second.remove();
  });
  it.each(["close", "unmount"])(
    "restores the connected opener on %s",
    (mode) => {
      const opener = document.createElement("button");
      document.body.append(opener);
      opener.focus();
      const view = render(
        <Modal isOpen onClose={() => {}} title="Cover">
          Content
        </Modal>,
      );
      expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
      if (mode === "close")
        view.rerender(
          <Modal isOpen={false} onClose={() => {}} title="Cover">
            Content
          </Modal>,
        );
      else view.unmount();
      expect(opener).toHaveFocus();
      opener.remove();
    },
  );

  it("handles native Escape cancellation and restores focus when the owner closes it", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const view = render(
      <Modal isOpen onClose={onClose} title="Cover">
        Content
      </Modal>,
    );
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(screen.getByRole("dialog", { name: "Cover" }), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass(
      "h-11",
      "w-11",
    );
    view.rerender(
      <Modal isOpen={false} onClose={onClose} title="Cover">
        Content
      </Modal>,
    );
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("returns to the parent dialog after a nested dialog closes", () => {
    const view = render(
      <Modal isOpen onClose={() => {}} title="Parent">
        <button>Open child</button>
      </Modal>,
    );
    const opener = screen.getByRole("button", { name: "Open child" });
    opener.focus();
    const child = render(
      <Modal isOpen onClose={() => {}} title="Child">
        Content
      </Modal>,
    );
    expect(
      within(screen.getByRole("dialog", { name: "Child" })).getByRole(
        "button",
        { name: "Close" },
      ),
    ).toHaveFocus();
    child.unmount();
    expect(opener).toHaveFocus();
    view.unmount();
  });

  it("does not steal focus from a newer dialog when an older one unmounts", () => {
    const older = render(
      <Modal isOpen onClose={() => {}} title="Older">
        Content
      </Modal>,
    );
    const newer = render(
      <Modal isOpen onClose={() => {}} title="Newer">
        Content
      </Modal>,
    );
    const close = within(
      screen.getByRole("dialog", { name: "Newer" }),
    ).getByRole("button", { name: "Close" });
    older.unmount();
    expect(close).toHaveFocus();
    newer.unmount();
  });

  it("does not restore a removed opener or move deliberately changed focus", () => {
    const opener = document.createElement("button");
    const destination = document.createElement("button");
    document.body.append(opener, destination);
    opener.focus();
    const focus = vi.spyOn(opener, "focus");
    const view = render(
      <Modal isOpen onClose={() => {}} title="Cover">
        Content
      </Modal>,
    );
    opener.remove();
    destination.focus();
    view.unmount();
    expect(focus).not.toHaveBeenCalled();
    expect(destination).toHaveFocus();
    destination.remove();
  });
});
