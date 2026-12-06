import { randomUUID } from "node:crypto";
import { jsonError, jsonResponse, normalizeText, readJson, requireFields } from "@/lib/api";
import { can, getSessionFromRequest, verifyCsrf } from "@/lib/auth";
import {
  ensureSchema,
  getSql,
  isDatabaseConfigured,
  toPublicAgileNote,
  toPublicBacklogItem,
  toPublicWikiPage,
} from "@/lib/db";
import { checkRateLimit, getRateLimitKey } from "@/lib/rate-limit";

const validTargetTypes = new Set(["kanban", "wiki"]);

export const dynamic = "force-dynamic";

export async function POST(request) {
  const session = getSessionFromRequest(request);
  if (!session.authenticated) return jsonError("auth_required", 401);
  if (!can(session.role, "draft")) return jsonError("forbidden", 403);
  if (!verifyCsrf(request)) return jsonError("csrf_failed", 403);

  const limit = checkRateLimit(getRateLimitKey(request, session, "agile-notes-transfer"), { limit: 30, windowMs: 60_000 });
  if (!limit.ok) {
    return jsonError("rate_limited", 429, { retryAfter: limit.retryAfter }, { "Retry-After": String(limit.retryAfter) });
  }
  if (!isDatabaseConfigured()) return jsonError("database_not_configured", 503);

  const payload = await readJson(request);
  const actionCheck = normalizeText(payload.action, { field: "action", max: 24 });
  if (actionCheck.error) return jsonError("invalid_action", 400);
  const action = actionCheck.value;

  await ensureSchema();
  const sql = getSql();

  if (action === "promote") {
    const missing = requireFields(payload, ["id", "targetType"]);
    if (missing.length) return jsonError("missing_fields", 400, { missing });

    const noteId = normalizeText(payload.id, { field: "id", max: 120 });
    if (noteId.error) return jsonError("invalid_id", 400);

    const targetType = String(payload.targetType || "").trim();
    if (!validTargetTypes.has(targetType)) return jsonError("invalid_target_type", 400);

    const result = await sql.begin(async (tx) => {
      const [existing] = await tx`
        select *
        from agile_notes
        where id = ${noteId.value} and deleted_at is null
        for update
      `;
      if (!existing) return { error: "not_found", status: 404 };
      if (existing.promoted_target_id) return { error: "already_promoted", status: 409 };

      const rawFirstLine = String(existing.body || "").split("\n").find((line) => line.trim()) || "Agile Memo";
      const titleCheck = normalizeText(rawFirstLine.slice(0, 90), { field: "title", max: 140 });
      const title = titleCheck.error ? "Agile Memo" : titleCheck.value;

      let targetItemRow;
      if (targetType === "kanban") {
        const descCheck = normalizeText(`## Agile 메모에서 이동됨\n\n${existing.body}`, {
          field: "description",
          max: 12000,
          optional: true,
        });
        const description = descCheck.error ? String(existing.body || "").slice(0, 11000) : descCheck.value;
        const itemType = existing.kind === "blocker" ? "bug" : existing.kind === "idea" ? "research" : "task";
        const priority = existing.kind === "blocker" ? "high" : "medium";

        [targetItemRow] = await tx`
          insert into backlog_items (
            id, project_id, title, description, type, status, priority, tags,
            owner_login, author_login, author_name, due_date
          )
          values (
            ${randomUUID()},
            ${existing.project_id},
            ${title},
            ${description},
            ${itemType},
            'todo',
            ${priority},
            ${existing.tags || ""},
            ${session.login},
            ${session.login},
            ${session.name || session.login},
            ${null}
          )
          returning *
        `;
      } else {
        const contentCheck = normalizeText(
          `## 배경 (Agile 메모에서 이동됨)\n\n${existing.body}\n\n## 상세 정리\n- [ ] 추가 맥락 정리\n`,
          { field: "content", max: 32000, optional: true },
        );
        const content = contentCheck.error ? String(existing.body || "").slice(0, 30000) : contentCheck.value;
        const space = existing.kind === "meeting" ? "meeting" : "general";

        [targetItemRow] = await tx`
          insert into wiki_pages (
            id, project_id, parent_id, space, title, content, status, reference_url, tags,
            author_login, author_name, updated_by_login
          )
          values (
            ${randomUUID()},
            ${existing.project_id},
            '',
            ${space},
            ${title},
            ${content},
            'draft',
            '',
            ${existing.tags || ""},
            ${session.login},
            ${session.name || session.login},
            ${session.login}
          )
          returning *
        `;
      }

      const [updatedNote] = await tx`
        update agile_notes
        set promoted_target_type = ${targetType},
            promoted_target_id = ${targetItemRow.id},
            promoted_at = now(),
            pinned = false,
            updated_at = now()
        where id = ${existing.id}
        returning *
      `;

      await tx`
        insert into audit_events (id, actor_login, action, target_type, target_id, summary)
        values (
          ${randomUUID()},
          ${session.login},
          'promote-agile-note',
          ${targetType === "kanban" ? "backlog" : "wiki-page"},
          ${targetItemRow.id},
          ${`[memo->${targetType}] ${title.slice(0, 90)}`}
        )
      `;

      return {
        note: toPublicAgileNote(updatedNote),
        targetType,
        targetItem: targetType === "kanban" ? toPublicBacklogItem(targetItemRow) : toPublicWikiPage(targetItemRow),
      };
    });

    if (result.error) return jsonError(result.error, result.status);
    return jsonResponse(result, { status: 201 });
  }

  if (action === "rollback") {
    const idCheck = normalizeText(payload.id, { field: "id", max: 120, optional: true });
    const targetType = String(payload.targetType || "").trim();
    const targetIdCheck = normalizeText(payload.targetId, { field: "targetId", max: 120, optional: true });

    if (idCheck.error || targetIdCheck.error) return jsonError("invalid_identifier", 400);
    const hasNoteId = Boolean(idCheck.value);
    const hasTargetRef = Boolean(validTargetTypes.has(targetType) && targetIdCheck.value);
    if (!hasNoteId && !hasTargetRef) {
      return jsonError("missing_fields", 400, { missing: ["id or (targetType + targetId)"] });
    }

    const result = await sql.begin(async (tx) => {
      const [existing] = hasNoteId
        ? await tx`
            select *
            from agile_notes
            where id = ${idCheck.value} and deleted_at is null
            for update
          `
        : await tx`
            select *
            from agile_notes
            where promoted_target_type = ${targetType}
              and promoted_target_id = ${targetIdCheck.value}
              and deleted_at is null
            for update
          `;

      if (!existing || !existing.promoted_target_id) {
        return { error: "not_promoted", status: 404 };
      }

      const removedTargetType = existing.promoted_target_type;
      const removedTargetId = existing.promoted_target_id;

      if (removedTargetType === "kanban") {
        await tx`
          update backlog_items
          set deleted_at = now(), updated_at = now()
          where id = ${removedTargetId} and deleted_at is null
        `;
      } else if (removedTargetType === "wiki") {
        await tx`
          update wiki_pages
          set deleted_at = now(), updated_at = now()
          where id = ${removedTargetId} and deleted_at is null
        `;
      }

      const [restoredNote] = await tx`
        update agile_notes
        set promoted_target_type = '',
            promoted_target_id = '',
            promoted_at = null,
            updated_at = now()
        where id = ${existing.id}
        returning *
      `;

      await tx`
        insert into audit_events (id, actor_login, action, target_type, target_id, summary)
        values (
          ${randomUUID()},
          ${session.login},
          'rollback-agile-promotion',
          'agile-note',
          ${restoredNote.id},
          ${`[rollback ${removedTargetType}->memo] ${String(restoredNote.body || "").slice(0, 80)}`}
        )
      `;

      return {
        note: toPublicAgileNote(restoredNote),
        removedTargetType,
        removedTargetId,
      };
    });

    if (result.error) return jsonError(result.error, result.status);
    return jsonResponse(result);
  }

  return jsonError("invalid_action", 400);
}
