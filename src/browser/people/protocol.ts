/** The people's view of the Environment browser (decision F39): the messages
 * between the view page in a person's tab and the view service on the
 * Environment, over `wss://browser.<…>/t/<id>/live`. One WebSocket shows one
 * remote tab. Text messages are JSON objects with a `t` member; frames are
 * binary (`encodeFrame`). Shared by the service and the page, so both sides
 * read one definition. */

/** The page area of the view in CSS pixels and its device pixel ratio. */
export type ViewSize = Readonly<{ width: number; height: number; dpr: number }>;

export const viewSizeLimits = Object.freeze({
  minWidth: 200,
  minHeight: 150,
  maxWidth: 3840,
  maxHeight: 2400,
  maxDpr: 3,
});

/** Modifier bits as CDP's `Input` domain counts them. */
export const modifierBits = Object.freeze({
  alt: 1,
  ctrl: 2,
  meta: 4,
  shift: 8,
});

export type MouseButton =
  | "none"
  | "left"
  | "middle"
  | "right"
  | "back"
  | "forward";

export type TouchPoint = Readonly<{ x: number; y: number; id: number }>;

/** How finely the view draws the remote page, the person's choice in the
 * bar (F39's addendum of 2026-10-13): Standard, the frames as they always
 * were, or Data saver, smaller frames for a slow connection. */
export type Picture = "standard" | "saver";

/** The pop-ups of a page's own controls that Chrome draws outside the page
 * (decision F39's addendum of 2026-11-14, #970): a screencast never shows
 * them, so the view shows its own in their place. */
export const pickerKinds = [
  "select",
  "datalist",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
  "color",
] as const;
export type PickerKind = (typeof pickerKinds)[number];

/** One choice of a picker: for a `<select>` an option by its index among the
 * select's options (`i`), its group (`group`, an index into the picker's
 * `groups`, -1 for none); for a datalist a suggestion, whose `value` the
 * field takes and `label` describes it. */
export type PickerItem = Readonly<{
  i: number;
  text: string;
  value: string;
  label?: string;
  disabled?: boolean;
  group?: number;
}>;

/** Where the control is on the remote page: CSS pixels of its viewport. */
export type PickerRect = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

/** From the page to the service. Coordinates are CSS pixels of the remote
 * page's viewport, already mapped by the page from the frame it shows. */
export type ClientMessage =
  /** First message: the page area. `resize` false keeps the window's size
   * (a pop-up shown over the page keeps the size its opener asked for).
   * Without `picture` (a page from before the choice) the viewer is
   * Standard. `acks` true: the page acknowledges every frame it is done
   * with (`ack`); without it (a page from before) it never does. `visible`
   * false: the page is hidden in the person's browser (decision F57); a
   * page from before never says it and counts as shown. */
  | Readonly<{
      t: "hello";
      width: number;
      height: number;
      dpr: number;
      resize: boolean;
      picture?: Picture;
      acks?: boolean;
      visible?: boolean;
    }>
  | Readonly<{ t: "size"; width: number; height: number; dpr: number }>
  /** The person chose another picture quality in the bar. */
  | Readonly<{ t: "picture"; picture: Picture }>
  /** The page became hidden or shown in the person's browser (the Page
   * Visibility API, decision F57): only a shown page keeps its tab awake. */
  | Readonly<{ t: "visible"; visible: boolean }>
  /** The page is done with every frame up to this one (`FrameHeader.seq`):
   * it drew it, or never will (it could not decode it, or a newer one took
   * its place while it waited). */
  | Readonly<{ t: "ack"; frame: number }>
  | Readonly<{
      t: "mouse";
      type: "mousePressed" | "mouseReleased" | "mouseMoved" | "mouseWheel";
      x: number;
      y: number;
      button: MouseButton;
      buttons: number;
      clickCount: number;
      modifiers: number;
      deltaX?: number;
      deltaY?: number;
    }>
  /** A key as the person's browser reported it. `keyCode` is the DOM
   * `keyCode`, which is the Windows virtual-key code CDP wants. `text` only
   * for a key that types it (no Ctrl or Meta). */
  | Readonly<{
      t: "key";
      type: "keyDown" | "keyUp";
      key: string;
      code: string;
      keyCode: number;
      text?: string;
      modifiers: number;
      location: number;
      repeat: boolean;
    }>
  /** Text to insert at the caret: a paste or a finished composition. */
  | Readonly<{ t: "text"; text: string }>
  | Readonly<{
      t: "touch";
      type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel";
      points: readonly TouchPoint[];
      modifiers: number;
    }>
  | Readonly<{ t: "nav"; action: "back" | "forward" | "reload" | "stop" }>
  | Readonly<{ t: "goto"; url: string }>
  | Readonly<{ t: "dialog"; accept: boolean; text?: string }>
  /** The person dismissed the file chooser without picking a file. */
  | Readonly<{ t: "files-cancel"; token: string }>
  /** The person chose in the view's own picker: an option of a `<select>`
   * by its index and, to find it again in a page that changed its options
   * meanwhile, its value and text; or a value for the field. */
  | Readonly<{
      t: "pick";
      token: string;
      index?: number;
      value?: string;
      text?: string;
    }>
  /** The person closed the picker without choosing (Esc, outside). */
  | Readonly<{ t: "pick-cancel"; token: string }>
  /** Close this remote tab (a pop-up's close button). */
  | Readonly<{ t: "close" }>;

const watching: ReadonlySet<ClientMessage["t"]> = new Set([
  "hello",
  "size",
  "picture",
  "visible",
  "ack",
]);

/** Whether a message only serves the picture of the tab: all a page sends
 * while it only shows a tab (`control`), and all the service takes from it
 * then. Every other message acts in the tab, one added later too. */
export function onlyWatches(message: ClientMessage): boolean {
  return watching.has(message.t);
}

/** From the service to the page (text messages; frames are binary). */
export type ServerMessage =
  /** Where the tab is: its address, title, icon and history. */
  | Readonly<{
      t: "info";
      url: string;
      title: string;
      favicon: string | null;
      canGoBack: boolean;
      canGoForward: boolean;
      loading: boolean;
    }>
  /** Who controls the tab instead of the people who view it (F39's addendum
   * of 2026-12-29): `chat` while the running Lazurio Chat (Beta) does, so
   * the page only shows it, null once people may work in it here again. Sent
   * when the page opens such a tab, before anything else, and at every
   * change; a page never told may work in its tab. A page from before
   * ignores it, and the service refuses its input all the same. */
  | Readonly<{ t: "control"; by: "chat" | null }>
  /** The remote selection, for the person's copy and cut. */
  | Readonly<{ t: "selection"; text: string }>
  /** The tab opened a pop-up (it can reach its opener): show it over the
   * page through its own view, `/t/<id>`. */
  | Readonly<{ t: "popup"; id: string; url: string }>
  /** The tab opened a new tab (no opener access): offer it. */
  | Readonly<{ t: "new-tab"; id: string; url: string }>
  /** The Environment browser's policy blocked a page of the person's Lazurio
   * account (F39's addendum of 2026-10-18, #504): offer to open it in the
   * person's own browser, never inside. */
  | Readonly<{ t: "hand-off"; url: string }>
  /** The tab downloaded a file, now kept in `~/Downloads` (F39's
   * addendum of 2026-12-01): offer it to the person's own computer through
   * the Files page's `url`, which their own browser opens. Sent only to
   * those who view the tab when the download completes. */
  | Readonly<{ t: "downloaded"; name: string; size: number; url: string }>
  /** A download of the tab ended without a file (the server broke it off,
   * the browser cancelled it). */
  | Readonly<{ t: "download-failed"; name: string }>
  | Readonly<{
      t: "dialog";
      kind: "alert" | "confirm" | "prompt" | "beforeunload";
      message: string;
      defaultPrompt: string;
    }>
  | Readonly<{ t: "dialog-closed" }>
  /** The page asked for files: upload them with `POST /t/<id>/files?token=`
   * (`files.ts`). `accept` is the input's, as the page wrote it, for the
   * view's own chooser; `directory` asks for a folder (`webkitdirectory`),
   * uploaded with each file's place in it. Both absent: any files. */
  | Readonly<{
      t: "files";
      multiple: boolean;
      token: string;
      accept?: string;
      directory?: boolean;
    }>
  | Readonly<{ t: "files-closed"; token: string }>
  /** The page asked for files without an input (`showOpenFilePicker` and
   * its kind, #973): nothing can take them, Chrome tells the page the choice
   * was cancelled, and the view tells the person why. */
  | Readonly<{ t: "files-refused"; reason: "no-input" }>
  /** This viewer's token for the files it drops on the page or pastes into
   * it (#973): `POST /t/<id>/files?token=` with `deliver`. Sent once, when
   * the socket attaches; good while it views the tab. */
  | Readonly<{ t: "upload-token"; token: string }>
  /** A page's control would open a pop-up Chrome draws outside the page
   * (#970): the view shows its own, at the control, for the person who
   * acted. `items` for a select and a datalist, `groups` and `selected` for
   * a select, `value`, `min`, `max`, `step` and `base` for the fields. */
  | Readonly<{
      t: "picker";
      token: string;
      kind: PickerKind;
      rect: PickerRect;
      name: string;
      items?: readonly PickerItem[];
      groups?: readonly Readonly<{ label: string; disabled: boolean }>[];
      selected?: number;
      value?: string;
      min?: string;
      max?: string;
      step?: string;
      /** The control's `value` attribute: where its steps start when it
       * has no `min`. */
      base?: string;
    }>
  /** The picker is no longer wanted: the page went away or changed. */
  | Readonly<{ t: "picker-closed"; token: string }>
  /** The tab no longer exists. The socket closes after this. */
  | Readonly<{ t: "closed" }>
  /** The service lost the browser and reconnects, or found it again. */
  | Readonly<{ t: "browser"; state: "connected" | "reconnecting" }>;

/** What a frame says about itself: its size in device pixels and the page's
 * viewport in CSS pixels it shows (CDP `ScreencastFrameMetadata`). */
export type FrameHeader = Readonly<{
  /** Width and height of the image, device pixels. */
  width: number;
  height: number;
  /** The page's viewport, CSS pixels. */
  deviceWidth: number;
  deviceHeight: number;
  /** Top of the page in the image, CSS pixels (non-zero only with an
   * emulated mobile top bar). */
  offsetTop: number;
  pageScaleFactor: number;
  /** The frame's number in its tab, 1 and up, which the page acknowledges
   * (`ack`); absent from a service from before acknowledgements. */
  seq?: number;
}>;

/** One binary message per frame: a 4-byte big-endian length, the header as
 * UTF-8 JSON, then the JPEG. */
export function encodeFrame(header: FrameHeader, jpeg: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + head.length + jpeg.length);
  new DataView(out.buffer).setUint32(0, head.length, false);
  out.set(head, 4);
  out.set(jpeg, 4 + head.length);
  return out;
}

export function decodeFrame(
  data: ArrayBuffer | Uint8Array,
): { header: FrameHeader; jpeg: Uint8Array } | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < 4) return null;
  const length = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).getUint32(0, false);
  if (length > 4096 || 4 + length > bytes.length) return null;
  try {
    const header = JSON.parse(
      new TextDecoder().decode(bytes.subarray(4, 4 + length)),
    ) as FrameHeader;
    const numbers = [
      header.width,
      header.height,
      header.deviceWidth,
      header.deviceHeight,
      header.offsetTop,
      header.pageScaleFactor,
    ];
    if (!numbers.every((n) => typeof n === "number" && Number.isFinite(n)))
      return null;
    if (header.seq !== undefined && !frameNumber(header.seq)) return null;
    return { header, jpeg: bytes.subarray(4 + length) };
  } catch {
    return null;
  }
}

const finite = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;

/** A frame's number: a whole number from 1. */
function frameNumber(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

const coordinate = (value: unknown) => finite(value, -100_000, 100_000);
const small = (value: unknown) => finite(value, 0, 0xffff);
const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length <= max;
const picture = (value: unknown) => value === "standard" || value === "saver";

const mouseTypes = new Set([
  "mousePressed",
  "mouseReleased",
  "mouseMoved",
  "mouseWheel",
]);
const buttons = new Set(["none", "left", "middle", "right", "back", "forward"]);
const touchTypes = new Set([
  "touchStart",
  "touchMove",
  "touchEnd",
  "touchCancel",
]);

/** Reads one text message of the page; null for anything the protocol does
 * not have. The service acts only on what this returns. */
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > 1_100_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const m = value as Record<string, unknown>;
  const size = () =>
    finite(m.width, 1, 100_000) &&
    finite(m.height, 1, 100_000) &&
    finite(m.dpr, 0.1, 10);
  switch (m.t) {
    case "hello":
      return size() &&
        typeof m.resize === "boolean" &&
        (m.picture === undefined || picture(m.picture)) &&
        (m.acks === undefined || typeof m.acks === "boolean") &&
        (m.visible === undefined || typeof m.visible === "boolean")
        ? (m as ClientMessage)
        : null;
    case "size":
      return size() ? (m as ClientMessage) : null;
    case "picture":
      return picture(m.picture) ? (m as ClientMessage) : null;
    case "visible":
      return typeof m.visible === "boolean" ? (m as ClientMessage) : null;
    case "ack":
      return frameNumber(m.frame) ? (m as ClientMessage) : null;
    case "mouse":
      return mouseTypes.has(m.type as string) &&
        coordinate(m.x) &&
        coordinate(m.y) &&
        buttons.has(m.button as string) &&
        small(m.buttons) &&
        finite(m.clickCount, 0, 10) &&
        small(m.modifiers) &&
        (m.deltaX === undefined || coordinate(m.deltaX)) &&
        (m.deltaY === undefined || coordinate(m.deltaY))
        ? (m as ClientMessage)
        : null;
    case "key":
      return (m.type === "keyDown" || m.type === "keyUp") &&
        text(m.key, 64) &&
        text(m.code, 64) &&
        small(m.keyCode) &&
        (m.text === undefined || (text(m.text, 16) && m.text !== "")) &&
        small(m.modifiers) &&
        finite(m.location, 0, 3) &&
        typeof m.repeat === "boolean"
        ? (m as ClientMessage)
        : null;
    case "text":
      return text(m.text, 1_000_000) && m.text !== ""
        ? (m as ClientMessage)
        : null;
    case "touch":
      return touchTypes.has(m.type as string) &&
        Array.isArray(m.points) &&
        m.points.length <= 10 &&
        m.points.every(
          (p: unknown) =>
            typeof p === "object" &&
            p !== null &&
            coordinate((p as TouchPoint).x) &&
            coordinate((p as TouchPoint).y) &&
            finite((p as TouchPoint).id, 0, 1_000_000),
        ) &&
        small(m.modifiers)
        ? (m as ClientMessage)
        : null;
    case "nav":
      return ["back", "forward", "reload", "stop"].includes(m.action as string)
        ? (m as ClientMessage)
        : null;
    case "goto":
      return text(m.url, 8192) && m.url !== "" ? (m as ClientMessage) : null;
    case "dialog":
      return typeof m.accept === "boolean" &&
        (m.text === undefined || text(m.text, 100_000))
        ? (m as ClientMessage)
        : null;
    case "files-cancel":
      return text(m.token, 64) ? (m as ClientMessage) : null;
    case "pick":
      return text(m.token, 64) &&
        (m.index === undefined ||
          (Number.isSafeInteger(m.index) && finite(m.index, 0, 100_000))) &&
        (m.value === undefined || text(m.value, 10_000)) &&
        (m.text === undefined || text(m.text, 10_000)) &&
        (m.index !== undefined || m.value !== undefined)
        ? (m as ClientMessage)
        : null;
    case "pick-cancel":
      return text(m.token, 64) ? (m as ClientMessage) : null;
    case "close":
      return m as ClientMessage;
    default:
      return null;
  }
}
