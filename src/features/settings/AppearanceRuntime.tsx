import { useEffect, useState } from "react";
import { storage } from "../../services/storage";
import { useUniverse } from "../../stores/universe";
import { accessibleAccent, initialStudio } from "./studio";

export function usePreferenceImage(id?: string) {
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let active = true;
    let url: string | undefined;
    void storage
      .preferenceImage(id)
      .then((bytes) => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        setImage({ id, url });
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return id && image?.id === id ? image.url : undefined;
}

export function AppearanceRuntime() {
  const preferences = useUniverse((state) => state.preferences);
  const studio = preferences?.studio ?? initialStudio(preferences?.theme);
  const background = usePreferenceImage(
    studio.background === "image" ? preferences?.backgroundId : undefined,
  );
  useEffect(() => {
    const settings = preferences?.studio ?? initialStudio(preferences?.theme);
    const root = document.documentElement;
    const scheme = window.matchMedia?.("(prefers-color-scheme: light)");
    const systemContrast = window.matchMedia?.("(prefers-contrast: more)");
    function apply() {
      const preset = settings.followSystem
        ? scheme?.matches
          ? "lavender"
          : "midnight"
        : settings.preset;
      root.dataset.theme =
        preset === "lavender" || preset === "peach" ? "light" : "dark";
      root.dataset.preset = preset;
      root.dataset.motion = preferences?.reducedMotion ? "reduced" : "full";
      root.dataset.textSize = settings.textSize;
      const contrast = settings.contrast || systemContrast?.matches;
      root.dataset.contrast = contrast ? "high" : "standard";
      root.dataset.background = settings.background;
      root.dataset.effects = settings.effects.intensity;
      for (const [key, value] of Object.entries(settings.effects)) {
        if (key !== "cursor" && typeof value === "boolean")
          root.toggleAttribute(`data-no-${key}`, !value);
      }
      if (settings.accent && !contrast) {
        root.style.setProperty(
          "--accent",
          accessibleAccent(settings.accent, preset),
        );
      } else {
        root.style.removeProperty("--accent");
      }
    }
    apply();
    scheme?.addEventListener("change", apply);
    systemContrast?.addEventListener("change", apply);
    return () => {
      scheme?.removeEventListener("change", apply);
      systemContrast?.removeEventListener("change", apply);
    };
  }, [preferences]);
  return (
    <>
      {background && (
        <div
          className="studio-background"
          style={{ backgroundImage: `url("${background}")` }}
          aria-hidden="true"
        />
      )}
    </>
  );
}
