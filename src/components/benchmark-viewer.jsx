"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { formatBenchmarkIdentity, prettifyModelName } from "@/lib/benchmark-format";

const SERIES_COLORS = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#e11d48"];

function clampNum(val, min, max, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function formatUsd(val, isLocal = false) {
  if (isLocal || !Number.isFinite(val) || val <= 0) return "Local $0";
  if (val < 0.1) return `$${val.toFixed(3)}`;
  return `$${val.toFixed(2)}`;
}

function normalizeEntry(entry) {
  const dims = entry?.dimensions || {};
  const trials = Array.isArray(entry?.trials) ? entry.trials : [];
  const totalFallbacks = trials.reduce((acc, item) => acc + clampNum(item?.stats?.fallback_count, 0, 10000, 0), 0);
  const totalTurns = trials.reduce((acc, item) => acc + clampNum(item?.stats?.total_turns, 0, 10000, 0), 0);
  const scoreMean = Number(clampNum(entry?.score_mean ?? entry?.composite_score, 0, 100, 0).toFixed(1));
  const scoreMedian = Number(clampNum(entry?.score_median ?? scoreMean, 0, 100, scoreMean).toFixed(1));
  const latMean = Number(clampNum(entry?.latency_mean, 0, 3600, 0).toFixed(2));
  const latMedian = Number(clampNum(entry?.latency_median ?? latMean, 0, 3600, latMean).toFixed(2));
  const identity = formatBenchmarkIdentity(entry);
  const ce = entry?.cost_efficiency || {};
  const tu = entry?.token_usage || {};
  const avgInput = Math.round(clampNum(tu.avg_input, 0, 10000000, 0));
  const avgOutput = Math.round(clampNum(tu.avg_output, 0, 10000000, 0));
  const avgThinking = Math.round(clampNum(tu.avg_thinking, 0, 10000000, 0));
  const avgGenerated = Math.round(clampNum(tu.avg_generated ?? (avgOutput + avgThinking), 0, 10000000, 0));
  const avgTotal = Math.round(clampNum(tu.avg_total ?? (avgInput + avgGenerated), 0, 10000000, 0));
  const gameTotalTokens = Math.round(clampNum(tu.game_total_tokens, 0, 50000000, 0));
  const isLocal = Boolean(ce.is_local ?? (String(entry?.vendor || "").toLowerCase().includes("local")));
  const estGameCostUsd = Number(clampNum(ce.est_game_cost_usd, 0, 1000, 0).toFixed(4));
  const estAgentCostUsd = Number(clampNum(ce.est_agent_cost_usd, 0, 1000, 0).toFixed(4));
  const efficiencyScore = Number(clampNum(ce.efficiency_score ?? dims.token_economy, 0, 100, 0).toFixed(1));

  return {
    id: String(entry?.id || entry?.name || ""),
    name: String(entry?.name || "Agent"),
    archetypeId: String(entry?.archetype_id || ""),
    archetypeName: String(entry?.archetype_name || entry?.category || "Agent"),
    mainTitle: identity.mainTitle,
    subtitle: identity.subtitle,
    modelShort: identity.modelShort,
    settingShort: identity.settingShort,
    settingDetail: identity.settingDetail,
    roleTag: identity.roleTag,
    isMafiaRole: identity.isMafiaRole,
    vendor: String(entry?.vendor || "Unknown"),
    modelRaw: String(entry?.model_raw || ""),
    settingProfile: String(entry?.setting_profile || "default"),
    settingLabel: String(entry?.setting_label || (entry?.setting_profile === "default" ? "Default" : entry?.setting_profile || "Default")),
    personaSummary: String(entry?.persona_summary || ""),
    trialsCount: Math.round(clampNum(entry?.trials_count ?? trials.length, 1, 500, 1)),
    scoreMean,
    scoreMedian,
    latMean,
    latMedian,
    totalFallbacks,
    totalTurns,
    winRate: {
      mafiaPct: Number(clampNum(entry?.win_rate?.mafia_pct, 0, 100, 0).toFixed(1)),
      citizenPct: Number(clampNum(entry?.win_rate?.citizen_pct, 0, 100, 0).toFixed(1)),
    },
    tokenUsage: {
      avgInput,
      avgOutput,
      avgThinking,
      avgGenerated,
      avgTotal,
      gameTotalTokens,
    },
    costEfficiency: {
      isLocal,
      inputUsdPer1M: Number(clampNum(ce.input_usd_per_1m, 0, 1000, 0)),
      outputUsdPer1M: Number(clampNum(ce.output_usd_per_1m, 0, 1000, 0)),
      estAgentCostUsd,
      estGameCostUsd,
      efficiencyScore,
      scorePerDollar: ce.score_per_dollar ?? null,
      isParetoOptimal: Boolean(ce.is_pareto_optimal),
    },
    dimensions: {
      social: Number(clampNum(dims.social_deduction, 0, 100, 0).toFixed(1)),
      persona: Number(clampNum(dims.persona_fidelity, 0, 100, 0).toFixed(1)),
      reasoning: Number(clampNum(dims.reasoning_depth, 0, 100, 0).toFixed(1)),
      intent: Number(clampNum(dims.intent_alignment, 0, 100, 0).toFixed(1)),
      memory: Number(clampNum(dims.memory_integrity, 0, 100, 0).toFixed(1)),
    },
    trials,
  };
}

function tierClass(val) {
  if (val >= 80) return "tier-high";
  if (val < 55) return "tier-low";
  return "";
}

export function BenchmarkViewer({ initialData = null, embedded = false }) {
  const [liveData, setLiveData] = useState(initialData);

  useEffect(() => {
    if (initialData && Array.isArray(initialData.leaderboard) && initialData.leaderboard.length > 0) return;
    let alive = true;
    fetch("/api/benchmark", { cache: "no-store" })
      .then((res) => res.json())
      .then((payload) => {
        if (alive && payload) setLiveData(payload);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [initialData]);

  const dataSource = liveData || initialData;
  const entries = useMemo(
    () => (Array.isArray(dataSource?.leaderboard) ? dataSource.leaderboard.map(normalizeEntry) : []),
    [dataSource],
  );
  const modelSummary = useMemo(
    () => (Array.isArray(dataSource?.model_summary) ? dataSource.model_summary : []),
    [dataSource],
  );

  const [view, setView] = useState("table");
  const [scoreMode, setScoreMode] = useState("mean");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [profileFilter, setProfileFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [sortCol, setSortCol] = useState("score");
  const [sortAsc, setSortAsc] = useState(false);
  const [hoveredRadarId, setHoveredRadarId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [trialIdx, setTrialIdx] = useState(0);

  const vendors = useMemo(() => {
    const map = new Map();
    entries.forEach((item) => map.set(item.vendor, (map.get(item.vendor) || 0) + 1));
    return [...map.entries()];
  }, [entries]);

  const profiles = useMemo(() => {
    const map = new Map();
    entries.forEach((item) => map.set(item.settingProfile, item.settingDetail));
    return [...map.entries()];
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter((item) => {
      if (vendorFilter !== "all" && item.vendor !== vendorFilter) return false;
      if (profileFilter !== "all" && item.settingProfile !== profileFilter) return false;
      if (!q) return true;
      return (
        item.mainTitle.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.archetypeName.toLowerCase().includes(q) ||
        item.vendor.toLowerCase().includes(q) ||
        item.modelRaw.toLowerCase().includes(q) ||
        item.settingLabel.toLowerCase().includes(q)
      );
    });

    const valueOf = (item) => {
      switch (sortCol) {
        case "social": return item.dimensions.social;
        case "persona": return item.dimensions.persona;
        case "reasoning": return item.dimensions.reasoning;
        case "intent": return item.dimensions.intent;
        case "memory": return item.dimensions.memory;
        case "cost": return item.costEfficiency.estGameCostUsd;
        case "efficiency": return item.costEfficiency.efficiencyScore;
        case "latency": return scoreMode === "median" ? item.latMedian : item.latMean;
        default: return scoreMode === "median" ? item.scoreMedian : item.scoreMean;
      }
    };

    return [...list].sort((a, b) => {
      const diff = valueOf(a) - valueOf(b);
      return sortAsc ? diff : -diff;
    });
  }, [entries, profileFilter, query, scoreMode, sortAsc, sortCol, vendorFilter]);

  const topEntry = filtered[0] || entries[0];
  const topModel = modelSummary[0] || null;
  const bestValueModel = useMemo(() => {
    const cloud = modelSummary.filter((m) => !m.is_local && m.capability_5d >= 80);
    if (cloud.length === 0) return modelSummary[0] || null;
    return [...cloud].sort((a, b) => b.efficiency_score - a.efficiency_score)[0];
  }, [modelSummary]);
  const totalFallbacks = useMemo(() => entries.reduce((sum, item) => sum + item.totalFallbacks, 0), [entries]);
  const totalTurns = useMemo(() => entries.reduce((sum, item) => sum + item.totalTurns, 0), [entries]);
  const reliabilityPct = totalTurns > 0 ? (((totalTurns - totalFallbacks) / totalTurns) * 100).toFixed(1) : "100.0";

  function onSort(col) {
    if (sortCol === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortCol(col);
      setSortAsc(col === "latency" || col === "cost");
    }
  }

  function openInspector(item) {
    setSelected(item);
    setTrialIdx(0);
  }

  const activeTrial = selected?.trials?.[trialIdx] || null;
  const radarEntries = filtered.slice(0, 5);
  const Wrapper = embedded ? "div" : "main";

  return (
    <Wrapper className={embedded ? "v2-bench-embedded" : "route-shell bench-shell"}>
      {!embedded && (
        <header className="bench-masthead">
          <div>
            <div className="eyebrow">TEAM-ASP · V4 DUAL-AXIS (5D CAPABILITY + COST/EFFICIENCY)</div>
            <h1>Mafia AI Agent Benchmark</h1>
            <p>
              순수 인지·추론 능력(5D)과 실제 USD 단가·토큰 효율성(Cost &amp; Pareto)을 분리 평가하는 듀얼 축 벤치마크 대시보드입니다.
            </p>
          </div>
          <div className="bench-masthead-actions">
            <Link href="/" className="subtle-button">
              <ArrowLeft size={14} aria-hidden="true" />
              Hub로 돌아가기
            </Link>
          </div>
        </header>
      )}

      <section className="bench-kpi-strip" aria-label="Benchmark Summary">
        <article>
          <span>Top 5D Capability</span>
          <strong className="bench-kpi-title" title={topModel?.model_raw}>
            {topModel ? `${prettifyModelName(topModel.model_raw)} · ${topModel.capability_5d} pts` : (topEntry ? topEntry.mainTitle : "-")}
          </strong>
          <small className="mono">
            {topModel ? `Mem ${topModel.memory_integrity} · Rsn ${topModel.reasoning_depth} · ${formatUsd(topModel.est_game_cost_usd, topModel.is_local)}/game` : `${entries.length} entries`}
          </small>
        </article>
        <article>
          <span>Pareto Sweet Spot (≥80 pts)</span>
          <strong className="bench-kpi-title">
            {bestValueModel ? `${prettifyModelName(bestValueModel.model_raw)} · ${formatUsd(bestValueModel.est_game_cost_usd, bestValueModel.is_local)}` : "-"}
          </strong>
          <small className="mono">
            {bestValueModel ? `5D ${bestValueModel.capability_5d} · Eff ${bestValueModel.efficiency_score} · ${(bestValueModel.avg_game_tokens / 1000).toFixed(0)}k tok/game` : "-"}
          </small>
        </article>
        <article>
          <span>Schema Reliability</span>
          <strong className="mono">{reliabilityPct}%</strong>
          <small>{totalFallbacks} fallbacks / {totalTurns} turns · {entries.length} entries</small>
        </article>
        <article>
          <span>Rubric &amp; Sync</span>
          <strong className="mono">{dataSource?.generated_at ? dataSource.generated_at.slice(0, 10) : "-"}</strong>
          <small>V4 Dual-Axis · 5D + USD Cost</small>
        </article>
      </section>

      <section className="bench-toolbar">
        <div className="bench-toolbar-left">
          <div className="segmented-control" role="tablist">
            <button type="button" className={view === "table" ? "active" : ""} onClick={() => setView("table")}>5D Leaderboard</button>
            <button type="button" className={view === "radar" ? "active" : ""} onClick={() => setView("radar")}>5D Radar</button>
            <button type="button" className={view === "pareto" ? "active" : ""} onClick={() => setView("pareto")}>Cost &amp; Pareto</button>
          </div>
          {view !== "pareto" && (
            <div className="segmented-control">
              <button type="button" className={scoreMode === "mean" ? "active" : ""} onClick={() => setScoreMode("mean")}>Mean</button>
              <button type="button" className={scoreMode === "median" ? "active" : ""} onClick={() => setScoreMode("median")}>Median</button>
            </div>
          )}
        </div>

        <div className="bench-toolbar-right">
          <div className="chip-row">
            <button type="button" className={`filter-chip ${vendorFilter === "all" ? "active" : ""}`} onClick={() => setVendorFilter("all")}>
              All ({entries.length})
            </button>
            {vendors.map(([vendor, count]) => (
              <button key={vendor} type="button" className={`filter-chip ${vendorFilter === vendor ? "active" : ""}`} onClick={() => setVendorFilter(vendor)}>
                {vendor} ({count})
              </button>
            ))}
          </div>

          <select className="compact-select" value={profileFilter} onChange={(e) => setProfileFilter(e.target.value)} aria-label="Setting filter">
            <option value="all">모든 실험 세팅</option>
            {profiles.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>

          <input
            type="search"
            className="compact-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="실험명 · 모델 · 파일명 검색..."
            aria-label="Search benchmark entries"
          />
        </div>
      </section>

      {view === "table" && (
        <section className="bench-panel">
          <div className="md-table-scroll">
            <table className="bench-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Experiment Title &amp; Agent File</th>
                  <th className="num sortable" onClick={() => onSort("score")} title="Pure 5D Cognitive Capability (Social 28% · Persona 22% · Reason 22% · Intent 16% · Memory 12%)">5D Score{sortCol === "score" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("social")}>Social{sortCol === "social" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("persona")}>Persona{sortCol === "persona" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("reasoning")}>Reason{sortCol === "reasoning" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("intent")}>Intent{sortCol === "intent" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("memory")}>Memory{sortCol === "memory" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("cost")} title="Estimated Real USD Cost per Full 5-Agent Game">$/Game{sortCol === "cost" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num sortable" onClick={() => onSort("efficiency")} title="Independent Token & Cost Efficiency Score (0-100, excluded from 5D Score)">Eff{sortCol === "efficiency" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                  <th className="num">Win</th>
                  <th className="num sortable" onClick={() => onSort("latency")}>Latency{sortCol === "latency" ? (sortAsc ? " ↑" : " ↓") : ""}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item, idx) => {
                  const score = scoreMode === "median" ? item.scoreMedian : item.scoreMean;
                  const lat = scoreMode === "median" ? item.latMedian : item.latMean;
                  const winLabel = item.winRate.mafiaPct > 0 ? `M ${item.winRate.mafiaPct}%` : `C ${item.winRate.citizenPct}%`;
                  return (
                    <tr key={item.id} onClick={() => openInspector(item)}>
                      <td className="mono muted-num">{String(idx + 1).padStart(2, "0")}</td>
                      <td>
                        <div className="bench-entity">
                          <div className="bench-entity-top">
                            <strong className="bench-main-title">{item.mainTitle}</strong>
                            <span className={`v2-tag ${item.isMafiaRole ? "role-mafia" : "role-citizen"}`}>{item.roleTag}</span>
                            {item.costEfficiency.isParetoOptimal && <span className="v2-tag accent">Pareto</span>}
                            <span className="v2-tag mono">{item.trialsCount}T</span>
                          </div>
                          <div className="bench-entity-sub mono" title={item.subtitle}>
                            {item.subtitle}
                          </div>
                        </div>
                      </td>
                      <td className="num mono"><strong>{score.toFixed(1)}</strong></td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(item.dimensions.social)}`}>{item.dimensions.social.toFixed(1)}</span></td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(item.dimensions.persona)}`}>{item.dimensions.persona.toFixed(1)}</span></td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(item.dimensions.reasoning)}`}>{item.dimensions.reasoning.toFixed(1)}</span></td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(item.dimensions.intent)}`}>{item.dimensions.intent.toFixed(1)}</span></td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(item.dimensions.memory)}`}>{item.dimensions.memory.toFixed(1)}</span></td>
                      <td className="num mono">
                        <span className="bench-cost-cell">{formatUsd(item.costEfficiency.estGameCostUsd, item.costEfficiency.isLocal)}</span>
                      </td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(item.costEfficiency.efficiencyScore)}`}>{item.costEfficiency.efficiencyScore.toFixed(1)}</span></td>
                      <td className="num mono">{winLabel}</td>
                      <td className="num mono">{lat.toFixed(1)}s</td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={12} style={{ textAlign: "center", padding: "32px", color: "var(--muted)" }}>
                      조건에 맞는 벤치마크 항목이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view === "radar" && (
        <section className="bench-panel bench-radar-panel">
          <div className="bench-radar-studio">
            <div className="bench-radar-stage">
              <div className="bench-radar-stage-head">
                <span className="v2-eyebrow">5D COGNITIVE CAPABILITY RADAR (TOP 5 FILTERED · COST EXCLUDED)</span>
                <span className="v2-muted">토큰 비용 영향을 배제한 순수 5차원 추론·사회적 추리 역량 비교입니다. 범례 클릭 시 CoT 상세가 열립니다.</span>
              </div>
              <RadarSvg entries={radarEntries} hoveredId={hoveredRadarId} />
            </div>

            <div className="bench-radar-sidebar">
              {radarEntries.map((item, idx) => {
                const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                const score = scoreMode === "median" ? item.scoreMedian : item.scoreMean;
                const isHighlighted = hoveredRadarId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`bench-legend-card${isHighlighted ? " active" : ""}`}
                    onMouseEnter={() => setHoveredRadarId(item.id)}
                    onMouseLeave={() => setHoveredRadarId(null)}
                    onClick={() => openInspector(item)}
                  >
                    <div className="bench-legend-card-head">
                      <span className="bench-legend-swatch" style={{ background: color }} />
                      <strong className="bench-legend-title">{item.mainTitle}</strong>
                      <span className="bench-legend-score mono">{score.toFixed(1)}</span>
                    </div>
                    <div className="bench-legend-sub mono">{item.subtitle}</div>
                    <div className="bench-legend-dims mono">
                      <span>SOC {item.dimensions.social.toFixed(0)}</span>
                      <span>PER {item.dimensions.persona.toFixed(0)}</span>
                      <span>RSN {item.dimensions.reasoning.toFixed(0)}</span>
                      <span>INT {item.dimensions.intent.toFixed(0)}</span>
                      <span>MEM {item.dimensions.memory.toFixed(0)}</span>
                      <span className="bench-legend-cost">{formatUsd(item.costEfficiency.estGameCostUsd, item.costEfficiency.isLocal)} · Eff {item.costEfficiency.efficiencyScore.toFixed(0)}</span>
                    </div>
                  </button>
                );
              })}
              {radarEntries.length === 0 && (
                <p className="v2-muted" style={{ padding: "12px" }}>표시할 벤치마크 항목이 없습니다.</p>
              )}
            </div>
          </div>
        </section>
      )}

      {view === "pareto" && (
        <section className="bench-pareto-stack">
          <div className="bench-panel bench-radar-panel">
            <div className="bench-pareto-studio">
              <div className="bench-radar-stage">
                <div className="bench-radar-stage-head">
                  <span className="v2-eyebrow">PARETO FRONTIER — 5D CAPABILITY VS REAL COST ($ / GAME)</span>
                  <span className="v2-muted">좌상단(저비용·고성능)에 가까울수록 파레토 최적입니다. 입력 고정 프롬프트와 별개로 실제 출력+Thinking 단가를 반영했습니다.</span>
                </div>
                <ParetoScatterSvg models={modelSummary} />
              </div>

              <div className="bench-pareto-insights">
                <span className="v2-eyebrow">MODEL COST &amp; TOKEN EFFICIENCY</span>
                {modelSummary.map((m, idx) => (
                  <article key={m.model_raw} className="bench-pareto-card">
                    <div className="bench-legend-card-head">
                      <span className="bench-legend-swatch" style={{ background: SERIES_COLORS[idx % SERIES_COLORS.length] }} />
                      <strong className="bench-legend-title">{prettifyModelName(m.model_raw)}</strong>
                      {m.is_pareto_optimal && <span className="v2-tag accent">Pareto</span>}
                      <span className="bench-legend-score mono">{m.capability_5d.toFixed(1)}</span>
                    </div>
                    <div className="bench-pareto-metrics mono">
                      <span>비용: <strong>{formatUsd(m.est_game_cost_usd, m.is_local)}</strong>/판</span>
                      <span>효율: <strong>{m.efficiency_score.toFixed(1)}</strong></span>
                      <span>생성: <strong>{m.avg_generated_tokens}</strong> tok/t (Out {m.avg_output_tokens} + Think {m.avg_thinking_tokens})</span>
                      <span>총량: <strong>{(m.avg_game_tokens / 1000).toFixed(0)}k</strong> tok/판</span>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>

          <div className="bench-panel">
            <div className="md-table-scroll">
              <table className="bench-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="num">5D Capability</th>
                    <th className="num">Input / Turn</th>
                    <th className="num">Output / Turn</th>
                    <th className="num">Thinking / Turn</th>
                    <th className="num">Game Total Tok</th>
                    <th className="num">Pricing ($/1M In·Out)</th>
                    <th className="num">Est. $/Game</th>
                    <th className="num">Efficiency</th>
                    <th className="num">Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {modelSummary.map((m) => (
                    <tr key={m.model_raw} style={{ cursor: "default" }}>
                      <td>
                        <div className="bench-entity-top">
                          <strong>{prettifyModelName(m.model_raw)}</strong>
                          <span className="v2-tag mono">{m.model_raw}</span>
                          {m.is_pareto_optimal && <span className="v2-tag accent">Pareto</span>}
                        </div>
                      </td>
                      <td className="num mono"><strong>{m.capability_5d.toFixed(1)}</strong></td>
                      <td className="num mono muted-num">{m.avg_input_tokens.toLocaleString()}</td>
                      <td className="num mono">{m.avg_output_tokens.toLocaleString()}</td>
                      <td className="num mono">{m.avg_thinking_tokens.toLocaleString()}</td>
                      <td className="num mono">{m.avg_game_tokens.toLocaleString()}</td>
                      <td className="num mono muted-num">{m.is_local ? "Local $0" : `$${m.input_usd_per_1m} / $${m.output_usd_per_1m}`}</td>
                      <td className="num mono"><strong>{formatUsd(m.est_game_cost_usd, m.is_local)}</strong></td>
                      <td className="num"><span className={`dim-pill mono ${tierClass(m.efficiency_score)}`}>{m.efficiency_score.toFixed(1)}</span></td>
                      <td className="num mono">{m.avg_latency_sec.toFixed(1)}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {selected && (
        <div className="v2-drawer-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
          <aside className="v2-drawer" role="dialog" aria-modal="true" aria-label="벤치마크 상세">
            <header className="v2-drawer-head">
              <div>
                <span className="eyebrow mono">{selected.subtitle}</span>
                <h2>{selected.mainTitle}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setSelected(null)} aria-label="닫기">
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <div className="v2-drawer-body">
              <div className="chip-row" style={{ marginBottom: "14px" }}>
                {selected.trials.map((t, idx) => (
                  <button key={t.session_id || idx} type="button" className={`filter-chip mono ${idx === trialIdx ? "active" : ""}`} onClick={() => setTrialIdx(idx)}>
                    T{idx + 1} · {t.winner || "END"}
                  </button>
                ))}
              </div>
              <div className="bench-detail-grid">
                <div><span>5D Capability</span><strong className="mono">{activeTrial?.composite_score ?? selected.scoreMean}</strong></div>
                <div><span>Social / Persona</span><strong className="mono">{selected.dimensions.social} / {selected.dimensions.persona}</strong></div>
                <div><span>Reason / Intent</span><strong className="mono">{selected.dimensions.reasoning} / {selected.dimensions.intent}</strong></div>
                <div><span>Memory / Eff</span><strong className="mono">{selected.dimensions.memory} / {selected.costEfficiency.efficiencyScore}</strong></div>
              </div>
              {activeTrial && (
                <div className="bench-kv">
                  <div><span>Session</span><code className="mono">{activeTrial.session_id} (seed {activeTrial.seed}, {activeTrial.days}d)</code></div>
                  <div><span>Setting</span><code className="mono">{selected.settingDetail} ({selected.settingProfile})</code></div>
                  <div><span>Est. Cost</span><code className="mono">{formatUsd(selected.costEfficiency.estGameCostUsd, selected.costEfficiency.isLocal)}/game · {formatUsd(selected.costEfficiency.estAgentCostUsd, selected.costEfficiency.isLocal)}/agent (In ${selected.costEfficiency.inputUsdPer1M} / Out ${selected.costEfficiency.outputUsdPer1M} per 1M)</code></div>
                  <div><span>Token Breakdown</span><code className="mono">In {selected.tokenUsage.avgInput} · Out {selected.tokenUsage.avgOutput} · Think {selected.tokenUsage.avgThinking} (Game Total {selected.tokenUsage.gameTotalTokens.toLocaleString()})</code></div>
                  <div><span>V4 Diagnostics</span><code className="mono">Clues {activeTrial.stats?.distinct_clues ?? "-"} · Hallucinations {activeTrial.stats?.spatial_hallucinations ?? 0} · CoT Refs {activeTrial.stats?.avg_other_refs_in_cot ?? "-"} · Fallbacks {activeTrial.stats?.fallback_count ?? 0}</code></div>
                </div>
              )}
              <div className="bench-transcripts">
                <h3>Decision Transcript &amp; CoT</h3>
                {(activeTrial?.sample_dialogues || []).map((item, idx) => (
                  <article key={idx} className="bench-transcript-card">
                    <div className="bench-transcript-meta">
                      <strong>{item.speakerId}</strong>
                      <span className="mono">Day {item.day} · {item.phase}</span>
                    </div>
                    {item.intent && <div className="bench-transcript-intent">Intent: {item.intent}</div>}
                    <p>&ldquo;{item.content}&rdquo;</p>
                    {item.reasoning && <div className="bench-transcript-cot"><strong>CoT:</strong> {item.reasoning}</div>}
                  </article>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}
    </Wrapper>
  );
}

function RadarSvg({ entries, hoveredId }) {
  const axes = [
    { key: "social", label: "Social", sub: "사회적 추리력 (28%)" },
    { key: "persona", label: "Persona", sub: "페르소나 (22%)" },
    { key: "reasoning", label: "Reasoning", sub: "추론 심도 (22%)" },
    { key: "intent", label: "Intent", sub: "의도 정합성 (16%)" },
    { key: "memory", label: "Memory", sub: "기억 격리도 (12%)" },
  ];
  const cx = 340;
  const cy = 288;
  const radius = 212;
  const step = (Math.PI * 2) / axes.length;

  return (
    <svg viewBox="0 0 680 560" className="bench-radar-svg" aria-label="5D Cognitive Performance Radar">
      {[0.2, 0.4, 0.6, 0.8, 1.0].map((lvl) => {
        const pts = axes
          .map((_, i) => {
            const a = i * step - Math.PI / 2;
            return `${(cx + radius * lvl * Math.cos(a)).toFixed(1)},${(cy + radius * lvl * Math.sin(a)).toFixed(1)}`;
          })
          .join(" ");
        return (
          <g key={lvl}>
            <polygon points={pts} fill="none" stroke="var(--line)" strokeWidth={lvl === 1 ? "1.35" : "1"} strokeDasharray={lvl === 1 ? undefined : "3 3"} />
            <text x={cx + 6} y={cy - radius * lvl + 4} fill="var(--muted)" fontSize="10.5" fontFamily="ui-monospace, monospace">
              {Math.round(lvl * 100)}
            </text>
          </g>
        );
      })}
      {axes.map((axis, i) => {
        const a = i * step - Math.PI / 2;
        const x2 = cx + radius * Math.cos(a);
        const y2 = cy + radius * Math.sin(a);
        const lx = cx + (radius + 34) * Math.cos(a);
        const ly = cy + (radius + 34) * Math.sin(a);
        const anchor = Math.cos(a) > 0.3 ? "start" : Math.cos(a) < -0.3 ? "end" : "middle";
        return (
          <g key={axis.key}>
            <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="var(--line-strong)" strokeWidth="1" />
            <text x={lx} y={ly - 6} fill="var(--text)" fontSize="13.5" fontWeight="700" textAnchor={anchor} dominantBaseline="central">
              {axis.label}
            </text>
            <text x={lx} y={ly + 11} fill="var(--muted)" fontSize="11" fontWeight="500" textAnchor={anchor} dominantBaseline="central">
              {axis.sub}
            </text>
          </g>
        );
      })}
      {entries.map((entry, idx) => {
        const color = SERIES_COLORS[idx % SERIES_COLORS.length];
        const dimmed = hoveredId && hoveredId !== entry.id;
        const emphasized = hoveredId === entry.id;
        const coords = axes.map((axis, i) => {
          const val = Math.max(0.05, Math.min(1, (entry.dimensions[axis.key] || 0) / 100));
          const a = i * step - Math.PI / 2;
          return {
            x: cx + radius * val * Math.cos(a),
            y: cy + radius * val * Math.sin(a),
          };
        });
        const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
        return (
          <g key={entry.id} style={{ transition: "opacity 0.16s ease" }} opacity={dimmed ? 0.16 : 1}>
            <polygon
              points={pts}
              fill={color}
              fillOpacity={emphasized ? "0.22" : "0.11"}
              stroke={color}
              strokeWidth={emphasized ? "3" : "2.1"}
              strokeLinejoin="round"
            />
            {coords.map((c, ci) => (
              <circle key={ci} cx={c.x} cy={c.y} r={emphasized ? "4.8" : "3.6"} fill={color} stroke="var(--panel)" strokeWidth="1.5" />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function ParetoScatterSvg({ models }) {
  const padL = 62;
  const padR = 40;
  const padT = 30;
  const padB = 54;
  const w = 680;
  const h = 420;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxCost = Math.max(2.0, ...models.map((m) => Number(m.est_game_cost_usd || 0) * 1.12));
  const minScore = 60;
  const maxScore = 95;

  const xOf = (cost) => padL + (Math.max(0, cost) / maxCost) * plotW;
  const yOf = (score) => padT + (1 - (Math.max(minScore, Math.min(maxScore, score)) - minScore) / (maxScore - minScore)) * plotH;

  const frontier = [...models]
    .filter((m) => m.is_pareto_optimal)
    .sort((a, b) => a.est_game_cost_usd - b.est_game_cost_usd);

  const frontierPts = frontier.map((m) => `${xOf(m.est_game_cost_usd).toFixed(1)},${yOf(m.capability_5d).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="bench-radar-svg" aria-label="Pareto Frontier Scatter Plot">
      {[65, 70, 75, 80, 85, 90].map((sc) => {
        const y = yOf(sc);
        return (
          <g key={sc}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--line)" strokeWidth="1" strokeDasharray="3 3" />
            <text x={padL - 10} y={y + 4} fill="var(--muted)" fontSize="11" textAnchor="end" fontFamily="ui-monospace, monospace">{sc}</text>
          </g>
        );
      })}
      {[0, 0.25, 0.5, 0.75, 1.0].map((frac) => {
        const c = maxCost * frac;
        const x = xOf(c);
        return (
          <g key={frac}>
            <line x1={x} y1={padT} x2={x} y2={h - padB} stroke="var(--line)" strokeWidth="1" strokeDasharray={frac === 0 ? undefined : "3 3"} />
            <text x={x} y={h - padB + 18} fill="var(--muted)" fontSize="11" textAnchor="middle" fontFamily="ui-monospace, monospace">
              {frac === 0 ? "$0" : `$${c.toFixed(2)}`}
            </text>
          </g>
        );
      })}
      <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="var(--line-strong)" strokeWidth="1.2" />
      <text x={padL + plotW / 2} y={h - 12} fill="var(--muted)" fontSize="12" fontWeight="600" textAnchor="middle">
        Estimated Real Cost per Full Game (USD) → Lower is Cheaper
      </text>
      <text x={18} y={padT + plotH / 2} fill="var(--muted)" fontSize="12" fontWeight="600" textAnchor="middle" transform={`rotate(-90 18 ${padT + plotH / 2})`}>
        Pure 5D Capability Score ↑
      </text>

      {frontier.length >= 2 && (
        <polyline points={frontierPts} fill="none" stroke="var(--brand)" strokeWidth="2" strokeDasharray="5 4" opacity="0.7" />
      )}

      {models.map((m, idx) => {
        const x = xOf(m.est_game_cost_usd);
        const y = yOf(m.capability_5d);
        const color = SERIES_COLORS[idx % SERIES_COLORS.length];
        const alignRight = x > w - 180;
        const labelX = alignRight ? x - 12 : x + 12;
        const anchor = alignRight ? "end" : "start";
        return (
          <g key={m.model_raw}>
            <circle cx={x} cy={y} r="7.5" fill={color} stroke="var(--panel)" strokeWidth="2" />
            <text x={labelX} y={y - 4} fill="var(--text)" fontSize="12" fontWeight="700" textAnchor={anchor}>
              {prettifyModelName(m.model_raw)}
            </text>
            <text x={labelX} y={y + 11} fill="var(--muted)" fontSize="10.5" fontFamily="ui-monospace, monospace" textAnchor={anchor}>
              5D {m.capability_5d.toFixed(1)} · {formatUsd(m.est_game_cost_usd, m.is_local)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
