import { useEffect, useState } from "react";
import { getPlayerArticles, type LeagueArticle } from "../../api/client";
import { ArticleMarkdown } from "./ArticleMarkdown";

function excerpt(article: LeagueArticle) {
  return (article.summary || article.articleMarkdown).replace(/<[^>]*>/g, " ").replace(/[#*_`>[\]()]/g, "").replace(/\s+/g, " ").trim().slice(0, 240);
}
function publishedDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}
export function PlayerNews({ name }: { name: string }) {
  const [result, setResult] = useState<{ name: string; articles?: LeagueArticle[]; error?: string } | null>(null);
  const loaded = result?.name === name;
  useEffect(() => {
    let active = true;
    getPlayerArticles(name).then(({ articles }) => { if (active) setResult({ name, articles }); })
      .catch(error => { if (active) setResult({ name, error: error.message }); });
    return () => { active = false; };
  }, [name]);
  return <section className="player-news-panel">
    <header><h2>News</h2><p>Recent articles mentioning {name}</p></header>
    {!loaded ? <p role="status">Loading player news…</p> : result.error ? <p role="alert">{result.error}</p> : !result.articles?.length ? <p>No published articles mention {name} yet.</p> :
      <div className="player-news-stack">{result.articles.map(article => <article className="player-news-card" key={article.id}>
        <p className="player-news-meta">Season {article.season}{article.week ? ` · Week ${article.week}` : ""}{publishedDate(article.publishedAt) ? ` · ${publishedDate(article.publishedAt)}` : ""}</p>
        <h3>{article.title}</h3><p>{excerpt(article)}</p>
        <details><summary>Read article</summary><div className="article-view__body"><ArticleMarkdown>{article.articleMarkdown}</ArticleMarkdown></div></details>
      </article>)}</div>}
  </section>;
}
