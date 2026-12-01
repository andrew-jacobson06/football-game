import { useEffect, useState } from "react";
import { ArticleMarkdown } from "./ArticleMarkdown";
import { getArticles, type LeagueArticle } from "../../api/client";
import defaultArticleHero from "../../assets/hero.png";

function publishedDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function articleExcerpt(article: LeagueArticle) {
  return article.articleMarkdown
    .replace(/<[^>]*>/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>[\]()]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function ArticleView({ article, onBack }: { article: LeagueArticle; onBack: () => void }) {
  return (
    <article className="article-view">
      <button className="article-view__back" type="button" onClick={onBack}>← Back to league news</button>
      <div className="article-view__hero">
        <img src={article.heroImageUrl || defaultArticleHero} alt={`${article.title} hero`} />
      </div>
      <div className="article-view__content">
        <p className="article-view__meta">Week {article.week} · {publishedDate(article.publishedAt)}</p>
        <h1>{article.title}</h1>
        {article.summary && <p className="article-view__dek">{article.summary}</p>}
        <div className="article-view__body"><ArticleMarkdown>{article.articleMarkdown}</ArticleMarkdown></div>
      </div>
    </article>
  );
}

export function LeagueNews() {
  const [articles, setArticles] = useState<LeagueArticle[]>([]);
  const [selectedArticle, setSelectedArticle] = useState<LeagueArticle | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const load = () => getArticles()
      .then(({ articles: loadedArticles }) => {
        if (active) { setArticles(loadedArticles); setLoadFailed(false); }
      })
      .catch(() => { if (active) setLoadFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    void load();
    window.addEventListener("focus", load);
    return () => { active = false; window.removeEventListener("focus", load); };
  }, []);
  const featured = articles.find(article => article.featured) ?? articles[0];
  const headlines = articles.filter(article => article.id !== featured?.id).slice(0, 5);
  const headlineIds = new Set(headlines.map(article => article.id));
  const moreArticles = articles.filter(article => article.id !== featured?.id && !headlineIds.has(article.id)).slice(0, 3);
  const articleCards = (items: LeagueArticle[]) => items.map(article => (
    <article className="news-secondary-card" key={article.id}>
      <button className="news-secondary-link" type="button" onClick={() => setSelectedArticle(article)}>
        <h4 className="news-secondary-headline">{article.title}</h4>
        <p className="news-secondary-summary">{article.summary || articleExcerpt(article)}</p>
      </button>
    </article>
  ));

  if (selectedArticle) return <ArticleView article={selectedArticle} onBack={() => setSelectedArticle(null)} />;

  if (showAll) return (
    <section className="news-archive">
      <button className="news-view-all" type="button" onClick={() => setShowAll(false)}>← Back to league news</button>
      <h2>All Articles</h2>
      <div className="news-secondary-grid">{articleCards(articles)}</div>
    </section>
  );

  return (
    <div className="news-feed">
      <section className="news-panel">
        <header className="news-panel-header"><h2 className="news-panel-title">Top Headlines</h2></header>
        <ul className="news-headline-list">
          {headlines.map((article) => (
            <li className="news-headline-item" id={`article-${article.id}`} key={article.id}>
              <button className="news-headline-link" type="button" onClick={() => setSelectedArticle(article)}><span className="headline-icon" aria-hidden="true">📰</span>{article.title}</button>
              <span className="headline-timestamp">{publishedDate(article.publishedAt)}</span>
            </li>
          ))}
        </ul>
      </section>
      {featured && <section className="news-feature">
        <div className="feature-card">
          <div className="feature-tag">Featured Story</div>
          <img className="feature-image news-feature-image" src={featured.heroImageUrl || defaultArticleHero} alt="" />
          <button className="news-secondary-link feature-headline" type="button" onClick={() => setSelectedArticle(featured)}>{featured.title}</button>
          <p className="feature-summary">{featured.summary || articleExcerpt(featured)}</p>
        </div>
      </section>}
      <section className="news-secondary">
        <h3 className="news-secondary-title">More From Around The League</h3>
        {loadFailed && <p className="news-secondary-status">League articles are unavailable right now.</p>}
        {loading && <p className="news-secondary-status" role="status">Loading league articles…</p>}
        {!loading && !loadFailed && articles.length === 0 && <p className="news-secondary-status">No published articles yet.</p>}
        {!loading && !loadFailed && articles.length > 0 && moreArticles.length === 0 && <p className="news-secondary-status">No additional stories beyond the featured story and top headlines yet.</p>}
        <div className="news-secondary-grid">{articleCards(moreArticles)}</div>
        <button className="news-view-all" type="button" onClick={() => setShowAll(true)} disabled={loading || articles.length === 0}>View all articles</button>
      </section>
    </div>
  );
}
