"use server";

// Server actions are public POST endpoints: every argument is validated and every
// query is scoped to the signed-in user, so one user can never touch another's data.

import type { Prisma, TrackSection } from "@prisma/client";
import { getServerSession } from "next-auth";
import { authOptions, isAllowedEmail } from "@/lib/auth";
import { parsePractice } from "@/lib/practice";
import { prisma } from "@/lib/prisma";
import { LIMITS, parseChartInput, parseId, parseSetlistName, parseTrackInput, parseTrackSettings } from "@/lib/validation";
import type { ActionResult, SetlistWithTracks } from "@/lib/types";

const NOT_SIGNED_IN = "Please sign in first.";
const NOT_FOUND = "That item no longer exists, or you don't have access to it.";

class UserError extends Error {}

const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });
const fail = (error: string): ActionResult<never> => ({ ok: false, error });

/** A chart section as it is copied to another song: all of it but its ids. */
const copySection = (s: TrackSection) => ({
  order: s.order,
  kind: s.kind,
  variant: s.variant,
  dynamic: s.dynamic,
  count: s.count,
  bars: s.bars,
});

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!(await isAllowedEmail(email))) return null;
  if (session?.user?.id) return session.user.id;
  if (!email) return null;
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return user?.id ?? null;
}

async function run<T>(fn: (userId: string) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    const userId = await currentUserId();
    if (!userId) return fail(NOT_SIGNED_IN);
    return await fn(userId);
  } catch (error) {
    if (error instanceof UserError) return fail(error.message);
    console.error("[setlist action]", error);
    return fail("Something went wrong. Please try again.");
  }
}

const tracksOrdered = {
  orderBy: [{ order: "asc" as const }, { createdAt: "asc" as const }],
  include: {
    notes: { orderBy: { bar: "asc" as const } },
    sections: { orderBy: { order: "asc" as const } },
  },
};

export async function getMySetlists(): Promise<ActionResult<SetlistWithTracks[]>> {
  return run(async (userId) =>
    ok(
      await prisma.setlist.findMany({
        where: { userId },
        include: { tracks: tracksOrdered },
        orderBy: { createdAt: "desc" },
      }),
    ),
  );
}

export async function createSetlist(name: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseSetlistName(name);
  if (!parsed.ok) return fail(parsed.error);
  return run(async (userId) => {
    const created = await prisma.$transaction(async (tx) => {
      const count = await tx.setlist.count({ where: { userId } });
      if (count >= LIMITS.setlists) throw new UserError(`You can have up to ${LIMITS.setlists} setlists.`);
      return tx.setlist.create({ data: { name: parsed.value, userId }, select: { id: true } });
    });
    return ok(created);
  });
}

export async function renameSetlist(id: unknown, name: unknown): Promise<ActionResult> {
  const pid = parseId(id);
  const pname = parseSetlistName(name);
  if (!pid.ok) return fail(pid.error);
  if (!pname.ok) return fail(pname.error);
  return run(async (userId) => {
    const { count } = await prisma.setlist.updateMany({ where: { id: pid.value, userId }, data: { name: pname.value } });
    return count ? ok(null) : fail(NOT_FOUND);
  });
}

export async function duplicateSetlist(id: unknown): Promise<ActionResult<{ id: string }>> {
  const pid = parseId(id);
  if (!pid.ok) return fail(pid.error);
  return run(async (userId) => {
    const created = await prisma.$transaction(async (tx) => {
      const source = await tx.setlist.findFirst({ where: { id: pid.value, userId }, include: { tracks: tracksOrdered } });
      if (!source) throw new UserError(NOT_FOUND);
      const count = await tx.setlist.count({ where: { userId } });
      if (count >= LIMITS.setlists) throw new UserError(`You can have up to ${LIMITS.setlists} setlists.`);
      const name = `${source.name} (Copy)`.slice(0, LIMITS.setlistNameMax);
      return tx.setlist.create({
        data: {
          name,
          description: source.description,
          userId,
          tracks: {
            create: source.tracks.map((t, i) => ({
              title: t.title,
              bpm: t.bpm,
              timeSignature: t.timeSignature,
              beatUnit: t.beatUnit,
              subdivision: t.subdivision,
              countIn: t.countIn,
              noteMode: t.noteMode,
              durationSec: t.durationSec,
              ...(t.practice !== null ? { practice: t.practice as Prisma.InputJsonValue } : {}),
              order: i,
              notes: { create: t.notes.map((n) => ({ bar: n.bar, text: n.text })) },
              sections: {
                create: t.sections.map(copySection),
              },
            })),
          },
        },
        select: { id: true },
      });
    });
    return ok(created);
  });
}

export async function deleteSetlist(id: unknown): Promise<ActionResult> {
  const pid = parseId(id);
  if (!pid.ok) return fail(pid.error);
  return run(async (userId) => {
    const { count } = await prisma.setlist.deleteMany({ where: { id: pid.value, userId } });
    return count ? ok(null) : fail(NOT_FOUND);
  });
}

export async function addTrack(setlistId: unknown, input: unknown): Promise<ActionResult<{ id: string }>> {
  const pid = parseId(setlistId);
  const parsed = parseTrackInput(input);
  if (!pid.ok) return fail(pid.error);
  if (!parsed.ok) return fail(parsed.error);
  return run(async (userId) => {
    const created = await prisma.$transaction(async (tx) => {
      const setlist = await tx.setlist.findFirst({ where: { id: pid.value, userId }, select: { id: true } });
      if (!setlist) throw new UserError(NOT_FOUND);
      const count = await tx.track.count({ where: { setlistId: setlist.id } });
      if (count >= LIMITS.tracksPerSetlist) {
        throw new UserError(`A setlist can hold up to ${LIMITS.tracksPerSetlist} songs.`);
      }
      const last = await tx.track.aggregate({ where: { setlistId: setlist.id }, _max: { order: true } });
      return tx.track.create({
        data: { ...parsed.value, setlistId: setlist.id, order: (last._max.order ?? -1) + 1 },
        select: { id: true },
      });
    });
    return ok(created);
  });
}

/** Copy a song, with its chart, bar notes and practice marks, to the end of a setlist (another one, usually). */
export async function copyTrack(trackId: unknown, setlistId: unknown): Promise<ActionResult<{ id: string }>> {
  const tid = parseId(trackId);
  const sid = parseId(setlistId);
  if (!tid.ok) return fail(tid.error);
  if (!sid.ok) return fail(sid.error);
  return run(async (userId) => {
    const created = await prisma.$transaction(async (tx) => {
      const source = await tx.track.findFirst({
        where: { id: tid.value, setlist: { userId } },
        include: { notes: { orderBy: { bar: "asc" } }, sections: { orderBy: { order: "asc" } } },
      });
      const setlist = await tx.setlist.findFirst({ where: { id: sid.value, userId }, select: { id: true } });
      if (!source || !setlist) throw new UserError(NOT_FOUND);
      const count = await tx.track.count({ where: { setlistId: setlist.id } });
      if (count >= LIMITS.tracksPerSetlist) throw new UserError(`A setlist can hold up to ${LIMITS.tracksPerSetlist} songs.`);
      const last = await tx.track.aggregate({ where: { setlistId: setlist.id }, _max: { order: true } });
      return tx.track.create({
        data: {
          title: source.title,
          bpm: source.bpm,
          timeSignature: source.timeSignature,
          beatUnit: source.beatUnit,
          subdivision: source.subdivision,
          countIn: source.countIn,
          noteMode: source.noteMode,
          durationSec: source.durationSec,
          ...(source.practice !== null ? { practice: source.practice as Prisma.InputJsonValue } : {}),
          order: (last._max.order ?? -1) + 1,
          setlistId: setlist.id,
          notes: { create: source.notes.map((n) => ({ bar: n.bar, text: n.text })) },
          sections: { create: source.sections.map(copySection) },
        },
        select: { id: true },
      });
    });
    return ok(created);
  });
}

export async function updateTrack(trackId: unknown, input: unknown): Promise<ActionResult> {
  const pid = parseId(trackId);
  const parsed = parseTrackInput(input);
  if (!pid.ok) return fail(pid.error);
  if (!parsed.ok) return fail(parsed.error);
  return run(async (userId) => {
    const { count } = await prisma.track.updateMany({
      where: { id: pid.value, setlist: { userId } },
      data: parsed.value,
    });
    return count ? ok(null) : fail(NOT_FOUND);
  });
}

/** Save tempo/meter/subdivision/count-in changes made on the Play page. */
export async function updateTrackSettings(trackId: unknown, settings: unknown): Promise<ActionResult> {
  const pid = parseId(trackId);
  const parsed = parseTrackSettings(settings);
  if (!pid.ok) return fail(pid.error);
  if (!parsed.ok) return fail(parsed.error);
  return run(async (userId) => {
    const { count } = await prisma.track.updateMany({
      where: { id: pid.value, setlist: { userId } },
      data: parsed.value,
    });
    return count ? ok(null) : fail(NOT_FOUND);
  });
}

/** Replace a song's chart sections and bar notes with these lists. */
export async function saveTrackChart(trackId: unknown, input: unknown): Promise<ActionResult> {
  const pid = parseId(trackId);
  const parsed = parseChartInput(input);
  if (!pid.ok) return fail(pid.error);
  if (!parsed.ok) return fail(parsed.error);
  return run(async (userId) => {
    await prisma.$transaction(async (tx) => {
      const track = await tx.track.findFirst({ where: { id: pid.value, setlist: { userId } }, select: { id: true } });
      if (!track) throw new UserError(NOT_FOUND);
      await tx.trackSection.deleteMany({ where: { trackId: track.id } });
      await tx.trackNote.deleteMany({ where: { trackId: track.id } });
      const { sections, notes, noteMode } = parsed.value;
      await tx.track.update({ where: { id: track.id }, data: { noteMode } });
      if (sections.length) {
        await tx.trackSection.createMany({
          data: sections.map((s, order) => ({
            trackId: track.id,
            order,
            kind: s.kind,
            variant: s.variant ?? "",
            dynamic: s.dynamic ?? "",
            count: s.count !== false,
            bars: s.bars,
          })),
        });
      }
      if (notes.length) {
        await tx.trackNote.createMany({ data: notes.map((n) => ({ trackId: track.id, bar: n.bar, text: n.text })) });
      }
    });
    return ok(null);
  });
}

/** Save where each part starts in the song's recording (Practice page) and the recording's tempo. The recording isn't uploaded. */
export async function saveTrackPractice(trackId: unknown, input: unknown): Promise<ActionResult> {
  const pid = parseId(trackId);
  const parsed = parsePractice(input);
  if (!pid.ok) return fail(pid.error);
  if (!parsed.ok) return fail(parsed.error);
  return run(async (userId) => {
    const { count } = await prisma.track.updateMany({
      where: { id: pid.value, setlist: { userId } },
      data: { practice: parsed.value as unknown as Prisma.InputJsonValue },
    });
    return count ? ok(null) : fail(NOT_FOUND);
  });
}

export async function deleteTrack(trackId: unknown): Promise<ActionResult> {
  const pid = parseId(trackId);
  if (!pid.ok) return fail(pid.error);
  return run(async (userId) => {
    const { count } = await prisma.track.deleteMany({ where: { id: pid.value, setlist: { userId } } });
    return count ? ok(null) : fail(NOT_FOUND);
  });
}

/**
 * Save a new song order. `orderedIds` must be exactly the songs of the setlist (no more, no fewer),
 * so a stale screen can never overwrite changes made elsewhere.
 */
export async function reorderTracks(setlistId: unknown, orderedIds: unknown): Promise<ActionResult> {
  const sid = parseId(setlistId);
  if (!sid.ok) return fail(sid.error);
  if (!Array.isArray(orderedIds) || orderedIds.length > LIMITS.tracksPerSetlist) return fail("Invalid song order.");
  const ids: string[] = [];
  for (const id of orderedIds) {
    const pid = parseId(id);
    if (!pid.ok) return fail("Invalid song order.");
    ids.push(pid.value);
  }
  if (new Set(ids).size !== ids.length) return fail("Invalid song order.");

  return run(async (userId) => {
    await prisma.$transaction(async (tx) => {
      const current = await tx.track.findMany({
        where: { setlistId: sid.value, setlist: { userId } },
        select: { id: true },
      });
      if (current.length !== ids.length || current.some((t) => !ids.includes(t.id))) {
        throw new UserError("This setlist changed. Reload the page and try again.");
      }
      for (let i = 0; i < ids.length; i++) {
        await tx.track.update({ where: { id: ids[i] }, data: { order: i } });
      }
    });
    return ok(null);
  });
}
