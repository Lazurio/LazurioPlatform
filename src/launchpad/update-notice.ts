type Notice = Readonly<{
  panel: Pick<HTMLElement, "hidden">;
  update: Pick<HTMLButtonElement, "addEventListener" | "disabled">;
  later: Pick<HTMLButtonElement, "addEventListener">;
  storage: () => Pick<Storage, "getItem" | "setItem">;
  apply: (version: string) => void;
}>;

const lastOffered = "lazurio.apps.update-notice";

export function createUpdateNotice({
  panel,
  update,
  later,
  storage,
  apply,
}: Notice) {
  let displayed: string | null = null;

  function firstOffer(version: string): boolean {
    try {
      // Storage is local to this Environment's origin. Record when shown so
      // reload, another route or another tab won't bring back the same offer.
      const preferences = storage();
      if (preferences.getItem(lastOffered) === version) return false;
      preferences.setItem(lastOffered, version);
      return true;
    } catch {
      // Without persistence the sidebar still works and the notice cannot nag.
      return false;
    }
  }

  function dismiss() {
    displayed = null;
    panel.hidden = true;
    update.disabled = true;
  }

  later.addEventListener("click", dismiss);
  update.addEventListener("click", () => {
    if (displayed === null || update.disabled) return;
    const version = displayed;
    dismiss();
    apply(version);
  });

  return {
    show(version: string | null, actionable: boolean) {
      if (version !== displayed) {
        displayed =
          version !== null && actionable && firstOffer(version)
            ? version
            : null;
      }
      panel.hidden = displayed === null;
      update.disabled = displayed === null || !actionable;
    },
  };
}
