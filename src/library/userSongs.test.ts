import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { StorageLike } from './history'
import { MAX_USER_SONG_BYTES, previewOf, titleFromFileName, USER_SONGS_KEY, UserSongs } from './userSongs'

class MemoryStorage implements StorageLike {
  map = new Map<string, string>()
  full = false
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  setItem(key: string, value: string) {
    if (this.full) throw new Error('QuotaExceededError')
    this.map.set(key, value)
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
}

const bach = new Uint8Array(readFileSync(new URL('../../public/songs/bach.air.1.mid', import.meta.url)))

/** 1 音だけの SMF（format 0） */
function oneNote(channel: number, tail = 0): Uint8Array {
  const track = [0, 0x90 | channel, 60, 100, 0x60, 0x80 | channel, 60, 0, tail, 0xff, 0x2f, 0]
  return new Uint8Array([
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 0x60],
    ...[0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length],
    ...track,
  ])
}

describe('UserSongs', () => {
  it('取り込んだ曲は作り直しても残り、同じ中身で読める', () => {
    const storage = new MemoryStorage()
    const songs = new UserSongs(storage)
    const entry = songs.add(' AnotherSky ', bach)
    expect(entry.title.ja).toBe('AnotherSky')
    expect(entry.isUserSong).toBe(true)

    const again = new UserSongs(storage)
    expect(again.entries()).toEqual([entry])
    expect(again.smf(entry.id)).toEqual(songs.smf(entry.id))
  })

  it('左手の音があれば両手、無ければ右手', () => {
    const songs = new UserSongs(new MemoryStorage())
    expect(songs.add('a', bach).arrangements[0].hands).toBe('both')
    expect(songs.add('b', oneNote(0)).arrangements[0].hands).toBe('right')
  })

  it('読めないファイル・右手の無い曲・大きすぎるファイル・空の曲名は断る', () => {
    const songs = new UserSongs(new MemoryStorage())
    expect(() => songs.add('a', new Uint8Array([1, 2, 3]))).toThrow('MIDI ファイルとして読めません')
    expect(() => songs.add('a', oneNote(3))).toThrow('右手のパート')
    expect(() => songs.add('a', new Uint8Array(MAX_USER_SONG_BYTES + 1))).toThrow('大きすぎます')
    expect(() => songs.add('  ', bach)).toThrow('曲名')
    expect(songs.entries()).toEqual([])
  })

  it('末尾の長い無音は 2 秒だけ残して切る', () => {
    const songs = new UserSongs(new MemoryStorage())
    // 1 拍（0.5 秒）の音のあとに 127 tick（約 0.66 秒）なら切らない
    expect(songs.smf(songs.add('a', oneNote(0, 0x7f)).id)!.duration).toBeCloseTo(0.5 + (127 / 96) * 0.5)
    // 可変長 2 バイト分（0x8f 0x00 = 1920 tick = 10 秒）
    const long = oneNote(0, 0x7f)
    const at = long.length - 4
    const bytes = new Uint8Array([...long.slice(0, at), 0x8f, 0x00, ...long.slice(at + 1)])
    bytes[21] += 1
    expect(songs.smf(songs.add('b', bytes).id)!.duration).toBeCloseTo(2.5)
  })

  it('保存できなければ知らせ、一覧は変えない', () => {
    const storage = new MemoryStorage()
    const songs = new UserSongs(storage)
    songs.add('a', bach)
    storage.full = true
    expect(() => songs.add('b', bach)).toThrow('保存できませんでした')
    expect(songs.entries().map((e) => e.title.ja)).toEqual(['a'])
  })

  it('消した曲は残らない', () => {
    const storage = new MemoryStorage()
    const songs = new UserSongs(storage)
    songs.remove(songs.add('a', bach).id)
    expect(new UserSongs(storage).entries()).toEqual([])
  })

  it('壊れた曲だけ除いて読む', () => {
    const storage = new MemoryStorage()
    new UserSongs(storage).add('a', bach)
    const list = JSON.parse(storage.getItem(USER_SONGS_KEY)!)
    storage.setItem(USER_SONGS_KEY, JSON.stringify([{ id: 'x', title: 'x', data: '%%' }, null, ...list]))
    expect(new UserSongs(storage).entries().map((e) => e.title.ja)).toEqual(['a'])
    storage.setItem(USER_SONGS_KEY, '{')
    expect(new UserSongs(storage).entries()).toEqual([])
  })
})

it('試聴は最初の音から 20 秒まで', () => {
  const songs = new UserSongs(new MemoryStorage())
  const p = previewOf(songs.smf(songs.add('a', bach).id)!)
  expect(p.duration).toBe(20)
  expect(p.events.find((e) => e.message.type === 'noteOn')!.time).toBe(0)
  expect(p.events.every((e) => e.time >= 0 && e.time < 20)).toBe(true)
})

it('ファイル名から拡張子を除いて曲名にする', () => {
  expect(titleFromFileName('AnotherSky右手単音.mid')).toBe('AnotherSky右手単音')
  expect(titleFromFileName('a.b.MIDI')).toBe('a.b')
})
