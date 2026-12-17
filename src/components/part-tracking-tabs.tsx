"use client";
import { useId, useState } from "react";
export function PartTrackingTabs({
  current,
  history,
  initialHistory = false,
}: {
  current: React.ReactNode;
  history: React.ReactNode;
  initialHistory?: boolean;
}) {
  const [tab, setTab] = useState(initialHistory ? "history" : "current"),
    id = useId();
  return (
    <>
      <div role="tablist" aria-label="Ficha da peça">
        {(["current", "history"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={id + "-" + key}
            aria-selected={tab === key}
            aria-controls={id + "-panel-" + key}
            onClick={() => setTab(key)}
            onKeyDown={(event) => {
              if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const target =
                  event.key === "Home"
                    ? "current"
                    : event.key === "End"
                      ? "history"
                      : key === "current"
                        ? "history"
                        : "current";
                setTab(target);
                document.getElementById(id + "-" + target)?.focus();
              }
            }}
          >
            {key === "current"
              ? "Localização e fotos atuais"
              : "Histórico completo"}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={id + "-panel-current"}
        aria-labelledby={id + "-current"}
        hidden={tab !== "current"}
      >
        {current}
      </div>
      <div
        role="tabpanel"
        id={id + "-panel-history"}
        aria-labelledby={id + "-history"}
        hidden={tab !== "history"}
      >
        {history}
      </div>
    </>
  );
}
