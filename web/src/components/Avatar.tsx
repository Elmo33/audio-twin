const COLORS = ["#e8115b", "#1e3264", "#8d67ab", "#e13300", "#148a08", "#509bf5", "#bc5900", "#477d95"];

export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-md font-black text-white shadow-lg"
      style={{ width: size, height: size, background: COLORS[hash % COLORS.length], fontSize: size * 0.42 }}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
