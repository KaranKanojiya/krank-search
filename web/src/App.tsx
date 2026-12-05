import { useState } from "react";
import About from "./About";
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
      </header>
      <main>
        {tab === "search" && <Search initialQuery={query} initialMethod={params.get("method") ?? "hybrid-minmax-rerank"} />}
        {tab === "compare" && <Compare initialQuery={query} />}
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
