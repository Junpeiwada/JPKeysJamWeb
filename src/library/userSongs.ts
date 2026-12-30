// 自分の端末の MIDI ファイルから取り込んだ曲。この端末の localStorage にだけ保存し、どこにも送らない。
import { GuideScore } from '../guide/guideScore'
import { parseSmf, type SmfSong } from '../midi/smf'
import type { SongEntry } from './catalog'
import type { StorageLike } from './history'

export const USER_SONGS_KEY = 'jpkeysjam.userSongs'

/** 取り込めるファイルの大きさの上限（localStorage は全体で 5MB ほど） */
export const MAX_USER_SONG_BYTES = 512 * 1024

/** 最後の音のあとに残す余韻（秒）。書き出しソフトによっては末尾に長い無音が付くため、それより後ろは切る */
const TAIL_SECONDS = 2

/** 試聴の長さ（秒）。同梱の曲の試聴と同じ */
const PREVIEW_SECONDS = 20

interface StoredSong {
  id: string
  title: string
  /** SMF のバイト列（base64） */
  data: string
}

interface UserSong {
  stored: StoredSong
  entry: SongEntry
  smf: SmfSong
}

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text)
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}

function isStored(v: unknown): v is StoredSong {
  if (typeof v !== 'object' || v === null) return false
  const s = v as Record<string, unknown>
  return typeof s.id === 'string' && typeof s.title === 'string' && typeof s.data === 'string'
}

/** ファイル名から曲名の初期値を作る（拡張子を除く） */
export function titleFromFileName(name: string): string {
  return name.replace(/\.midi?$/i, '').trim()
}

function trimTail(smf: SmfSong): SmfSong {
  const last = smf.events.filter((e) => e.message.type === 'noteOn' || e.message.type === 'noteOff').at(-1)
  const duration = Math.min(smf.duration, (last?.time ?? 0) + TAIL_SECONDS)
  return { ...smf, duration, events: smf.events.filter((e) => e.time <= duration) }
}

/** 弾ける MIDI か確かめて読む。だめなら画面に出せる文の Error を投げる */
export function readUserSmf(bytes: Uint8Array): SmfSong {
  if (bytes.length > MAX_USER_SONG_BYTES) throw new Error('ファイルが大きすぎます（512KB まで）')
  let smf: SmfSong
  try {
    smf = parseSmf(bytes)
  } catch (e) {
    throw new Error(`MIDI ファイルとして読めませんでした（${e instanceof Error ? e.message : '形式が違います'}）`)
  }
  if (!GuideScore.hasNotes(smf, 0)) throw new Error('右手のパート（チャンネル 1）に音がありません')
  return trimTail(smf)
}

/** 最初の音から 20 秒だけを切り出した試聴 */
export function previewOf(smf: SmfSong): SmfSong {
  const start = smf.events.find((e) => e.message.type === 'noteOn')?.time ?? 0
  return {
    ...smf,
    events: smf.events
      .filter((e) => e.time < start + PREVIEW_SECONDS)
      .map((e) => ({ ...e, time: Math.max(0, e.time - start) })),
    duration: Math.min(smf.duration - start, PREVIEW_SECONDS),
  }
}

function build(stored: StoredSong): UserSong {
  const smf = readUserSmf(fromBase64(stored.data))
  const file = `${stored.id}.mid`
  return {
    stored,
    smf,
    entry: {
      id: stored.id,
      file,
      title: { ja: stored.title, en: stored.title },
      composer: { ja: '', en: '' },
      difficulty: 1,
      durationSeconds: Math.round(smf.duration),
      previewMs: 0,
      arrangements: [{ id: stored.id, file, level: 1, hands: GuideScore.hasNotes(smf, 1) ? 'both' : 'right' }],
      isUserSong: true,
    },
  }
}

export class UserSongs {
  private songs: UserSong[]

  constructor(
    private readonly storage: StorageLike | null = defaultStorage(),
    private readonly key: string = USER_SONGS_KEY,
  ) {
    this.songs = this.load()
  }

  /** 新しく取り込んだ順 */
  entries(): SongEntry[] {
    return this.songs.map((s) => s.entry)
  }

  /** 取り込んだ曲の中身。取り込んだ曲でなければ undefined */
  smf(id: string): SmfSong | undefined {
    return this.songs.find((s) => s.entry.id === id)?.smf
  }

  /** 取り込んで保存する。読めない・保存できないときは Error を投げ、一覧は変えない */
  add(title: string, bytes: Uint8Array): SongEntry {
    const name = title.trim()
    if (name === '') throw new Error('曲名を入れてください')
    readUserSmf(bytes)
    const id = `user.${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    const song = build({ id, title: name, data: toBase64(bytes) })
    this.save([song, ...this.songs])
    return song.entry
  }

  remove(id: string): void {
    this.save(this.songs.filter((s) => s.entry.id !== id))
  }

  /** 保存できたときだけ一覧を入れ替える */
  private save(next: UserSong[]): void {
    try {
      if (!this.storage) throw new Error('保存先がない')
      this.storage.setItem(this.key, JSON.stringify(next.map((s) => s.stored)))
    } catch {
      throw new Error('この端末に保存できませんでした（空き容量かブラウザの設定を確かめてください）')
    }
    this.songs = next
  }

  private load(): UserSong[] {
    try {
      const parsed: unknown = JSON.parse(this.storage?.getItem(this.key) ?? '[]')
      if (!Array.isArray(parsed)) return []
      return parsed.filter(isStored).flatMap((s) => {
        try {
          return [build(s)]
        } catch {
          return [] // 壊れた曲だけ除く
        }
      })
    } catch {
      return []
    }
  }
}
