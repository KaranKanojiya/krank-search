import { useEffect, useState } from "react";
import About from "./About";
import { BEST_FALLBACK, methods, type Methods } from "./api";
import Compare from "./Compare";
import Evals from "./Evals";
import Logo from "./Logo";
import Search from "./Search";

type Tab = "search" | "compare" | "evals";
const TABS: [Tab, string][] = [["search", "Search"], ["compare", "Compare methods"], ["evals", "Evals"]];

export default function App() {
  const params = new URLSearchParams(location.search);
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "search");
  const [about, setAbout] = useState(params.get("about") === "1");
  const query = params.get("q") ?? "";
  // Light or dark: ?theme=dark, then the saved choice, then the system setting.
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    (params.get("theme") ?? localStorage.getItem("krank-theme") ??
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) as "light" | "dark");
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const flipTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    localStorage.setItem("krank-theme", next);
    setTheme(next);
  };
  // undefined: loading; null: the API could not say, so offer every method.
  const [avail, setAvail] = useState<Methods | null | undefined>(undefined);
  useEffect(() => { methods().then(setAvail).catch(() => setAvail(null)); }, []);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Logo size={36} />
          <div>
            <div className="title">KRank Search</div>
            <div className="subtitle">hybrid product search, measured</div>
          </div>
        </div>
        <nav>
          {TABS.map(([id, label]) => (
            <button key={id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>{label}</button>
          ))}
          <button className="tab" onClick={() => setAbout(true)}>About</button>
        </nav>
        <button className="theme-toggle" onClick={flipTheme} aria-label="Toggle dark mode">
          {theme === "dark" ? "☀ Light" : "☾ Dark"}
        </button>
      </header>
      <main>
        {tab === "search" && avail !== undefined && (
          <Search initialQuery={query} initialMethod={params.get("method") ?? avail?.best ?? BEST_FALLBACK}
            available={avail ? new Set(avail.methods.filter((m) => m.available).map((m) => m.id)) : null} />
        )}
        {tab === "compare" && avail !== undefined && <Compare initialQuery={query} best={avail?.best ?? BEST_FALLBACK} />}
        {tab === "evals" && <Evals />}
      </main>
      <footer className="foot">
        KRank Search · designed and built by{" "}
        <a href="https://github.com/KaranKanojiya" target="_blank" rel="noreferrer">Karan Kanojiya</a>
        {" · "}
        <button className="link" onClick={() => setAbout(true)}>About</button>
        {" · "}
        <a href="https://github.com/KaranKanojiya/krank-search" target="_blank" rel="noreferrer">source on GitHub</a>
        {" · "}data: Amazon ESCI (Apache-2.0)
      </footer>
      {about && <About onClose={() => setAbout(false)} />}
    </div>
  );
}
