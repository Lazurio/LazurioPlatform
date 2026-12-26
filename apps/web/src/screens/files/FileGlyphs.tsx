// The drawings of a folder and of a file with its type, as the prototype of
// Chat has them.

export function FolderGlyph() {
  return (
    <svg
      viewBox="0 0 32 26"
      aria-hidden="true"
      className="w-6.5 shrink-0 text-(--folder)"
    >
      <path
        d="M2 5a3 3 0 0 1 3-3h7.2a3 3 0 0 1 2.2 1l1.9 2H27a3 3 0 0 1 3 3v1H2Z"
        fill="currentColor"
        opacity=".55"
      />
      <path d="M2 9h28v12a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3Z" fill="currentColor" />
    </svg>
  );
}

const typeColors: Readonly<Record<string, string>> = {
  PDF: "bg-[#ca3847]",
  CSV: "bg-[#16805b]",
  XLS: "bg-[#16805b]",
  XLSX: "bg-[#16805b]",
};

export function FileType({
  type,
  className = "",
}: Readonly<{ type: string; className?: string }>) {
  return (
    <span
      aria-hidden="true"
      className={`rounded-sm px-1.25 text-center font-semibold text-[0.625rem] text-white leading-4 ${typeColors[type] ?? "bg-[#4165ac]"} ${className}`}
    >
      {type}
    </span>
  );
}

export function FileGlyph({ type }: Readonly<{ type: string }>) {
  return (
    <span className="grid place-items-center *:[grid-area:1/1]">
      <svg
        viewBox="0 0 64 80"
        aria-hidden="true"
        className="h-16.5 w-13 fill-white stroke-[#d9dce3] stroke-[1.5]"
      >
        <path d="M4 4h40l16 16v56H4Z" />
        <path d="M44 4v16h16" className="fill-[#f1f3f6]" />
        <path
          d="M14 34h36M14 42h36M14 50h28M14 58h32"
          className="fill-none stroke-2"
        />
      </svg>
      {type === "" ? null : (
        <FileType type={type} className="relative mt-9 ml-5.75" />
      )}
    </span>
  );
}
