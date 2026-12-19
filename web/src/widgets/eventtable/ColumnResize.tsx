import { useRef } from "react";
import { t } from "../../i18n/index.ts";
const clamp = (n: number) => Math.max(48, Math.min(1200, Math.round(n)));
export function ColumnResize({
  label,
  preview,
  commit,
}: {
  label: string;
  preview: (w: number | null) => void;
  commit: (w: number) => void;
}) {
  const start = useRef<{ x: number; width: number } | null>(null);
  return (
    <button
      type="button"
      aria-label={`Resize ${label}`}
      title={t("widgets.eventtable.dragToResizeOrUse")}
      style={{
        position: "absolute",
        right: 0,
        top: 0,
        bottom: 0,
        width: 9,
        cursor: "col-resize",
        touchAction: "none",
        background: "transparent",
        border: 0,
        borderRight: "2px solid var(--mantine-color-dark-4)",
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = {
          x: e.clientX,
          width: e.currentTarget.closest("th")!.getBoundingClientRect().width,
        };
      }}
      onPointerMove={(e) => {
        if (start.current) preview(clamp(start.current.width + e.clientX - start.current.x));
      }}
      onPointerCancel={() => {
        start.current = null;
        preview(null);
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        const w = clamp(start.current.width + e.clientX - start.current.x);
        start.current = null;
        commit(w);
        preview(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          commit(
            clamp(
              e.currentTarget.closest("th")!.getBoundingClientRect().width +
                (e.key === "ArrowLeft" ? -8 : 8),
            ),
          );
        }
      }}
    />
  );
}
