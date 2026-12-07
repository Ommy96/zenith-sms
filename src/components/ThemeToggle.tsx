import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const THEME_KEY = "zenith.theme";
// Legacy naming: the `dark` class on <html> is what switches the light palette on (see src/index.css).
const LIGHT_CLASS = "dark";

export function ThemeToggle() {
  const [light, setLight] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(THEME_KEY) !== "dark";
  });

  useEffect(() => {
    document.documentElement.classList.toggle(LIGHT_CLASS, light);
    window.localStorage.setItem(THEME_KEY, light ? "light" : "dark");
  }, [light]);

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setLight(!light)}
      aria-label={`Use ${light ? "dark" : "light"} theme`}
      title={`Use ${light ? "dark" : "light"} theme`}
      className="h-9 w-9 rounded-lg"
    >
      {light ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
    </Button>
  );
}
