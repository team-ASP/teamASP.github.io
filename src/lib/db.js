import postgres from "postgres";
import { randomUUID } from "node:crypto";

let sqlClient;
let schemaReady;

export function getDatabaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING || "";
}

export function isDatabaseConfigured() {
  return Boolean(getDatabaseUrl());
}

export function getSql() {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL or POSTGRES_URL is required.");
  }

  if (!sqlClient) {
    sqlClient = postgres(databaseUrl, {
      max: 3,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false,
    });
  }

  return sqlClient;
}

export async function ensureSchema() {
  if (!isDatabaseConfigured()) return false;
  if (schemaReady) return true;

  const sql = getSql();
  await sql`
    create table if not exists projects (
      id text primary key,
      title text not null,
      type text not null default 'project',
      status text not null default 'planning',
      summary text not null default '',
      repository_url text not null default '',
      owner_login text not null,
      author_login text not null,
      author_name text not null,
      period_start date,
      period_end date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`create index if not exists projects_status_idx on projects (status, updated_at desc)`;

  await sql`
    create table if not exists comments (
      id text primary key,
      scope text not null,
      target_id text not null,
      visibility text not null default 'team-only',
      body text not null,
      author_login text not null,
      author_name text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      hidden_at timestamptz
    )
  `;
  await sql`create index if not exists comments_target_idx on comments (scope, target_id, created_at desc)`;

  await sql`
    create table if not exists drafts (
      id text primary key,
      type text not null,
      target_id text not null,
      title text not null,
      body text not null,
      status text not null default 'draft',
      author_login text not null,
      author_name text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`alter table drafts add column if not exists deleted_at timestamptz`;
  await sql`create index if not exists drafts_author_idx on drafts (author_login, updated_at desc)`;

  await sql`
    create table if not exists review_items (
      id text primary key,
      source_type text not null,
      source_id text not null,
      title text not null,
      target text not null,
      status text not null default 'ready-for-review',
      owner_login text not null,
      reviewer_login text,
      review_note text,
      created_at timestamptz not null default now(),
      reviewed_at timestamptz,
      deleted_at timestamptz
    )
  `;
  await sql`alter table review_items add column if not exists deleted_at timestamptz`;
  await sql`create index if not exists review_items_status_idx on review_items (status, created_at desc)`;

  await sql`
    create table if not exists task_updates (
      id text primary key,
      task_id text not null,
      status text not null,
      note text not null default '',
      author_login text not null,
      author_name text not null,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists task_updates_task_idx on task_updates (task_id, created_at desc)`;

  await sql`
    create table if not exists backlog_items (
      id text primary key,
      project_id text not null,
      title text not null,
      description text not null default '',
      type text not null default 'task',
      status text not null default 'todo',
      priority text not null default 'medium',
      owner_login text not null,
      author_login text not null,
      author_name text not null,
      due_date date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`alter table backlog_items add column if not exists deleted_at timestamptz`;
  await sql`alter table backlog_items add column if not exists tags text not null default ''`;
  await sql`create index if not exists backlog_items_project_idx on backlog_items (project_id, status, updated_at desc)`;

  await sql`
    create table if not exists roadmap_items (
      id text primary key,
      project_id text not null,
      title text not null,
      timeframe text not null default '',
      status text not null default 'planned',
      summary text not null default '',
      owner_login text not null,
      author_login text not null,
      author_name text not null,
      start_date date,
      end_date date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`create index if not exists roadmap_items_project_idx on roadmap_items (project_id, status, updated_at desc)`;

  await sql`
    create table if not exists decision_records (
      id text primary key,
      project_id text not null,
      title text not null,
      status text not null default 'proposed',
      context text not null default '',
      decision text not null default '',
      impact text not null default '',
      owner_login text not null,
      author_login text not null,
      author_name text not null,
      decided_at date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`create index if not exists decision_records_project_idx on decision_records (project_id, status, updated_at desc)`;

  await sql`
    create table if not exists archive_items (
      id text primary key,
      project_id text not null,
      title text not null,
      kind text not null default 'artifact',
      status text not null default 'needed',
      url text not null default '',
      notes text not null default '',
      author_login text not null,
      author_name text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`create index if not exists archive_items_project_idx on archive_items (project_id, status, updated_at desc)`;

  await sql`
    create table if not exists content_overrides (
      id text primary key,
      project_id text not null default '',
      target_type text not null,
      target_id text not null,
      action text not null default 'hidden',
      reason text not null default '',
      actor_login text not null,
      actor_name text not null,
      created_at timestamptz not null default now(),
      revoked_at timestamptz
    )
  `;
  await sql`create index if not exists content_overrides_active_idx on content_overrides (project_id, target_type, target_id, action, created_at desc)`;

  await sql`
    create table if not exists agile_notes (
      id text primary key,
      project_id text not null,
      kind text not null default 'memo',
      body text not null,
      tags text not null default '',
      pinned boolean not null default false,
      resolved boolean not null default false,
      promoted_target_type text not null default '',
      promoted_target_id text not null default '',
      promoted_at timestamptz,
      author_login text not null,
      author_name text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`alter table agile_notes add column if not exists promoted_target_type text not null default ''`;
  await sql`alter table agile_notes add column if not exists promoted_target_id text not null default ''`;
  await sql`alter table agile_notes add column if not exists promoted_at timestamptz`;
  await sql`create index if not exists agile_notes_project_idx on agile_notes (project_id, pinned desc, created_at desc)`;
  await sql`create index if not exists agile_notes_promoted_idx on agile_notes (promoted_target_type, promoted_target_id)`;

  await sql`
    create table if not exists wiki_pages (
      id text primary key,
      project_id text not null,
      parent_id text not null default '',
      space text not null default 'general',
      title text not null,
      content text not null default '',
      status text not null default 'draft',
      reference_url text not null default '',
      tags text not null default '',
      author_login text not null,
      author_name text not null,
      updated_by_login text not null default '',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )
  `;
  await sql`create index if not exists wiki_pages_project_idx on wiki_pages (project_id, space, updated_at desc)`;

  await sql`
    create table if not exists audit_events (
      id text primary key,
      actor_login text not null,
      action text not null,
      target_type text not null,
      target_id text not null,
      summary text not null,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists audit_events_created_idx on audit_events (created_at desc)`;

  schemaReady = true;
  return true;
}

export async function writeAuditEvent({ actorLogin, action, targetType, targetId, summary }) {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const id = randomUUID();
  const [event] = await sql`
    insert into audit_events (id, actor_login, action, target_type, target_id, summary)
    values (${id}, ${actorLogin}, ${action}, ${targetType}, ${targetId}, ${summary})
    returning id, actor_login, action, target_type, target_id, summary, created_at
  `;
  return event;
}

export async function listContentOverrides({ projectId = "", targetType = "" } = {}) {
  if (!isDatabaseConfigured()) return [];
  await ensureSchema();
  const sql = getSql();
  if (projectId && targetType) {
    const rows = await sql`
      select *
      from content_overrides
      where project_id = ${projectId}
        and target_type = ${targetType}
        and action = 'hidden'
        and revoked_at is null
      order by created_at desc
    `;
    return rows.map(toPublicContentOverride);
  }
  if (targetType) {
    const rows = await sql`
      select *
      from content_overrides
      where target_type = ${targetType}
        and action = 'hidden'
        and revoked_at is null
      order by created_at desc
    `;
    return rows.map(toPublicContentOverride);
  }
  const rows = await sql`
    select *
    from content_overrides
    where project_id = ${projectId}
      and action = 'hidden'
      and revoked_at is null
    order by created_at desc
  `;
  return rows.map(toPublicContentOverride);
}

export async function hideContentTarget({ projectId = "", targetType, targetId, reason = "", actorLogin, actorName }) {
  if (!isDatabaseConfigured()) return null;
  await ensureSchema();
  const sql = getSql();
  const [existing] = await sql`
    select *
    from content_overrides
    where project_id = ${projectId}
      and target_type = ${targetType}
      and target_id = ${targetId}
      and action = 'hidden'
      and revoked_at is null
    limit 1
  `;
  if (existing) return toPublicContentOverride(existing);

  const [override] = await sql`
    insert into content_overrides (id, project_id, target_type, target_id, action, reason, actor_login, actor_name)
    values (${randomUUID()}, ${projectId}, ${targetType}, ${targetId}, 'hidden', ${reason}, ${actorLogin}, ${actorName})
    returning *
  `;
  return toPublicContentOverride(override);
}

export function toPublicComment(row) {
  return {
    id: row.id,
    scope: row.scope,
    targetId: row.target_id,
    visibility: row.visibility,
    body: row.body,
    authorLogin: row.author_login,
    authorName: row.author_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicProject(row) {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    status: row.status,
    summary: row.summary,
    repositoryUrl: row.repository_url,
    ownerLogin: row.owner_login,
    authorLogin: row.author_login,
    authorName: row.author_name,
    period: {
      start: row.period_start,
      end: row.period_end,
    },
    source: "database",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicDraft(row) {
  return {
    id: row.id,
    type: row.type,
    targetId: row.target_id,
    title: row.title,
    body: row.body,
    status: row.status,
    authorLogin: row.author_login,
    authorName: row.author_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicReview(row) {
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    title: row.title,
    target: row.target,
    status: row.status,
    ownerLogin: row.owner_login,
    reviewerLogin: row.reviewer_login,
    reviewNote: row.review_note,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
  };
}

export function toPublicTaskUpdate(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    status: row.status,
    note: row.note,
    authorLogin: row.author_login,
    authorName: row.author_name,
    createdAt: row.created_at,
  };
}

export function toPublicBacklogItem(row) {
  const tags = String(row.tags || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 6);
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    type: row.type,
    status: row.status,
    priority: row.priority,
    tags,
    ownerLogin: row.owner_login,
    authorLogin: row.author_login,
    authorName: row.author_name,
    due: row.due_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicRoadmapItem(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    timeframe: row.timeframe,
    status: row.status,
    summary: row.summary,
    ownerLogin: row.owner_login,
    authorLogin: row.author_login,
    authorName: row.author_name,
    startDate: row.start_date,
    endDate: row.end_date,
    source: "database",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicDecisionRecord(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    status: row.status,
    context: row.context,
    decision: row.decision,
    impact: row.impact,
    ownerLogin: row.owner_login,
    authorLogin: row.author_login,
    authorName: row.author_name,
    decidedAt: row.decided_at,
    source: "database",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicArchiveItem(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    kind: row.kind,
    status: row.status,
    url: row.url,
    notes: row.notes,
    authorLogin: row.author_login,
    authorName: row.author_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicContentOverride(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    targetType: row.target_type,
    targetId: row.target_id,
    action: row.action,
    reason: row.reason,
    actorLogin: row.actor_login,
    actorName: row.actor_name,
    createdAt: row.created_at,
  };
}

export function toPublicAgileNote(row) {
  const tags = String(row.tags || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 6);
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.kind,
    body: row.body,
    tags,
    pinned: Boolean(row.pinned),
    resolved: Boolean(row.resolved),
    promotedTargetType: row.promoted_target_type || "",
    promotedTargetId: row.promoted_target_id || "",
    promotedAt: row.promoted_at || null,
    authorLogin: row.author_login,
    authorName: row.author_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicWikiPage(row) {
  const tags = String(row.tags || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 8);
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id || "",
    space: row.space || "general",
    title: row.title,
    content: row.content || "",
    status: row.status || "draft",
    referenceUrl: row.reference_url || "",
    tags,
    authorLogin: row.author_login,
    authorName: row.author_name,
    updatedByLogin: row.updated_by_login || row.author_login,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicAuditEvent(row) {
  return {
    id: row.id,
    actorLogin: row.actor_login,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    summary: row.summary,
    createdAt: row.created_at,
  };
}
