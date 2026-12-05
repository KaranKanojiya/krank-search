import Logo from "./Logo";

export default function About({ onClose }: { onClose: () => void }) {
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="about" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="About KRank Search">
        <div className="about-head">
          <div className="about-title"><Logo size={32} /><h2>KRank Search</h2></div>
          <button className="ghost" onClick={onClose}>Close</button>
        </div>
        <p>
          Product search on a real relevance benchmark: Amazon's Shopping Queries Dataset (ESCI), 85,369 products and
          human labels for every query. Each ranking idea is measured with NDCG@10 before it ships.
        </p>
        <h3>How a search runs</h3>
        <ul>
          <li><b>BM25</b>: keyword match with field boosts (title counts more than description).</li>
          <li><b>Vector</b>: the query is embedded (bge-small) and the HNSW index finds the nearest products.</li>
          <li><b>Hybrid</b>: both lists, scores normalised and blended 50/50 in an OpenSearch search pipeline.</li>
          <li><b>Rerank</b>: a cross-encoder reads the query with each of the top 10 and reorders them; the fine-tuned one learnt from 60k ESCI training labels.</li>
          <li><b>Compare the top 3</b>: a local LLM compares the best three, citing only them (not evaluated).</li>
        </ul>
        <h3>Built with</h3>
        <ul>
          <li>OpenSearch 3.10 (BM25, k-NN, neural-search hybrid query)</li>
          <li>Java 21, Spring Boot 3.5, Spring AI MCP server (tool <code>search_products</code>)</li>
          <li>Python: fastembed (ONNX) for embeddings and reranking, PyTorch for fine-tuning, evaluation harness</li>
          <li>Spring AI + Ollama (<code>qwen3:4b-instruct</code>) for the streamed answer</li>
          <li>React + TypeScript (this page)</li>
        </ul>
        <p className="about-foot">
          Designed and built by <a href="https://github.com/KaranKanojiya" target="_blank" rel="noreferrer">Karan Kanojiya</a>.
          Data: ESCI, Apache-2.0. Product text belongs to its owners.
        </p>
      </div>
    </div>
  );
}
