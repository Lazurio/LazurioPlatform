/** Plain Chat navigation, as on the sidebar. The app can take over a
 * normal click. The browser owns modified clicks and the fallback. */
export function chatLink(
  { label, href }: Readonly<{ label: string; href: string }>,
  className = "button",
): HTMLAnchorElement {
  const link = document.createElement("a");
  link.className = className;
  link.textContent = label;
  link.href = href;
  link.addEventListener("click", (event) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const asked = new CustomEvent("lazurio-app", {
      detail: { app: "chat", href },
      cancelable: true,
    });
    document.dispatchEvent(asked);
    if (asked.defaultPrevented) event.preventDefault();
  });
  return link;
}
