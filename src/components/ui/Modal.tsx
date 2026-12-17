"use client";

import { useEffect, useRef, useId, useState } from "react";

const openDialogs: HTMLDialogElement[] = [];

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export function Modal({ isOpen, onClose, title, children }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [opening, setOpening] = useState(() => ({
    isOpen,
    opener:
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null,
  }));
  if (opening.isOpen !== isOpen) {
    setOpening({
      isOpen,
      opener:
        isOpen &&
        typeof document !== "undefined" &&
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
    });
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    // Capture before React commits descendant autofocus to retain the trigger.
    const opener = opening.opener;
    openDialogs.push(dialog);
    dialog.showModal();

    return () => {
      const wasTopmost = openDialogs.at(-1) === dialog;
      const index = openDialogs.indexOf(dialog);
      if (index !== -1) openDialogs.splice(index, 1);
      const active = document.activeElement;
      const focusWasInDialog =
        !active || active === document.body || dialog.contains(active);
      dialog.close();
      const remainingDialog = openDialogs.at(-1);
      if (
        wasTopmost &&
        focusWasInDialog &&
        opener?.isConnected &&
        (!remainingDialog || remainingDialog.contains(opener))
      ) {
        opener.focus();
      }
    };
  }, [isOpen, opening.opener]);

  // Handle clicking outside to close
  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="backdrop:bg-black/50 backdrop:backdrop-blur-sm m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-neutral-200 bg-white p-0 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900 text-neutral-900 dark:text-neutral-50"
      onClick={handleBackdropClick}
      onClose={onClose}
    >
      <div className="flex h-14 items-center justify-between border-b border-neutral-100 px-6 dark:border-neutral-800">
        <h3 id={titleId} className="text-lg font-semibold">
          {title}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:hover:text-neutral-50"
          aria-label="Close"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 6 6 18" />
            <path d="M6 6 18 18" />
          </svg>
        </button>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
}
