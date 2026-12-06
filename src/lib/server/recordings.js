// Storage + persistence for the lounge recordings library.
//
// Pipeline (see src/app/api/webhooks/jitsi/route.js):
//   JaaS RECORDING_UPLOADED -> Recording row (status=pending, sourceLink set)
//   -> pullRecording() streams the 24h preAuthenticatedLink into our own
//      private Supabase Storage bucket -> status=ready, share=true
//
// JaaS has no durable storage of its own: the file exists for 24 hours and only
// behind the preAuthenticatedLink. Everything after that is ours.

import { supabaseAdmin } from "@/lib/supabase/service";

function getStorageUploadCredentials() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) throw new Error("storage_credentials_missing");
  return { supabaseUrl, serviceRoleKey };
}

const MAX_IN_MEMORY_BYTES = 8 * 1024 * 1024;

// Transcript sidecars are small; keep their buffering bounded. Video ingestion
// streams directly to Storage instead of buffering the complete recording.
async function readBodyBounded(upstream, capBytes) {
  const reader = upstream.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value?.byteLength) continue;
    total += value.byteLength;
    if (total > capBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("recording_too_large_for_memory");
    }
    chunks.push(value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

import { getPrisma } from "@/lib/db/prisma";
import { logError } from "@/lib/server/log";
import { getRoom } from "@/lib/server/rooms";
import {
  buildStoragePath,
  buildThumbnailPath,
  canPlayRecording,
  clampDimension,
  clampSize,
  defaultRecordingTitle,
  isSourceExpired,
  parseRecordingUploaded,
  THUMBNAIL_MAX_BYTES,
} from "./recordings-core";

export const RECORDINGS_BUCKET = "recordings";

// Guard against unexpectedly large JaaS responses before streaming them to Storage.
// Supabase's project-wide and bucket-level limits remain authoritative.
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const SIZE_LIMIT_NOTE =
  "Check Supabase Dashboard > Storage > Settings and the recordings bucket's file size limit.";


// The bucket accepts the media we pull plus the browser-captured poster frame.
// The storage API rejects any upload whose content type is outside this list, so
// a bucket provisioned before thumbnails existed silently 503s every JPEG. Keep
// image/jpeg in sync with recording-thumbnail.js's toDataURL output.
const RECORDINGS_ALLOWED_MIME_TYPES = [
  "video/mp4",
  "video/webm",
  "text/vtt",
  "text/plain",
  "application/json",
  "image/jpeg",
  "image/png",
  "image/webp",
];

// Playback URLs are handed to a member's browser; keep them short enough that
// a leaked link stops working quickly, but long enough to survive a page load.
const PLAYBACK_URL_TTL_SEC = 60 * 60;

// Stream recording bodies to avoid buffering full videos in server memory.

let bucketChecked = false;

/**
 * Ensure the private recordings bucket exists. Idempotent, and the result is
 * cached per warm instance — Supabase has no "create if not exists" for
 * buckets, and this runs on the hot path of every library page load.
 */
export async function ensureRecordingsBucket() {
  if (bucketChecked) return true;
  const { data, error } = await supabaseAdmin.storage.getBucket(RECORDINGS_BUCKET);
  if (!error && data) {
    bucketChecked = true;
    // The bucket's own file_size_limit is the real ceiling; MAX_UPLOAD_BYTES is
    // only our pre-flight guard. getBucket reports null when the project
    // default (50MiB) applies, which is below anything worth recording.
    const limit = data.file_size_limit ?? null;
    if (limit !== null && limit < MAX_UPLOAD_BYTES) {
      logError("recordings:bucket-limit-below-app-cap", {
        bucketLimitBytes: limit,
        appCapBytes: MAX_UPLOAD_BYTES,
        note: SIZE_LIMIT_NOTE,
      });
    }
    // A bucket created before poster frames were supported still rejects
    // image/jpeg. Heal it in place rather than making every thumbnail 503 until
    // someone remembers the dashboard. A null/empty allow-list means "any type",
    // so there is nothing to fix there.
    const allowed = Array.isArray(data.allowed_mime_types) ? data.allowed_mime_types : null;
    const missing = allowed ? RECORDINGS_ALLOWED_MIME_TYPES.filter((m) => !allowed.includes(m)) : [];
    if (missing.length) {
      const { error: updateError } = await supabaseAdmin.storage.updateBucket(RECORDINGS_BUCKET, {
        allowedMimeTypes: [...new Set([...allowed, ...RECORDINGS_ALLOWED_MIME_TYPES])],
      });
      if (updateError) {
        logError("recordings:bucket-mime-update-failed", {
          message: updateError?.message,
          missing,
        });
      } else {
        logError("recordings:bucket-mime-updated", { missing });
      }
    }
    return true;
  }
  // Deliberately no fileSizeLimit: the Storage API rejects any value above
  // 50MiB ("The object exceeded the maximum allowed size"), so asking for our
  // real cap would fail the whole call and leave the bucket at the tiny
  // project default. See SIZE_LIMIT_NOTE for how the ceiling is actually set.
  const { error: createError } = await supabaseAdmin.storage.createBucket(RECORDINGS_BUCKET, {
    public: false,
    allowedMimeTypes: RECORDINGS_ALLOWED_MIME_TYPES,
  });
  // Already-exists is a benign race between two cold instances.
  if (createError && !/already exists/i.test(createError.message || "")) {
    logError("recordings:bucket-create-failed", { message: createError?.message });
    return false;
  }
  logError("recordings:bucket-created", { note: SIZE_LIMIT_NOTE });
  bucketChecked = true;
  return true;
}

/**
 * Read-only readiness probe: does the recordings bucket already exist? Unlike
 * ensureRecordingsBucket this never creates it, so an unauthenticated health
 * check cannot provision infrastructure.
 */
export async function recordingsBucketExists() {
  const { data, error } = await supabaseAdmin.storage.getBucket(RECORDINGS_BUCKET);
  return Boolean(!error && data);
}

/**
 * Record a RECORDING_UPLOADED webhook. Returns { recording, created } where
 * `created` is false when this delivery was a duplicate — JaaS documents that
 * a repeated idempotencyKey must be ignored.
 */
export async function recordUploadedEvent(payload, { room, title, appId = "" } = {}) {
  const parsed = parseRecordingUploaded(payload, { appId });
  if (!parsed) return { recording: null, created: false, skipped: "no_link" };
  if (!parsed.idempotencyKey || !parsed.jaasSessionId) {
    return { recording: null, created: false, skipped: "incomplete" };
  }

  const prisma = getPrisma();
  const existing = await prisma.recording.findUnique({
    where: { idempotencyKey: parsed.idempotencyKey },
  });
  if (existing) return { recording: existing, created: false, skipped: "duplicate" };

  const roomName = room?.name || parsed.roomName || null;
  const row = await prisma.recording.create({
    data: {
      idempotencyKey: parsed.idempotencyKey,
      jaasSessionId: parsed.jaasSessionId,
      jaasRecordingId: parsed.jaasRecordingId,
      roomId: room?.id || null,
      roomName,
      title: title || defaultRecordingTitle({ roomName, startedAt: parsed.startedAt }),
      status: "pending",
      sourceLink: parsed.sourceLink,
      sourceExpiresAt: parsed.sourceExpiresAt,
      startedAt: parsed.startedAt,
      endedAt: parsed.endedAt,
      durationSec: parsed.durationSec,
      share: false,
      participants: parsed.participants,
      initiatorId: parsed.initiatorId,
    },
  });
  return { recording: row, created: true };
}

/**
 * Stream the JaaS video response directly into Supabase Storage, avoiding
 * a full-file allocation in server memory.
 */
export async function pullRecording(recording) {
  if (!recording) return { ok: false, error: "no_recording" };
  if (recording.status === "ready" && recording.storagePath) return { ok: true, skipped: "ready" };

  const policy = await getRecordingPolicy(recording);
  if (!policy.recordingAllowed) {
    return { ok: false, skipped: "recording_not_allowed" };
  }

  const link = recording.sourceLink;
  if (!link) return { ok: false, error: "no_source_link" };
  if (isSourceExpired(recording.sourceExpiresAt)) {
    await failRecording(recording.id, "jaas_link_expired");
    return { ok: false, error: "source_expired" };
  }

  const prisma = getPrisma();
  try {
    if (!(await ensureRecordingsBucket())) {
      await failRecording(recording.id, "bucket_unavailable");
      return { ok: false, error: "bucket_unavailable" };
    }
  } catch (error) {
    // Bucket readiness runs before the ingestion claim; persist failures here
    // too so the library does not leave the recording indefinitely pending.
    const message = error?.message || "bucket_check_failed";
    await failRecording(recording.id, message);
    logError("recordings:bucket-check-failed", { id: recording.id, message });
    return { ok: false, error: message };
  }

  // Recover interrupted pulls only after a generous lease has expired. A live
  // processing row may belong to another invocation, so never steal it early.
  const staleProcessingBefore = new Date(Date.now() - 15 * 60 * 1000);
  const claimed = await prisma.recording.updateMany({
    where: {
      id: recording.id,
      OR: [
        { status: { in: ["pending", "failed"] } },
        { status: "processing", updatedAt: { lt: staleProcessingBefore } },
      ],
    },
    data: { status: "processing", attempts: { increment: 1 }, lastError: null },
  });
  if (claimed.count === 0) return { ok: false, skipped: "claimed_elsewhere" };

  try {
    const upstream = await fetch(link, { redirect: "follow" });
    if (!upstream.ok || !upstream.body) {
      throw new Error(`jaas_download_${upstream.status}`);
    }
    const declared = Number(upstream.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
      throw new Error("recording_too_large");
    }

    const path = buildStoragePath({
      recordingId: recording.id,
      startedAt: recording.startedAt,
    });

    // Stream the CDN response directly to Supabase Storage. Buffering the
    // complete recording in a Uint8Array made long recordings fail at the
    // server's memory ceiling even when the Supabase project had room.
    const { supabaseUrl, serviceRoleKey } = getStorageUploadCredentials();
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const headers = {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      "content-type": "video/mp4",
      "x-upsert": "true",
    };
    if (Number.isFinite(declared) && declared > 0) {
      headers["content-length"] = String(declared);
    }
    const uploadResponse = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/${RECORDINGS_BUCKET}/${encodedPath}`,
      {
        method: "POST",
        headers,
        body: upstream.body,
        // Node's fetch requires duplex for a streaming request body.
        duplex: "half",
        signal: AbortSignal.timeout(240_000),
      }
    );
    if (!uploadResponse.ok) {
      const detail = (await uploadResponse.text()).slice(0, 300);
      throw new Error(`storage_upload_failed: ${uploadResponse.status}${detail ? `: ${detail}` : ""}`);
    }

    const { sizeBytes, sizeUnknown } = clampSize(declared);
    await prisma.recording.update({
      where: { id: recording.id },
      data: {
        status: "ready",
        share: policy.replayVisibility !== "owner",
        storageBucket: RECORDINGS_BUCKET,
        storagePath: path,
        sizeBytes,
        sizeUnknown,
        pulledAt: new Date(),
        lastError: null,
        // The credential has served its purpose; do not keep it around.
        sourceLink: null,
        title: recording.title || undefined,
      },
    });
    return { ok: true, path };
  } catch (error) {
    await failRecording(recording.id, error?.message || "pull_failed");
    return { ok: false, error: error?.message || "pull_failed" };
  }
}

async function failRecording(id, message) {
  try {
    const prisma = getPrisma();
    await prisma.recording.update({
      where: { id },
      data: { status: "failed", lastError: String(message).slice(0, 500) },
    });
  } catch (error) {
    logError("recordings:mark-failed", { id, message: error?.message });
  }
}

/** Store the TRANSCRIPTION_UPLOADED artefact alongside the recording. */
export async function attachTranscript({ jaasSessionId, sourceLink }) {
  if (!jaasSessionId || !sourceLink) return { ok: false, error: "incomplete" };
  const prisma = getPrisma();
  // JaaS sends no recording id on this event, so match on the session. Status
  // is deliberately NOT filtered: the transcript usually lands *after* the
  // video has been pulled and the row is already `ready`, and requiring a
  // pending row would silently drop most transcripts.
  const target = await prisma.recording.findFirst({
    where: { jaasSessionId, transcriptPath: null },
    orderBy: { createdAt: "desc" },
  });
  if (!target) return { ok: false, error: "no_recording" };
  if (isSourceExpired(target.sourceExpiresAt)) return { ok: false, error: "source_expired" };
  if (!(await ensureRecordingsBucket())) return { ok: false, error: "bucket_unavailable" };

  try {
    const upstream = await fetch(sourceLink, { redirect: "follow" });
    if (!upstream.ok || !upstream.body) throw new Error(`transcript_download_${upstream.status}`);
    const path = buildStoragePath({
      recordingId: target.id,
      startedAt: target.startedAt,
      kind: "transcript",
      ext: "vtt",
    });
    // Same buffering rationale as pullRecording: forward bytes, never the
    // live CDN stream. VTT sidecars are a few KB, so the ceiling is moot.
    const bodyBytes = await readBodyBounded(upstream, MAX_IN_MEMORY_BYTES);
    const { error } = await supabaseAdmin.storage
      .from(RECORDINGS_BUCKET)
      .upload(path, bodyBytes, { contentType: "text/vtt", upsert: true });
    if (error) throw new Error(`transcript_upload_failed: ${error.message}`);
    await prisma.recording.update({
      where: { id: target.id },
      data: { transcriptPath: path },
    });
    return { ok: true, path };
  } catch (error) {
    logError("recordings:transcript-failed", { id: target.id, message: error?.message });
    return { ok: false, error: error?.message };
  }
}

/**
 * Recordings the library shows: pulled and shareable, newest first.
 *
 * `includeUnready` also returns pending/processing/failed rows so the library
 * can render a progress or error card while the pull is still running. Rows
 * without a start time (the webhook never supplied one) sort last instead of
 * floating to the top, which is what a plain DESC ordering would do.
 */
export async function listRecordings({ roomId = null, limit = 60, includeUnready = false } = {}) {
  const prisma = getPrisma();

  const rows = await prisma.recording.findMany({
    where: includeUnready
      ? {
          // Soft-deleted rows live in the Trash until the 30-day purge.
          deletedAt: null,
          ...(roomId ? { roomId } : {}),
        }
      : {
          status: "ready",
          share: true,
          deletedAt: null,
          ...(roomId ? { roomId } : {}),
        },
    // Array form, as Prisma 7 requires for more than one sort key. A plain
    // object here is a validation error, not a silent fallback.
    orderBy: [{ startedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: Math.min(Math.max(1, limit), 200),
  });
  return rows;
}

export async function getRecording(id) {
  if (!id) return null;
  return getPrisma().recording.findUnique({ where: { id } });
}

export async function getRecordingPolicy(recording) {
  const room = recording?.roomId ? await getRoom(recording.roomId) : null;
  return {
    recordingAllowed: room ? room.recordingAllowed !== false : true,
    replayVisibility: room?.replayVisibility || "members",
  };
}

export async function canMemberPlayRecording(recording, viewer) {
  return canPlayRecording(recording, await getRecordingPolicy(recording), viewer);
}

/**
 * Short-lived signed URL for playback. Pass `download: true` for an
 * attachment URL (owners/hosts only — the caller enforces that).
 */
export async function signPlaybackUrl(recording, ttlSec = PLAYBACK_URL_TTL_SEC, { download = false } = {}) {
  if (!recording?.storagePath || !recording.share) return null;
  const { data, error } = await supabaseAdmin.storage
    .from(recording.storageBucket || RECORDINGS_BUCKET)
    .createSignedUrl(recording.storagePath, ttlSec, { download });
  if (error) {
    logError("recordings:sign-failed", { id: recording.id, message: error?.message });
    return null;
  }
  return data?.signedUrl || null;
}

/**
 * Reset a failed recording so the ingest sweep picks it up again. Only useful
 * while the 24h JaaS link is still live; returns false once it has expired.
 */
export async function retryRecording(recording) {
  if (!recording?.id || !recording.sourceLink) return { ok: false, error: "not_retryable" };
  if (recording.status === "ready") return { ok: false, error: "already_ready" };
  if (isSourceExpired(recording.sourceExpiresAt)) return { ok: false, error: "source_expired" };
  await getPrisma().recording.update({
    where: { id: recording.id },
    data: { status: "pending", lastError: null },
  });
  return { ok: true };
}

/** Signed URL for the VTT sidecar, when the meeting was transcribed. */
export async function signTranscriptUrl(recording, ttlSec = PLAYBACK_URL_TTL_SEC) {
  if (!recording?.transcriptPath) return null;
  const { data, error } = await supabaseAdmin.storage
    .from(recording.storageBucket || RECORDINGS_BUCKET)
    .createSignedUrl(recording.transcriptPath, ttlSec, { download: false });
  if (error) return null;
  return data?.signedUrl || null;
}

/** Signed URL for a recording's poster frame, when one was captured. */
export async function signThumbnailUrl(recording, ttlSec = PLAYBACK_URL_TTL_SEC) {
  const path = recording?.thumbnailPath;
  if (!path) return null;
  const { data, error } = await supabaseAdmin.storage
    .from(recording.storageBucket || RECORDINGS_BUCKET)
    .createSignedUrl(path, ttlSec, { download: false });
  if (error) {
    logError("recordings:sign-thumbnail-failed", { id: recording.id, message: error?.message });
    return null;
  }
  return data?.signedUrl || null;
}

/**
 * Sign poster frames for a whole library page in one Storage call.
 * Returns a `{ [thumbnailPath]: signedUrl }` map so the page can attach the
 * right frame to each serialized row.
 */
export async function signThumbnailUrls(recordings, ttlSec = PLAYBACK_URL_TTL_SEC) {
  const rows = (recordings || []).filter((r) => r?.thumbnailPath);
  if (!rows.length) return {};
  // createSignedUrls is bucket-scoped; all rows share the recordings bucket in
  // practice, but group defensively in case a legacy row points elsewhere.
  const byBucket = new Map();
  for (const row of rows) {
    const bucket = row.storageBucket || RECORDINGS_BUCKET;
    if (!byBucket.has(bucket)) byBucket.set(bucket, []);
    byBucket.get(bucket).push({ path: row.thumbnailPath, key: row.id });
  }
  const urls = {};
  for (const [bucket, entries] of byBucket) {
    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrls(entries.map((e) => e.path), ttlSec, { download: false });
    if (error) {
      logError("recordings:sign-thumbnails-failed", { message: error?.message });
      continue;
    }
    data?.forEach((item, index) => {
      const entry = entries[index];
      if (entry && item?.signedUrl) urls[entry.key] = item.signedUrl;
    });
  }
  return urls;
}

/**
 * Persist a browser-captured poster frame and its intrinsic dimensions.
 *
 * Auto-capture is idempotent under a race: if another tab already stored a
 * frame we keep it rather than overwriting. A zero-byte or unreadable image is
 * refused before it touches Storage.
 */
export async function saveThumbnail({ recording, image, width, height } = {}) {
  if (!recording?.id) return { ok: false, error: "no_recording" };
  if (recording.status !== "ready" || !recording.share || recording.deletedAt) {
    return { ok: false, error: "not_readable" };
  }

  const prisma = getPrisma();
  const existing = await prisma.recording.findUnique({ where: { id: recording.id } });
  if (existing?.thumbnailPath) {
    return { ok: true, thumbnailPath: existing.thumbnailPath, skipped: "exists" };
  }

  const buffer = image?.buffer;
  if (!buffer?.length) return { ok: false, error: "empty_image" };
  if (buffer.length > THUMBNAIL_MAX_BYTES) return { ok: false, error: "image_too_large" };

  if (!(await ensureRecordingsBucket())) {
    return { ok: false, error: "bucket_unavailable" };
  }

  const path = buildThumbnailPath({
    recordingId: recording.id,
    startedAt: recording.startedAt,
  });
  const { error: uploadError } = await supabaseAdmin.storage
    .from(RECORDINGS_BUCKET)
    .upload(path, buffer, { contentType: image.contentType || "image/jpeg", upsert: true });
  if (uploadError) {
    logError("recordings:thumbnail-upload-failed", { id: recording.id, message: uploadError.message });
    return { ok: false, error: "upload_failed" };
  }

  await prisma.recording.update({
    where: { id: recording.id },
    data: {
      thumbnailPath: path,
      width: clampDimension(width) ?? existing?.width ?? null,
      height: clampDimension(height) ?? existing?.height ?? null,
    },
  });
  return { ok: true, thumbnailPath: path };
}

/** How long a trashed recording stays recoverable before its bytes are purged. */
export const TRASH_RETENTION_DAYS = 30;
const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/**
 * Auto-retention for every recording, not just ones a host deleted. Anything
 * older than this many days is moved to the Trash (where it stays recoverable
 * for TRASH_RETENTION_DAYS before the bytes are purged). 0 disables it.
 *
 * Example: RECORDINGS_RETENTION_DAYS=90 keeps ~90 days live + 30 days in Trash.
 */
export function recordingRetentionDays(env = process.env) {
  const raw = Number(env.RECORDINGS_RETENTION_DAYS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export async function trashExpiredRecordings({
  retentionDays = recordingRetentionDays(),
  now = Date.now(),
} = {}) {
  if (!retentionDays) return { trashed: 0, retentionDays: 0 };
  const cutoff = new Date(now - retentionDays * 24 * 60 * 60 * 1000);
  const { count } = await getPrisma().recording.updateMany({
    where: { deletedAt: null, createdAt: { lt: cutoff } },
    data: { deletedAt: new Date(now), deletedBy: "retention" },
  });
  return { trashed: count, retentionDays };
}

/**
 * Move a recording to the Trash. The bytes stay in Storage and the row stays
 * joinable, so Undo is a single field clear; the purge sweep removes storage
 * after the retention window.
 */
export async function softDeleteRecording(recording, deletedBy = null) {
  if (!recording?.id) return { ok: false, error: "no_recording" };
  await getPrisma().recording.update({
    where: { id: recording.id },
    data: { deletedAt: new Date(), deletedBy: deletedBy || null },
  });
  return { ok: true };
}

/** Bring a trashed recording back. A no-op if it was never deleted. */
export async function restoreRecording(id) {
  if (!id) return { ok: false, error: "no_recording" };
  const prisma = getPrisma();
  const recording = await prisma.recording.findUnique({ where: { id } });
  if (!recording) return { ok: false, error: "not_found" };
  if (!recording.deletedAt) return { ok: true, skipped: "not_deleted" };
  await prisma.recording.update({
    where: { id },
    data: { deletedAt: null, deletedBy: null },
  });
  return { ok: true };
}

/** Total recording storage budget, overridable per deployment. */
export const RECORDINGS_STORAGE_LIMIT_BYTES =
  (Number(process.env.RECORDINGS_STORAGE_LIMIT_GB) || 5) * 1024 ** 3;

/**
 * Sum the bytes still held in Storage. Trashed recordings count too: their
 * files stay until the purge sweep removes them.
 */
export async function getRecordingsStorageUsage() {
  const prisma = getPrisma();
  const agg = await prisma.recording.aggregate({
    _sum: { sizeBytes: true },
    where: { storagePath: { not: null } },
  });
  const usedBytes = agg?._sum?.sizeBytes || 0;
  const limitBytes = RECORDINGS_STORAGE_LIMIT_BYTES;
  return {
    usedBytes,
    limitBytes,
    ratio: limitBytes > 0 ? usedBytes / limitBytes : 0,
    warning: limitBytes > 0 && usedBytes / limitBytes >= 0.8,
  };
}

/** Trash listing for owners: newest deletions first. */
export async function listDeletedRecordings({ limit = 60 } = {}) {
  return getPrisma().recording.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    take: Math.min(Math.max(1, limit), 200),
  });
}

/**
 * Remove a recording and its stored objects for good. The DB row goes first:
 * if the storage delete fails we would otherwise have a row pointing at
 * nothing.
 */
async function hardDeleteRecording(recording) {
  if (!recording) return { ok: false, error: "no_recording" };
  const prisma = getPrisma();
  const bucket = recording.storageBucket || RECORDINGS_BUCKET;
  const paths = [recording.storagePath, recording.transcriptPath, recording.thumbnailPath].filter(Boolean);
  if (paths.length) {
    const { error } = await supabaseAdmin.storage.from(bucket).remove(paths);
    if (error) logError("recordings:storage-delete-failed", { id: recording.id, message: error?.message });
  }
  await prisma.recording.delete({ where: { id: recording.id } });
  return { ok: true };
}

/**
 * Purge trashed recordings past the retention window. Batched so one sweep
 * cannot sit on the request for an unbounded number of storage deletes.
 */
export async function purgeExpiredRecordings({
  retentionMs = TRASH_RETENTION_MS,
  now = Date.now(),
  batchSize = 25,
} = {}) {
  const prisma = getPrisma();
  const cutoff = new Date(now - retentionMs);
  const expired = await prisma.recording.findMany({
    where: { deletedAt: { not: null, lte: cutoff } },
    orderBy: { deletedAt: "asc" },
    take: Math.min(Math.max(1, batchSize), 100),
  });
  let purged = 0;
  for (const recording of expired) {
    const result = await hardDeleteRecording(recording);
    if (result.ok) purged += 1;
  }
  return { purged };
}
