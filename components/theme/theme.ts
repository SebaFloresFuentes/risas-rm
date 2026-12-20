// Utilidades compartidas del tema (cliente). La clave y los valores coinciden
// con el script de arranque de app/layout.tsx, que fija data-theme antes de
// pintar para evitar parpadeos.
export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "rr-theme";

export const THEME_COLORS: Record<Theme, string> = {
  dark: "#151515",
  light: "#ffffff",
};

/** Script síncrono para <head>: aplica preferencia guardada o la del sistema. */
export const THEME_INIT_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){}if(t!=="light"&&t!=="dark"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}document.documentElement.setAttribute("data-theme",t)})();`;

export function readTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((m) => {
      m.setAttribute("content", THEME_COLORS[theme]);
      m.removeAttribute("media");
    });
}
